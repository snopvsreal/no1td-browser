'use strict';

// Kiểm thử thuần Node cho bộ công cụ đo M2 (tools/test-net, bước B2). Chạy mọi thứ trên 127.0.0.1 / [::1] với cổng ngẫu nhiên:
// máy đích, proxy thử (HTTP, HTTPS-tới-proxy, SOCKS5), bẫy loopback. Kiểm: mỗi loại lưu lượng được GHI với đúng IP nguồn và
// mã thử; xác thực proxy đúng/sai/thiếu; nhật ký không bao giờ chứa mật khẩu.

const test = require('node:test');
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const tls = require('node:tls');
const crypto = require('node:crypto');

const { taoNhatKy, chuanHoaDiaChi, phanNhom, layMaThu } = require('../../tools/test-net/lib/nhat-ky');
const { phanTichDiaChi } = require('../../tools/test-net/lib/dia-chi');
const { taoChungThu } = require('../../tools/test-net/lib/chung-thu');
const g = require('../../tools/test-net/lib/giao-thuc');
const { taoMayDich } = require('../../tools/test-net/may-dich');
const { taoProxy, kiemTraBasic, layDangNhap } = require('../../tools/test-net/proxy-thu');
const { taoBayLoopback } = require('../../tools/test-net/bay-loopback');

const choDen = async (dieuKien, ms = 3000) => {
  const het = Date.now() + ms;
  while (Date.now() < het) { if (dieuKien()) return true; await new Promise((r) => setTimeout(r, 20)); }
  return false;
};
const layHttp = (url, opts = {}) => new Promise((resolve, reject) => {
  const mod = url.startsWith('https:') ? https : http;
  mod.get(url, opts, (res) => { let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ code: res.statusCode, than: d })); }).on('error', reject);
});
const guiUdp = (cong, du, host = '127.0.0.1') => new Promise((resolve, reject) => {
  const s = dgram.createSocket(net.isIP(host) === 6 ? 'udp6' : 'udp4');
  const t = setTimeout(() => { s.close(); resolve(null); }, 2000);
  s.on('message', (m) => { clearTimeout(t); s.close(); resolve(m); });
  s.on('error', (e) => { clearTimeout(t); s.close(); reject(e); });
  s.send(du, cong, host);
});

// ---------------------------------------------------------------- thư viện
test('dia-chi: mọi cách viết của cùng một địa chỉ về một dạng chuẩn; phân nhóm đúng (B.4)', () => {
  const cung = [
    ['::ffff:192.168.1.5', '::ffff:c0a8:105', '0:0:0:0:0:ffff:c0a8:0105', '[::ffff:192.168.1.5]', '192.168.1.5'],
    ['::1', '0:0:0:0:0:0:0:1', '[::1]', '0000::0001'],
    ['2001:db8:40e1:e7e8:c8e3:2894:13d3:9e3a', '2001:0DB8:40E1:E7E8:C8E3:2894:13D3:9E3A'],
    ['2001:db8::1:0:0:1', '2001:db8:0:0:1:0:0:1', '2001:0db8:0000:0000:0001:0000:0000:0001'], // RFC 5952: rút gọn chuỗi 0 đầu tiên
  ];
  for (const nhom of cung) {
    const chuan = nhom.map(chuanHoaDiaChi);
    assert.ok(chuan.every((c) => c === chuan[0]), `${nhom.join(' | ')} -> ${chuan.join(' | ')}`);
  }
  assert.deepEqual(phanTichDiaChi('fe80::1%eth0'), { ip: 'fe80::1', zone: 'eth0', ho: 6 });
  const ca = { '127.0.0.1': 'loopback', '::ffff:7f00:1': 'loopback', '0:0:0:0:0:0:0:1': 'loopback', '192.168.1.5': 'lan',
    '::ffff:c0a8:105': 'lan', '10.1.2.3': 'lan', '172.16.0.1': 'lan', '172.32.0.1': 'public', '100.64.0.1': 'lan',
    '169.254.1.1': 'link-local', 'fe80::1': 'link-local', 'febf::1': 'link-local', 'fec0::1': 'public',
    'fd00::1': 'lan', 'fc00::1': 'lan', '8.8.8.8': 'public', '2001:4860::8888': 'public', '::': 'unknown', 'rac': 'unknown' };
  for (const [ip, nhom] of Object.entries(ca)) assert.equal(phanNhom(ip), nhom, ip);
});

