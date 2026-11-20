'use strict';

// Ba giao thức tối giản cho máy đích M2 (B2). Chỉ đủ để GHI NHẬN ai kết nối và trả lời hợp lệ; không phải bản đầy đủ.
//   STUN (RFC 5389): Binding Request -> Binding Success với XOR-MAPPED-ADDRESS (WebRTC dùng để biết IP công khai).
//   DNS  (RFC 1035): đọc tên truy vấn, trả A/AAAA về máy đích với TTL 0 (không cho lưu đệm => mỗi lần đều hỏi lại).
//   WebSocket (RFC 6455): bắt tay, đọc khung văn bản có mặt nạ, gửi khung văn bản.

const crypto = require('node:crypto');
const net = require('node:net');
const { ipv6SangByte, chuanHoaDiaChi } = require('./dia-chi');

// ---------------------------------------------------------------- STUN
const STUN_MAGIC = 0x2112a442;

function docStun(buf) {
  if (buf.length < 20) return null;
  const kieu = buf.readUInt16BE(0);
  const doDai = buf.readUInt16BE(2);
  if ((kieu & 0xc000) !== 0 || buf.readUInt32BE(4) !== STUN_MAGIC || 20 + doDai > buf.length) return null;
  return { kieu, giaoDich: buf.subarray(8, 20) };
}

// Trả lời Binding Request (0x0001) bằng Binding Success (0x0101) có XOR-MAPPED-ADDRESS = địa chỉ nguồn đã thấy.
function traLoiStun(yeuCau, ip, cong) {
  const diaChi = chuanHoaDiaChi(ip); // IPv4 ánh xạ (mọi cách viết) -> IPv4; bỏ zone
  const v6 = net.isIP(diaChi) === 6;
  const thuocTinh = Buffer.alloc(4 + 4 + (v6 ? 16 : 4));
  thuocTinh.writeUInt16BE(0x0020, 0); // XOR-MAPPED-ADDRESS
  thuocTinh.writeUInt16BE(4 + (v6 ? 16 : 4), 2);
  thuocTinh.writeUInt8(0, 4);
  thuocTinh.writeUInt8(v6 ? 0x02 : 0x01, 5);
  thuocTinh.writeUInt16BE(cong ^ (STUN_MAGIC >>> 16), 6);
  if (v6) {
    const khoa = Buffer.concat([Buffer.from([0x21, 0x12, 0xa4, 0x42]), yeuCau.giaoDich]);
    const ipb = ipv6SangByte(diaChi);
    for (let i = 0; i < 16; i += 1) thuocTinh[8 + i] = ipb[i] ^ khoa[i];
  } else {
    const so = diaChi.split('.').reduce((a, x) => ((a << 8) | Number(x)) >>> 0, 0);
    thuocTinh.writeUInt32BE((so ^ STUN_MAGIC) >>> 0, 8);
  }
  const dau = Buffer.alloc(20);
  dau.writeUInt16BE(0x0101, 0);
  dau.writeUInt16BE(thuocTinh.length, 2);
  dau.writeUInt32BE(STUN_MAGIC, 4);
  yeuCau.giaoDich.copy(dau, 8);
  return Buffer.concat([dau, thuocTinh]);
}

// Đọc XOR-MAPPED-ADDRESS (dùng trong kiểm thử).
function docDiaChiStun(buf) {
  const giaoDich = buf.subarray(8, 20);
  let i = 20;
  while (i + 4 <= buf.length) {
    const kieu = buf.readUInt16BE(i);
    const dd = buf.readUInt16BE(i + 2);
    if (kieu === 0x0020) {
      const ho = buf.readUInt8(i + 5);
      const cong = buf.readUInt16BE(i + 6) ^ (STUN_MAGIC >>> 16);
      if (ho === 0x01) {
        const so = (buf.readUInt32BE(i + 8) ^ STUN_MAGIC) >>> 0;
        return { ip: [24, 16, 8, 0].map((s) => (so >>> s) & 0xff).join('.'), cong };
      }
      const khoa = Buffer.concat([Buffer.from([0x21, 0x12, 0xa4, 0x42]), giaoDich]);
      const b = Buffer.alloc(16);
      for (let k = 0; k < 16; k += 1) b[k] = buf[i + 8 + k] ^ khoa[k];
      const nhom = [];
      for (let k = 0; k < 16; k += 2) nhom.push(b.readUInt16BE(k).toString(16));
      return { ip: nhom.join(':'), cong };
    }
    i += 4 + dd + ((4 - (dd % 4)) % 4);
  }
  return null;
}

function yeuCauStun() {
  const b = Buffer.alloc(20);
  b.writeUInt16BE(0x0001, 0);
  b.writeUInt32BE(STUN_MAGIC, 4);
  crypto.randomBytes(12).copy(b, 8);
  return b;
}

// ---------------------------------------------------------------- DNS
const KIEU_DNS = { 1: 'A', 28: 'AAAA', 5: 'CNAME', 15: 'MX', 16: 'TXT', 65: 'HTTPS', 64: 'SVCB', 255: 'ANY' };

