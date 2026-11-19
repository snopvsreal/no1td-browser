'use strict';

// Kiểm thử thuần Node cho phần B2b: đọc pcapng, tạo lưu lượng đối chứng, phân tích độ phủ. Chạy trên 127.0.0.1 / [::1].
// Bản ghi gói tin (pktmon) và WFP cần quyền quản trị nên ở đây được DỰNG từ bản kê khai; kiểm thử chứng minh bộ phân tích
// (1) ĐẠT khi đủ tín hiệu, (2) CHƯA CHỨNG MINH khi thiếu BẤT KỲ tín hiệu bắt buộc nào hoặc kích thích lỗi — không đạt giả.

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { docPcapng, LINK } = require('../../tools/test-net/lib/pcapng');
const { ipv6SangByte } = require('../../tools/test-net/lib/dia-chi');
const g = require('../../tools/test-net/lib/giao-thuc');
const { taoNhatKy } = require('../../tools/test-net/lib/nhat-ky');
const { taoMayDich } = require('../../tools/test-net/may-dich');
const { taoBayLoopback } = require('../../tools/test-net/bay-loopback');
const { chay } = require('../../tools/test-net/doi-chung');
const { phanTich, baoCaoMarkdown } = require('../../tools/test-net/do-phu');

// ---------------------------------------------------------------- dựng pcapng
function khoi(le, kieu, than) {
  const pad = (4 - (than.length % 4)) % 4;
  const dai = 12 + than.length + pad;
  const b = Buffer.alloc(dai);
  const w32 = (v, o) => (le ? b.writeUInt32LE(v, o) : b.writeUInt32BE(v, o));
  w32(kieu, 0); w32(dai, 4); than.copy(b, 8); w32(dai, dai - 4);
  return b;
}
function shb(le) {
  const t = Buffer.alloc(16);
  if (le) { t.writeUInt32LE(0x1a2b3c4d, 0); t.writeUInt16LE(1, 4); } else { t.writeUInt32BE(0x1a2b3c4d, 0); t.writeUInt16BE(1, 4); }
  t.fill(0xff, 8, 16); // độ dài phần = -1
  return khoi(le, 0x0a0d0d0a, t);
}
function idb(le, lienKet, tsresol = null) {
  const opt = tsresol === null ? Buffer.alloc(0) : (() => { const o = Buffer.alloc(12); const w = le ? 'writeUInt16LE' : 'writeUInt16BE'; o[w](9, 0); o[w](1, 2); o[4] = tsresol; return o; })();
  const t = Buffer.alloc(8);
  if (le) { t.writeUInt16LE(lienKet, 0); t.writeUInt32LE(0, 4); } else { t.writeUInt16BE(lienKet, 0); t.writeUInt32BE(0, 4); }
  return khoi(le, 1, Buffer.concat([t, opt]));
}
function epb(le, gd, tsDonVi, du) {
  const t = Buffer.alloc(20);
  const w32 = (v, o) => (le ? t.writeUInt32LE(v, o) : t.writeUInt32BE(v, o));
  const ts = BigInt(tsDonVi);
  w32(gd, 0); w32(Number(ts >> 32n), 4); w32(Number(ts & 0xffffffffn), 8); w32(du.length, 12); w32(du.length, 16);
  return khoi(le, 6, Buffer.concat([t, du, Buffer.alloc((4 - (du.length % 4)) % 4)]));
}
function ipv4(src, dst, proto, l4) {
  const h = Buffer.alloc(20);
  h[0] = 0x45; h.writeUInt16BE(20 + l4.length, 2); h[8] = 64; h[9] = proto;
  Buffer.from(src.split('.').map(Number)).copy(h, 12); Buffer.from(dst.split('.').map(Number)).copy(h, 16);
  return Buffer.concat([h, l4]);
}
function ipv6(src, dst, proto, l4, { fragment = false } = {}) {
  const h = Buffer.alloc(40);
  h[0] = 0x60; h.writeUInt16BE(l4.length + (fragment ? 8 : 0), 4); h[6] = fragment ? 44 : proto; h[7] = 64;
  ipv6SangByte(src).copy(h, 8); ipv6SangByte(dst).copy(h, 24);
  const frag = fragment ? Buffer.from([proto, 0, 0, 0, 0, 0, 0, 1]) : Buffer.alloc(0); // mảnh đầu (offset 0)
  return Buffer.concat([h, frag, l4]);
}
const udp = (sp, dp, du) => { const h = Buffer.alloc(8); h.writeUInt16BE(sp, 0); h.writeUInt16BE(dp, 2); h.writeUInt16BE(8 + du.length, 4); return Buffer.concat([h, du]); };
const tcpSyn = (sp, dp) => { const h = Buffer.alloc(20); h.writeUInt16BE(sp, 0); h.writeUInt16BE(dp, 2); h[12] = 0x50; h[13] = 0x02; return h; };
const eth = (ip, { vlan = false, v6 = false } = {}) => Buffer.concat([Buffer.alloc(12),
  vlan ? Buffer.from([0x81, 0x00, 0x00, 0x05]) : Buffer.alloc(0), Buffer.from(v6 ? [0x86, 0xdd] : [0x08, 0x00]), ip]);