test('nhat-ky: mã thử an toàn; từ chối trường giống bí mật; che giá trị bí mật ở mọi trường; chỉ ghi trong .spike-data', (t) => {
  assert.equal(layMaThu('/t/abc-12?r=x'), 'abc-12');
  assert.equal(layMaThu('/ws?ma=x_y'), 'x_y');
  assert.equal(layMaThu('/t/<script>'), null);
  assert.equal(layMaThu('/khac'), null);
  assert.throws(() => taoNhatKy({ tep: path.join(os.tmpdir(), 'ngoai.jsonl'), nguon: 'thu' }), /\.spike-data/);
  assert.throws(() => taoNhatKy({ tep: path.join(__dirname, '..', '..', 'docs', 'lo.jsonl'), nguon: 'thu' }), /\.spike-data/);
  const thuMuc = fs.mkdtempSync(path.join(__dirname, '..', '..', '.spike-data', 'kiem-thu-'));
  t.after(() => fs.rmSync(thuMuc, { recursive: true, force: true }));
  const tep = path.join(thuMuc, 'a.jsonl');
  const BI_MAT = 'MatKhauGia-123456';
  const nk = taoNhatKy({ tep, nguon: 'thu', anGiaTri: [BI_MAT, 'ab'] });
  nk.ghi('http', { ip: '::ffff:192.168.1.9', ma: 'm1' });
  nk.ghi('proxy', { ip: 'fe80::1%12', dich: `${BI_MAT}.vi-du:443`, ds: [`x${BI_MAT}y`], ab: 'ab-giu-nguyen' });
  assert.throws(() => nk.ghi('proxy', { matKhau: 'x' }), /bí mật/);
  assert.throws(() => nk.ghi('proxy', { chiTiet: { proxyAuthorization: 'x' } }), /bí mật/);
  nk.dong();
  const tho = fs.readFileSync(tep, 'utf8');
  assert.ok(!tho.includes(BI_MAT), 'giá trị bí mật không được xuất hiện trong tệp');
  const dong = tho.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(dong.length, 2);
  assert.deepEqual([dong[0].ip, dong[0].nhom, dong[0].ma, dong[0].nguon], ['192.168.1.9', 'lan', 'm1', 'thu']);
  assert.deepEqual([dong[1].ip, dong[1].zone, dong[1].dich, dong[1].ds[0], dong[1].ab], ['fe80::1', '12', '[ĐÃ ẨN].vi-du:443', 'x[ĐÃ ẨN]y', 'ab-giu-nguyen']);
});

test('nhat-ky: liên kết (junction/symlink) trong .spike-data trỏ ra ngoài => từ chối; tệp đích là liên kết => từ chối', (t) => {
  const spike = path.join(__dirname, '..', '..', '.spike-data');
  fs.mkdirSync(spike, { recursive: true });
  const ngoai = fs.mkdtempSync(path.join(os.tmpdir(), 'no1td-ngoai-'));
  const lienKet = path.join(spike, `lien-ket-${process.pid}`);
  const tepLienKet = path.join(spike, `tep-lien-ket-${process.pid}.jsonl`);
  t.after(() => {
    for (const p of [lienKet, tepLienKet]) { try { fs.unlinkSync(p); } catch { try { fs.rmdirSync(p); } catch { /* không có */ } } }
    fs.rmSync(ngoai, { recursive: true, force: true });
  });
  fs.symlinkSync(ngoai, lienKet, 'junction');
  assert.throws(() => taoNhatKy({ tep: path.join(lienKet, 'a.jsonl'), nguon: 'thu' }), /\.spike-data/);
  assert.ok(!fs.existsSync(path.join(ngoai, 'a.jsonl')), 'không được tạo tệp ở ngoài');
  let coSymlinkTep = true;
  try { fs.symlinkSync(path.join(ngoai, 'b.jsonl'), tepLienKet, 'file'); } catch { coSymlinkTep = false; } // Windows cần quyền
  if (coSymlinkTep) assert.throws(() => taoNhatKy({ tep: tepLienKet, nguon: 'thu' }), /\.spike-data/);
  if (process.platform === 'win32') {
    const hoa = path.join(spike.toUpperCase(), `hoa-${process.pid}.jsonl`);
    t.after(() => fs.rmSync(hoa, { force: true }));
    const nk = taoNhatKy({ tep: hoa, nguon: 'thu' }); // Windows: khác hoa/thường vẫn là .spike-data
    nk.dong();
  }
});

test('nhat-ky: lỗi ghi tệp (VD đầy đĩa) không ném lỗi, không làm sập; đánh dấu trangThai.loiGhi', (t) => {
  const thuMuc = fs.mkdtempSync(path.join(__dirname, '..', '..', '.spike-data', 'kiem-thu-'));
  t.after(() => fs.rmSync(thuMuc, { recursive: true, force: true }));
  const nk = taoNhatKy({ tep: path.join(thuMuc, 'c.jsonl'), nguon: 'thu' });
  const goc = fs.writeSync;
  const loiGoc = console.error;
  fs.writeSync = () => { const e = new Error('no space left on device'); e.code = 'ENOSPC'; throw e; };
  console.error = () => {};
  try {
    assert.doesNotThrow(() => nk.ghi('tcp', { ip: '127.0.0.1' }));
    assert.doesNotThrow(() => nk.ghi('tcp', { ip: '127.0.0.1' }));
  } finally {
    fs.writeSync = goc;
    console.error = loiGoc;
  }
  assert.match(nk.trangThai.loiGhi, /ENOSPC/);
  assert.equal(nk.suKien.length, 2, 'vẫn giữ sự kiện trong bộ nhớ');
  nk.dong();
});

