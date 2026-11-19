'use strict';

// Tạo chứng thư TLS tự ký (ECDSA P-256) cho máy đích và proxy HTTPS thử — chỉ dùng node:crypto, không cần openssl,
// chạy giống nhau trên macOS và Windows. CHỈ DÙNG CHO THỬ NGHIỆM M2.
//
// Trình duyệt thử chấp nhận chứng thư này qua cờ `--ignore-certificate-errors-spki-list=<spkiSha256>` (chỉ đúng khóa
// này, không tắt kiểm chứng thư nói chung). spkiSha256 = base64(SHA-256(SubjectPublicKeyInfo DER)).

const crypto = require('node:crypto');
const net = require('node:net');
const { ipv6SangByte } = require('./dia-chi');

// ---- DER tối giản ----
function doDai(n) {
  if (n < 0x80) return Buffer.from([n]);
  const b = [];
  for (let x = n; x > 0; x >>= 8) b.unshift(x & 0xff);
  return Buffer.from([0x80 | b.length, ...b]);
}
const tlv = (tag, noiDung) => Buffer.concat([Buffer.from([tag]), doDai(noiDung.length), noiDung]);
const seq = (...a) => tlv(0x30, Buffer.concat(a));
function soNguyen(buf) {
  let b = buf;
  while (b.length > 1 && b[0] === 0 && !(b[1] & 0x80)) b = b.subarray(1);
  if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]);
  return tlv(0x02, b);
}
function oid(s) {
  const p = s.split('.').map(Number);
  const out = [40 * p[0] + p[1]];
  for (const v of p.slice(2)) {
    const t = [];
    let x = v;
    do { t.unshift(x & 0x7f); x = Math.floor(x / 128); } while (x > 0);
    for (let i = 0; i < t.length - 1; i += 1) t[i] |= 0x80;
    out.push(...t);
  }
  return tlv(0x06, Buffer.from(out));
}
const utf8 = (s) => tlv(0x0c, Buffer.from(s, 'utf8'));
const bitString = (b) => tlv(0x03, Buffer.concat([Buffer.from([0]), b]));
const octet = (b) => tlv(0x04, b);
const tuongMinh = (n, b) => tlv(0xa0 + n, b);
function thoiGian(d) {
  // UTCTime YYMMDDHHMMSSZ (đủ cho năm < 2050)
  const p = (x) => String(x).padStart(2, '0');
  const s = `${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`
    + `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  return tlv(0x17, Buffer.from(s, 'ascii'));
}

const OID = {
  ecdsaSha256: '1.2.840.10045.4.3.2',
  cn: '2.5.4.3',
  san: '2.5.29.17',
  basicConstraints: '2.5.29.19',
};

function tenRieng(cn) {
  return seq(tlv(0x31, seq(oid(OID.cn), utf8(cn))));
}

function ipSangByte(ip) {
  if (net.isIP(ip) === 4) return Buffer.from(ip.split('.').map(Number));
  const b = ipv6SangByte(ip); // hiểu cả "::", IPv4 nhúng "::ffff:1.2.3.4"
  if (b) return b;
  throw new Error(`chung-thu: IP không hợp lệ: ${ip}`);
}

// taoChungThu({ cn, tenMien: ['localhost'], ip: ['127.0.0.1'], soNgay: 30 })
//   -> { certPem, keyPem, spkiSha256 }
function taoChungThu({ cn = 'no1td-thu', tenMien = ['localhost'], ip = ['127.0.0.1', '::1'], soNgay = 30 } = {}) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const algo = seq(oid(OID.ecdsaSha256));
  const bayGio = new Date(Date.now() - 60_000);
  const het = new Date(bayGio.getTime() + soNgay * 86_400_000);
  const ten = [
    ...tenMien.map((d) => tlv(0x82, Buffer.from(d, 'ascii'))),
    ...ip.map((a) => tlv(0x87, ipSangByte(a))),
  ];
  const phanMoRong = tuongMinh(3, seq(
    seq(oid(OID.basicConstraints), tlv(0x01, Buffer.from([0xff])), octet(seq())), // critical, CA:FALSE
    seq(oid(OID.san), octet(seq(...ten))),
  ));
  const tbs = seq(
    tuongMinh(0, soNguyen(Buffer.from([2]))), // v3
    soNguyen(crypto.randomBytes(16)),
    algo,
    tenRieng(cn),
    seq(thoiGian(bayGio), thoiGian(het)),
    tenRieng(cn),
    spki,
    phanMoRong,
  );
  const chuKy = crypto.sign('sha256', tbs, { key: privateKey, dsaEncoding: 'der' });
  const der = seq(tbs, algo, bitString(chuKy));
  const b64 = der.toString('base64').match(/.{1,64}/g).join('\n');
  return {
    certPem: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`,
    keyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    spkiSha256: crypto.createHash('sha256').update(spki).digest('base64'),
  };
}

module.exports = { taoChungThu };