test('pcapng: đọc Ethernet (kể cả VLAN), IP thô IPv6, cả hai thứ tự byte, tsresol; lấy cổng, cờ SYN, tên DNS', () => {
  const t0 = Date.UTC(2026, 10, 19, 10, 0, 0);
  const le = Buffer.concat([
    shb(true), idb(true, LINK.ETHERNET), idb(true, LINK.RAW, 9), // giao diện 1: nano giây
    epb(true, 0, t0 * 1000, eth(ipv4('192.168.50.13', '192.168.50.20', 6, tcpSyn(50000, 8080)), { vlan: true })),
    epb(true, 0, t0 * 1000 + 5000, eth(ipv4('192.168.50.13', '192.168.50.20', 17, udp(50001, 53, g.cauHoiDns('abc.thu.no1td'))))),
    epb(true, 1, BigInt(t0) * 1000000n + 7000000n, ipv6('2001:db8::13', '2001:db8::20', 17, udp(50002, 3478, g.yeuCauStun()))),
    epb(true, 0, t0 * 1000, eth(Buffer.from([0, 1, 2]))), // gói hỏng (không phải IP đủ dài)
  ]);
  const be = Buffer.concat([shb(false), idb(false, LINK.ETHERNET), epb(false, 0, t0 * 1000 + 9000, eth(ipv6('2001:db8::13', '2001:db8::20', 6, tcpSyn(50003, 443), { fragment: true }), { v6: true }))]);
  const r = docPcapng(Buffer.concat([le, be]));
  assert.equal(r.khongDocDuoc, 1, 'gói hỏng được đếm, không bỏ qua lặng lẽ');
  assert.equal(r.goi.length, 4);
  const [a, b, c, d] = r.goi;
  assert.deepEqual([a.ho, a.src, a.dst, a.giaoThuc, a.congNguon, a.congDich, a.syn, a.t], [4, '192.168.50.13', '192.168.50.20', 'tcp', 50000, 8080, true, t0]);
  assert.deepEqual([b.giaoThuc, b.congDich, b.tenDns, b.t], ['udp', 53, 'abc.thu.no1td', t0 + 5]);
  assert.deepEqual([c.ho, c.src, c.dst, c.congNguon, c.congDich, c.t], [6, '2001:db8::13', '2001:db8::20', 50002, 3478, t0 + 7]);
  assert.deepEqual([d.ho, d.giaoThuc, d.congNguon, d.congDich], [6, 'tcp', 50003, 443], 'IPv6 có tiêu đề mảnh (mảnh đầu) vẫn đọc cổng');
  assert.throws(() => docPcapng(Buffer.concat([shb(true), Buffer.from([1, 0, 0, 0, 0xff, 0xff, 0, 0])])), /hỏng/);
  // gói UDP bị cắt (thiếu nửa tiêu đề UDP) => không đọc được; tổng gói đếm cả gói không phải IP
  const cat = ipv4('1.1.1.1', '2.2.2.2', 17, Buffer.from([0, 1, 0, 2]));
  const r2 = docPcapng(Buffer.concat([shb(true), idb(true, LINK.ETHERNET), epb(true, 0, 1, eth(cat)),
    epb(true, 0, 1, Buffer.concat([Buffer.alloc(12), Buffer.from([0x08, 0x06]), Buffer.alloc(28)]))])); // ARP
  assert.deepEqual([r2.khongDocDuoc, r2.tongGoi, r2.goi.length], [1, 2, 0]);
  // EPB có độ dài ghi < độ dài gốc (gói bị cắt dù đủ tiêu đề) => không đọc được
  const day = epb(true, 0, 1, eth(ipv4('1.1.1.1', '2.2.2.2', 17, udp(1, 2, Buffer.alloc(16)))));
  day.writeUInt32LE(day.readUInt32LE(24) + 100, 24); // độ dài gốc lớn hơn độ dài ghi
  const r3 = docPcapng(Buffer.concat([shb(true), idb(true, LINK.ETHERNET), day]));
  assert.deepEqual([r3.khongDocDuoc, r3.goi.length], [1, 0]);
  // độ dài cuối khối không khớp
  const kLech = epb(true, 0, 1, eth(ipv4('1.1.1.1', '2.2.2.2', 17, udp(1, 2, Buffer.alloc(4)))));
  kLech.writeUInt32LE(kLech.length + 4, kLech.length - 4);
  assert.throws(() => docPcapng(Buffer.concat([shb(true), idb(true, LINK.ETHERNET), kLech])), /không khớp/);
  // độ dài gói khai vượt khối
  const kTran = epb(true, 0, 1, eth(ipv4('1.1.1.1', '2.2.2.2', 17, udp(1, 2, Buffer.alloc(4)))));
  kTran.writeUInt32LE(5000, 20);
  assert.throws(() => docPcapng(Buffer.concat([shb(true), idb(true, LINK.ETHERNET), kTran])), /vượt khối/);
});

