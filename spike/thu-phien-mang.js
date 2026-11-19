#!/usr/bin/env node
'use strict';

// M2 B4b — thử PHIÊN CÓ CẦU với Chrome for Testing THẬT trên loopback (kế hoạch con mục 2.2). Mỗi loại upstream (http, https,
// socks5): proxy thử thật (tools/test-net/proxy-thu.js) đưa tên vùng thử "thu.test" về máy đích giả trên 127.0.0.1.
// Ca:
//   A. trang đầu qua cầu → proxy → đích (đúng nội dung, proxy nhận TÊN); xác thực proxy qua CDP; Fetch sẵn sàng trước khi trả
//      phiên; yêu cầu nền của trình duyệt đi qua cầu VÀ được phục vụ (đường hầm có byte cả hai chiều).
//   B. website đòi Basic: không nhận cặp của cầu (không header nào chứa tên/mật khẩu cầu, thô hoặc Base64; sự kiện source=Server).
//   C. đích nội bộ (127.0.0.1, localhost, [::1] tới cổng bẫy) ⇒ bẫy không nhận, cầu từ chối.
//   F. cặp vào cầu SAI: của phiên cũ (đã đóng) và của hồ sơ khác (đang chạy) ⇒ trang không tải, cầu từ chối, proxy/đích không
//      nhận gì.
//   D. MẤT CDP (app đóng pipe) khi có kết nối đang mở qua cầu: cầu khóa ≤ 1 s TÍNH TỪ LÚC ĐÓNG PIPE, kết nối đang mở bị cắt ở
//      phía đích, kết nối mới vào cầu bị từ chối, Job rỗng (trợ giúp xác nhận) ≤ 5 s; rồi khóa hồ sơ gỡ qua đường chuẩn.
//   G. CDP TREO (tạm dừng tiến trình Chromium chính): bộ canh phát hiện, cầu khóa, Job rỗng được xác nhận ≤ 5 s từ lúc phát hiện.
//   E. mở lại, đóng lịch sự: Job rỗng xác nhận, khóa gỡ, cầu tắt, không bị ghi nhận là mất CDP.
// Mã thoát 0 chỉ khi mọi ca của cả ba loại upstream đạt.
//
//   node spike/thu-phien-mang.js

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { moPhienMang, HAN_JOB_RONG_MAT_CDP_MS, HAN_CAT_CAU_MS } = require('./phien-mang');
const { danhTinhToi } = require('./cay-tien-trinh');
const { bienDich } = require('./job/bien-dich');
const { cftDaKiem } = require('./tai-cft');
const { taoProxy } = require('../tools/test-net/proxy-thu');
const { taoNhatKy } = require('../tools/test-net/lib/nhat-ky');
const { taoChungThu } = require('../tools/test-net/lib/chung-thu');

const GOC = path.resolve(__dirname, '..');
const ngu = (ms) => new Promise((r) => setTimeout(r, ms));
const DANG_NHAP = { ten: 'thu-up', matKhau: crypto.randomBytes(12).toString('hex') }; // giả, chỉ trong bộ nhớ

