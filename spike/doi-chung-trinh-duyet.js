'use strict';

// M2 B4d — MÃ ĐỐI CHỨNG, CỐ Ý KHÔNG AN TOÀN (Phụ lục B.3; kế hoạch con mục 2.5). CHỈ dùng trong kịch bản đối chứng để chứng minh
// công cụ đo BẮT ĐƯỢC rò khi cấu hình sai. Mã thật (cau-proxy.js, phien-mang.js, cdp-pipe.js, khoa-ho-so.js, kich-hoat-ngoai.js)
// KHÔNG được require tệp này (có kiểm thử). Mọi hàm đòi tham số xác nhận `khongAnToan: 'DOI-CHUNG'`.
//
// Thành phần:
//   - khoiChayDoiChung: Chromium KHÔNG qua trợ giúp Job, KHÔNG pipe CDP, TÁCH khỏi app (detached: sống tiếp khi app chết — S7/S8),
//     có cửa sổ (để kích hoạt từ ngoài chạy được), ghi net-log. Cấu hình mạng:
//       'khong-proxy'  --no-proxy-server                         (S1–S4, S10, S12: không proxy, không cờ)
//       'pac-direct'   --proxy-pac-url=<PAC "PROXY <p>; DIRECT">  (S5–S9, S13, S14: có đường lùi về mạng thẳng)
//       'proxy'        --proxy-server=http://127.0.0.1:<cầu hở>  (S5: cầu "hỏng mở" đi thẳng khi upstream chết)
//   - taoMayChuPac: phục vụ tệp PAC qua HTTP trên loopback (đo trên CfT 158: PAC qua data:/file: KHÔNG được áp dụng).
//   - taoCauHoMo: "cầu hỏng mở" — HTTP proxy KHÔNG xác thực trên loopback; chuyển qua upstream HTTP CONNECT; upstream lỗi ⇒
//     KẾT NỐI THẲNG tới đích (đúng loại lỗi cấu hình mà cầu thật không được có).

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');


const XAC_NHAN = 'DOI-CHUNG';
function kiemXacNhan(o) { if (!o || o.khongAnToan !== XAC_NHAN) throw new Error('doi-chung: thiếu xác nhận khongAnToan: "DOI-CHUNG"'); }

