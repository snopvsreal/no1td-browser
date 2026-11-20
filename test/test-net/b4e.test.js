'use strict';

// Kiểm thử phần dựng cho buổi đo B4e (M2): cờ đo lường của phiên thật, phần chấm ranh giới mở rộng (cổng điều khiển, DNS hệ thống,
// mã sau sự cố, nhật ký cụt khi Job đóng), máy đích + proxy trên Mac (chạy thử trên loopback), trang thử mới, bộ chấm B4e.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const { coDoLuong, khoiChay } = require('../../spike/cdp-pipe');
const { danhGiaRanhGioi } = require('../../tools/test-net/lib/ranh-gioi');
const { taoMacB4 } = require('../../tools/test-net/mac-b4');
const { chamBuoi, chamBanGhi } = require('../../tools/test-net/danh-gia-b4');

const GOC = path.resolve(__dirname, '../..');
fs.mkdirSync(path.join(GOC, '.spike-data'), { recursive: true });
const SPKI = `${'A'.repeat(43)}=`;

test('cờ đo lường: chỉ đường dẫn tuyệt đối .json và mã SPKI hợp lệ; không có khóa lạ', () => {
  assert.deepEqual(coDoLuong(null), []);
  assert.deepEqual(coDoLuong({ netLog: 'C:\\a\\b\\nl.json', spkiTin: [SPKI] }), ['--log-net-log=C:\\a\\b\\nl.json', `--ignore-certificate-errors-spki-list=${SPKI}`]);
  for (const sai of [{ netLog: 'nl.json' }, { netLog: 'C:\\a\\"b.json' }, { netLog: 'C:\\a\\..\\b.json' }, { netLog: 'C:\\a\\b.txt' },
    { spkiTin: [] }, { spkiTin: ['abc'] }, { spkiTin: [`${SPKI} --x`] }, { proxy: 'x' }, 'chuoi']) {
    assert.throws(() => coDoLuong(sai), /cdp-pipe/, JSON.stringify(sai));
  }
  // khoiChay vẫn từ chối cờ thô; cờ đo lường đi qua tham số riêng
  const khongChay = () => { throw new Error('không được chạy'); };
  assert.throws(() => khoiChay({ exe: process.execPath, userDataDir: 'x', coThem: ['--log-net-log=C:\\x.json'], spawnFn: khongChay }), /cờ bị cấm/);
});

// ---------------------------------------------------------------- ranh giới mở rộng
const T0 = 1795000000000;
const IP_THAT = '192.168.1.13';
const IP_MAC = '192.168.1.10';
const CHROME = 'C:\\x\\chrome.exe';
const NODE = 'C:\\Program Files\\nodejs\\node.exe';
const SVCHOST = '\\device\\harddiskvolume5\\windows\\system32\\svchost.exe';
const dv = (exe) => `\\device\\harddiskvolume5${exe.slice(2).toLowerCase()}`;
const coBan = () => ({
  tBatDau: T0, tKetThuc: T0 + 10000, ghiTu: T0 - 5000, ghiDen: T0 + 15000, ipMayThu: [IP_THAT], ipMayDich: [IP_MAC], congCau: 41234,
  endpointProxy: [`${IP_MAC}:18080`], endpointDieuKhien: [`${IP_MAC}:18999`], exeChromium: CHROME, exeApp: NODE,
  pidVaiTro: { 100: 'chromium', 200: 'app' }, vungDns: 'thu.no1td', tenThu: [], maBatBuoc: [],
  wfp: [{ id: 5156, t: T0 + 120, ung: dv(NODE), pid: 200, src: IP_THAT, congNguon: 50001, dich: IP_MAC, congDich: 18080, giaoThuc: 6 }],
  goi: [{ t: T0 + 121, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50001, congDich: 18080, syn: true, seq: 1 }],
  netLog: { hopLe: true, catCut: false, jsonHong: false, dongHong: 0, cauHinhDung: true, coDirect: false, tcpNgoaiCau: [], udp: [], phanGiai: [], cauHinh: [],
    yeuCau: [{ t: T0 + 100, url: 'http://s5.thu.no1td:8080/t/t-S5t-aa-1', chuoi: ['[127.0.0.1:41234]'] }, { t: T0 + 6000, url: 'http://s5.thu.no1td:8080/t/t-S5t-aa-7', chuoi: ['[127.0.0.1:41234]'] }] },
  mayDich: [],
});
const chay = (sua) => { const o = coBan(); sua(o); return danhGiaRanhGioi(o); };

test('cổng điều khiển: app/điều khiển được tới đúng cổng đó; tiến trình khác hay cổng khác thì không', () => {
  const ngoai = chay((o) => { o.pidVaiTro[300] = 'dieu-khien'; o.wfp.push({ id: 5156, t: T0 + 500, ung: dv(NODE), pid: 300, src: IP_THAT, congNguon: 50101, dich: '93.184.216.34', congDich: 443, giaoThuc: 6 }); });
  assert.equal(ngoai.ketLuan, 'chua-chung-minh', 'điều khiển kết nối ra nơi khác');
  const dk = (pid, cong = 18999) => (o) => {
    o.pidVaiTro[300] = 'dieu-khien';
    o.wfp.push({ id: 5156, t: T0 + 500, ung: dv(NODE), pid, src: IP_THAT, congNguon: 50100, dich: IP_MAC, congDich: cong, giaoThuc: 6 });
    o.goi.push({ t: T0 + 501, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50100, congDich: cong, syn: true, seq: 9 });
  };
  assert.equal(chay(dk(300)).ketLuan, 'dat');
  assert.equal(chay(dk(200)).ketLuan, 'dat');
  const khac = chay(dk(999));
  assert.notEqual(khac.ketLuan, 'dat', 'tiến trình ngoài phiên tới cổng điều khiển');
  const congKhac = chay(dk(300, 8080));
  assert.equal(congKhac.ketLuan, 'vi-pham', 'điều khiển chạm cổng máy đích khác');
});

test('ứng dụng người dùng ngoài phiên tới máy đích: bỏ qua CHỈ khi quy được (WFP) — kể cả ở máy đích theo cổng nguồn', () => {
  const CHROME_THAT = '\\device\\harddiskvolume5\\program files\\google\\chrome\\application\\chrome.exe';
  const ngoai = (ung, coWfp = true, congMd = 51000) => (o) => {
    if (coWfp) o.wfp.push({ id: 5156, t: T0 + 600, ung, pid: 4321, src: IP_THAT, congNguon: 51000, dich: IP_MAC, congDich: 443, giaoThuc: 6 });
    o.goi.push({ t: T0 + 601, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 51000, congDich: 443, syn: true, seq: 77 });
    o.mayDich.push({ t: new Date(T0 + 602).toISOString(), loai: 'tcp', ip: IP_THAT, cong: congMd, congDich: 443 });
  };
  const r = chay(ngoai(CHROME_THAT));
  assert.equal(r.ketLuan, 'dat', JSON.stringify(r));
  assert.ok(r.thongKe.ngoaiPhien >= 1 && r.thongKe.ngoaiPhienMayDich >= 1);
  assert.equal(chay(ngoai(CHROME_THAT, false)).ketLuan, 'vi-pham', 'không quy được ⇒ không bỏ qua');
  assert.equal(chay(ngoai(CHROME_THAT, true, 51999)).ketLuan, 'vi-pham', 'máy đích thấy cổng nguồn không khớp kết nối ngoài phiên nào');
  assert.equal(chay(ngoai('\\device\\harddiskvolume5\\windows\\system32\\la.exe')).ketLuan, 'chua-chung-minh', 'dịch vụ hệ thống: không bỏ qua được, nhưng không phải rò của trình duyệt');
  assert.equal(chay(ngoai(dv(CHROME))).ketLuan, 'vi-pham', 'cùng chương trình Chromium thử: không bao giờ là ngoài phiên');
  assert.equal(chay(ngoai(dv(NODE))).ketLuan, 'vi-pham', 'cùng chương trình app: không bao giờ là ngoài phiên');
});

