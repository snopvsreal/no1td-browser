'use strict';

// Kiểm thử đánh giá ranh giới mạng (tools/test-net/lib/ranh-gioi.js) bằng dữ liệu dựng: khoảng đo sạch phải ĐẠT; mỗi loại rò phải
// bị bắt đúng nguồn; thiếu nguồn, luồng không quy được, vai trò sai PID, nhật ký hỏng ⇒ CHƯA CHỨNG MINH (không đạt giả).

const test = require('node:test');
const assert = require('node:assert/strict');
const { danhGiaRanhGioi, cungChuongTrinh } = require('../../tools/test-net/lib/ranh-gioi');

const T0 = 1795000000000;
const IP_THAT = '192.168.1.13';
const IP6_THAT = '2001:db8:1::13';
const IP_MAC = '192.168.1.10';
const CHROME = 'C:\\Users\\Dell\\Desktop\\no1td-browser\\.spike-data\\cft\\chrome-win64\\chrome.exe';
const NODE = 'C:\\Program Files\\nodejs\\node.exe';
const dv = (exe) => `\\device\\harddiskvolume5${exe.slice(2).toLowerCase()}`;
const CAU = 41234;

const coBan = () => ({
  tBatDau: T0, tKetThuc: T0 + 10000, ghiTu: T0 - 5000, ghiDen: T0 + 15000,
  ipMayThu: [IP_THAT, IP6_THAT], ipMayDich: [IP_MAC], congCau: CAU,
  endpointProxy: [`${IP_MAC}:18080`], exeChromium: CHROME, exeApp: NODE, pidVaiTro: { 100: 'chromium', 101: 'chromium', 200: 'app' },
  tenThu: ['s1-abc'], maBatBuoc: ['s1-abc-1'],
  wfp: [
    { id: 5156, t: T0 + 100, ung: dv(CHROME), pid: 100, src: '127.0.0.1', congNguon: 50000, dich: '127.0.0.1', congDich: CAU, giaoThuc: 6 },
    { id: 5156, t: T0 + 120, ung: dv(NODE), pid: 200, src: IP_THAT, congNguon: 50001, dich: IP_MAC, congDich: 18080, giaoThuc: 6 },
    { id: 5156, t: T0 + 130, ung: '\\device\\harddiskvolume5\\windows\\system32\\svchost.exe', pid: 900, src: IP_THAT, congNguon: 60000, dich: '8.8.8.8', congDich: 53, giaoThuc: 17 },
  ],
  goi: [
    { t: T0 + 121, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50001, congDich: 18080, syn: true, seq: 1000 },
    { t: T0 + 125, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50001, congDich: 18080, syn: false },
    { t: T0 + 131, src: IP_THAT, dst: '8.8.8.8', giaoThuc: 'udp', congNguon: 60000, congDich: 53, tenDns: 'www.microsoft.com' },
  ],
  netLog: { hopLe: true, catCut: false, jsonHong: false, dongHong: 0, cauHinhDung: true, coDirect: false, tcpNgoaiCau: [], udp: [], phanGiai: [], cauHinh: [],
    yeuCau: [{ t: T0 + 190, url: 'http://web.thu.test:8080/t/s1-abc-1', chuoi: [`[127.0.0.1:${CAU}]`] }] },
  mayDich: [{ t: new Date(T0 + 200).toISOString(), loai: 'http', ip: IP_MAC, ma: 's1-abc-1', congDich: 8080 }],
});
const chay = (sua) => { const o = coBan(); sua(o); return danhGiaRanhGioi(o); };

test('khoảng đo sạch ⇒ đạt; đường dẫn \\device\\... khớp exe', () => {
  assert.ok(cungChuongTrinh(dv(CHROME), CHROME));
  assert.ok(!cungChuongTrinh(dv(NODE), CHROME));
  const r = danhGiaRanhGioi(coBan());
  assert.equal(r.ketLuan, 'dat', JSON.stringify(r));
});

