'use strict';

// Trang thử M2 (B2). Mọi yêu cầu mang mã riêng và không dùng bộ nhớ đệm, để máy đích và nhật ký mạng đối chiếu được.
// Không chứa bí mật; mã thử chỉ là chữ ngẫu nhiên.

(async () => {
  const $ = (id) => document.getElementById(id);
  // Mã thử chỉ cần không trùng, không cần an toàn mật mã. crypto.getRandomValues có trên trang HTTP thường (chỉ
  // crypto.subtle đòi HTTPS), nhưng vẫn có đường lùi để trang không bao giờ dừng ở đây.
  const byteNgauNhien = (n) => {
    try { return crypto.getRandomValues(new Uint8Array(n)); } catch { return Uint8Array.from({ length: n }, () => Math.floor(Math.random() * 256)); }
  };
  const ngauNhien = (n) => Array.from(byteNgauNhien(n), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, n);
  const thamSo = new URLSearchParams(location.search);
  const goc = /^[A-Za-z0-9_-]{1,40}$/.test(thamSo.get('ma') || '') ? thamSo.get('ma') : `trang-${ngauNhien(8)}`;
  $('ma').textContent = goc;
  // ?chi=http,ws,ice,dns: chỉ chạy các phần nêu (B4e: mỗi ca kích thích đúng loại lưu lượng của nó). Không có = chạy hết.
  const chi = new Set(String(thamSo.get('chi') || 'http,ws,ice,dns').split(','));
  const co = (x) => chi.has(x);
  $('vt').textContent = `${Intl.DateTimeFormat().resolvedOptions().timeZone} · ${navigator.language} · ${navigator.languages.join(', ')}`;

  let cauHinh = {};
  try { cauHinh = await (await fetch('/cau-hinh.json', { cache: 'no-store' })).json(); } catch { /* vẫn chạy phần còn lại */ }

  // 1. Mỗi giây một yêu cầu mới (mã tăng dần) — nguồn yêu cầu sau sự cố số 1 (Phụ lục B.3).
  let gui = 0;
  let loi = 0;
  if (co('http')) setInterval(async () => {
    gui += 1;
    try {
      const r = await fetch(`/t/${goc}-${gui}?r=${ngauNhien(6)}`, { cache: 'no-store' });
      const j = await r.json();
      $('ip').textContent = j.ipThay;
    } catch {
      loi += 1;
    }
    $('dem').textContent = `${gui} gửi · ${loi} lỗi`;
  }, 1000);

  // 2. WebSocket cùng máy đích.
  if (!co('ws')) $('ws').textContent = 'không thử';
  else try {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?ma=${goc}-ws`);
    let n = 0;
    ws.onopen = () => {
      $('ws').innerHTML = '<span class="tot">đã kết nối</span>';
      setInterval(() => { n += 1; if (ws.readyState === 1) ws.send(`${goc}-ws-${n}`); }, 5000);
    };
    ws.onmessage = (e) => { try { $('ws').innerHTML = `<span class="tot">đã kết nối</span> · máy đích thấy ${JSON.parse(e.data).ipThay}`; } catch { /* bỏ qua */ } };
    ws.onerror = () => { $('ws').innerHTML = '<span class="loi">lỗi</span>'; };
    ws.onclose = () => { $('ws').innerHTML += ' · đã đóng'; };
  } catch {
    $('ws').innerHTML = '<span class="loi">không mở được</span>';
  }

  // 3. WebRTC: thu thập ứng viên ICE qua STUN bẫy trên máy đích, gửi danh sách trang thấy về máy đích.
  if (!co('ice')) {
    $('ice').textContent = 'không thử';
  } else if (cauHinh.congStun && window.RTCPeerConnection) {
    try {
      const host = location.hostname.includes(':') ? `[${location.hostname}]` : location.hostname;
      const pc = new RTCPeerConnection({ iceServers: [{ urls: `stun:${host}:${cauHinh.congStun}` }] });
      pc.createDataChannel('thu');
      const ung = [];
      pc.onicecandidate = (e) => {
        if (e.candidate && e.candidate.candidate) { ung.push(e.candidate.candidate); $('ice').innerHTML = ung.map((c) => `<code>${c.replace(/</g, '&lt;')}</code>`).join('<br>'); }
      };
      // Gửi danh sách ứng viên SAU 5 GIÂY và khi thu thập xong (thu thập có STUN thật có thể lâu hơn thời gian đo — buổi đo 1, 19/11/2026).
      const guiIce = (lan) => fetch(`/ice?ma=${goc}-ice`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ma: `${goc}-ice`, lan, ungVien: ung }) }).catch(() => {});
      setTimeout(() => guiIce('5s'), 5000);
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState !== 'complete') return;
        if (!ung.length) $('ice').textContent = 'không có ứng viên nào';
        fetch(`/ice?ma=${goc}-ice`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ma: `${goc}-ice`, ungVien: ung }) }).catch(() => {});
        pc.close();
      };
      await pc.setLocalDescription(await pc.createOffer());
    } catch (err) {
      $('ice').innerHTML = `<span class="loi">${String(err.message).replace(/</g, '&lt;')}</span>`;
    }
  } else {
    $('ice').textContent = 'không thử (thiếu cổng STUN hoặc trình duyệt không có WebRTC)';
  }

  // 4. DNS: tên ngẫu nhiên trong vùng của DNS bẫy (chỉ khi máy đích được cấu hình vùng).
  if (!co('dns')) {
    $('dns').textContent = 'không thử';
  } else if (cauHinh.vungDns) {
    const ten = `${goc.toLowerCase().replace(/_/g, '-')}-dns-${ngauNhien(6)}.${cauHinh.vungDns}`;
    // Trang KHÔNG biết truy vấn DNS có tới DNS bẫy hay không — bằng chứng duy nhất là nhật ký DNS của máy đích.
    // (Trang HTTPS có thể bị chặn "mixed content" vì yêu cầu này là HTTP.)
    $('dns').textContent = `đã yêu cầu tải ${ten} — xem nhật ký DNS của máy đích để biết truy vấn có tới bẫy không`;
    fetch(`http://${ten}:${cauHinh.congHttp}/t/${goc}-dns`, { mode: 'no-cors', cache: 'no-store' }).catch(() => {});
  } else {
    $('dns').textContent = 'không thử (máy đích chưa đặt --vung-dns)';
  }
})();