function tamDung(pid) {
  const ps = '$ProgressPreference = "SilentlyContinue"; Add-Type -Name N -Namespace W -MemberDefinition \'[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h); '
    + '[DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(int a, bool b, int p);\'; '
    + `$h = [W.N]::OpenProcess(0x800, $false, ${Number(pid)}); if ($h -eq [IntPtr]::Zero) { 'loi' } else { [W.N]::NtSuspendProcess($h) }`;
  return execFileSync('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

async function dungMoiTruong() {
  const nhan = [];
  const cham = []; // các phản hồi /cham đang mở: { url, dong: Promise<ms đóng> }
  const web = http.createServer((req, res) => {
    nhan.push({ url: req.url, headers: req.headers, t: Date.now() });
    if (req.url.startsWith('/can-xac-thuc')) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="web-thu"', 'Content-Type': 'text/plain' }); res.end('can xac thuc'); return; }
    if (req.url.startsWith('/cham')) { // giữ kết nối mở: gửi đủ byte để trình duyệt hiển thị, rồi không kết thúc
      const k = { url: req.url };
      k.dong = new Promise((r) => req.socket.once('close', () => r(Date.now())));
      cham.push(k);
      res.writeHead(200, { 'Content-Type': 'text/html', 'X-Content-Type-Options': 'nosniff' });
      res.write(`<title>cham</title><p>bat-dau</p>${' '.repeat(8192)}`);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<title>thu</title><p id="n">noi-dung-${req.url}</p>`);
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const bay = [];
  const bayV4 = net.createServer((s) => { bay.push('v4'); s.destroy(); });
  await new Promise((r) => bayV4.listen(0, '127.0.0.1', r));
  const bayV6 = net.createServer((s) => { bay.push('v6'); s.destroy(); });
  let coBayV6 = true;
  await new Promise((r, tc) => { bayV6.once('error', tc); bayV6.listen(bayV4.address().port, '::1', r); }).catch(() => { coBayV6 = false; });
  return { web, nhan, cham, congWeb: web.address().port, bay, coBayV6, congBay: bayV4.address().port,
    dong: () => { web.closeAllConnections(); web.close(); bayV4.close(); if (coBayV6) bayV6.close(); } };
}

const coChuaCap = (headers, cap) => {
  const s = JSON.stringify(headers);
  const b64 = Buffer.from(`${cap.ten}:${cap.matKhau}`).toString('base64');
  return s.includes(cap.ten) || s.includes(cap.matKhau) || s.includes(b64);
};

async function thuMotLoai(loai, mt, ctx) {
  const kq = { loai, ca: [] };
  const ca = (ten, dat, chiTiet) => { kq.ca.push({ ten, dat, chiTiet }); console.log(`  ${dat ? 'ĐẠT ' : 'TRƯỢT'}  [${loai}] ${ten}${chiTiet !== undefined ? `  -> ${typeof chiTiet === 'string' ? chiTiet : JSON.stringify(chiTiet)}` : ''}`); };
  const ct = loai === 'https' ? taoChungThu({ cn: 'proxy-thu', tenMien: ['localhost'], ip: ['127.0.0.1'] }) : null;
  const nkProxy = taoNhatKy({ nguon: `proxy-${loai}` });
  const p = taoProxy({ loai, host: '127.0.0.1', dangNhap: DANG_NHAP, nhatKy: nkProxy, chungThu: ct, anhXaTen: { 'thu.test': '127.0.0.1' } });
  const congProxy = await p.batDau();
  const upstream = { loai, host: '127.0.0.1', cong: congProxy, ...DANG_NHAP, ...(ct ? { spkiSha256: ct.spkiSha256 } : {}) };
  const moPhien = (them = {}) => {
    const hoSo = them.hoSo || fs.mkdtempSync(path.join(GOC, '.spike-data', `phien-mang-${loai}-`));
    const nkCau = taoNhatKy({ nguon: 'cau' });
    return moPhienMang({ exe: ctx.exe, userDataDir: hoSo, upstream, app: ctx.app, troGiup: ctx.troGiup, tenJob: `no1td-thu-${crypto.randomBytes(4).toString('hex')}`,
      coThem: ['--headless=new'], nhatKy: nkCau, ...them }).then((r) => Object.assign(r, { nkCau, hoSo }));
  };
  const docNoiDung = async (b, sessionId) => {
    for (let i = 0; i < 40; i += 1) {
      const r = await b.gui('Runtime.evaluate', { expression: 'document.body ? document.body.innerText : ""' }, sessionId).catch(() => null);
      const v = r && r.result && r.result.value;
      if (v) return v;
      await ngu(250);
    }
    return '';
  };
  const dangMo = [];
  try {
    // ---------------- A, B, C
    const r = await moPhien();
    if (!r.phien) { ca('mở phiên', false, r.tuChoi); return kq; }
    const phien = r.phien; dangMo.push(phien);
    const { b } = phien;
    ca('A. Fetch sẵn sàng (Chromium xác nhận) trước khi trả phiên', phien.thongKe.tFetchSanSang !== null && !phien.thongKe.loiFetch,
      { tFetchSanSang: phien.thongKe.tFetchSanSang, tCauNhanDau: phien.thongKe.tCauNhanDau });
    const truoc = mt.nhan.length;
    const a = await phien.mo(`http://web.thu.test:${mt.congWeb}/trang-a?ma=${loai}`);
    const nd = await docNoiDung(b, a.sessionId);
    ca('A. trang đầu qua cầu → proxy → đích', nd.includes(`noi-dung-/trang-a?ma=${loai}`) && mt.nhan.slice(truoc).some((x) => x.url === `/trang-a?ma=${loai}`), nd.slice(0, 60));
    ca('A. xác thực proxy qua CDP (source=Proxy, đúng cầu)', phien.thongKe.capXacThuc >= 1, { cap: phien.thongKe.capXacThuc });
    ca('A. proxy nhận đúng TÊN đích (phân giải phía proxy)', nkProxy.suKien.some((e) => (e.suKien === 'connect' || e.suKien === 'yeu-cau') && String(e.dich || '').startsWith('web.thu.test')));
    await ngu(4000);
    const nen = r.nkCau.suKien.filter((e) => e.suKien === 'dong-duong-ham' && !String(e.dich).includes('thu.test') && e.byteLen > 0 && e.byteXuong > 0);
    const nenMo = phien.cau.duongHamDangMo().filter((e) => !e.dich.includes('thu.test') && e.byteLen > 0 && e.byteXuong > 0);
    ca('A. yêu cầu nền đi qua cầu và được phục vụ (byte cả hai chiều)', nen.length >= 1 || nenMo.length >= 1,
      { daDong: nen.map((e) => `${e.dich} ↑${e.byteLen} ↓${e.byteXuong}`).slice(0, 3), dangMo: nenMo.map((e) => `${e.dich} ↑${e.byteLen} ↓${e.byteXuong}`).slice(0, 3) });
    // B
    const truocB = mt.nhan.length;
    const soTruoc = phien.thongKe.tuChoiXacThuc.length;
    await phien.mo(`http://web.thu.test:${mt.congWeb}/can-xac-thuc?ma=${loai}`);
    await ngu(2000);
    const yeuCauB = mt.nhan.slice(truocB).filter((x) => x.url.startsWith('/can-xac-thuc'));
    const lo = mt.nhan.some((x) => coChuaCap(x.headers, phien.capCau)) || mt.nhan.some((x) => JSON.stringify(x.headers).includes(DANG_NHAP.matKhau));
    const skB = phien.thongKe.tuChoiXacThuc.slice(soTruoc);
    ca('B. website đòi xác thực: không nhận cặp cầu/mật khẩu proxy (source=Server ⇒ Default)', yeuCauB.length >= 1 && !lo && yeuCauB.every((x) => !x.headers.authorization) && skB.some((x) => x.source === 'Server' && x.traLoi === 'Default'), { yeuCau: yeuCauB.length, suKien: skB });
    // C
    const bayTruoc = mt.bay.length;
    const tcTruoc = r.nkCau.suKien.filter((e) => e.suKien === 'tu-choi-dich').length;
    for (const u of [`http://127.0.0.1:${mt.congBay}/`, `http://localhost:${mt.congBay}/`, `http://[::1]:${mt.congBay}/`]) await phien.mo(u).catch(() => {});
    await ngu(2000);
    const tuChoiDich = r.nkCau.suKien.filter((e) => e.suKien === 'tu-choi-dich').length - tcTruoc;
    ca(`C. đích nội bộ: bẫy không nhận, cầu từ chối${mt.coBayV6 ? '' : ' (KHÔNG có bẫy ::1 — phần IPv6 chưa chứng minh)'}`, mt.bay.length === bayTruoc && tuChoiDich >= 3 && mt.coBayV6, { bay: mt.bay.length - bayTruoc, tuChoiDich, coBayV6: mt.coBayV6 });
    // F. cặp sai vào cầu: của hồ sơ khác (phien đang chạy) và của phiên cũ (phiên vừa đóng)
    const truocF = mt.nhan.length;
    const proxyTruoc = nkProxy.suKien.length;
    // proxy không được nhận yêu cầu nào tới đích thử trong ca F (lưu lượng nền tới tên khác không tính)
    const proxyThayF = () => nkProxy.suKien.slice(proxyTruoc).filter((e) => String(e.dich || '').startsWith('web.thu.test')).length;
    const rCu = await moPhien();
    const capCu = { ...rCu.phien.capCau };
    await rCu.phien.dong();
    for (const [ten, capSai] of [['hồ sơ khác (đang chạy)', { ...phien.capCau }], ['phiên cũ (đã đóng)', capCu]]) {
      const rf = await moPhien({ capXacThuc: capSai });
      if (!rf.phien) { ca(`F. cặp ${ten}`, false, rf.tuChoi); continue; }
      dangMo.push(rf.phien);
      await rf.phien.mo(`http://web.thu.test:${mt.congWeb}/trang-f?ma=${loai}`).catch(() => {});
      await ngu(2500);
      const tuChoi = rf.nkCau.suKien.filter((e) => e.suKien === 'tu-choi-xac-thuc').length;
      const qua = rf.nkCau.suKien.filter((e) => e.suKien === 'duong-ham' || e.suKien === 'http').length;
      ca(`F. cặp vào cầu của ${ten}: cầu từ chối, không gì qua cầu tới proxy/đích`, tuChoi >= 1 && qua === 0 && !mt.nhan.slice(truocF).some((x) => x.url.startsWith('/trang-f')) && proxyThayF() === 0, { tuChoi, qua, proxyThayF: proxyThayF() });
      await rf.phien.dong(); dangMo.pop();
    }
    // D. mất CDP khi có kết nối đang mở
    const soCham = mt.cham.length;
    await phien.mo(`http://web.thu.test:${mt.congWeb}/cham?ma=${loai}`, { choDieuHuong: false });
    for (let i = 0; i < 40 && mt.cham.length === soCham; i += 1) await ngu(100);
    const kCham = mt.cham[soCham];
    const tDong = Date.now();
    b.dongPipe(); // app mất kênh điều khiển
    const m = await phien.choMatCdp();
    const tXong = Date.now();
    const tChamDong = kCham ? await Promise.race([kCham.dong, ngu(3000).then(() => null)]) : null;
    const congCau = phien.congCau;
    // Kết nối mới vào cầu sau khi khóa, với CẶP ĐÚNG của phiên: không được nhận "200" (không mở đường hầm nào).
    const auth = Buffer.from(`${phien.capCau.ten}:${phien.capCau.matKhau}`).toString('base64');
    const moiBiTuChoi = await new Promise((res) => {
      let du = '';
      const s = net.connect(congCau, '127.0.0.1', () => s.write(`CONNECT web.thu.test:${mt.congWeb} HTTP/1.1\r\nProxy-Authorization: Basic ${auth}\r\n\r\n`));
      s.on('data', (d) => { du += d; });
      s.on('error', () => {});
      s.on('close', () => res(!/^HTTP\/1\.[01] 200/.test(du)));
      setTimeout(() => { s.destroy(); }, 2000);
    });
    const dat = Boolean(m && m.dat && tXong - tDong <= HAN_JOB_RONG_MAT_CDP_MS && kCham && tChamDong !== null && tChamDong - tDong <= HAN_CAT_CAU_MS && phien.cau.soKetNoi === 0 && moiBiTuChoi);
    ca(`D. mất CDP: cầu khóa, kết nối mở bị cắt ở đích ≤ ${HAN_CAT_CAU_MS} ms từ lúc đóng pipe, kết nối mới bị từ chối, Job rỗng ≤ ${HAN_JOB_RONG_MAT_CDP_MS} ms`, dat,
      { ...m, msCatDichTuLucDongPipe: tChamDong !== null ? tChamDong - tDong : null, msXongTuLucDongPipe: tXong - tDong, moiBiTuChoi });
    const don = await phien.donSauMatCdp();
    ca('D. sau mất CDP: khóa hồ sơ gỡ qua đường chuẩn', don.daDong === true && don.khoaDaGo === true && !fs.existsSync(phien.tep), don);
    dangMo.splice(dangMo.indexOf(phien), 1);
    // G. CDP treo (tạm dừng Chromium chính)
    const rg = await moPhien({ hoSo: r.hoSo });
    if (!rg.phien) { ca('G. mở lại', false, rg.tuChoi); return kq; }
    dangMo.push(rg.phien);
    await rg.phien.mo(`http://web.thu.test:${mt.congWeb}/trang-g?ma=${loai}`);
    const chromium = rg.phien.chromium;
    const tTreo = Date.now();
    const td = chromium ? tamDung(chromium.pid) : 'khong-co-danh-tinh';
    const mg = await rg.phien.choMatCdp(15000);
    const tXongG = Date.now();
    // Tổng từ lúc tạm dừng (gồm cả thời gian lệnh PowerShell tạm dừng chạy) tới Job rỗng — ghi để đối chiếu; ngưỡng NT6 tính từ dấu hiệu.
    ca(`G. CDP treo: bộ canh phát hiện, cầu khóa ≤ ${HAN_CAT_CAU_MS} ms từ lúc phát hiện, Job rỗng ≤ ${HAN_JOB_RONG_MAT_CDP_MS} ms từ dấu hiệu`, Boolean(td === '0' && mg && mg.dat && mg.lyDo === 'khong-tra-loi' && rg.phien.cau.daKhoa), { tamDung: td, ...mg, msTuLucTamDung: tXongG - tTreo });
    const dg = await rg.phien.dong();
    ca('G. sau CDP treo: khóa hồ sơ gỡ', dg.daDong === true && dg.khoaDaGo === true, dg);
    dangMo.pop();
    // E. mở lại, đóng lịch sự
    const r2 = await moPhien({ hoSo: r.hoSo });
    if (!r2.phien) { ca('E. mở lại', false, r2.tuChoi); return kq; }
    const p2 = r2.phien; dangMo.push(p2);
    const e = await p2.mo(`http://web.thu.test:${mt.congWeb}/trang-e?ma=${loai}`);
    const nd2 = await docNoiDung(p2.b, e.sessionId);
    const dongE = await p2.dong();
    dangMo.pop();
    await ngu(300);
    ca('E. mở lại được; đóng lịch sự: Job rỗng xác nhận, khóa gỡ, cầu tắt, không bị coi là mất CDP', nd2.includes('noi-dung-/trang-e') && dongE.daDong === true && dongE.khoaDaGo === true && p2.cau.daKhoa && p2.matCdp === null, { dongE, matCdp: p2.matCdp, trangThai: p2.trangThai });
    ca('E. hộp cát / dịch vụ mạng của Chromium chạy bình thường (không lỗi "Sandbox cannot access", không "Network service crashed")', p2.thongKe.loiHopCat === false && phien.thongKe.loiHopCat === false, { p2: p2.thongKe.loiHopCat, p1: phien.thongKe.loiHopCat });
  } catch (err) {
    ca('lỗi', false, err.stack);
  } finally {
    for (const x of dangMo) await x.dong().catch(() => {});
    await p.dung();
  }
  return kq;
}

(async () => {
  const exe = cftDaKiem();
  const troGiup = bienDich();
  const app = danhTinhToi();
  const mt = await dungMoiTruong();
  const tatCa = [];
  for (const loai of ['http', 'https', 'socks5']) {
    console.log(`\n== upstream ${loai} ==`);
    tatCa.push(await thuMotLoai(loai, mt, { exe, troGiup, app }));
  }
  mt.dong();
  fs.writeFileSync(path.join(GOC, '.spike-data', `thu-phien-mang-${Date.now()}.json`), JSON.stringify(tatCa, null, 2));
  const dat = tatCa.length === 3 && tatCa.every((k) => k.ca.length >= 15 && k.ca.every((x) => x.dat));
  console.log(`\nKết quả B4b: ${dat ? 'ĐẠT' : 'KHÔNG ĐẠT'}`);
  process.exit(dat ? 0 : 1);
})();