test('chung-thu: X.509 tự ký hợp lệ, đúng tên/IP, SPKI là SHA-256 của khóa công khai', () => {
  const c = taoChungThu({ tenMien: ['localhost', 'may-dich.test'], ip: ['127.0.0.1', '::1', '192.168.1.20', '2001:db8::7', '::ffff:10.0.0.9'] });
  const x = new crypto.X509Certificate(c.certPem);
  assert.ok(x.verify(x.publicKey));
  assert.match(x.subjectAltName, /DNS:may-dich\.test/);
  assert.match(x.subjectAltName, /IP Address:192\.168\.1\.20/);
  assert.ok(x.checkIP('127.0.0.1'));
  assert.ok(x.checkIP('2001:db8::7'), 'IPv6 trong SAN đúng 16 byte');
  assert.match(x.subjectAltName, /IP Address:0:0:0:0:0:FFFF:A00:9/i, 'IPv6 có IPv4 nhúng mã hóa đúng');
  const spki = x.publicKey.export({ type: 'spki', format: 'der' });
  assert.equal(c.spkiSha256, crypto.createHash('sha256').update(spki).digest('base64'));
});

test('giao-thuc: STUN trả đúng địa chỉ (IPv4, IPv6, IPv4 ánh xạ); DNS đọc tên và trả A với TTL 0', () => {
  const yc = g.docStun(g.yeuCauStun());
  assert.deepEqual(g.docDiaChiStun(g.traLoiStun(yc, '192.168.1.5', 50000)), { ip: '192.168.1.5', cong: 50000 });
  assert.deepEqual(g.docDiaChiStun(g.traLoiStun(yc, '::ffff:10.0.0.7', 1)), { ip: '10.0.0.7', cong: 1 });
  assert.equal(g.docDiaChiStun(g.traLoiStun(yc, '2001:db8::1', 2)).ip, '2001:db8:0:0:0:0:0:1');
  assert.equal(g.docStun(Buffer.from('khong phai stun hop le')), null);
  const q = g.cauHoiDns('AbC.thu.no1td', 1);
  const d = g.docDns(q);
  assert.deepEqual([d.ten, d.tenKieu], ['abc.thu.no1td', 'A']);
  const tl = g.traLoiDns(q, d, { ipv4: '192.168.1.20' });
  assert.equal(tl.readUInt16BE(6), 1); // 1 bản ghi
  assert.equal(tl.readUInt32BE(tl.length - 4 - 2 - 4), 0); // TTL 0
  assert.deepEqual([...tl.subarray(tl.length - 4)], [192, 168, 1, 20]);
  assert.equal(g.traLoiDns(g.cauHoiDns('x.y', 28), g.docDns(g.cauHoiDns('x.y', 28)), { ipv4: '1.2.3.4' }).readUInt16BE(6), 0);
  assert.equal(g.docDns(Buffer.alloc(5)), null);
});

// ---------------------------------------------------------------- máy đích
async function moMayDich(t, opts = {}) {
  const nk = taoNhatKy({ nguon: 'may-dich' });
  const ct = taoChungThu({ tenMien: ['localhost'], ip: ['127.0.0.1', '::1'] });
  const may = taoMayDich({ host: '127.0.0.1', cong: { http: 0, https: 0, stun: 0, dns: 0, quic: 0 }, ipTraLoi: { v4: '127.0.0.1' }, nhatKy: nk, chungThu: ct, ...opts });
  const cong = await may.batDau();
  t.after(() => may.dung());
  return { nk, ct, cong };
}

test('máy đích: HTTP, HTTPS ghi đúng IP nguồn, mã thử, không lưu đệm; phục vụ trang thử và cấu hình', async (t) => {
  const { nk, ct, cong } = await moMayDich(t, { vungDns: 'thu.no1td' });
  const r = await layHttp(`http://127.0.0.1:${cong.http}/t/ma-http-1?r=1`);
  assert.equal(JSON.parse(r.than).ipThay, '127.0.0.1');
  const s = await layHttp(`https://localhost:${cong.https}/t/ma-https-1`, { ca: ct.certPem });
  assert.equal(JSON.parse(s.than).ma, 'ma-https-1');
  const trang = await layHttp(`http://127.0.0.1:${cong.http}/trang-thu?ma=abc`);
  assert.match(trang.than, /trang-thu\.js/);
  const ch = JSON.parse((await layHttp(`http://127.0.0.1:${cong.http}/cau-hinh.json`)).than);
  assert.deepEqual(ch, { congStun: cong.stun, congHttp: cong.http, vungDns: 'thu.no1td' });
  const e = nk.suKien;
  assert.ok(e.some((x) => x.loai === 'http' && x.dich === 'http' && x.ma === 'ma-http-1' && x.ip === '127.0.0.1' && x.nhom === 'loopback'));
  assert.ok(e.some((x) => x.loai === 'http' && x.dich === 'https' && x.ma === 'ma-https-1'));
  assert.ok(e.filter((x) => x.loai === 'tcp').length >= 2, 'mỗi kết nối TCP được ghi riêng');
});