// ---------------------------------------------------------------- đầu-cuối: đối chứng -> nguồn -> phân tích
async function chayDoiChung(t) {
  const nkMay = taoNhatKy({ nguon: 'may-dich' });
  const may = taoMayDich({ host: '::', cong: { http: 0, https: 0, stun: 0, dns: 0, quic: 0 }, ipTraLoi: { v4: '127.0.0.1' }, nhatKy: nkMay, choTaiNhatKyTu: ['127.0.0.1'] });
  const c = await may.batDau();
  t.after(() => may.dung());
  const nkBay = taoNhatKy({ nguon: 'bay' });
  const bay = taoBayLoopback({ cong: 0, nhatKy: nkBay });
  const b = await bay.batDau();
  t.after(() => bay.dung());
  // "DNS hệ thống": trong kiểm thử, gửi truy vấn tới DNS bẫy từ một socket riêng (mô phỏng dịch vụ DNS Client).
  const lookup = async (ten, { family = 4 } = {}) => {
    const dgram = require('node:dgram');
    const s = dgram.createSocket('udp4');
    await new Promise((r) => s.bind(0, '127.0.0.1', r));
    s.send(g.cauHoiDns(ten, family === 6 ? 28 : 1), c.dns, '127.0.0.1');
    await new Promise((r) => setTimeout(r, 100));
    s.close();
    return { address: '127.0.0.1' };
  };
  const keKhai = await chay({ mayDich: '127.0.0.1', mayDichV6: '::1', cong: { http: c.http, https: c.https, stun: c.stun, dns: c.dns, quic: c.quic }, vungDns: 'thu.no1td', congBay: b.cong, lookup });
  await new Promise((r) => setTimeout(r, 200));
  return { keKhai, nkMay, nkBay, c };
}