// ---------------------------------------------------------------- Chromium đối chứng
function khoiChayDoiChung(o) {
  kiemXacNhan(o);
  const { exe, userDataDir, kieu, url, netLog, pacUrl = null, congProxy = null, coCuaSo = true, spkiTin = null, epQuic = null } = o;
  if (!/^https?:\/\/[^\s]+$/.test(String(url))) throw new Error('doi-chung: url không hợp lệ');
  // B4e: chấp nhận đúng chứng thư máy đích thử (như cấu hình thật); ca S4: ép QUIC cho một origin (host:443) — đối chứng "QUIC bật".
  const coDo = [];
  if (spkiTin !== null) {
    if (!Array.isArray(spkiTin) || !spkiTin.every((x) => /^[A-Za-z0-9+/]{43}=$/.test(String(x)))) throw new Error('doi-chung: spkiTin không hợp lệ');
    coDo.push(`--ignore-certificate-errors-spki-list=${spkiTin.join(',')}`);
  }
  if (epQuic !== null) {
    if (!/^[a-z0-9.-]{1,200}:443$/.test(String(epQuic))) throw new Error('doi-chung: epQuic phải là <tên>:443');
    coDo.push(`--origin-to-force-quic-on=${epQuic}`);
  }
  const coMang = kieu === 'khong-proxy' ? ['--no-proxy-server']
    : kieu === 'pac-direct' ? [`--proxy-pac-url=${pacUrl}`]
      : kieu === 'proxy' ? [`--proxy-server=http://127.0.0.1:${Number(congProxy)}`] : null;
  if (!coMang) throw new Error('doi-chung: kieu phải là khong-proxy | pac-direct | proxy');
  if (kieu === 'pac-direct' && !/^http:\/\/127\.0\.0\.1:\d+\/[^\s]+$/.test(String(pacUrl))) throw new Error('doi-chung: pacUrl phải là http://127.0.0.1:<cổng>/...');
  // Đường dẫn TUYỆT ĐỐI (đường dẫn tương đối bị Chromium hiểu theo thư mục của chính nó => ghi hồ sơ vào cây CfT; gặp 19/11/2026).
  if (!path.isAbsolute(String(userDataDir)) || (netLog && !path.isAbsolute(String(netLog)))) throw new Error('doi-chung: userDataDir/netLog phải là đường dẫn tuyệt đối');
  fs.mkdirSync(userDataDir, { recursive: true });
  const args = [`--user-data-dir=${userDataDir}`, '--no-first-run', '--no-default-browser-check', ...(netLog ? [`--log-net-log=${netLog}`] : []),
    ...coMang, ...coDo, ...(coCuaSo ? [] : ['--headless=new']), url];
  // detached: KHÔNG nằm trong Job của Node (libuv) — sống tiếp khi app (tiến trình gọi) chết, đúng yêu cầu đối chứng S7/S8.
  const proc = spawn(exe, args, { stdio: 'ignore', detached: true, windowsHide: !coCuaSo });
  proc.unref();
  // DANH TÍNH (PID + thời điểm tạo) lấy NGAY khi tạo — mọi thao tác đóng sau đó chỉ áp cho đúng tiến trình này (PID có thể bị dùng lại).
  // Không lấy được (thử 5 lần) ⇒ dừng ngay trình duyệt qua CHÍNH đối tượng tiến trình vừa tạo (giữ handle, không nhầm tiến trình
  // khác) rồi báo lỗi — không bao giờ để một trình duyệt đối chứng chạy mà không theo dõi được.
  let danhTinh = null;
  const cho = new Int32Array(new SharedArrayBuffer(4));
  for (let lan = 0; lan < 5 && !danhTinh; lan += 1) {
    try {
      const p = require('./cay-tien-trinh').danhSachTienTrinh().find((x) => x.pid === proc.pid);
      if (p && /^[1-9][0-9]{0,18}$/.test(String(p.taoUs))) danhTinh = { pid: proc.pid, taoUs: p.taoUs };
    } catch { /* thử lại */ }
    if (!danhTinh) Atomics.wait(cho, 0, 0, 200);
  }
  if (!danhTinh) {
    let daGui = false;
    try { daGui = proc.kill(); } catch { daGui = false; }
    throw new Error(`doi-chung: không lấy được danh tính trình duyệt đối chứng (PID ${proc.pid}) — ${daGui ? 'đã gửi lệnh dừng qua handle' : 'KHÔNG dừng được, đóng tay'}; chưa xác nhận đã thoát`);
  }
  const daThoat = new Promise((r) => proc.once('exit', (code) => r({ code })));
  return {
    proc, pid: proc.pid, danhTinh, args, daThoat, coMang,
    async dong(hanMs = 10000) { return dongTheoDanhTinh(danhTinh, hanMs); },
  };
}

