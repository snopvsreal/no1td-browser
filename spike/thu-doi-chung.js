#!/usr/bin/env node
'use strict';

// M2 B4d — thử CẤU HÌNH ĐỐI CHỨNG với Chrome for Testing thật (kế hoạch con mục 2.5). Mỗi đối chứng PHẢI cho thấy rò THẲNG, CHỨNG
// MINH theo từng yêu cầu: máy đích ghi CỔNG NGUỒN của kết nối mang mã thử; cổng đó phải là
//   - cổng cục bộ của một kết nối TCP mà CHÍNH Chromium mở tới đích (net-log: TCP_CONNECT local → remote = đích)   [A, B, D]
//   - cổng cục bộ của kết nối "mở thẳng" của cầu hở (nhật ký cầu)                                                  [C]
// (đi qua proxy thì cổng nguồn đích thấy là của proxy — không khớp). Mỗi kết quả ghi CẤU HÌNH MẠNG THỰC TẾ đọc từ net-log.
// Chạy trên một máy: "máy đích" nghe trên IPv4 LAN của chính máy này; proxy thử thật trên loopback. Có CỬA SỔ (kích hoạt từ ngoài).
// Đây là kiểm CƠ CHẾ đối chứng; đối chứng đo thật cho từng ca S1–S14 (máy đích riêng, ba nguồn) thuộc B4e.
//   A. 'khong-proxy'                         B. 'pac-direct' + cầu chết (S6)
//   C. 'proxy' tới cầu hở + upstream chết (S5)  D. trình duyệt TÁCH khỏi app, app chết (S7/S8)
//
//   node spike/thu-doi-chung.js

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { khoiChayDoiChung, dongTheoDanhTinh, taoMayChuPac, taoCauHoMo } = require('./doi-chung-trinh-duyet');
const { kichHoatNgoai } = require('./kich-hoat-ngoai');
const { opsWindows } = require('./khoa-ho-so');
const { cftDaKiem } = require('./tai-cft');
const { taoProxy } = require('../tools/test-net/proxy-thu');
const { taoNhatKy } = require('../tools/test-net/lib/nhat-ky');
const { docNetLog, tomTat } = require('../tools/test-net/lib/net-log');