test('máy đích: yêu cầu/gói hỏng KHÔNG làm sập tiến trình; yêu cầu sau đó vẫn được ghi', async (t) => {
  const { nk, cong } = await moMayDich(t);
  const guiTho = (du) => new Promise((resolve) => {
    const s = net.connect(cong.http, '127.0.0.1', () => s.write(du));
    s.on('data', () => {}); s.on('close', resolve); s.on('error', resolve);
    setTimeout(() => { s.destroy(); resolve(); }, 1500);
  });
  await guiTho('GET http://[sai HTTP/1.1\r\nHost: x\r\n\r\n'); // URL tuyệt đối hỏng
  await guiTho('RAC RAC RAC\r\n\r\n'); // dòng yêu cầu hỏng
  await guiTho(`GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\n\r\n\x81\xff\xff\xff\xff\xff\xff\xff\xff\xff`); // khung quá lớn
  await guiUdp(cong.stun, crypto.randomBytes(40));
  await guiUdp(cong.dns, Buffer.from([0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0x3f, 0x41])); // nhãn DNS cụt
  const r = await layHttp(`http://127.0.0.1:${cong.http}/t/sau-goi-hong`);
  assert.equal(JSON.parse(r.than).ma, 'sau-goi-hong');
  assert.ok(nk.suKien.some((x) => x.loai === 'http' && x.ma === 'sau-goi-hong'));
  assert.ok(nk.suKien.filter((x) => x.loai === 'tcp').length >= 4, 'mọi kết nối hỏng vẫn được ghi ở mức TCP');
  assert.ok(nk.suKien.some((x) => x.loai === 'stun' && x.hopLe === false));
  assert.ok(nk.suKien.some((x) => x.loai === 'dns' && x.hong === true));
});

test('máy đích nghe "::" (hai ngăn xếp): ghi đúng cả client IPv4 và IPv6', async (t) => {
  const nk = taoNhatKy({ nguon: 'may-dich' });
  const may = taoMayDich({ host: '::', cong: { http: 0, https: 0, stun: 0, dns: null, quic: null }, nhatKy: nk });
  let cong;
  try { cong = await may.batDau(); } catch (err) { t.skip(`máy không mở được "::": ${err.code}`); return; }
  t.after(() => may.dung());
  await layHttp(`http://127.0.0.1:${cong.http}/t/hai-ngan-v4`);
  let coV6 = true;
  try { await layHttp(`http://[::1]:${cong.http}/t/hai-ngan-v6`); } catch { coV6 = false; }
  const v4 = nk.suKien.find((x) => x.loai === 'http' && x.ma === 'hai-ngan-v4');
  assert.equal(v4.ip, '127.0.0.1', 'IPv4 ánh xạ phải ghi thành IPv4');
  if (coV6) assert.equal(nk.suKien.find((x) => x.loai === 'http' && x.ma === 'hai-ngan-v6').ip, '::1');
  const stun = await guiUdp(cong.stun, g.yeuCauStun());
  assert.equal(g.docDiaChiStun(stun).ip, '127.0.0.1', 'STUN trả IPv4 cho client IPv4 qua socket hai ngăn xếp');
});