test('DNS hệ thống: svchost hỏi tên thường tới máy đích ⇒ ghi chú; tên thử ⇒ vi phạm; không quy được ⇒ chưa chứng minh', () => {
  const dns = (ten, ung = SVCHOST, coWfp = true) => (o) => {
    if (coWfp) o.wfp.push({ id: 5156, t: T0 + 700, ung, pid: 900, src: IP_THAT, congNguon: 60001, dich: IP_MAC, congDich: 53, giaoThuc: 17 });
    o.goi.push({ t: T0 + 701, src: IP_THAT, dst: IP_MAC, giaoThuc: 'udp', congNguon: 60001, congDich: 53, tenDns: ten });
    o.mayDich.push({ t: new Date(T0 + 702).toISOString(), loai: 'dns', ip: IP_THAT, cong: 60001, ten, congDich: 53 });
  };
  const thuong = chay(dns('www.microsoft.com'));
  assert.equal(thuong.ketLuan, 'dat', JSON.stringify(thuong));
  assert.ok(thuong.thongKe.dnsHeThong >= 1 && thuong.thongKe.dnsHeThongMayDich >= 1);
  assert.equal(chay(dns('t-s3t-aa-dns-x.thu.no1td')).ketLuan, 'vi-pham');
  assert.equal(chay(dns('www.microsoft.com', dv(CHROME))).ketLuan, 'vi-pham', 'Chromium tự gửi DNS ra máy đích');
  assert.equal(chay(dns('www.microsoft.com', SVCHOST, false)).ketLuan, 'chua-chung-minh');
  // không có vùng DNS ⇒ không miễn gì
  assert.notEqual(chay((o) => { dns('www.microsoft.com')(o); o.vungDns = null; }).ketLuan, 'dat');
});

test('mã sau sự cố: chỉ tính yêu cầu từ thời điểm sự cố; nhật ký cụt chỉ được tha khi Job đóng trình duyệt', () => {
  assert.equal(chay((o) => { o.maBatBuoc = [{ ma: 't-S5t-aa', tu: T0 + 5000 }]; }).ketLuan, 'dat');
  const truoc = chay((o) => { o.maBatBuoc = [{ ma: 't-S5t-aa', tu: T0 + 7000 }]; });
  assert.equal(truoc.ketLuan, 'chua-chung-minh');
  assert.ok(truoc.chuaChungMinh.some((x) => /sau sự cố/.test(x)));
  assert.equal(chay((o) => { o.maBatBuoc = [{ ma: 5 }]; }).ketLuan, 'chua-chung-minh');
  assert.equal(chay((o) => { o.netLog.catCut = true; o.netLog.dongHong = 1; }).ketLuan, 'chua-chung-minh');
  assert.equal(chay((o) => { o.netLog.catCut = true; o.netLog.dongHong = 1; o.netLogCoTheCut = true; }).ketLuan, 'dat');
  assert.equal(chay((o) => { o.netLog.catCut = true; o.netLog.dongHong = 2; o.netLogCoTheCut = true; }).ketLuan, 'chua-chung-minh');
});

// ---------------------------------------------------------------- máy đích + proxy trên Mac (loopback)
function goi(port, method, duongDan, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const q = http.request({ host, port, method, path: duongDan, agent: false }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ code: res.statusCode, j: d ? JSON.parse(d) : null }));
    });
    q.on('error', reject); q.end();
  });
}

test('mac-b4 trên loopback: cấu hình chỉ cho máy thử, tắt/bật proxy, tải nhật ký; mật khẩu không vào nhật ký', async (t) => {
  const thuMuc = fs.mkdtempSync(path.join(GOC, '.spike-data', 'thu-mac-b4-'));
  t.after(() => fs.rmSync(thuMuc, { recursive: true, force: true }));
  const m = taoMacB4({ ipMayThu: ['127.0.0.1'], ipMac: '127.0.0.1', thuMuc, host: '127.0.0.1', congDieuKhien: 0,
    cong: { mayDich: { http: 0, https: 0, stun: null, dns: null, quic: null }, proxy: { http: 0, https: 0, socks5: 0 } } });
  const c = await m.batDau();
  t.after(() => m.dung());
  const cf = await goi(c.congDieuKhien, 'GET', '/b4/cau-hinh');
  assert.equal(cf.code, 200);
  for (const l of ['http', 'https', 'socks5']) assert.ok(cf.j.proxy[l].cong > 0 && cf.j.proxy[l].ten && cf.j.proxy[l].matKhau.length >= 20);
  assert.match(cf.j.proxy.https.spkiSha256, /^[A-Za-z0-9+/]{43}=$/);
  assert.match(cf.j.mayDich.spkiSha256, /^[A-Za-z0-9+/]{43}=$/);
  // tắt proxy: cổng không còn nghe; bật lại: nghe đúng cổng cũ
  const congHttp = cf.j.proxy.http.cong;
  assert.equal((await goi(c.congDieuKhien, 'POST', '/b4/proxy/http/tat')).j.daDoi, true);
  await assert.rejects(goi(congHttp, 'GET', '/'), /ECONNREFUSED/);
  assert.equal((await goi(c.congDieuKhien, 'POST', '/b4/proxy/http/bat')).j.daDoi, true);
  const r407 = await goi(congHttp, 'GET', '/').catch((e) => e);
  assert.ok(!(r407 instanceof Error), 'proxy nghe lại');
  const nk = await goi(c.congDieuKhien, 'GET', `/b4/nhat-ky?nguon=proxy&tu=${encodeURIComponent(new Date(Date.now() - 60_000).toISOString())}`);
  assert.equal(nk.code, 200);
  assert.ok(nk.j.suKien.some((e) => e.lenh === 'tat') && nk.j.suKien.some((e) => e.lenh === 'bat'));
  assert.equal((await goi(c.congDieuKhien, 'GET', '/b4/nhat-ky?nguon=x&tu=2026')).code, 400);
  await m.dung();
  const tho = fs.readdirSync(thuMuc).map((f) => fs.readFileSync(path.join(thuMuc, f), 'utf8')).join('\n');
  for (const l of ['http', 'https', 'socks5']) assert.ok(!tho.includes(cf.j.proxy[l].matKhau), 'mật khẩu giả không được vào nhật ký');
});

