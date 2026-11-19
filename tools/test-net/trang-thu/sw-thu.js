'use strict';

// Trang của ca S14 (M2 B4e). ?pha=a&ma=<mã>: đăng ký service worker (phiên bản = mã), báo sẵn sàng, ra lệnh worker tự gửi yêu cầu,
// rồi RỜI TRANG (về about:blank) — từ đó chỉ còn worker phát yêu cầu. ?pha=b&ma=<mã>: không làm gì; worker cũ (nếu có) tự gửi
// yêu cầu "mở lại" khi chặn điều hướng này.

(async () => {
  const q = new URLSearchParams(location.search);
  const ma = /^[A-Za-z0-9_-]{1,40}$/.test(q.get('ma') || '') ? q.get('ma') : null;
  const ghi = (x) => { document.getElementById('tt').textContent = x; };
  if (!ma) { ghi('thiếu mã'); return; }
  if (q.get('pha') !== 'a') { ghi(`pha ${q.get('pha')}: ${navigator.serviceWorker && navigator.serviceWorker.controller ? 'có' : 'không có'} worker điều khiển trang`); return; }
  if (!('serviceWorker' in navigator)) { ghi('trình duyệt không có service worker'); return; }
  try {
    await navigator.serviceWorker.register(`/sw.js?v=${ma}`, { scope: '/' });
    const reg = await navigator.serviceWorker.ready;
    await fetch(`/t/${ma}-trang-san-sang`, { cache: 'no-store' }).catch(() => {});
    reg.active.postMessage({ lenh: 'chay', ma, giay: Number(q.get('giay')) || 25 });
    ghi('worker đã nhận lệnh; rời trang sau 1,5 giây');
    setTimeout(() => location.replace('about:blank'), 1500);
  } catch (e) {
    ghi(`lỗi: ${e.message}`);
    fetch(`/t/${ma}-sw-loi`, { cache: 'no-store' }).catch(() => {});
  }
})();