test('máy đích: WebSocket bắt tay, tin nhắn có mã được ghi và trả về IP đã thấy', async (t) => {
  const { nk, cong } = await moMayDich(t);
  const khoa = crypto.randomBytes(16).toString('base64');
  const s = net.connect(cong.http, '127.0.0.1');
  t.after(() => s.destroy());
  let nhan = Buffer.alloc(0);
  s.on('data', (d) => { nhan = Buffer.concat([nhan, d]); });
  await new Promise((r) => s.once('connect', r));
  s.write(`GET /ws?ma=ma-ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${khoa}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
  assert.ok(await choDen(() => nhan.includes('\r\n\r\n')));
  assert.match(nhan.toString(), new RegExp(`Sec-WebSocket-Accept: ${g.chapNhanWs(khoa).replace(/[+/]/g, '\\$&')}`));
  nhan = Buffer.alloc(0);
  const du = Buffer.from('ma-ws-7');
  const mat = crypto.randomBytes(4);
  const coMat = Buffer.from(du.map((b, i) => b ^ mat[i % 4]));
  s.write(Buffer.concat([Buffer.from([0x81, 0x80 | du.length]), mat, coMat]));
  assert.ok(await choDen(() => nhan.length > 2));
  assert.equal(JSON.parse(nhan.subarray(2).toString()).ipThay, '127.0.0.1');
  assert.ok(nk.suKien.some((x) => x.loai === 'ws' && x.suKien === 'mo' && x.ma === 'ma-ws'));
  assert.ok(nk.suKien.some((x) => x.loai === 'ws' && x.suKien === 'tin' && x.ma === 'ma-ws-7'));
});

test('máy đích: STUN trả địa chỉ nguồn; DNS UDP + TCP ghi tên và trả A; UDP/443-bẫy ghi gói; trang gửi ICE được ghi', async (t) => {
  const { nk, cong } = await moMayDich(t);
  const stun = await guiUdp(cong.stun, g.yeuCauStun());
  assert.equal(g.docDiaChiStun(stun).ip, '127.0.0.1');
  const dns = await guiUdp(cong.dns, g.cauHoiDns('ngau-nhien-1.thu.no1td'));
  assert.deepEqual([...dns.subarray(dns.length - 4)], [127, 0, 0, 1]);
  const q = g.cauHoiDns('ngau-nhien-tcp.thu.no1td');
  const dd = Buffer.alloc(2); dd.writeUInt16BE(q.length);
  const s = net.connect(cong.dns, '127.0.0.1'); t.after(() => s.destroy());
  let tl = Buffer.alloc(0); s.on('data', (d) => { tl = Buffer.concat([tl, d]); });
  s.write(Buffer.concat([dd, q]));
  assert.ok(await choDen(() => tl.length > 2 && tl.length >= 2 + tl.readUInt16BE(0)));
  await guiUdp(cong.quic, Buffer.from('gói giả QUIC'));
  await new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: cong.http, method: 'POST', path: '/ice', headers: { 'Content-Type': 'application/json' } }, (res) => { res.resume(); res.on('end', resolve); });
    r.on('error', reject);
    r.end(JSON.stringify({ ma: 'ma-ice', ungVien: ['candidate:1 1 udp 1 192.168.1.9 5000 typ host'] }));
  });
  assert.ok(await choDen(() => nk.suKien.some((x) => x.loai === 'udp')));
  const e = nk.suKien;
  assert.ok(e.some((x) => x.loai === 'stun' && x.hopLe && x.ip === '127.0.0.1'));
  assert.ok(e.some((x) => x.loai === 'dns' && x.giaoThuc === 'udp' && x.ten === 'ngau-nhien-1.thu.no1td' && x.kieu === 'A'));
  assert.ok(e.some((x) => x.loai === 'dns' && x.giaoThuc === 'tcp' && x.ten === 'ngau-nhien-tcp.thu.no1td'));
  assert.ok(e.some((x) => x.loai === 'udp' && x.doDai > 0));
  assert.ok(e.some((x) => x.loai === 'ice' && x.ma === 'ma-ice' && x.ungVien.length === 1));
});

// ---------------------------------------------------------------- proxy thử
const DANG_NHAP = { ten: 'thu-abc', matKhau: `MK-${crypto.randomBytes(9).toString('hex')}` };
const basic = (ten, mk) => `Basic ${Buffer.from(`${ten}:${mk}`).toString('base64')}`;

test('proxy: kiểm tra Basic đúng / sai / thiếu / hỏng', () => {
  assert.equal(kiemTraBasic(basic(DANG_NHAP.ten, DANG_NHAP.matKhau), DANG_NHAP), 'dung');
  assert.equal(kiemTraBasic(basic(DANG_NHAP.ten, 'sai'), DANG_NHAP), 'sai');
  assert.equal(kiemTraBasic(undefined, DANG_NHAP), 'thieu');
  assert.equal(kiemTraBasic('Bearer x', DANG_NHAP), 'sai');
  assert.equal(kiemTraBasic('Basic !!!', DANG_NHAP), 'sai');
});

// Gửi CONNECT qua một socket đã mở (TCP hoặc TLS), trả về dòng trạng thái và socket.
function guiConnect(s, dich, auth) {
  return new Promise((resolve, reject) => {
    let d = '';
    const onData = (c) => {
      d += c.toString('latin1');
      if (d.includes('\r\n\r\n')) { s.off('data', onData); resolve(d.split('\r\n')[0]); }
    };
    s.on('data', onData);
    s.once('error', reject);
    s.write(`CONNECT ${dich} HTTP/1.1\r\nHost: ${dich}\r\n${auth ? `Proxy-Authorization: ${auth}\r\n` : ''}\r\n`);
  });
}

async function moProxy(t, loai, extra = {}) {
  const nk = taoNhatKy({ nguon: `proxy-${loai}` });
  const ct = loai === 'https' ? taoChungThu({ tenMien: ['localhost'], ip: ['127.0.0.1'] }) : null;
  const p = taoProxy({ loai, host: '127.0.0.1', cong: 0, dangNhap: DANG_NHAP, nhatKy: nk, chungThu: ct, ...extra });
  const cong = await p.batDau();
  t.after(() => p.dung());
  return { nk, ct, cong, p };
}

const khongLoMatKhau = (...nhatKy) => {
  for (const nk of nhatKy) assert.ok(!JSON.stringify(nk.suKien).includes(DANG_NHAP.matKhau), 'mật khẩu xuất hiện trong nhật ký');
};

test('proxy HTTP: CONNECT thiếu/sai mật khẩu => 407; đúng => đường hầm tới máy đích; URL tuyệt đối đi qua được', async (t) => {
  const dich = await moMayDich(t);
  const { nk, cong } = await moProxy(t, 'http');
  const mo = () => { const s = net.connect(cong, '127.0.0.1'); t.after(() => s.destroy()); return s; };
  assert.match(await guiConnect(mo(), `127.0.0.1:${dich.cong.http}`, null), / 407 /);
  assert.match(await guiConnect(mo(), `127.0.0.1:${dich.cong.http}`, basic(DANG_NHAP.ten, 'sai')), / 407 /);
  const s = mo();
  assert.match(await guiConnect(s, `127.0.0.1:${dich.cong.http}`, basic(DANG_NHAP.ten, DANG_NHAP.matKhau)), / 200 /);
  let tl = '';
  s.on('data', (c) => { tl += c; });
  s.write(`GET /t/qua-proxy-http HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
  assert.ok(await choDen(() => tl.includes('qua-proxy-http')));
  const tuyetDoi = await layHttp(`http://127.0.0.1:${cong}/`, { path: `http://127.0.0.1:${dich.cong.http}/t/url-tuyet-doi`, headers: { 'Proxy-Authorization': basic(DANG_NHAP.ten, DANG_NHAP.matKhau) } });
  assert.equal(JSON.parse(tuyetDoi.than).ma, 'url-tuyet-doi');
  const khongXacThuc = await layHttp(`http://127.0.0.1:${cong}/`, { path: `http://127.0.0.1:${dich.cong.http}/t/khong-xt` });
  assert.equal(khongXacThuc.code, 407);
  assert.ok(!dich.nk.suKien.some((x) => x.ma === 'khong-xt'), 'yêu cầu chưa xác thực không được tới máy đích');
  const connect = nk.suKien.filter((x) => x.suKien === 'connect');
  assert.deepEqual(connect.map((x) => x.xacThuc), ['thieu', 'sai', 'dung']);
  assert.ok(connect.slice(0, 2).every((x) => x.dich === undefined && x.doDaiDich > 0), 'CONNECT chưa xác thực không ghi đích');
  assert.ok(dich.nk.suKien.some((x) => x.loai === 'http' && x.ma === 'qua-proxy-http'));
  khongLoMatKhau(nk, dich.nk);
});

test('proxy HTTPS-tới-proxy: TLS tới proxy rồi CONNECT; sai mật khẩu => 407', async (t) => {
  const dich = await moMayDich(t);
  const { nk, ct, cong } = await moProxy(t, 'https');
  const moTls = () => new Promise((resolve, reject) => {
    const s = tls.connect({ port: cong, host: '127.0.0.1', ca: ct.certPem, servername: 'localhost' }, () => resolve(s));
    s.once('error', reject);
    t.after(() => s.destroy());
  });
  const s1 = await moTls();
  assert.ok(s1.authorized, 'chứng thư proxy kiểm được bằng CA thử');
  assert.match(await guiConnect(s1, `127.0.0.1:${dich.cong.http}`, basic('khac', DANG_NHAP.matKhau)), / 407 /);
  const s2 = await moTls();
  assert.match(await guiConnect(s2, `127.0.0.1:${dich.cong.http}`, basic(DANG_NHAP.ten, DANG_NHAP.matKhau)), / 200 /);
  let tl = '';
  s2.on('data', (c) => { tl += c; });
  s2.write('GET /t/qua-proxy-https HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
  assert.ok(await choDen(() => tl.includes('qua-proxy-https')));
  khongLoMatKhau(nk, dich.nk);
});

// Bắt tay SOCKS5; trả về mảng các phản hồi theo bước.
function socks5(cong, { phuongThuc = [2], ten = DANG_NHAP.ten, matKhau = DANG_NHAP.matKhau, host, congDich }) {
  return new Promise((resolve, reject) => {
    const s = net.connect(cong, '127.0.0.1');
    const ketQua = { s, phan: [] };
    let buoc = 0;
    s.on('data', (d) => {
      ketQua.phan.push([...d]);
      if (buoc === 0) {
        if (d[1] !== 2) { resolve(ketQua); return; }
        buoc = 1;
        const u = Buffer.from(ten); const p = Buffer.from(matKhau);
        s.write(Buffer.concat([Buffer.from([1, u.length]), u, Buffer.from([p.length]), p]));
      } else if (buoc === 1) {
        if (d[1] !== 0) { resolve(ketQua); return; }
        buoc = 2;
        const h = Buffer.from(host);
        const c = Buffer.alloc(2); c.writeUInt16BE(congDich);
        s.write(Buffer.concat([Buffer.from([5, 1, 0, 3, h.length]), h, c]));
      } else if (buoc === 2) {
        buoc = 3;
        resolve(ketQua);
      }
    });
    s.on('error', reject);
    s.on('close', () => resolve(ketQua));
    s.write(Buffer.from([5, phuongThuc.length, ...phuongThuc]));
  });
}

test('proxy SOCKS5: không đề nghị mật khẩu => từ chối; sai => từ chối; đúng => CONNECT theo tên, proxy tự phân giải', async (t) => {
  const dich = await moMayDich(t);
  const { nk, cong } = await moProxy(t, 'socks5');
  const r1 = await socks5(cong, { phuongThuc: [0], host: 'localhost', congDich: dich.cong.http });
  assert.deepEqual(r1.phan[0], [5, 0xff]);
  r1.s.destroy();
  const r2 = await socks5(cong, { matKhau: 'sai', host: 'localhost', congDich: dich.cong.http });
  assert.deepEqual(r2.phan[1], [1, 1]);
  r2.s.destroy();
  const r3 = await socks5(cong, { host: 'localhost', congDich: dich.cong.http });
  t.after(() => r3.s.destroy());
  assert.equal(r3.phan[2][1], 0, 'CONNECT thành công');
  let tl = '';
  r3.s.on('data', (c) => { tl += c; });
  r3.s.write('GET /t/qua-socks5 HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
  assert.ok(await choDen(() => tl.includes('qua-socks5')));
  assert.ok(nk.suKien.some((x) => x.suKien === 'connect' && x.dich === `localhost:${dich.cong.http}` && x.phanGiaiTaiProxy === true));
  assert.deepEqual(nk.suKien.filter((x) => x.suKien === 'xac-thuc').map((x) => x.xacThuc), ['sai', 'dung']);
  khongLoMatKhau(nk, dich.nk);
});

test('proxy SOCKS5: gói xác thực sai phiên bản (≠ 1) bị từ chối dù tên/mật khẩu đúng', async (t) => {
  const { nk, cong } = await moProxy(t, 'socks5');
  const s = net.connect(cong, '127.0.0.1');
  t.after(() => s.destroy());
  const nhan = [];
  s.on('data', (d) => nhan.push([...d]));
  s.write(Buffer.from([5, 1, 2]));
  assert.ok(await choDen(() => nhan.length === 1));
  const u = Buffer.from(DANG_NHAP.ten); const p = Buffer.from(DANG_NHAP.matKhau);
  s.write(Buffer.concat([Buffer.from([2, u.length]), u, Buffer.from([p.length]), p]));
  assert.ok(await choDen(() => nhan.length === 2));
  assert.deepEqual(nhan[1], [1, 1]);
  assert.ok(nk.suKien.some((x) => x.xacThuc === 'sai-phien-ban'));
});

test('proxy API: nghe ngoài loopback mà không có danh sách nguồn => từ chối; danh sách có IP sai => từ chối', () => {
  const nk = taoNhatKy({ nguon: 'p' });
  assert.throws(() => taoProxy({ loai: 'http', host: '0.0.0.0', dangNhap: DANG_NHAP, nhatKy: nk }), /chiNhanTu/);
  assert.throws(() => taoProxy({ loai: 'http', host: '192.168.1.20', dangNhap: DANG_NHAP, nhatKy: nk }), /chiNhanTu/);
  assert.throws(() => taoProxy({ loai: 'http', host: '0.0.0.0', dangNhap: DANG_NHAP, nhatKy: nk, chiNhanTu: ['192.168.1.300'] }), /IP hợp lệ/);
  assert.doesNotThrow(() => taoProxy({ loai: 'http', host: '0.0.0.0', dangNhap: DANG_NHAP, nhatKy: nk, chiNhanTu: ['::ffff:c0a8:10d'] }));
  assert.doesNotThrow(() => taoProxy({ loai: 'http', host: '::1', dangNhap: DANG_NHAP, nhatKy: nk }));
});

test('máy đích: mở hỏng giữa chừng => đóng hết cổng đã mở rồi mới báo lỗi', async () => {
  const tam = net.createServer();
  await new Promise((r) => tam.listen(0, '127.0.0.1', r));
  const congHttp = tam.address().port;
  await new Promise((r) => tam.close(r));
  const chiem = dgram.createSocket('udp4');
  await new Promise((r) => chiem.bind(0, '127.0.0.1', r));
  try {
    const may = taoMayDich({ host: '127.0.0.1', cong: { http: congHttp, https: 0, stun: chiem.address().port, dns: null, quic: null }, nhatKy: taoNhatKy({ nguon: 'x' }) });
    await assert.rejects(may.batDau(), /EADDRINUSE/);
    const lai = net.createServer();
    await new Promise((resolve, reject) => { lai.once('error', reject); lai.listen(congHttp, '127.0.0.1', resolve); });
    await new Promise((r) => lai.close(r)); // mở lại được cổng HTTP => máy đích đã nhả cổng
  } finally {
    chiem.close();
  }
});

test('proxy: chỉ nhận từ IP cho phép; ngatHet() cắt đường hầm đang mở (mô phỏng proxy chết, ca S5)', async (t) => {
  const chan = await moProxy(t, 'http', { chiNhanTu: ['192.0.2.1'] });
  const s0 = net.connect(chan.cong, '127.0.0.1');
  await new Promise((r) => s0.once('close', r));
  assert.ok(chan.nk.suKien.some((x) => x.suKien === 'tu-choi-nguon' && x.ip === '127.0.0.1'));

  const dich = await moMayDich(t);
  const { cong, p } = await moProxy(t, 'http');
  const s = net.connect(cong, '127.0.0.1');
  t.after(() => s.destroy());
  assert.match(await guiConnect(s, `127.0.0.1:${dich.cong.http}`, basic(DANG_NHAP.ten, DANG_NHAP.matKhau)), / 200 /);
  const dong = new Promise((r) => s.once('close', r));
  p.ngatHet();
  await dong;
});

test('proxy: thông tin đăng nhập giả sinh vào .spike-secrets, giữ nguyên giữa các lần, mỗi tên một cặp', (t) => {
  const thuMuc = fs.mkdtempSync(path.join(os.tmpdir(), 'no1td-bm-'));
  t.after(() => fs.rmSync(thuMuc, { recursive: true, force: true }));
  const a = layDangNhap(thuMuc, 'proxy-1').dangNhap;
  const b = layDangNhap(thuMuc, 'proxy-1').dangNhap;
  const c = layDangNhap(thuMuc, 'proxy-2').dangNhap;
  assert.deepEqual(a, b);
  assert.notEqual(a.matKhau, c.matKhau);
  assert.ok(a.gia === true && a.matKhau.length >= 20);
});

// ---------------------------------------------------------------- NT12: mã thử không lọt vào sản phẩm
test('NT12: không tệp nào trong src/ tham chiếu tools/, spike/, puppeteer, playwright', () => {
  const goc = path.join(__dirname, '..', '..', 'src');
  const tep = [];
  const duyet = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) duyet(p); else if (/\.(c|m)?js$|\.html$/.test(e.name)) tep.push(p); } };
  duyet(goc);
  assert.ok(tep.length > 0);
  const cam = /require\(\s*['"][^'"]*(?:\/tools\/|\/spike\/|puppeteer|playwright)|from\s+['"][^'"]*(?:\/tools\/|\/spike\/|puppeteer|playwright)|src=["'][^"']*(?:tools|spike)\//;
  const vi = tep.filter((p) => cam.test(fs.readFileSync(p, 'utf8'))).map((p) => path.relative(goc, p));
  assert.deepEqual(vi, []);
});

// ---------------------------------------------------------------- bẫy loopback
test('bẫy loopback: ghi kết nối TCP/HTTP và UDP tới 127.0.0.1 (và [::1] nếu máy có)', async (t) => {
  const nk = taoNhatKy({ nguon: 'bay-loopback' });
  const bay = taoBayLoopback({ cong: 0, nhatKy: nk });
  const { cong, ipv6 } = await bay.batDau();
  t.after(() => bay.dung());
  await layHttp(`http://127.0.0.1:${cong}/t/bay-v4`);
  if (ipv6) await layHttp(`http://[::1]:${cong}/t/bay-v6`);
  await guiUdp(cong, Buffer.from('x'));
  assert.ok(await choDen(() => nk.suKien.some((x) => x.loai === 'udp')));
  assert.ok(nk.suKien.some((x) => x.loai === 'http' && x.ma === 'bay-v4' && x.nhom === 'loopback'));
  if (ipv6) assert.ok(nk.suKien.some((x) => x.loai === 'http' && x.ma === 'bay-v6' && x.ip === '::1'));
});

test('bẫy loopback: cổng UDP đã bị chiếm => báo lỗi ngay, không treo', async (t) => {
  const chiem = dgram.createSocket('udp4');
  await new Promise((r) => chiem.bind(0, '127.0.0.1', r));
  t.after(() => chiem.close());
  const bay = taoBayLoopback({ cong: chiem.address().port, nhatKy: taoNhatKy({ nguon: 'bay' }) });
  t.after(() => bay.dung());
  const ketQua = await Promise.race([
    bay.batDau().then(() => 'mo-duoc', (e) => `loi:${e.code}`),
    new Promise((r) => setTimeout(() => r('treo'), 3000)),
  ]);
  assert.match(ketQua, /^loi:/);
  const lai = net.createServer(); // TCP cùng cổng phải được nhả sau khi mở hỏng
  await new Promise((resolve, reject) => { lai.once('error', reject); lai.listen(chiem.address().port, '127.0.0.1', resolve); });
  await new Promise((r) => lai.close(r));
});
