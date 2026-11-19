'use strict';

// Địa chỉ IP cho công cụ đo M2: phân tích đầy đủ IPv6 (kể cả "::", IPv4 nhúng "::ffff:1.2.3.4", dạng hex "::ffff:c0a8:105"),
// đưa về MỘT dạng chuẩn để so khớp chuỗi đáng tin (IP thật của máy thử, phân nhóm loopback/LAN…).
//   IPv4 ánh xạ IPv6 (::ffff:a.b.c.d ở mọi cách viết) -> IPv4 "a.b.c.d"
//   IPv6 khác -> dạng chuẩn RFC 5952 (chữ thường, rút gọn chuỗi 0 dài nhất ≥ 2 nhóm, chuỗi đầu tiên khi bằng nhau)
//   Phần zone ("%eth0", "%12") tách riêng, không mất.

const net = require('node:net');

// Chuỗi IPv6 (không có zone) -> Buffer 16 byte, hoặc null nếu không hợp lệ.
function ipv6SangByte(chuoi) {
  if (net.isIP(chuoi) !== 6) return null;
  let s = chuoi.toLowerCase();
  let duoiV4 = null;
  const m = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (m) { duoiV4 = m[2].split('.').map(Number); s = `${m[1]}0:0`; } // thay IPv4 nhúng bằng 2 nhóm giữ chỗ
  const hai = s.split('::');
  if (hai.length > 2) return null;
  const tach = (x) => (x === '' ? [] : x.split(':'));
  const dau = tach(hai[0]);
  const cuoi = hai.length === 2 ? tach(hai[1]) : [];
  const thieu = 8 - dau.length - cuoi.length;
  if (hai.length === 2 ? thieu < 1 : thieu !== 0) return null;
  const nhom = [...dau, ...Array(hai.length === 2 ? thieu : 0).fill('0'), ...cuoi];
  const out = Buffer.alloc(16);
  for (let i = 0; i < 8; i += 1) {
    if (!/^[0-9a-f]{1,4}$/.test(nhom[i])) return null;
    out.writeUInt16BE(parseInt(nhom[i], 16), i * 2);
  }
  if (duoiV4) duoiV4.forEach((b, i) => { out[12 + i] = b; });
  return out;
}

function byteSangIpv6(b) {
  const nhom = [];
  for (let i = 0; i < 16; i += 2) nhom.push(b.readUInt16BE(i));
  // chuỗi 0 dài nhất (≥ 2), lấy chuỗi đầu tiên khi dài bằng nhau
  let tot = { dau: -1, dai: 0 };
  for (let i = 0; i < 8;) {
    if (nhom[i] !== 0) { i += 1; continue; }
    let j = i;
    while (j < 8 && nhom[j] === 0) j += 1;
    if (j - i > tot.dai) tot = { dau: i, dai: j - i };
    i = j;
  }
  const hex = nhom.map((n) => n.toString(16));
  if (tot.dai < 2) return hex.join(':');
  return `${hex.slice(0, tot.dau).join(':')}::${hex.slice(tot.dau + tot.dai).join(':')}`;
}

// -> { ip: dạng chuẩn ('' nếu không phải IP), zone: string|null, ho: 4|6|0 }
function phanTichDiaChi(goc) {
  if (typeof goc !== 'string') return { ip: '', zone: null, ho: 0 };
  let a = goc.trim();
  if (a.startsWith('[') && a.endsWith(']')) a = a.slice(1, -1);
  let zone = null;
  const k = a.indexOf('%');
  if (k >= 0) { zone = a.slice(k + 1) || null; a = a.slice(0, k); }
  if (net.isIP(a) === 4) return { ip: a.split('.').map(Number).join('.'), zone, ho: 4 };
  const b = ipv6SangByte(a);
  if (!b) return { ip: a.toLowerCase(), zone, ho: 0 };
  const anhXa = b.subarray(0, 10).every((x) => x === 0) && b[10] === 0xff && b[11] === 0xff;
  if (anhXa) return { ip: [...b.subarray(12)].join('.'), zone, ho: 4 };
  return { ip: byteSangIpv6(b), zone, ho: 6 };
}

const chuanHoaDiaChi = (goc) => phanTichDiaChi(goc).ip;

function phanNhom(goc) {
  const { ip, ho } = phanTichDiaChi(goc);
  if (ho === 4) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 127) return 'loopback';
    if (a === 169 && b === 254) return 'link-local';
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'lan';
    if (a === 100 && b >= 64 && b <= 127) return 'lan'; // CGNAT
    if (a === 0) return 'unknown';
    return 'public';
  }
  if (ho === 6) {
    const b = ipv6SangByte(ip);
    if (ip === '::1') return 'loopback';
    if (ip === '::') return 'unknown';
    if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return 'link-local'; // fe80::/10
    if ((b[0] & 0xfe) === 0xfc) return 'lan'; // ULA fc00::/7
    return 'public';
  }
  return 'unknown';
}

module.exports = { ipv6SangByte, byteSangIpv6, phanTichDiaChi, chuanHoaDiaChi, phanNhom };