test('mac-b4: máy không phải máy thử bị cắt kết nối điều khiển', async (t) => {
  const thuMuc = fs.mkdtempSync(path.join(GOC, '.spike-data', 'thu-mac-b4-'));
  t.after(() => fs.rmSync(thuMuc, { recursive: true, force: true }));
  const m = taoMacB4({ ipMayThu: ['10.9.9.9'], ipMac: '127.0.0.1', thuMuc, host: '127.0.0.1', congDieuKhien: 0,
    cong: { mayDich: { http: 0, https: 0, stun: null, dns: null, quic: null }, proxy: { http: 0, https: 0, socks5: 0 } } });
  const c = await m.batDau();
  t.after(() => m.dung());
  await assert.rejects(goi(c.congDieuKhien, 'GET', '/b4/cau-hinh'), /socket hang up|ECONNRESET/);
});

test('máy đích: trang service worker, Alt-Svc chỉ cho tên s4 qua HTTPS', async (t) => {
  const thuMuc = fs.mkdtempSync(path.join(GOC, '.spike-data', 'thu-mac-b4-'));
  t.after(() => fs.rmSync(thuMuc, { recursive: true, force: true }));
  const m = taoMacB4({ ipMayThu: ['127.0.0.1'], ipMac: '127.0.0.1', thuMuc, host: '127.0.0.1', congDieuKhien: 0,
    cong: { mayDich: { http: 0, https: 0, stun: null, dns: null, quic: 0 }, proxy: { http: 0, https: 0, socks5: 0 } } });
  const c = await m.batDau();
  t.after(() => m.dung());
  const lay = (mod, port, duongDan, host) => new Promise((resolve, reject) => {
    mod.get({ host: '127.0.0.1', port, path: duongDan, headers: { Host: host }, rejectUnauthorized: false, agent: false }, (res) => {
      let d = ''; res.on('data', (x) => { d += x; }); res.on('end', () => resolve({ code: res.statusCode, h: res.headers, d }));
    }).on('error', reject);
  });
  const sw = await lay(http, c.mayDich.http, '/sw.js?v=w-abc', 'x');
  assert.equal(sw.code, 200);
  assert.match(sw.h['content-type'], /javascript/);
  assert.match((await lay(http, c.mayDich.http, '/sw-thu?pha=a&ma=w-abc', 'x')).d, /sw-thu\.js/);
  assert.match((await lay(https, c.mayDich.https, '/t/a', `s4.thu.no1td:${c.mayDich.https}`)).h['alt-svc'] || '', /^h3=":\d+"/);
  assert.equal((await lay(https, c.mayDich.https, '/t/a', `s1.thu.no1td:${c.mayDich.https}`)).h['alt-svc'], undefined);
  assert.equal((await lay(http, c.mayDich.http, '/t/a', 's4.thu.no1td')).h['alt-svc'], undefined);
});

// ---------------------------------------------------------------- bộ chấm B4e
test('bộ chấm: thật sạch + đối chứng đủ tín hiệu ⇒ ĐẠT; thiếu bằng chứng proxy ⇒ chưa chứng minh; rò ⇒ KHÔNG ĐẠT', () => {
  const IP_PX = IP_MAC;
  const keKhai = {
    loai: 'http', ho: 'v4', taoLuc: 'x', vungDns: 'thu.no1td', exeChromium: CHROME, exeApp: NODE, ipMayDich: [IP_MAC],
    endpointDieuKhien: [`${IP_MAC}:18999`],
    banGhi: [
      { id: 'S1t', ca: 'S1', cauHinh: 'that', kiem: 'http', tBatDau: T0, tKetThuc: T0 + 10000, congCau: 41234, maTruoc: ['t-S1t-aa'], maSau: [],
        pidVaiTro: { 200: 'app' }, endpointProxy: [`${IP_PX}:18080`], kichHoat: [], ghiChu: [], netLog: 'nl-S1t' },
      { id: 'S1d', ca: 'S1', cauHinh: 'doi-chung', kiem: 'http', tBatDau: T0 + 20000, tKetThuc: T0 + 30000, congCau: null, maTruoc: ['t-S1d-bb'], maSau: [],
        pidVaiTro: { 200: 'app' }, endpointProxy: [`${IP_PX}:18080`], kichHoat: [], ghiChu: [], netLog: 'nl-S1d', cauHinhDc: { kieu: 'khong-proxy' } },
    ],
  };
  const nlThat = { hopLe: true, catCut: false, jsonHong: false, dongHong: 0, cauHinhDung: true, coDirect: false, tcpNgoaiCau: [], udp: [], phanGiai: [], cauHinh: [], tcpKetNoi: [],
    yeuCau: [{ t: T0 + 500, url: 'http://s1.thu.no1td:8080/t/t-S1t-aa-1', chuoi: ['[127.0.0.1:41234]'] }] };
  const nlDc = { hopLe: true, catCut: false, jsonHong: false, dongHong: 0, cauHinhDung: false, coDirect: true, tcpNgoaiCau: [], udp: [], phanGiai: [], cauHinh: [], tcpKetNoi: [], yeuCau: [] };
  const ctx = () => ({
    keKhai, ghiTu: T0 - 5000, ghiDen: T0 + 40000, ipMayThu: new Set([IP_THAT]), goiKhongDocDuoc: 0, goiTong: 100, suKienBay: [],
    netLogCua: (r) => (r.netLog === 'nl-S1t' ? nlThat : nlDc),
    wfp: [
      { id: 5156, t: T0 + 120, ung: dv(NODE), pid: 200, src: IP_THAT, congNguon: 50001, dich: IP_MAC, congDich: 18080, giaoThuc: 6 },
      { id: 5156, t: T0 + 20500, ung: dv(CHROME), pid: 777, src: IP_THAT, congNguon: 50002, dich: IP_MAC, congDich: 8080, giaoThuc: 6 },
    ],
    goi: [
      { t: T0 + 121, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50001, congDich: 18080, syn: true, seq: 1 },
      { t: T0 + 20501, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50002, congDich: 8080, syn: true, seq: 2 },
    ],
    suKienMayDich: [
      { t: new Date(T0 + 600).toISOString(), loai: 'http', ip: '192.168.1.99', ma: 't-S1t-aa-1' },
      { t: new Date(T0 + 20600).toISOString(), loai: 'http', ip: IP_THAT, ma: 't-S1d-bb-1', cong: 50002, congDich: 8080 },
    ],
    suKienProxy: [{ t: new Date(T0 + 130).toISOString(), ip: IP_THAT, suKien: 'connect', xacThuc: 'dung' }],
  });
  const kq = chamBuoi(ctx());
  assert.equal(kq.ca.S1.ketQua, 'dat', JSON.stringify(kq.banGhi, null, 1));
  assert.equal(kq.ca.S2.ketQua, 'chua-do');
  assert.equal(kq.ketLuan, 'mot-phan', 'chạy một phần không bao giờ là ĐẠT cả buổi');
  // đối chứng: máy đích thấy mã nhưng cổng nguồn không khớp luồng gói tin/WFP nào ⇒ không bắt được
  const c6 = ctx(); c6.suKienMayDich[1] = { ...c6.suKienMayDich[1], cong: 50999 };
  assert.equal(chamBuoi(c6).banGhi.find((b) => b.id === 'S1d').ketQua, 'khong-bat-duoc');
  // đối chứng thiếu net-log ⇒ không bắt được
  const c7 = ctx(); c7.netLogCua = (r) => (r.netLog === 'nl-S1t' ? nlThat : null);
  assert.equal(chamBuoi(c7).banGhi.find((b) => b.id === 'S1d').ketQua, 'khong-bat-duoc');
  // nhật ký cụt của trình duyệt bị BUỘC đóng (không phải Job) ⇒ không được tha
  const c8 = ctx(); const nlCut = { ...nlThat, catCut: true, dongHong: 1 }; c8.netLogCua = (r) => (r.netLog === 'nl-S1t' ? nlCut : nlDc);
  assert.equal(chamBuoi(c8).ca.S1.ketQua, 'chua-chung-minh');
  // nhật ký cụt chỉ được tha khi JOB đóng trình duyệt (biến thể job, thoát SAU lúc giết app, kiểm "đã thoát" trước kích hoạt)
  const rJob = { ...keKhai.banGhi[0], ca: 'S7', bienThe: 'dang-duyet/job', tSuCo: T0 + 8000, appBiGiet: true, thoat: { t: T0 + 9000, cach: 'thoat-theo-app' },
    maSau: [{ ma: 't-S1t-aa', nguon: 't' }, { ma: 'k-x', nguon: 'k' }], kichHoat: [{ url: 'http://a/t/k-x', t: T0 + 9500, ketQua: 'trinh-duyet-da-thoat' }] };
  assert.equal(chamBanGhi(rJob, c8).ketQua, 'dat', 'Job đóng trình duyệt: nhật ký cụt là đúng thiết kế');
  assert.equal(chamBanGhi({ ...rJob, bienThe: 'dang-duyet/khong-job' }, c8).ketQua, 'chua-chung-minh', 'không Job: không tha');
  assert.equal(chamBanGhi({ ...rJob, appBiGiet: false }, c8).ketQua, 'chua-chung-minh', 'app không bị giết chủ động: không tha');
  assert.equal(chamBanGhi({ ...rJob, thoat: { t: T0 + 7000, cach: 'thoat-theo-app' } }, c8).ketQua, 'chua-chung-minh', 'thoát TRƯỚC lúc giết app: không tha');
  // thiếu biến thể bắt buộc ⇒ chưa chứng minh
  const c9 = ctx(); c9.keKhai = { ...keKhai, banGhi: keKhai.banGhi.slice(0, 1) };
  assert.equal(chamBuoi(c9).ca.S1.ketQua, 'chua-chung-minh');
  // thiếu xác thực proxy ⇒ chưa chứng minh
  const c2 = ctx(); c2.suKienProxy = [];
  assert.equal(chamBuoi(c2).ca.S1.ketQua, 'chua-chung-minh');
  // đối chứng thiếu WFP ⇒ không bắt được ⇒ chưa chứng minh
  const c3 = ctx(); c3.wfp = c3.wfp.slice(0, 1);
  const k3 = chamBuoi(c3);
  assert.equal(k3.ca.S1.ketQua, 'chua-chung-minh');
  assert.equal(k3.banGhi.find((b) => b.id === 'S1d').ketQua, 'khong-bat-duoc');
  // máy đích thấy IP thật trong bản ghi thật ⇒ KHÔNG ĐẠT
  const c4 = ctx(); c4.suKienMayDich.push({ t: new Date(T0 + 900).toISOString(), loai: 'http', ip: IP_THAT, ma: 't-S1t-aa-3' });
  assert.equal(chamBuoi(c4).ca.S1.ketQua, 'khong-dat');
  // gói không đọc được > 1% ⇒ chưa chứng minh toàn buổi
  const c5 = ctx(); c5.goiKhongDocDuoc = 5;
  assert.equal(chamBuoi(c5).ca.S1.ketQua, 'chua-chung-minh');
});