// Đóng trình duyệt đối chứng theo DANH TÍNH { pid, taoUs } (cũng dùng khi đối tượng khoiChayDoiChung ở tiến trình khác).
//   1. Kiểm danh tính (no1td-job.exe --kiem: mở handle, so thời điểm tạo trên handle). Không còn / khác ⇒ không động tới gì.
//   2. Lịch sự: no1td-job.exe --dong — mở handle, kiểm danh tính TRÊN handle, gửi WM_CLOSE tới cửa sổ cấp cao của ĐÚNG tiến trình
//      đó (đo 19/11/2026 với lệnh đóng tương đương: thoát mã 0 sau ~0,3 s, net-log ghi trọn). Handle giữ PID không bị dùng lại.
//   3. Quá hạn: buộc dừng QUA HANDLE đã kiểm danh tính (no1td-job.exe --giet) — chỉ đúng tiến trình chính; tiến trình con của
//      Chromium tự thoát theo tiến trình chính.
//   -> { daThoat: boolean, cach: 'lich-su' | 'buoc' | 'da-thoat-truoc' | 'khong-dong-duoc' | 'khong-kiem-duoc' }
//   daThoat CHỈ true khi có bằng chứng: trạng thái 'chet' (đã thoát) hoặc 'khac' (PID giờ là tiến trình khác => tiến trình cũ đã thoát).
//   'khong-biet' (không mở/không kiểm được) KHÔNG BAO GIỜ được coi là đã thoát.
async function dongTheoDanhTinh(danhTinh, hanMs = 10000, ops = require('./khoa-ho-so').opsWindows()) {
  if (!danhTinh || !Number.isInteger(danhTinh.pid) || danhTinh.pid <= 0 || !/^[1-9][0-9]{0,18}$/.test(String(danhTinh.taoUs))) throw new Error('doi-chung: danh tính không hợp lệ');
  const tt = () => ops.trangThai(danhTinh); // song | chet | khac | khong-biet
  const daThoatChac = (x) => x === 'chet' || x === 'khac';
  let x = tt();
  if (daThoatChac(x)) return { daThoat: true, cach: 'da-thoat-truoc' };
  if (x !== 'song') return { daThoat: false, cach: 'khong-kiem-duoc' };
  // Lịch sự QUA HANDLE đã kiểm danh tính (no1td-job.exe --dong: giữ handle rồi gửi WM_CLOSE tới cửa sổ của đúng tiến trình) —
  // không có khoảng hở PID bị dùng lại giữa kiểm và gửi.
  ops.dongLichSu(danhTinh);
  const han = Date.now() + hanMs;
  while ((x = tt()) === 'song' && Date.now() < han) await new Promise((r) => setTimeout(r, 250));
  if (daThoatChac(x)) return { daThoat: true, cach: 'lich-su' };
  if (x !== 'song') return { daThoat: false, cach: 'khong-kiem-duoc' };
  const g = ops.giet(danhTinh);
  x = tt();
  if (daThoatChac(x)) return { daThoat: true, cach: g === 'da-giet' ? 'buoc' : 'lich-su' };
  return { daThoat: false, cach: x === 'song' ? 'khong-dong-duoc' : 'khong-kiem-duoc' };
}