// Đọc câu hỏi đầu tiên. Trả null nếu gói hỏng (không ném lỗi: gói lạ vẫn được ghi ở tầng trên).
function docDns(buf) {
  if (buf.length < 12) return null;
  const id = buf.readUInt16BE(0);
  const co = buf.readUInt16BE(2);
  if (co & 0x8000) return null; // là câu trả lời, không phải câu hỏi
  if (buf.readUInt16BE(4) < 1) return null;
  const nhan = [];
  let i = 12;
  for (let buoc = 0; buoc < 128; buoc += 1) {
    if (i >= buf.length) return null;
    const n = buf[i];
    if (n === 0) { i += 1; break; }
    if (n & 0xc0) return null; // nén tên trong câu hỏi: không hỗ trợ
    if (i + 1 + n > buf.length) return null;
    nhan.push(buf.toString('latin1', i + 1, i + 1 + n));
    i += 1 + n;
  }
  if (i + 4 > buf.length) return null;
  const kieu = buf.readUInt16BE(i);
  return { id, rd: Boolean(co & 0x0100), ten: nhan.join('.').toLowerCase(), kieu, tenKieu: KIEU_DNS[kieu] || String(kieu), hetCauHoi: i + 4 };
}

// Trả lời: A -> ipv4, AAAA -> ipv6 (nếu có), loại khác -> không có bản ghi (NOERROR). TTL 0.
// khongTonTai: trả NXDOMAIN (không bản ghi) — dùng cho tên NGOÀI vùng thử khi máy đích chỉ trả lời vùng thử.
function traLoiDns(buf, cauHoi, { ipv4 = null, ipv6 = null, khongTonTai = false } = {}) {
  const cauHoiGoc = buf.subarray(12, cauHoi.hetCauHoi);
  const traLoi = [];
  const banGhi = (kieu, du) => {
    const b = Buffer.alloc(12);
    b.writeUInt16BE(0xc00c, 0); // con trỏ tới tên ở câu hỏi
    b.writeUInt16BE(kieu, 2);
    b.writeUInt16BE(1, 4); // IN
    b.writeUInt32BE(0, 6); // TTL 0
    b.writeUInt16BE(du.length, 10);
    traLoi.push(Buffer.concat([b, du]));
  };
  if (!khongTonTai && cauHoi.kieu === 1 && ipv4) banGhi(1, Buffer.from(ipv4.split('.').map(Number)));
  if (!khongTonTai && cauHoi.kieu === 28 && ipv6) banGhi(28, ipv6SangByte(ipv6));
  const dau = Buffer.alloc(12);
  dau.writeUInt16BE(cauHoi.id, 0);
  dau.writeUInt16BE(0x8400 | (cauHoi.rd ? 0x0100 : 0) | (khongTonTai ? 3 : 0), 2); // QR + AA (+RD) (+RCODE 3 = NXDOMAIN)
  dau.writeUInt16BE(1, 4);
  dau.writeUInt16BE(traLoi.length, 6);
  return Buffer.concat([dau, cauHoiGoc, ...traLoi]);
}

function cauHoiDns(ten, kieu = 1) {
  const dau = Buffer.alloc(12);
  dau.writeUInt16BE(crypto.randomBytes(2).readUInt16BE(0), 0);
  dau.writeUInt16BE(0x0100, 2);
  dau.writeUInt16BE(1, 4);
  const phan = ten.split('.').map((s) => Buffer.concat([Buffer.from([s.length]), Buffer.from(s, 'latin1')]));
  const duoi = Buffer.alloc(5);
  duoi.writeUInt16BE(kieu, 1);
  duoi.writeUInt16BE(1, 3);
  return Buffer.concat([dau, ...phan, duoi]);
}

// ---------------------------------------------------------------- WebSocket
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function chapNhanWs(khoa) {
  return crypto.createHash('sha1').update(khoa + WS_GUID).digest('base64');
}

function khungVanBan(chu) {
  const du = Buffer.from(chu, 'utf8');
  if (du.length > 65535) throw new Error('khung quá dài');
  const dau = du.length < 126 ? Buffer.from([0x81, du.length]) : Buffer.from([0x81, 126, du.length >> 8, du.length & 0xff]);
  return Buffer.concat([dau, du]);
}

// Bộ đọc khung: nạp dữ liệu từng phần, gọi onKhung({ opcode, du }) cho mỗi khung đủ.
function boDocKhungWs(onKhung) {
  let dem = Buffer.alloc(0);
  return (phan) => {
    dem = Buffer.concat([dem, phan]);
    for (;;) {
      if (dem.length < 2) return;
      const opcode = dem[0] & 0x0f;
      const coMat = Boolean(dem[1] & 0x80);
      let dd = dem[1] & 0x7f;
      let i = 2;
      if (dd === 126) { if (dem.length < 4) return; dd = dem.readUInt16BE(2); i = 4; }
      else if (dd === 127) { if (dem.length < 10) return; dd = Number(dem.readBigUInt64BE(2)); i = 10; }
      if (dd > 1 << 20) throw new Error('khung WebSocket quá lớn');
      const mat = coMat ? dem.subarray(i, i + 4) : null;
      if (coMat) i += 4;
      if (dem.length < i + dd) return;
      const du = Buffer.from(dem.subarray(i, i + dd));
      if (mat) for (let k = 0; k < du.length; k += 1) du[k] ^= mat[k % 4];
      dem = dem.subarray(i + dd);
      onKhung({ opcode, du });
    }
  };
}

module.exports = {
  docStun, traLoiStun, docDiaChiStun, yeuCauStun,
  docDns, traLoiDns, cauHoiDns,
  chapNhanWs, khungVanBan, boDocKhungWs,
};