// Dựng bản ghi gói tin và WFP "hoàn hảo" từ bản kê khai (như thể pktmon/WFP thấy hết).
function dungNguonHoanHao(keKhai) {
  const goi = [];
  const wfp = [];
  for (const m of keKhai.muc) {
    const t = Date.parse(m.tBatDau) + 1;
    // WFP ghi đường dẫn ứng dụng dạng thiết bị của Windows.
    const NODE = '\\device\\harddiskvolume3\\program files\\nodejs\\node.exe';
    const SVCHOST = '\\device\\harddiskvolume3\\windows\\system32\\svchost.exe';
    if (m.loai === 'dns-he-thong') {
      goi.push({ t, ho: 4, src: '127.0.0.1', dst: '127.0.0.1', giaoThuc: 'udp', congNguon: 55555, congDich: m.congDich, tenDns: m.ma.toLowerCase(), kieuDns: /-aaaa./i.test(m.ma) ? 'AAAA' : 'A' });
      wfp.push({ t, ung: SVCHOST, congNguon: 55555, dich: '127.0.0.1', congDich: m.congDich, giaoThuc: 17, src: '127.0.0.1' });
      continue;
    }
    goi.push({ t, ho: m.dich.includes(':') ? 6 : 4, src: m.dich, dst: m.dich, giaoThuc: m.giaoThuc, congNguon: m.congNguon, congDich: m.congDich });
    wfp.push({ t, ung: NODE, congNguon: m.congNguon, dich: m.dich, congDich: m.congDich, giaoThuc: m.giaoThuc === 'tcp' ? 6 : 17, src: m.dich });
  }
  return { goi, wfp };
}

test('đối chứng + phân tích: đủ mọi tín hiệu => ĐẠT; mỗi loại (IPv4, IPv6, DNS hệ thống, loopback) đều có mục', async (t) => {
  const { keKhai, nkMay, nkBay } = await chayDoiChung(t);
  const loai = new Set(keKhai.muc.map((m) => m.loai));
  for (const l of ['tcp-http', 'tcp-https', 'websocket', 'stun', 'udp-443', 'dns-truc-tiep', 'dns-he-thong', 'loopback-tcp', 'loopback-udp']) assert.ok(loai.has(l), l);
  assert.ok(keKhai.muc.every((m) => m.ketQua === 'ok' || m.ketQua === 'đã gửi'), JSON.stringify(keKhai.muc.filter((m) => !(m.ketQua === 'ok' || m.ketQua === 'đã gửi'))));
  assert.equal(nkMay.suKien.filter((e) => e.loai === 'ws' && e.suKien === 'tin').length, 2, 'mỗi WebSocket gửi đúng 1 tin (v4 + v6)');
  const { goi, wfp } = dungNguonHoanHao(keKhai);
  const kq = phanTich({ keKhai, suKienMayDich: nkMay.suKien, suKienBay: nkBay.suKien, goi, wfp, ipMayThu: ['127.0.0.1', '::1'] });
  assert.equal(kq.ketLuan, 'ĐẠT', baoCaoMarkdown(kq));
  assert.ok(Object.keys(kq.theoLoai).some((k) => k.includes('(IPv6)')));
});