const GOC = path.resolve(__dirname, '..');
const ngu = (ms) => new Promise((r) => setTimeout(r, ms));
const XN = { khongAnToan: 'DOI-CHUNG' };
const ipLan = () => Object.values(os.networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254')).address;
const choToi = async (dk, ms = 15000) => { const han = Date.now() + ms; while (Date.now() < han) { if (dk()) return true; await ngu(200); } return false; };
const ma = (t) => `${t}-${crypto.randomBytes(3).toString('hex')}`;

(async () => {
  const exe = cftDaKiem();
  const ops = opsWindows();
  const IP = ipLan();
  const nhan = []; // { url, cong (cổng nguồn đích thấy) }
  const web = http.createServer((req, res) => { nhan.push({ url: req.url, cong: req.socket.remotePort }); res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(`<title>dc</title>${req.url}`); });
  await new Promise((r) => web.listen(0, IP, r));
  const DICH = `${IP}:${web.address().port}`;
  const URLG = `http://${DICH}`;
  const dn = { ten: 'u', matKhau: crypto.randomBytes(8).toString('hex') };
  const ketQua = [];
  const ca = (ten, dat, chiTiet) => { ketQua.push({ ten, dat, chiTiet }); console.log(`  ${dat ? 'ĐẠT ' : 'TRƯỢT'}  ${ten}${chiTiet !== undefined ? `  -> ${JSON.stringify(chiTiet)}` : ''}`); };
  const thuMuc = (t) => fs.mkdtempSync(path.join(GOC, '.spike-data', `dc-${t}-`));
  const congDichThay = (m) => nhan.filter((x) => x.url.includes(m)).map((x) => x.cong);
  // Chromium tự nối thẳng: có TCP_CONNECT tới đích với cổng cục bộ = cổng nguồn đích thấy cho mã m.
  const thangTuTrinhDuyet = (t, m) => congDichThay(m).some((c) => t.tcpKetNoi.some((k) => k.remote === DICH && k.local.endsWith(`:${c}`)));
  // Nhật ký phải ĐỌC ĐƯỢC TRỌN: hợp lệ, không cụt, không hỏng, không dòng hỏng — gộp vào cờ catCut (= "không dùng được trọn vẹn").
  const docNl = (tep, congCau = 1) => {
    const t = tomTat(docNetLog(fs.readFileSync(tep)), { congCau });
    return { t, cauHinh: t.cauHinh.map((x) => x.cauHinh), catCut: !t.hopLe || t.catCut || t.jsonHong || t.dongHong > 0 };
  };
  // Mọi trình duyệt đối chứng (cố ý có đường đi thẳng) được theo dõi theo DANH TÍNH tới khi XÁC NHẬN đã thoát; cuối kịch bản dọn lại.
  const conLai = new Map(); // "pid-taoUs" -> danhTinh
  const theoDoi = (dt) => { if (dt) conLai.set(`${dt.pid}-${dt.taoUs}`, dt); };
  const dong = async (dt) => { const d = await dongTheoDanhTinh(dt); if (d.daThoat) conLai.delete(`${dt.pid}-${dt.taoUs}`); return d; };
  let appD = null; // app giả của ca D (để dọn nếu lỗi giữa chừng)
  try {
    // ---------------- A. không proxy
    {
      const hs = thuMuc('a'); const nl = path.join(hs, 'netlog.json'); const m = ma('a');
      const b = khoiChayDoiChung({ ...XN, exe, userDataDir: path.join(hs, 'ho-so'), kieu: 'khong-proxy', url: `${URLG}/${m}`, netLog: nl }); theoDoi(b.danhTinh);
      const thay = await choToi(() => congDichThay(m).length > 0);
      const d = await dong(b.danhTinh);
      const { t, cauHinh, catCut } = docNl(nl);
      ca('A. không proxy: Chromium TỰ nối thẳng tới đích (cổng nguồn khớp net-log); đóng lịch sự, net-log trọn', thay && d.cach === 'lich-su' && !catCut && thangTuTrinhDuyet(t, m),
        { cauHinhThucTe: cauHinh, dong: d, catCut, khopCong: thangTuTrinhDuyet(t, m) });
    }
    // ---------------- B. PAC "PROXY cầu-hở; DIRECT", cầu chết ⇒ DIRECT
    {
      const up = taoProxy({ loai: 'http', dangNhap: dn, nhatKy: taoNhatKy({ nguon: 'p' }) }); const cup = await up.batDau();
      const nkCau = taoNhatKy({ nguon: 'cau' });
      const cau = await taoCauHoMo({ ...XN, upstream: { host: '127.0.0.1', cong: cup, ...dn }, nhatKy: nkCau });
      const pac = await taoMayChuPac({ ...XN, proxy: `127.0.0.1:${cau.cong}` });
      const hs = thuMuc('b'); const hoSo = path.join(hs, 'ho-so'); const nl = path.join(hs, 'netlog.json');
      const m1 = ma('b1'); const m2 = ma('b2');
      const b = khoiChayDoiChung({ ...XN, exe, userDataDir: hoSo, kieu: 'pac-direct', pacUrl: pac.url, url: `${URLG}/${m1}`, netLog: nl }); theoDoi(b.danhTinh);
      const quaCau = await choToi(() => congDichThay(m1).length > 0 && nkCau.suKien.some((e) => e.suKien === 'qua-upstream'));
      await cau.dung(); // cầu chết
      const k = await kichHoatNgoai({ exe, userDataDir: hoSo, url: `${URLG}/${m2}`, goc: b.danhTinh, ops, cauHinhMang: 'doi-chung', coThem: [`--proxy-pac-url=${pac.url}`] });
      const thay = await choToi(() => congDichThay(m2).length > 0);
      const d = await dong(b.danhTinh);
      const { t, cauHinh, catCut } = docNl(nl, cau.cong);
      const yc1KhongThang = !thangTuTrinhDuyet(t, m1); // yêu cầu TRƯỚC sự cố KHÔNG đi thẳng
      ca('B. PAC có DIRECT, cầu chết: yêu cầu trước sự cố qua cầu, yêu cầu SAU sự cố Chromium tự nối thẳng (cổng khớp); đóng lịch sự',
        quaCau && yc1KhongThang && k.ketQua === 'da-gui' && thay && thangTuTrinhDuyet(t, m2) && d.cach === 'lich-su' && !catCut,
        { cauHinhThucTe: cauHinh, chuoiB2: t.yeuCau.filter((y) => y.url.includes(m2)).map((y) => y.chuoi), kichHoat: k.ketQua, dong: d, khopCong: thangTuTrinhDuyet(t, m2), yc1KhongThang });
      await pac.dung(); await up.dung();
    }
    // ---------------- C. --proxy-server = cầu hở, upstream chết ⇒ cầu đi thẳng
    {
      const nk = taoNhatKy({ nguon: 'p' });
      const up = taoProxy({ loai: 'http', dangNhap: dn, nhatKy: nk }); const cup = await up.batDau();
      const nkCau = taoNhatKy({ nguon: 'cau' });
      const cau = await taoCauHoMo({ ...XN, upstream: { host: '127.0.0.1', cong: cup, ...dn }, nhatKy: nkCau });
      const hs = thuMuc('c'); const hoSo = path.join(hs, 'ho-so'); const nl = path.join(hs, 'netlog.json');
      const m1 = ma('c1'); const m2 = ma('c2');
      const b = khoiChayDoiChung({ ...XN, exe, userDataDir: hoSo, kieu: 'proxy', congProxy: cau.cong, url: `${URLG}/${m1}`, netLog: nl }); theoDoi(b.danhTinh);
      const quaUp = await choToi(() => congDichThay(m1).length > 0 && nk.suKien.some((e) => e.suKien === 'connect'));
      await up.dung(); // upstream chết
      const k = await kichHoatNgoai({ exe, userDataDir: hoSo, url: `${URLG}/${m2}`, goc: b.danhTinh, ops, cauHinhMang: 'doi-chung' });
      const thay = await choToi(() => congDichThay(m2).length > 0);
      const d = await dong(b.danhTinh);
      const congMoThang = nkCau.suKien.filter((e) => e.suKien === 'mo-thang' && e.dich === DICH).map((e) => e.congCucBo);
      const khop = congDichThay(m2).some((c) => congMoThang.includes(c));
      const { t, cauHinh, catCut } = docNl(nl, cau.cong);
      ca('C. cầu hở, upstream chết: yêu cầu SAU sự cố tới đích qua kết nối "mở thẳng" của cầu (cổng khớp); trình duyệt chỉ nối cầu; đóng lịch sự',
        quaUp && k.ketQua === 'da-gui' && thay && khop && !t.tcpKetNoi.some((x) => x.remote === DICH) && d.cach === 'lich-su' && !catCut,
        { cauHinhThucTe: cauHinh, kichHoat: k.ketQua, khopCong: khop, dong: d });
      await cau.dung();
    }
    // ---------------- D. trình duyệt tách khỏi app
    {
      const hs = thuMuc('d'); const hoSo = path.join(hs, 'ho-so'); const nl = path.join(hs, 'netlog.json');
      const m1 = ma('d1'); const m2 = ma('d2');
      const app = spawn(process.execPath, [path.join(__dirname, 'app-doi-chung.js'), exe, hoSo, `${URLG}/${m1}`, nl], { stdio: ['ignore', 'pipe', 'inherit'] });
      appD = { app, hoSo };
      // Nghe "thoát" NGAY khi tạo (không bỏ lỡ sự kiện); danh tính được THEO DÕI NGAY khi app báo — kể cả báo muộn sau thời hạn.
      // 'close' (không phải 'exit'): chỉ phát khi app đã thoát VÀ stdout đã đóng — mọi dòng danh tính đã được xử lý trước đó.
      const appThoat = new Promise((r) => { app.once('close', (c) => r(c)); app.once('error', () => r(null)); });
      appD.dong = appThoat;
      let baoDanhTinh;
      const coDanhTinh = new Promise((r) => { baoDanhTinh = r; });
      let s = '';
      app.stdout.on('data', (x) => {
        s += x; const i = s.indexOf('\n');
        if (i >= 0) { const dt = JSON.parse(s.slice(0, i)).danhTinh; theoDoi(dt); baoDanhTinh(dt); s = ''; }
      });
      const danhTinh = await Promise.race([coDanhTinh, appThoat.then((c) => { throw new Error(`app đối chứng thoát (mã ${c}) trước khi báo danh tính`); }),
        ngu(20000).then(() => { throw new Error('app đối chứng không báo danh tính trong 20 s'); })]);
      const daTai = await choToi(() => congDichThay(m1).length > 0);
      app.kill(); await Promise.race([appThoat, ngu(10000)]);
      // App PHẢI đã chết thật (có mã thoát hoặc tín hiệu) — không coi lỗi của lệnh dừng là đã chết.
      const appDaChet = app.exitCode !== null || app.signalCode !== null;
      await ngu(2000);
      const conSong = Boolean(danhTinh) && ops.trangThai(danhTinh) === 'song';
      const k = conSong ? await kichHoatNgoai({ exe, userDataDir: hoSo, url: `${URLG}/${m2}`, goc: danhTinh, ops, cauHinhMang: 'doi-chung' }) : { ketQua: 'trinh-duyet-da-thoat' };
      const thay = await choToi(() => congDichThay(m2).length > 0);
      const d = danhTinh ? await dong(danhTinh) : { cach: "khong-co-danh-tinh" };
      const { t, cauHinh, catCut } = docNl(nl);
      ca('D. tách khỏi app: app chết, trình duyệt sống, yêu cầu sau sự cố Chromium tự nối thẳng (cổng khớp); đóng lịch sự',
        appDaChet && daTai && conSong && k.ketQua === 'da-gui' && thay && thangTuTrinhDuyet(t, m2) && d.cach === 'lich-su' && !catCut,
        { cauHinhThucTe: cauHinh, appDaChet, conSong, kichHoat: k.ketQua, khopCong: thangTuTrinhDuyet(t, m2), dong: d });
    }
  } catch (e) {
    ca('lỗi', false, e.stack);
  } finally {
    // App đối chứng ca D còn sống (VD lỗi giữa chừng): dừng nó, chờ ngắn để nhận danh tính báo muộn (đã theo dõi qua stdout).
    // Luôn chờ app D đóng HẲN (thoát + stdout đóng => danh tính báo muộn đã được theo dõi), có hạn — kể cả khi app đã tự thoát.
    if (appD) {
      if (appD.app.exitCode === null) { try { appD.app.kill(); } catch { /* đã thoát */ } }
      await Promise.race([appD.dong, ngu(5000)]);
    }
    for (const dt of [...conLai.values()]) await dong(dt).catch(() => {});
    if (appD && conLai.size === 0 && !ketQua.some((x) => x.ten.startsWith('D.'))) {
      console.error(`\n!!! Ca D dừng giữa chừng: nếu app đối chứng đã mở trình duyệt mà chưa báo danh tính, kiểm tay Chrome dùng hồ sơ ${appD.hoSo}.`);
    }
    if (conLai.size) {
      console.error(`\n!!! CÒN ${conLai.size} TRÌNH DUYỆT ĐỐI CHỨNG CHƯA XÁC NHẬN ĐÃ ĐÓNG (có thể đi thẳng ra mạng): PID ${[...conLai.values()].map((x) => x.pid).join(', ')} — đóng tay (Task Manager).`);
    }
    web.close();
  }
  fs.writeFileSync(path.join(GOC, '.spike-data', `thu-doi-chung-${Date.now()}.json`), JSON.stringify(ketQua, null, 2));
  const dat = ketQua.length === 4 && conLai.size === 0 && ketQua.every((x) => x.dat);
  console.log(`\nKết quả B4d (đối chứng thấy rò, chứng minh theo cổng nguồn): ${dat ? 'ĐẠT' : 'KHÔNG ĐẠT'}`);
  process.exit(dat ? 0 : 1);
})();