// ---------------------------------------------------------------- PAC qua HTTP (loopback)
async function taoMayChuPac(o) {
  kiemXacNhan(o);
  const dong = `PROXY ${o.proxy}; DIRECT`;
  if (!/^127\.0\.0\.1:\d+$/.test(String(o.proxy))) throw new Error('doi-chung: proxy của PAC phải là 127.0.0.1:<cổng>');
  const noiDung = `function FindProxyForURL(url, host) { return "${dong}"; }\n`;
  const m = http.createServer((req, res) => {
    if (req.url !== '/doi-chung.pac') { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'application/x-ns-proxy-autoconfig', 'Cache-Control': 'no-store' });
    res.end(noiDung);
  });
  await new Promise((r) => m.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${m.address().port}/doi-chung.pac`, dongPac: dong, dung: () => new Promise((r) => { m.closeAllConnections(); m.close(() => r()); }) };
}

// ---------------------------------------------------------------- cầu "hỏng mở"
// upstream: { host: IP, cong, ten, matKhau } (HTTP CONNECT). nhatKy (tùy chọn): { ghi(loai, chiTiet) }.
// Sự kiện: 'qua-upstream' (đi đúng đường), 'mo-thang' (upstream lỗi ⇒ đi thẳng — RÒ CỐ Ý).
async function taoCauHoMo(o) {
  kiemXacNhan(o);
  const up = o.upstream;
  const ghi = (suKien, ct = {}) => { if (o.nhatKy) o.nhatKy.ghi('cau-ho-mo', { suKien, ...ct }); };
  const socket = new Set();
  const theoDoi = (s) => { socket.add(s); s.on('close', () => socket.delete(s)); s.on('error', () => {}); };
  const quaUpstream = (host, cong, cb) => {
    const s = net.connect({ host: up.host, port: up.cong });
    theoDoi(s);
    let dem = Buffer.alloc(0);
    let xong = false;
    const ket = (loi) => { if (xong) return; xong = true; s.removeAllListeners('data'); cb(loi, s); };
    s.once('error', () => ket(new Error('upstream-loi')));
    s.once('close', () => ket(new Error('upstream-dong')));
    s.setTimeout(5000, () => { s.destroy(); ket(new Error('upstream-het-gio')); });
    s.once('connect', () => {
      const auth = Buffer.from(`${up.ten}:${up.matKhau}`).toString('base64');
      s.write(`CONNECT ${host}:${cong} HTTP/1.1\r\nHost: ${host}:${cong}\r\nProxy-Authorization: Basic ${auth}\r\n\r\n`);
    });
    s.on('data', (d) => {
      dem = Buffer.concat([dem, d]);
      const k = dem.indexOf('\r\n\r\n');
      if (k < 0) return;
      if (!/^HTTP\/1\.[01] 200/.test(dem.toString('latin1'))) { s.destroy(); ket(new Error('upstream-tu-choi')); return; }
      s.setTimeout(0);
      ket(null);
    });
  };
  // Mở đường tới host:cong — qua upstream, LỖI THÌ ĐI THẲNG (cố ý).
  const moDuong = (host, cong, cb) => quaUpstream(host, cong, (loi, s) => {
    if (!loi) { ghi('qua-upstream', { dich: `${host}:${cong}` }); cb(s); return; }
    const t = net.connect({ host, port: cong });
    theoDoi(t);
    t.once('connect', () => { ghi('mo-thang', { dich: `${host}:${cong}`, ly: loi.message, congCucBo: t.localPort }); cb(t); }); // cổng cục bộ: ghép với cổng nguồn máy đích thấy
    t.once('error', () => cb(null));
  });
  const m = http.createServer((req, res) => {
    let u; try { u = new URL(req.url); } catch { res.writeHead(400); res.end(); return; }
    moDuong(u.hostname, Number(u.port || 80), (s) => {
      if (!s) { res.writeHead(502); res.end(); return; }
      const dong = [`${req.method} ${u.pathname}${u.search} HTTP/1.1`, `Host: ${u.host}`, 'Connection: close'];
      for (let i = 0; i < req.rawHeaders.length; i += 2) if (!/^(host|connection|proxy-.*|keep-alive)$/i.test(req.rawHeaders[i])) dong.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      s.write(`${dong.join('\r\n')}\r\n\r\n`);
      req.pipe(s); s.pipe(req.socket);
      s.on('close', () => req.socket.destroy());
    });
  });
  m.on('connection', theoDoi);
  m.on('connect', (req, c, dau) => {
    theoDoi(c);
    const [host, cong] = String(req.url).split(':');
    moDuong(host, Number(cong || 443), (s) => {
      if (!s) { c.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); return; }
      c.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (dau && dau.length) s.write(dau);
      s.pipe(c); c.pipe(s);
      s.on('close', () => c.destroy()); c.on('close', () => s.destroy());
    });
  });
  await new Promise((r) => m.listen(0, '127.0.0.1', r));
  return {
    cong: m.address().port,
    async dung() { for (const s of socket) s.destroy(); await new Promise((r) => m.close(() => r())); },
  };
}

module.exports = { khoiChayDoiChung, dongTheoDanhTinh, taoMayChuPac, taoCauHoMo, XAC_NHAN };