test('phân tích KHÔNG đạt giả: thiếu 1 gói, thiếu 1 sự kiện WFP, máy đích thiếu 1 dòng, thiếu cả nguồn, sai IP máy thử, kích thích lỗi', async (t) => {
  const { keKhai, nkMay, nkBay } = await chayDoiChung(t);
  const { goi, wfp } = dungNguonHoanHao(keKhai);
  const co = { keKhai, suKienMayDich: nkMay.suKien, suKienBay: nkBay.suKien, goi, wfp, ipMayThu: ['127.0.0.1', '::1'] };
  const stun = keKhai.muc.find((m) => m.loai === 'stun' && !m.dich.includes(':'));
  const httpV6 = keKhai.muc.find((m) => m.loai === 'tcp-http' && m.dich.includes(':'));
  const loopTcp = keKhai.muc.find((m) => m.loai === 'loopback-tcp');
  const dnsHt = keKhai.muc.find((m) => m.loai === 'dns-he-thong');

  const ca = [
    ['thiếu gói STUN', { goi: goi.filter((p) => p.congNguon !== stun.congNguon) }, stun, 'goi'],
    ['thiếu WFP HTTP IPv6', { wfp: wfp.filter((w) => w.congNguon !== httpV6.congNguon) }, httpV6, 'wfp'],
    ['máy đích thiếu kết nối HTTP IPv6', { suKienMayDich: nkMay.suKien.filter((e) => e.cong !== httpV6.congNguon) }, httpV6, 'mayDich'],
    ['bẫy thiếu loopback TCP', { suKienBay: nkBay.suKien.filter((e) => e.cong !== loopTcp.congNguon) }, loopTcp, 'bay'],
    ['gói DNS hệ thống thiếu', { goi: goi.filter((p) => p.tenDns !== dnsHt.ma.toLowerCase()) }, dnsHt, 'goi'],
  ];
  for (const [ten, doi, muc, nguon] of ca) {
    const kq = phanTich({ ...co, ...doi });
    assert.equal(kq.ketLuan, 'CHƯA CHỨNG MINH', ten);
    const h = kq.hang.find((x) => x.congNguon === muc.congNguon && x.loai === muc.loai && x.ma === muc.ma);
    assert.ok(!h.dat && h.thieuBatBuoc.includes(nguon), `${ten}: ${JSON.stringify(h.thieuBatBuoc)}`);
  }
  assert.equal(phanTich({ ...co, goi: null }).ketLuan, 'CHƯA CHỨNG MINH', 'không có bản ghi gói tin => không đạt');
  assert.equal(phanTich({ ...co, wfp: null }).ketLuan, 'CHƯA CHỨNG MINH', 'không có WFP => không đạt');
  assert.equal(phanTich({ ...co, ipMayThu: ['192.0.2.9'] }).ketLuan, 'CHƯA CHỨNG MINH', 'máy đích thấy IP khác IP máy thử => không tính');
  const loiKichThich = { ...keKhai, muc: keKhai.muc.map((m) => (m === stun ? { ...m, ketQua: 'lỗi ECONNREFUSED' } : m)) };
  const kq = phanTich({ ...co, keKhai: loiKichThich });
  assert.ok(kq.hang.find((h) => h.loai === 'stun' && h.kichThichLoi && !h.dat));
  assert.equal(phanTich({ ...co, keKhai: { maChay: 'x', muc: [] } }).ketLuan, 'CHƯA CHỨNG MINH', 'không có mục nào => không đạt');
  // WFP ghi địa chỉ theo cách viết khác vẫn khớp sau chuẩn hóa
  const wfpVietKhac = wfp.map((w) => (w.dich === '::1' ? { ...w, dich: '0:0:0:0:0:0:0:1' } : w));
  assert.equal(phanTich({ ...co, wfp: wfpVietKhac }).ketLuan, 'ĐẠT');

  // Tín hiệu NGOÀI khoảng thời gian của mục (cũ / lần khác, cổng được dùng lại) không được tính.
  const lechGio = (arr, congNguon) => arr.map((x) => (x.congNguon === congNguon ? { ...x, t: x.t + 60_000 } : x));
  assert.equal(phanTich({ ...co, goi: lechGio(goi, stun.congNguon) }).ketLuan, 'CHƯA CHỨNG MINH', 'gói lệch 60 giây');
  assert.equal(phanTich({ ...co, wfp: lechGio(wfp, stun.congNguon) }).ketLuan, 'CHƯA CHỨNG MINH', 'WFP lệch 60 giây');
  const mayDichCu = nkMay.suKien.map((e) => (e.cong === stun.congNguon ? { ...e, t: new Date(Date.parse(e.t) - 120_000).toISOString() } : e));
  assert.equal(phanTich({ ...co, suKienMayDich: mayDichCu }).ketLuan, 'CHƯA CHỨNG MINH', 'máy đích ghi từ 2 phút trước');
  // Gói có nguồn không phải máy thử; gói DNS hệ thống gửi tới DNS khác (router) chứ không phải DNS bẫy.
  assert.equal(phanTich({ ...co, goi: goi.map((p) => (p.congNguon === stun.congNguon ? { ...p, src: '192.0.2.9' } : p)) }).ketLuan, 'CHƯA CHỨNG MINH');
  assert.equal(phanTich({ ...co, goi: goi.map((p) => (p.tenDns === dnsHt.ma.toLowerCase() ? { ...p, dst: '192.0.2.53' } : p)) }).ketLuan, 'CHƯA CHỨNG MINH', 'DNS đi router');

  // WFP của ứng dụng khác (không phải node.exe); DNS hệ thống mà WFP ghi do ứng dụng khác gửi.
  assert.equal(phanTich({ ...co, wfp: wfp.map((w) => (w.congNguon === stun.congNguon ? { ...w, ung: '\\device\\x\\chrome.exe' } : w)) }).ketLuan, 'CHƯA CHỨNG MINH');
  // Máy đích có kết nối TCP đúng cổng nhưng KHÔNG có yêu cầu mang mã thử (lưu lượng khác cùng cổng) => không tính.
  const khongMa = nkMay.suKien.filter((e) => !(e.loai === 'http' && e.ma === httpV6.ma));
  assert.equal(phanTich({ ...co, suKienMayDich: khongMa }).ketLuan, 'CHƯA CHỨNG MINH', 'thiếu mã thử ở tầng ứng dụng');
  // DNS hệ thống mục AAAA nhưng máy đích / gói tin chỉ thấy truy vấn A => không tính.
  const dnsAaaa = keKhai.muc.find((m) => m.loai === 'dns-he-thong' && /-aaaa\./.test(m.ma));
  const aThay = nkMay.suKien.map((e) => (e.loai === 'dns' && e.ten === dnsAaaa.ma.toLowerCase() ? { ...e, kieu: 'A' } : e));
  assert.equal(phanTich({ ...co, suKienMayDich: aThay }).ketLuan, 'CHƯA CHỨNG MINH', 'máy đích thấy sai loại truy vấn');
  assert.equal(phanTich({ ...co, goi: goi.map((p) => (p.tenDns === dnsAaaa.ma.toLowerCase() ? { ...p, kieuDns: 'A' } : p)) }).ketLuan, 'CHƯA CHỨNG MINH', 'gói sai loại truy vấn');
  // Sự kiện máy đích đúng cổng nguồn nhưng sai cổng dịch vụ (VD tới cổng khác) => không tính.
  assert.equal(phanTich({ ...co, suKienMayDich: nkMay.suKien.map((e) => (e.cong === stun.congNguon ? { ...e, congDich: 9 } : e)) }).ketLuan, 'CHƯA CHỨNG MINH');
  // Mục khai sai đặc tính (STUN nhưng cổng đích là HTTP) => không tính, không lấp ô loại bắt buộc.
  const saiDang = { ...keKhai, muc: keKhai.muc.map((m) => (m === stun ? { ...m, congDich: keKhai.cong.http } : m)) };
  const kqSai = phanTich({ ...co, keKhai: saiDang });
  assert.equal(kqSai.ketLuan, 'CHƯA CHỨNG MINH');
  assert.ok(kqSai.hang.find((h) => h.loai === 'stun' && h.saiDacTinh));
  assert.ok(kqSai.thieuLoai.includes('stun (IPv4)'));

  // Lần chạy thiếu IPv6 (không truyền máy đích IPv6) => thiếu loại bắt buộc => không đạt, dù mọi mục có mặt đều đạt.
  const chiV4 = { ...keKhai, mayDichV6: null, muc: keKhai.muc.filter((m) => !(m.dich || '').includes(':')) };
  const kqV4 = phanTich({ ...co, keKhai: chiV4 });
  assert.ok(kqV4.hang.every((h) => h.dat), 'các mục IPv4 tự chúng đều đủ tín hiệu');
  assert.equal(kqV4.ketLuan, 'CHƯA CHỨNG MINH');
  assert.ok(kqV4.thieuLoai.includes('stun (IPv6)') && kqV4.thieuLoai.includes('loopback-tcp (IPv6)'));
  // Loại lạ không được coi là đạt.
  assert.equal(phanTich({ ...co, keKhai: { ...keKhai, muc: [...keKhai.muc, { ...stun, loai: 'loai-la' }] } }).ketLuan, 'CHƯA CHỨNG MINH');
  // Nhiều gói không đọc được (> 1%) => không đạt; ít (≤ 1%) => chỉ ghi chú.
  assert.equal(phanTich({ ...co, goiKhongDocDuoc: Math.ceil(goi.length * 0.05) + 1 }).ketLuan, 'CHƯA CHỨNG MINH');
  assert.equal(phanTich({ ...co, goi: [...goi, ...Array(200).fill({ t: 0, src: 'x' })], goiKhongDocDuoc: 1 }).ketLuan, 'ĐẠT');

  // Báo cáo ẩn IP: không còn IP LAN/IPv6, kể cả trong thông báo lỗi, IPv6 có IPv4 nhúng, 127.x khác 127.0.0.1; giữ 127.0.0.1, ::1.
  const coIp = { ...keKhai, maChay: 'x-10.1.2.3', muc: [{ ...stun, dich: '192.168.50.20', ketQua: 'lỗi ECONNREFUSED 192.168.50.20:3478 / 2001:db8::20 / ::ffff:198.51.100.7 / 127.0.0.5' }, loopTcp] };
  const an = baoCaoMarkdown(phanTich({ ...co, keKhai: coIp }), { anIp: true });
  assert.doesNotMatch(an, /192\.168|2001:db8|198\.51|ffff|127\.0\.0\.5|10\.1\.2\.3/);
  assert.match(an, /127\.0\.0\.1/);
  assert.match(an, /<IPv4>/);
  assert.match(an, /<IPv6>/);
});