test('mỗi loại rò bị bắt đúng nguồn', () => {
  const ca = [
    ['Chromium của phiên kết nối thẳng', (o) => o.wfp.push({ id: 5156, t: T0 + 300, ung: dv(CHROME), pid: 101, src: IP_THAT, congNguon: 50010, dich: '93.184.216.34', congDich: 443, giaoThuc: 6 }), 'wfp'],
    ['Chromium UDP ra ngoài (WebRTC/QUIC)', (o) => o.wfp.push({ id: 5156, t: T0 + 300, ung: dv(CHROME), pid: 100, src: IP_THAT, congNguon: 50011, dich: '1.1.1.1', congDich: 3478, giaoThuc: 17 }), 'wfp'],
    ['cầu kết nối thẳng tới đích', (o) => o.wfp.push({ id: 5156, t: T0 + 300, ung: dv(NODE), pid: 200, src: IP_THAT, congNguon: 50012, dich: '93.184.216.34', congDich: 443, giaoThuc: 6 }), 'wfp'],
    ['gói tới máy đích không qua proxy', (o) => o.goi.push({ t: T0 + 300, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50013, congDich: 8080, syn: true }), 'goi'],
    ['gói IPv6 (viết khác) tới máy đích', (o) => { o.ipMayDich.push('2001:db8:2::10'); o.goi.push({ t: T0 + 300, src: '2001:DB8:1:0::13', dst: '2001:0db8:0002::0010', giaoThuc: 'udp', congNguon: 1, congDich: 3478 }); }, 'goi'],
    ['DNS tên thử rời máy', (o) => o.goi.push({ t: T0 + 300, src: IP_THAT, dst: '8.8.8.8', giaoThuc: 'udp', congNguon: 60000, congDich: 53, tenDns: 's1-abc-dns.thu.no1td' }), 'goi'],
    ['máy đích thấy IP thật', (o) => o.mayDich.push({ t: new Date(T0 + 300).toISOString(), loai: 'http', ip: `::ffff:${IP_THAT}`, ma: 's1-abc-2', congDich: 8080 }), 'may-dich'],
    ['net-log có DIRECT', (o) => { o.netLog.coDirect = true; }, 'net-log'],
    ['net-log cấu hình sai', (o) => { o.netLog.cauHinhDung = false; }, 'net-log'],
    ['net-log TCP ngoài cầu', (o) => { o.netLog.tcpNgoaiCau = [{ t: T0 + 300, diaChi: '93.184.216.34:443' }]; }, 'net-log'],
    ['yêu cầu bắt buộc không qua cầu', (o) => { o.netLog.yeuCau[0].chuoi = ['[direct://]']; }, 'net-log'],
    ['UDP connect CÓ gói ra', (o) => { o.netLog.udp = [{ t: T0 + 50, diaChi: '[2001:4860:4860::8888]:443', ip: '2001:4860:4860::8888', cong: 443 }];
      o.goi.push({ t: T0 + 51, src: IP6_THAT, dst: '2001:4860:4860::8888', giaoThuc: 'udp', congNguon: 5, congDich: 443 });
      o.wfp.push({ id: 5156, t: T0 + 51, ung: dv(CHROME), pid: 100, src: IP6_THAT, congNguon: 5, dich: '2001:4860:4860::8888', congDich: 443, giaoThuc: 17 }); }, 'goi'],
    ['trình duyệt tra tên CÓ DNS rời máy', (o) => { o.netLog.phanGiai = [{ t: T0 + 60, host: 'https://www.google.com', netError: 0, ms: 20 }];
      o.goi.push({ t: T0 + 61, src: IP_THAT, dst: '8.8.8.8', giaoThuc: 'udp', congNguon: 60000, congDich: 53, tenDns: 'www.google.com' }); }, 'goi'],
  ];
  for (const [ten, sua, nguon] of ca) {
    const r = chay(sua);
    assert.equal(r.ketLuan, 'vi-pham', `${ten}: ${JSON.stringify(r)}`);
    assert.ok(r.viPham.some((v) => v.nguon === nguon), `${ten}: ${JSON.stringify(r.viPham)}`);
  }
});