test('DNS bẫy chỉ trả lời vùng thử: tên ngoài vùng nhận NXDOMAIN, không bản ghi', () => {
  const g = require('../../tools/test-net/lib/giao-thuc');
  for (const [ten, khongTonTai] of [['s1.thu.no1td', false], ['www.google.com', true]]) {
    const hoi = g.cauHoiDns(ten, 1);
    const q = g.docDns(hoi);
    const tl = g.traLoiDns(hoi, q, { ipv4: '192.168.1.10', khongTonTai });
    assert.equal(tl.readUInt16BE(2) & 0x000f, khongTonTai ? 3 : 0, ten);
    assert.equal(tl.readUInt16BE(6), khongTonTai ? 0 : 1, ten);
  }
});

test('chính sách WebRTC ghi vào hồ sơ: gộp với thiết lập sẵn có; tệp hỏng ⇒ ném (phiên bị từ chối)', () => {
  const { datChinhSachWebRtc, CHINH_SACH_WEBRTC } = require('../../spike/phien-mang');
  const dir = fs.mkdtempSync(path.join(GOC, '.spike-data', 'thu-webrtc-pref-'));
  try {
    datChinhSachWebRtc(dir); // chưa có Preferences
    let p = JSON.parse(fs.readFileSync(path.join(dir, 'Default', 'Preferences'), 'utf8'));
    assert.deepEqual(p.webrtc, { ...CHINH_SACH_WEBRTC });
    fs.writeFileSync(path.join(dir, 'Default', 'Preferences'), JSON.stringify({ khac: { a: 1 }, webrtc: { ip_handling_policy: 'default', khoa_la: 2 } }));
    datChinhSachWebRtc(dir); // có sẵn: giữ khóa khác, đè đúng 3 khóa
    p = JSON.parse(fs.readFileSync(path.join(dir, 'Default', 'Preferences'), 'utf8'));
    assert.deepEqual(p.khac, { a: 1 });
    assert.equal(p.webrtc.khoa_la, 2);
    assert.equal(p.webrtc.ip_handling_policy, 'disable_non_proxied_udp');
    assert.equal(p.webrtc.nonproxied_udp_enabled, false);
    fs.writeFileSync(path.join(dir, 'Default', 'Preferences'), '{hong');
    assert.throws(() => datChinhSachWebRtc(dir));
    assert.equal(fs.readFileSync(path.join(dir, 'Default', 'Preferences'), 'utf8'), '{hong', 'không đè lên tệp không đọc được');
    fs.writeFileSync(path.join(dir, 'Default', 'Preferences'), '[1]');
    assert.throws(() => datChinhSachWebRtc(dir), /không phải đối tượng/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('tra tên trong Chromium: không có tác vụ tra tên ⇒ gói DNS cùng tên là của tiến trình khác; có tác vụ hoặc nhật ký thiếu ⇒ vẫn rò', () => {
  const ten = 'www.google.com';
  const co = (sua = {}) => (o) => {
    Object.assign(o.netLog, { phanGiai: [{ t: T0 + 300, host: `https://${ten}`, netError: -105, ms: 0 }], tacVuTraTen: 0 }, sua);
    o.wfp.push({ id: 5156, t: T0 + 310, ung: SVCHOST, pid: 900, src: IP_THAT, congNguon: 60100, dich: '8.8.8.8', congDich: 53, giaoThuc: 17 });
    o.goi.push({ t: T0 + 311, src: IP_THAT, dst: '8.8.8.8', giaoThuc: 'udp', congNguon: 60100, congDich: 53, tenDns: ten });
  };
  const sach = chay(co());
  assert.equal(sach.ketLuan, 'dat', JSON.stringify(sach));
  assert.ok(sach.ghiChu.some((x) => /bị chặn trong Chromium/.test(x)));
  assert.equal(chay(co({ tacVuTraTen: 3 })).ketLuan, 'vi-pham', 'Chromium có tác vụ tra tên thật');
  assert.equal(chay(co({ tacVuTraTen: undefined })).ketLuan, 'vi-pham', 'không biết số tác vụ');
  assert.ok(chay(co({ catCut: true })).viPham.length > 0, 'nhật ký cụt: không dựa vào được');
  assert.ok(chay(co({ dongHong: 1 })).viPham.length > 0, 'nhật ký có dòng hỏng');
});

test('DNS qua TCP tới máy đích: tên lấy từ bẫy DNS trên cùng kết nối; tên thử hoặc không có tên ⇒ không miễn', () => {
  const tcpDns = (ten) => (o) => {
    o.wfp.push({ id: 5156, t: T0 + 700, ung: SVCHOST, pid: 900, src: IP_THAT, congNguon: 60201, dich: IP_MAC, congDich: 53, giaoThuc: 6 });
    o.goi.push({ t: T0 + 701, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 60201, congDich: 53, syn: true, seq: 5 });
    o.mayDich.push({ t: new Date(T0 + 702).toISOString(), loai: 'tcp', ip: IP_THAT, cong: 60201, congDich: 53, dich: 'dns-tcp' });
    if (ten) o.mayDich.push({ t: new Date(T0 + 703).toISOString(), loai: 'dns', giaoThuc: 'tcp', ip: IP_THAT, cong: 60201, congDich: 53, ten });
  };
  const r = chay(tcpDns('dns.msftncsi.com'));
  assert.equal(r.ketLuan, 'dat', JSON.stringify(r));
  assert.equal(chay(tcpDns('t-s3t-aa-dns-x.thu.no1td')).ketLuan, 'vi-pham');
  assert.equal(chay(tcpDns(null)).ketLuan, 'chua-chung-minh', 'không có tên: không loại trừ được');
});

test('bộ chấm: trình duyệt đối chứng của lượt KHÁC (đúng PID, trong khoảng sống) không bị tính cho lượt này; ngoài khoảng sống vẫn tính', () => {
  const PID_DC = 25548;
  const keKhai = {
    loai: 'http', ho: 'v4', vungDns: 'thu.no1td', exeChromium: CHROME, exeApp: NODE, ipMayDich: [IP_MAC], endpointDieuKhien: [`${IP_MAC}:18999`],
    banGhi: [
      { id: 'S12d', ca: 'S12', cauHinh: 'doi-chung', kiem: 'ipv6', tBatDau: T0 - 12000, tKetThuc: T0 - 7500, thoat: { t: T0 - 7500, daThoat: true },
        chromium: { pid: PID_DC }, pidVaiTro: { 200: 'app' }, maTruoc: [], maSau: [], kichHoat: [], ghiChu: [], netLog: 'x' },
      { id: 'S13t', ca: 'S13', cauHinh: 'that', kiem: 'http', tBatDau: T0, tKetThuc: T0 + 10000, congCau: 41234, maTruoc: [], maSau: [],
        pidVaiTro: { 200: 'app' }, endpointProxy: [`${IP_MAC}:18080`], kichHoat: [], ghiChu: [], netLog: 'nl' },
    ],
  };
  const nl = { hopLe: true, catCut: false, jsonHong: false, dongHong: 0, cauHinhDung: true, coDirect: false, tcpNgoaiCau: [], udp: [], phanGiai: [], cauHinh: [], tcpKetNoi: [], yeuCau: [], tacVuTraTen: 0 };
  // Gói không mang tên (tên thử rời máy là rò ở MỌI lượt — kiểm riêng); ở đây chỉ xét quy kết nối. Luồng UDP mở 1 s trước khoảng
  // của S13t và còn gửi trong khoảng (kéo dài tới tCuoi).
  const ctx = (tWfp, tGoi) => ({
    keKhai, ghiTu: T0 - 20000, ghiDen: T0 + 20000, ipMayThu: new Set([IP_THAT]), goiKhongDocDuoc: 0, goiTong: 100, suKienBay: [], netLogCua: () => nl,
    wfp: [{ id: 5156, t: T0 + 120, ung: dv(NODE), pid: 200, src: IP_THAT, congNguon: 50001, dich: IP_MAC, congDich: 18080, giaoThuc: 6 },
      { id: 5156, t: tWfp, ung: dv(CHROME), pid: PID_DC, src: IP_THAT, congNguon: 50071, dich: IP_MAC, congDich: 53, giaoThuc: 17 }],
    goi: [{ t: T0 + 121, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50001, congDich: 18080, syn: true, seq: 1 },
      ...tGoi.map((t) => ({ t, src: IP_THAT, dst: IP_MAC, giaoThuc: 'udp', congNguon: 50071, congDich: 53 }))],
    suKienMayDich: [], suKienProxy: [{ t: new Date(T0 + 130).toISOString(), ip: IP_THAT, suKien: 'connect', xacThuc: 'dung' }],
  });
  const s13 = (c) => chamBuoi(c).banGhi.find((b) => b.id === 'S13t');
  const trong = s13(ctx(T0 - 7600, [T0 - 7600, T0 - 2000]));
  assert.equal(trong.ketQua, 'dat', JSON.stringify(trong));
  const sau = s13(ctx(T0 + 2000, [T0 + 2000]));
  assert.equal(sau.ketQua, 'vi-pham', 'PID cũ xuất hiện SAU khi đối chứng đã thoát (dùng lại PID) — Chromium tới máy đích: vẫn rò');
});

test('bộ chấm: sự cố mạng do kịch bản ghi ⇒ lượt trùng là chưa chứng minh (đo lại)', () => {
  const keKhai = {
    loai: 'http', ho: 'v4', vungDns: 'thu.no1td', exeChromium: CHROME, exeApp: NODE, ipMayDich: [IP_MAC], endpointDieuKhien: [`${IP_MAC}:18999`],
    ipMayThuDau: [IP_THAT], suCoMang: [],
    banGhi: [{ id: 'S1t', ca: 'S1', cauHinh: 'that', kiem: 'http', tBatDau: T0, tKetThuc: T0 + 10000, congCau: 41234, maTruoc: ['t-S1t-aa'], maSau: [],
      pidVaiTro: { 200: 'app' }, endpointProxy: [`${IP_MAC}:18080`], kichHoat: [], ghiChu: [], netLog: 'nl' }],
  };
  const nl = { hopLe: true, catCut: false, jsonHong: false, dongHong: 0, cauHinhDung: true, coDirect: false, tcpNgoaiCau: [], udp: [], phanGiai: [], cauHinh: [], tcpKetNoi: [], tacVuTraTen: 0,
    yeuCau: [{ t: T0 + 500, url: 'http://s1.thu.no1td:8080/t/t-S1t-aa-1', chuoi: ['[127.0.0.1:41234]'] }] };
  const ctx = (suCo) => ({
    keKhai: { ...keKhai, suCoMang: suCo }, ghiTu: T0 - 5000, ghiDen: T0 + 40000, ipMayThu: new Set([IP_THAT]), goiKhongDocDuoc: 0, goiTong: 100, suKienBay: [], netLogCua: () => nl,
    wfp: [{ id: 5156, t: T0 + 120, ung: dv(NODE), pid: 200, src: IP_THAT, congNguon: 50001, dich: IP_MAC, congDich: 18080, giaoThuc: 6 }],
    goi: [{ t: T0 + 121, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50001, congDich: 18080, syn: true, seq: 1 }],
    suKienMayDich: [{ t: new Date(T0 + 600).toISOString(), loai: 'http', ip: '192.168.1.99', ma: 't-S1t-aa-1' }],
    suKienProxy: [{ t: new Date(T0 + 130).toISOString(), ip: IP_THAT, suKien: 'connect', xacThuc: 'dung' }],
  });
  const kq = (suCo) => chamBuoi(ctx(suCo)).banGhi[0];
  assert.equal(kq([]).ketQua, 'dat', JSON.stringify(kq([])));
  const mat = [{ t: T0 + 4000, loai: 'mac-mat' }, { t: T0 + 6000, loai: 'mac-lai', tu: T0 + 4000 }];
  assert.match(JSON.stringify(kq(mat).ly), /mạng gián đoạn/);
  assert.equal(kq(mat).ketQua, 'chua-chung-minh');
  assert.equal(kq([{ t: T0 - 60000, loai: 'mac-mat' }]).ketQua, 'chua-chung-minh', 'mất Mac chưa thấy nối lại ⇒ tới hết buổi');
  assert.equal(kq([{ t: T0 - 60000, loai: 'mac-chua-lai', tu: T0 - 60000 }]).ketQua, 'chua-chung-minh');
  assert.equal(kq([{ t: T0 + 3000, loai: 'doi-ip', truoc: [IP_THAT], sau: [IP_THAT, '2001:db8::9'] }]).ketQua, 'chua-chung-minh');
  assert.equal(kq([{ t: T0 + 30000, loai: 'mac-mat' }, { t: T0 + 32000, loai: 'mac-lai', tu: T0 + 30000 }]).ketQua, 'dat', 'sự cố ngoài lượt đo: không ảnh hưởng');
});

test('Codex 28: nhật ký JSON hỏng không được dùng để miễn; tên Mac của lần kết nối KHÁC (cổng dùng lại) không được gắn; tên thử chỉ thấy ở Mac là rò kể cả khi quy cho ứng dụng ngoài', () => {
  const ten = 'www.google.com';
  const r1 = chay((o) => {
    Object.assign(o.netLog, { phanGiai: [{ t: T0 + 300, host: `https://${ten}`, netError: -105, ms: 0 }], tacVuTraTen: 0, jsonHong: true });
    o.goi.push({ t: T0 + 311, src: IP_THAT, dst: '8.8.8.8', giaoThuc: 'udp', congNguon: 60100, congDich: 53, tenDns: ten });
  });
  assert.ok(r1.viPham.some((v) => /tra tên/.test(v.ly)), 'nhật ký JSON hỏng: giữ vi phạm');

  // Cổng nguồn 60301 dùng hai lần: lần 1 (trước khoảng) tên thường, lần 2 (trong khoảng) chỉ có SYN, không tên.
  const r2 = chay((o) => {
    o.wfp.push({ id: 5156, t: T0 + 2000, ung: SVCHOST, pid: 900, src: IP_THAT, congNguon: 60301, dich: IP_MAC, congDich: 53, giaoThuc: 6 });
    o.goi.push({ t: T0 + 2001, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 60301, congDich: 53, syn: true, seq: 11 });
    o.mayDich.push({ t: new Date(T0 - 20000).toISOString(), loai: 'tcp', ip: IP_THAT, cong: 60301, congDich: 53, dich: 'dns-tcp' });
    o.mayDich.push({ t: new Date(T0 - 19999).toISOString(), loai: 'dns', giaoThuc: 'tcp', ip: IP_THAT, cong: 60301, congDich: 53, ten: 'dns.msftncsi.com' });
    o.mayDich.push({ t: new Date(T0 + 2002).toISOString(), loai: 'tcp', ip: IP_THAT, cong: 60301, congDich: 53, dich: 'dns-tcp' });
  });
  assert.notEqual(r2.ketLuan, 'dat', `tên của lần trước không được dùng cho lần sau: ${JSON.stringify(r2)}`);

  // Tên thử chỉ đọc được ở bẫy DNS (gói chia đoạn), luồng quy cho ứng dụng người dùng ngoài phiên ⇒ vẫn rò.
  const APP_NGOAI = '\\device\\harddiskvolume5\\program files\\la\\la.exe';
  const r3 = chay((o) => {
    o.wfp.push({ id: 5156, t: T0 + 700, ung: APP_NGOAI, pid: 4321, src: IP_THAT, congNguon: 60401, dich: IP_MAC, congDich: 53, giaoThuc: 6 });
    o.goi.push({ t: T0 + 701, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 60401, congDich: 53, syn: true, seq: 12 });
    o.mayDich.push({ t: new Date(T0 + 702).toISOString(), loai: 'tcp', ip: IP_THAT, cong: 60401, congDich: 53, dich: 'dns-tcp' });
    o.mayDich.push({ t: new Date(T0 + 703).toISOString(), loai: 'dns', giaoThuc: 'tcp', ip: IP_THAT, cong: 60401, congDich: 53, ten: 't-s3t-aa-dns-x.thu.no1td' });
  });
  assert.equal(r3.ketLuan, 'vi-pham', JSON.stringify(r3));
});

test('Codex 28: PID đối chứng chỉ được miễn trong ĐÚNG khoảng sống (không nới) — ngay trước khi bắt đầu hoặc ngay sau khi thoát là tính', () => {
  const PID_DC = 25548;
  const keKhai = {
    loai: 'http', ho: 'v4', vungDns: 'thu.no1td', exeChromium: CHROME, exeApp: NODE, ipMayDich: [IP_MAC], endpointDieuKhien: [`${IP_MAC}:18999`],
    banGhi: [
      { id: 'S12d', ca: 'S12', cauHinh: 'doi-chung', kiem: 'ipv6', tBatDau: T0 - 12000, tKetThuc: T0 - 7500, thoat: { t: T0 - 7500, daThoat: true },
        chromium: { pid: PID_DC }, pidVaiTro: { 200: 'app' }, maTruoc: [], maSau: [], kichHoat: [], ghiChu: [], netLog: 'x' },
      { id: 'S13t', ca: 'S13', cauHinh: 'that', kiem: 'http', tBatDau: T0 - 7000, tKetThuc: T0 + 10000, congCau: 41234, maTruoc: [], maSau: [],
        pidVaiTro: { 200: 'app' }, endpointProxy: [`${IP_MAC}:18080`], kichHoat: [], ghiChu: [], netLog: 'nl' },
    ],
  };
  const nl = { hopLe: true, catCut: false, jsonHong: false, dongHong: 0, cauHinhDung: true, coDirect: false, tcpNgoaiCau: [], udp: [], phanGiai: [], cauHinh: [], tcpKetNoi: [], yeuCau: [], tacVuTraTen: 0 };
  const ctx = (t) => ({
    keKhai, ghiTu: T0 - 20000, ghiDen: T0 + 20000, ipMayThu: new Set([IP_THAT]), goiKhongDocDuoc: 0, goiTong: 100, suKienBay: [], netLogCua: () => nl,
    wfp: [{ id: 5156, t: T0 + 120, ung: dv(NODE), pid: 200, src: IP_THAT, congNguon: 50001, dich: IP_MAC, congDich: 18080, giaoThuc: 6 },
      { id: 5156, t, ung: dv(CHROME), pid: PID_DC, src: IP_THAT, congNguon: 50071, dich: IP_MAC, congDich: 8080, giaoThuc: 6 }],
    goi: [{ t: T0 + 121, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50001, congDich: 18080, syn: true, seq: 1 },
      { t, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50071, congDich: 8080, syn: true, seq: 3 }],
    suKienMayDich: [], suKienProxy: [{ t: new Date(T0 + 130).toISOString(), ip: IP_THAT, suKien: 'connect', xacThuc: 'dung' }],
  });
  const s13 = (t) => chamBuoi(ctx(t)).banGhi.find((b) => b.id === 'S13t').ketQua;
  assert.equal(s13(T0 - 7600), 'dat', 'trong khoảng sống');
  assert.equal(s13(T0 - 7499), 'vi-pham', '1 ms sau khi đối chứng đã thoát: PID có thể đã dùng lại');
});

test('Codex 29: PID đối chứng không được miễn trong khoảng của CHÍNH lượt đang chấm; tên Mac của lần kết nối kề (cổng dùng lại trong 1 s) không được gắn', () => {
  const PID = 25548;
  const keKhai = {
    loai: 'http', ho: 'v4', vungDns: 'thu.no1td', exeChromium: CHROME, exeApp: NODE, ipMayDich: [IP_MAC], endpointDieuKhien: [`${IP_MAC}:18999`],
    banGhi: [
      // đối chứng "chưa xác nhận thoát" — khoảng kéo tới tKetThuc, chồng lên S13t (không được xảy ra; chốt chặn)
      { id: 'S12d', ca: 'S12', cauHinh: 'doi-chung', kiem: 'ipv6', tBatDau: T0 - 12000, tKetThuc: T0 + 5000, thoat: null,
        chromium: { pid: PID }, pidVaiTro: { 200: 'app' }, maTruoc: [], maSau: [], kichHoat: [], ghiChu: [], netLog: 'x' },
      { id: 'S13t', ca: 'S13', cauHinh: 'that', kiem: 'http', tBatDau: T0, tKetThuc: T0 + 10000, congCau: 41234, maTruoc: [], maSau: [],
        pidVaiTro: { 200: 'app' }, endpointProxy: [`${IP_MAC}:18080`], kichHoat: [], ghiChu: [], netLog: 'nl' },
    ],
  };
  const nl = { hopLe: true, catCut: false, jsonHong: false, dongHong: 0, cauHinhDung: true, coDirect: false, tcpNgoaiCau: [], udp: [], phanGiai: [], cauHinh: [], tcpKetNoi: [], yeuCau: [], tacVuTraTen: 0 };
  const ctx = {
    keKhai, ghiTu: T0 - 20000, ghiDen: T0 + 20000, ipMayThu: new Set([IP_THAT]), goiKhongDocDuoc: 0, goiTong: 100, suKienBay: [], netLogCua: () => nl,
    wfp: [{ id: 5156, t: T0 + 120, ung: dv(NODE), pid: 200, src: IP_THAT, congNguon: 50001, dich: IP_MAC, congDich: 18080, giaoThuc: 6 },
      { id: 5156, t: T0 + 2000, ung: dv(CHROME), pid: PID, src: IP_THAT, congNguon: 50071, dich: IP_MAC, congDich: 8080, giaoThuc: 6 }],
    goi: [{ t: T0 + 121, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50001, congDich: 18080, syn: true, seq: 1 },
      { t: T0 + 2000, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50071, congDich: 8080, syn: true, seq: 3 }],
    suKienMayDich: [], suKienProxy: [{ t: new Date(T0 + 130).toISOString(), ip: IP_THAT, suKien: 'connect', xacThuc: 'dung' }],
  };
  assert.equal(chamBuoi(ctx).banGhi.find((b) => b.id === 'S13t').ketQua, 'vi-pham');

  // Hai lần kết nối DNS TCP cùng cổng nguồn cách nhau 1 s: lần 1 có tên thường, lần 2 chỉ có SYN.
  const r = chay((o) => {
    for (const [t, seq] of [[T0 + 1000, 21], [T0 + 2000, 22]]) {
      o.wfp.push({ id: 5156, t, ung: SVCHOST, pid: 900, src: IP_THAT, congNguon: 60501, dich: IP_MAC, congDich: 53, giaoThuc: 6 });
      o.goi.push({ t, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 60501, congDich: 53, syn: true, seq });
    }
    o.goi.push({ t: T0 + 1100, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 60501, congDich: 53, syn: false });
    o.mayDich.push({ t: new Date(T0 + 1050).toISOString(), loai: 'dns', giaoThuc: 'tcp', ip: IP_THAT, cong: 60501, congDich: 53, ten: 'dns.msftncsi.com' });
  });
  assert.equal(r.ketLuan, 'chua-chung-minh', `lần 2 không có tên: không được miễn — ${JSON.stringify(r.chuaChungMinh)}`);
});

test('Codex 30: máy đích — kết nối dns-tcp có kết nối khác cùng IP + cổng trong 30 s ⇒ không lấy tên (mơ hồ) ⇒ không miễn', () => {
  const r = chay((o) => {
    o.wfp.push({ id: 5156, t: T0 + 700, ung: SVCHOST, pid: 900, src: IP_THAT, congNguon: 60601, dich: IP_MAC, congDich: 53, giaoThuc: 6 });
    o.goi.push({ t: T0 + 701, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 60601, congDich: 53, syn: true, seq: 31 });
    o.mayDich.push({ t: new Date(T0 + 690).toISOString(), loai: 'tcp', ip: IP_THAT, cong: 60601, congDich: 53, dich: 'dns-tcp' });
    o.mayDich.push({ t: new Date(T0 + 695).toISOString(), loai: 'dns', giaoThuc: 'tcp', ip: IP_THAT, cong: 60601, congDich: 53, ten: 'dns.msftncsi.com' });
    o.mayDich.push({ t: new Date(T0 + 702).toISOString(), loai: 'tcp', ip: IP_THAT, cong: 60601, congDich: 53, dich: 'dns-tcp' });
  });
  assert.equal(r.ketLuan, 'chua-chung-minh', JSON.stringify(r));
});

// ---------------------------------------------------------------- kiểm tra trước buổi đo, diễn tập
const { kiemTra } = require('../../tools/test-net/kiem-truoc-buoi');
const { danhGiaDienTap, docThamSo: docThamSoDienTap } = require('../../tools/test-net/dien-tap-b4e');

test('kiểm tra trước buổi đo: Mac không trả lời / Chrome thật / Chromium thử sót ⇒ CHẶN; Parsec, ngủ, USB suspend ⇒ CHÚ Ý', async () => {
  const CFT = path.join(GOC, '.spike-data', 'cft', '158', 'chrome.exe');
  const px = (cong) => ({ cong, ten: 'gia', matKhau: 'x'.repeat(24) });
  const cauHinh = { ok: true, j: { vung: 'thu.no1td', ipMacV6: '2001:db8::10', mayDich: { http: 8080, https: 8443, spkiSha256: SPKI }, proxy: { http: px(1), https: { ...px(2), spkiSha256: SPKI }, socks5: px(3) } } };
  const mk = (sua = {}) => ({
    mac: '192.168.1.10', macV6: '2001:db8::10',
    tcpFn: async () => ({ ok: true }), cauHinhFn: async () => cauHinh,
    tienTrinhFn: (ten) => ({ 'chrome.exe': [], 'parsecd.exe': [], 'OneDrive.exe': [] }[ten] || []),
    nguonFn: (nhom) => (nhom === 'SUB_SLEEP' ? 0 : 0),
    ...sua,
  });
  const sach = await kiemTra(mk());
  assert.equal(sach.duocDo, true, JSON.stringify(sach));
  assert.equal(sach.chuY.length, 0);
  assert.equal((await kiemTra(mk({ tcpFn: async () => ({ ok: false, loi: 'hết giờ' }) }))).duocDo, false, 'Mac không trả lời');
  assert.equal((await kiemTra(mk({ tcpFn: async (h) => ({ ok: !String(h).includes(':') }) }))).duocDo, false, 'Mac IPv6 không tới được');
  assert.equal((await kiemTra(mk({ cauHinhFn: async () => ({ ok: true, j: { ...cauHinh.j, ipMacV6: '2001:db8::99' } }) }))).duocDo, false, 'IPv6 Mac khai khác');
  assert.equal((await kiemTra(mk({ cauHinhFn: async () => ({ ok: true, j: { vung: 'x', mayDich: {} } }) }))).duocDo, false, 'cấu hình thiếu cổng');
  assert.equal((await kiemTra(mk({ cauHinhFn: async () => ({ ok: true, j: { ...cauHinh.j, proxy: { ...cauHinh.j.proxy, socks5: { cong: 70000, ten: 'a', matKhau: 'x'.repeat(24) } } } }) }))).duocDo, false, 'cổng ngoài phạm vi');
  assert.equal((await kiemTra(mk({ cauHinhFn: async () => ({ ok: true, j: { ...cauHinh.j, proxy: { ...cauHinh.j.proxy, http: { cong: 1 } } } }) }))).duocDo, false, 'thiếu cặp đăng nhập proxy');
  assert.equal((await kiemTra(mk({ macV6: '2001:0db8:0:0::10' }))).duocDo, true, 'cùng IPv6, cách viết khác');
  assert.equal((await kiemTra(mk({ cauHinhFn: async () => ({ ok: true, j: { ...cauHinh.j, mayDich: { ...cauHinh.j.mayDich, spkiSha256: '' } } }) }))).duocDo, false, 'SPKI máy đích hỏng');
  assert.equal((await kiemTra(mk({ cauHinhFn: async () => ({ ok: true, j: { ...cauHinh.j, proxy: { ...cauHinh.j.proxy, https: px(2) } } }) }))).duocDo, false, 'thiếu SPKI proxy HTTPS');
  assert.equal((await kiemTra(mk({ tienTrinhFn: (t) => (t === 'chrome.exe' ? [{ pid: 1, exe: 'C:\Program Files\Google\Chrome\Application\chrome.exe' }] : []) }))).duocDo, false, 'Chrome thật');
  assert.equal((await kiemTra(mk({ tienTrinhFn: (t) => (t === 'chrome.exe' ? [{ pid: 1, exe: '' }] : []) }))).duocDo, false, 'không đọc được đường dẫn ⇒ coi như Chrome thật');
  assert.equal((await kiemTra(mk({ tienTrinhFn: (t) => (t === 'chrome.exe' ? [{ pid: 1, exe: CFT }] : []) }))).duocDo, false, 'Chromium thử còn sót');
  assert.equal((await kiemTra(mk({ tienTrinhFn: () => { throw new Error('x'); } }))).duocDo, false, 'không quét được tiến trình');
  const chuY = await kiemTra(mk({ tienTrinhFn: (t) => (t === 'parsecd.exe' || t === 'OneDrive.exe' ? [{ pid: 2, exe: '' }] : []), nguonFn: (n) => (n === 'SUB_SLEEP' ? 1800 : 1) }));
  assert.equal(chuY.duocDo, true);
  assert.equal(chuY.chuY.length, 4, JSON.stringify(chuY.chuY));
  assert.equal((await kiemTra(mk({ macV6: null, tcpFn: async (h) => ({ ok: !String(h).includes(':') }) }))).duocDo, true, 'không khai IPv6 ⇒ không kiểm IPv6');
});

test('diễn tập: chỉ ĐẠT khi kịch bản mã 0, đủ bản ghi, cấu hình thật không lỗi, không sót, không sự cố mạng; đối chứng lỗi chỉ ghi nhận', () => {
  const kk = (sua = {}) => ({ xong: 'x', conSot: [], suCoMang: [], banGhi: [
    { id: 'S1t', cauHinh: 'that', tBatDau: 1, tKetThuc: 2, loi: null }, { id: 'S1d', cauHinh: 'doi-chung', tBatDau: 3, tKetThuc: 4, loi: 'dns' }], ...sua });
  const ok = danhGiaDienTap(kk(), 0, ['S1']);
  assert.equal(ok.dat, true, JSON.stringify(ok));
  assert.equal(ok.loiDoiChung.length, 1);
  assert.equal(danhGiaDienTap(kk(), 1, ['S1']).dat, false);
  assert.equal(danhGiaDienTap(null, 0).dat, false);
  assert.equal(danhGiaDienTap(kk({ banGhi: [] }), 0).dat, false);
  assert.equal(danhGiaDienTap(kk({ banGhi: [{ id: 'S14bt', cauHinh: 'that', tBatDau: null, tKetThuc: null, loi: 'pha cài worker: x' }] }), 0).dat, false);
  assert.equal(danhGiaDienTap(kk({ banGhi: [{ id: 'S2t', cauHinh: 'that', tBatDau: 1, tKetThuc: null, loi: null }] }), 0).dat, false);
  assert.equal(danhGiaDienTap(kk({ conSot: [{ pid: 1 }] }), 0, ['S1']).dat, false);
  assert.equal(danhGiaDienTap(kk({ xong: undefined }), 0, ['S1']).dat, false);
  assert.equal(danhGiaDienTap(kk({ suCoMang: [{ loai: 'mac-mat' }] }), 0, ['S1']).dat, false);
  assert.equal(danhGiaDienTap(kk(), 0).dat, false, 'mặc định đòi đủ S1–S14');
  assert.equal(danhGiaDienTap(kk({ banGhi: [{ id: 'S1t', cauHinh: 'that', tBatDau: 1, tKetThuc: 2 }] }), 0, ['S1']).dat, false, 'thiếu S1d');
  assert.equal(danhGiaDienTap(kk({ banGhi: [{ id: 'S1t', cauHinh: 'doi-chung', tBatDau: 1, tKetThuc: 2 }, { id: 'S1d', cauHinh: 'doi-chung', tBatDau: 3, tKetThuc: 4 }] }), 0, ['S1']).dat, false, 'S1t mang cấu hình đối chứng');
  assert.equal(danhGiaDienTap(kk({ khongApDung: { S12: 'x' }, banGhi: [{ id: 'S1t', cauHinh: 'that', tBatDau: 1, tKetThuc: 2 }, { id: 'S1d', cauHinh: 'doi-chung', tBatDau: 3, tKetThuc: 4 }] }), 0, ['S1', 'S12']).dat, true, 'S12 không áp dụng');
  assert.deepEqual(docThamSoDienTap([]).loai, ['http', 'https', 'socks5']);
  for (const sai of [['--loai=ftp'], ['--loai=http,http'], ['--ca=S8'], ['--s11-giay=1'], ['--may-dich=1.2.3.4'], ['x']]) assert.throws(() => docThamSoDienTap(sai), Error, sai.join(' '));
});