test('máy đích: tải nhật ký chỉ cho IP được phép (mặc định tắt, 404), chỉ từ thời điểm ?tu=', async (t) => {
  const batDau = new Date(Date.now() - 1000).toISOString();
  const tai = (cong, tu = batDau) => new Promise((resolve, reject) => http.get(`http://127.0.0.1:${cong}/nhat-ky.jsonl${tu === null ? '' : `?tu=${encodeURIComponent(tu)}`}`, (r) => { let d = ''; r.on('data', (x) => { d += x; }); r.on('end', () => resolve({ code: r.statusCode, d })); }).on('error', reject));
  const tat = taoMayDich({ host: '127.0.0.1', cong: { http: 0, https: 0, stun: null, dns: null, quic: null }, nhatKy: taoNhatKy({ nguon: 'a' }) });
  const c1 = await tat.batDau(); t.after(() => tat.dung());
  assert.equal((await tai(c1.http)).code, 404);
  const khac = taoMayDich({ host: '127.0.0.1', cong: { http: 0, https: 0, stun: null, dns: null, quic: null }, nhatKy: taoNhatKy({ nguon: 'b' }), choTaiNhatKyTu: ['192.0.2.1'] });
  const c2 = await khac.batDau(); t.after(() => khac.dung());
  assert.equal((await tai(c2.http)).code, 404);
  const mo = taoMayDich({ host: '127.0.0.1', cong: { http: 0, https: 0, stun: null, dns: null, quic: null }, nhatKy: taoNhatKy({ nguon: 'c' }), choTaiNhatKyTu: ['::ffff:7f00:1'] });
  const c3 = await mo.batDau(); t.after(() => mo.dung());
  const r = await tai(c3.http);
  assert.equal(r.code, 200);
  const dong = r.d.trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(dong.some((e) => e.loai === 'http'), 'nhật ký trả về là JSONL đọc được');
  assert.equal((await tai(c3.http, null)).code, 400, 'thiếu ?tu= => từ chối');
  const tuongLai = await tai(c3.http, new Date(Date.now() + 3600_000).toISOString());
  assert.ok(!tuongLai.d.includes('"loai":"tcp"'), 'chỉ sự kiện từ thời điểm ?tu= trở đi');
  assert.equal((await tai(c3.http, new Date(Date.now() - 3 * 3600_000).toISOString())).code, 400, 'không lấy lùi quá 2 giờ');
});