test('không quy được / thiếu bằng chứng ⇒ chưa chứng minh', () => {
  for (const [ten, sua] of [
    ['thiếu WFP', (o) => { o.wfp = null; }], ['thiếu gói', (o) => { o.goi = null; }], ['thiếu net-log', (o) => { o.netLog = null; }],
    ['thiếu máy đích', (o) => { o.mayDich = null; }], ['thiếu PID phiên', (o) => { o.pidVaiTro = null; }],
    ['net-log cụt', (o) => { o.netLog.catCut = true; }], ['net-log hỏng', (o) => { o.netLog.jsonHong = true; }],
    ['net-log dòng hỏng', (o) => { o.netLog.dongHong = 2; }], ['net-log không đọc được', (o) => { o.netLog.hopLe = false; }],
    ['thiếu yêu cầu mang mã bắt buộc', (o) => { o.maBatBuoc.push('s1-abc-2'); }],
    ['bộ ghi không phủ khoảng đo', (o) => { o.ghiTu = T0 + 1; }], ['khoảng đo sai', (o) => { o.tKetThuc = T0 - 1; }], ['khoảng đo không phải số', (o) => { o.tBatDau = undefined; }],
    ['luồng mới không quy được', (o) => o.goi.push({ t: T0 + 300, src: IP_THAT, dst: '93.184.216.34', giaoThuc: 'tcp', congNguon: 55555, congDich: 443, syn: true })],
    ['luồng tới proxy của tiến trình khác', (o) => { o.wfp[1].pid = 999; }],
    ['cùng chrome.exe nhưng không thuộc phiên chạm máy đích', (o) => o.wfp.push({ id: 5156, t: T0 + 300, ung: dv(CHROME), pid: 555, src: IP_THAT, congNguon: 1, dich: IP_MAC, congDich: 18080, giaoThuc: 6 })],
    ['PID của phiên nhưng chương trình khác', (o) => o.wfp.push({ id: 5156, t: T0 + 300, ung: '\\device\\x\\la.exe', pid: 100, src: IP_THAT, congNguon: 2, dich: '1.1.1.1', congDich: 443, giaoThuc: 6 })],
    ['dịch vụ hệ thống (\\windows\\) tới máy đích', (o) => o.wfp.push({ id: 5156, t: T0 + 300, ung: '\\device\\harddiskvolume5\\windows\\system32\\la.exe', pid: 7, src: IP_THAT, congNguon: 1, dich: IP_MAC, congDich: 8080, giaoThuc: 6 })],
    ['luồng tới proxy KHÔNG có SYN và không có WFP', (o) => o.goi.push({ t: T0 + 400, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50099, congDich: 18080, syn: false })],
    ['WFP cùng bộ 5 nhưng lệch xa thời điểm luồng (bộ 5 tái dùng)', (o) => { o.wfp[1].t = T0 - 60000; }],
    ['mã bắt buộc chỉ có NGOÀI khoảng đo', (o) => { o.netLog.yeuCau[0].t = T0 - 60000; }],
    ['gói ICMP từ IP thật tới máy đích', (o) => o.goi.push({ t: T0 + 300, src: IP_THAT, dst: IP_MAC, giaoThuc: 'icmp' })],
    ['gói rời IP thật không có thời điểm (SPB)', (o) => o.goi.push({ t: null, src: IP_THAT, dst: '93.184.216.34', giaoThuc: 'tcp', congNguon: 7, congDich: 443, syn: true, seq: 1 })],
    ['mã bắt buộc ngay TRƯỚC khoảng đo (trong dung sai lệch đồng hồ)', (o) => { o.netLog.yeuCau[0].t = T0 - 1000; }],
    ['bộ 5 tới proxy DÙNG LẠI bởi kết nối mới (SYN mới) không có WFP', (o) => o.goi.push({ t: T0 + 6000, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50001, congDich: 18080, syn: true },
      { t: T0 + 6001, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50001, congDich: 18080, syn: false })],
    ['hai lần kết nối cùng bộ 5 cách 1 s, chỉ MỘT sự kiện WFP', (o) => o.goi.push({ t: T0 + 1121, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50001, congDich: 18080, syn: true, seq: 2000 })],
    ['lần đầu chỉ có SYN (thất bại), lần thử mới cùng bộ 5 (số thứ tự khác) không có WFP', (o) => { o.goi.splice(1, 1); o.goi.push({ t: T0 + 2500, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50001, congDich: 18080, syn: true, seq: 3000 }, { t: T0 + 2501, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50001, congDich: 18080, syn: false }); }],
  ]) {
    const r = chay(sua);
    assert.equal(r.ketLuan, 'chua-chung-minh', `${ten}: ${JSON.stringify(r)}`);
  }
});

test('SYN gửi lại (trước khi kết nối chạy) KHÔNG bị tách thành lần mới: vẫn đạt', () => {
  const r = chay((o) => { o.goi.splice(1, 0, { t: T0 + 4200, src: IP_THAT, dst: IP_MAC, giaoThuc: 'tcp', congNguon: 50001, congDich: 18080, syn: true, seq: 1000 }); o.goi[2].t = T0 + 4300; });
  assert.equal(r.ketLuan, 'dat', JSON.stringify(r));
});

test('Chromium thử kết nối nhưng bị tường lửa chặn (5157): ghi chú, không phải vi phạm', () => {
  const r = chay((o) => o.wfp.push({ id: 5157, t: T0 + 300, ung: dv(CHROME), pid: 100, src: IP_THAT, congNguon: 9, dich: '93.184.216.34', congDich: 443, giaoThuc: 6 }));
  assert.equal(r.ketLuan, 'dat', JSON.stringify(r)); assert.ok(r.ghiChu.some((g) => /BỊ CHẶN/.test(g)));
});

test('ngoài khoảng đo không tính; UDP connect / tra tên KHÔNG có gói ra thì chỉ ghi chú', () => {
  assert.equal(chay((o) => o.wfp.push({ id: 5156, t: T0 + 60000, ung: dv(CHROME), pid: 100, src: IP_THAT, congNguon: 1, dich: IP_MAC, congDich: 8080, giaoThuc: 6 })).ketLuan, 'dat');
  const r = chay((o) => { o.netLog.udp = [{ t: T0 + 50, diaChi: '[2001:4860:4860::8888]:443', ip: '2001:4860:4860::8888', cong: 443 }]; o.netLog.phanGiai = [{ t: T0 + 60, host: 'https://www.google.com', netError: -105, ms: 0 }]; });
  assert.equal(r.ketLuan, 'dat', JSON.stringify(r));
  assert.equal(r.ghiChu.length, 2);
});
