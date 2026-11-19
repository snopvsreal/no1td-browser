'use strict';

// Đọc tệp pcapng (định dạng `pktmon etl2pcap` xuất ra) để đối chiếu lưu lượng đối chứng M2 B2b. Chỉ lấy phần cần:
// thời điểm, IPv4/IPv6 nguồn-đích, TCP/UDP cổng nguồn-đích, cờ TCP SYN, và tên DNS trong gói UDP cổng 53.
// Hỗ trợ: SHB (hai thứ tự byte), IDB (kiểu liên kết, tsresol), EPB, SPB; Ethernet (kể cả VLAN 802.1Q), IP thô (101/228/229).
// Gói không hiểu được thì ĐẾM (khongDocDuoc), không bỏ qua lặng lẽ: nhiều gói không đọc được => bản ghi không đáng tin.

const { byteSangIpv6 } = require('./dia-chi');
const { docDns } = require('./giao-thuc');

const LINK = { ETHERNET: 1, RAW: 101, IPV4: 228, IPV6: 229 };

function docIp(du, i0) {
  if (i0 >= du.length) return null;
  const ver = du[i0] >> 4;
  if (ver === 4) {
    if (i0 + 20 > du.length) return null;
    const ihl = (du[i0] & 0x0f) * 4;
    const proto = du[i0 + 9];
    const src = [...du.subarray(i0 + 12, i0 + 16)].join('.');
    const dst = [...du.subarray(i0 + 16, i0 + 20)].join('.');
    const manh = du.readUInt16BE(i0 + 6) & 0x1fff; // mảnh không phải đầu: không có tiêu đề TCP/UDP
    return { ho: 4, src, dst, proto, i: i0 + ihl, manhSau: manh !== 0 };
  }
  if (ver === 6) {
    if (i0 + 40 > du.length) return null;
    let next = du[i0 + 6];
    const src = byteSangIpv6(du.subarray(i0 + 8, i0 + 24));
    const dst = byteSangIpv6(du.subarray(i0 + 24, i0 + 40));
    let i = i0 + 40;
    let manhSau = false;
    // tiêu đề mở rộng: hop-by-hop 0, routing 43, fragment 44, destination 60
    for (let buoc = 0; buoc < 8 && [0, 43, 44, 60].includes(next); buoc += 1) {
      if (i + 8 > du.length) return null;
      if (next === 44) { manhSau = (du.readUInt16BE(i + 2) & 0xfff8) !== 0; next = du[i]; i += 8; continue; }
      const dai = (du[i + 1] + 1) * 8;
      next = du[i];
      i += dai;
    }
    return { ho: 6, src, dst, proto: next, i, manhSau };
  }
  return null;
}

function docGoi(du, kieuLienKet) {
  let i = 0;
  if (kieuLienKet === LINK.ETHERNET) {
    if (du.length < 14) return null;
    let et = du.readUInt16BE(12);
    i = 14;
    while (et === 0x8100 || et === 0x88a8) { if (du.length < i + 4) return null; et = du.readUInt16BE(i + 2); i += 4; }
    if (et !== 0x0800 && et !== 0x86dd) return { khongPhaiIp: true };
  } else if (![LINK.RAW, LINK.IPV4, LINK.IPV6].includes(kieuLienKet)) {
    return null;
  }
  const ip = docIp(du, i);
  if (!ip) return null;
  const goi = { ho: ip.ho, src: ip.src, dst: ip.dst, giaoThuc: ip.proto === 6 ? 'tcp' : ip.proto === 17 ? 'udp' : ip.proto === 1 || ip.proto === 58 ? 'icmp' : `ip${ip.proto}` };
  if (ip.manhSau || (goi.giaoThuc !== 'tcp' && goi.giaoThuc !== 'udp')) return goi;
  const t = ip.i;
  // TCP/UDP mà tiêu đề tầng vận chuyển bị cắt (không đủ cổng / đủ 8 byte UDP / 14 byte TCP tới cờ) => không đọc được.
  if (t + (goi.giaoThuc === 'udp' ? 8 : 14) > du.length) return null;
  goi.congNguon = du.readUInt16BE(t);
  goi.congDich = du.readUInt16BE(t + 2);
  if (goi.giaoThuc === 'tcp' && t + 14 <= du.length) {
    const co = du[t + 13];
    goi.syn = Boolean(co & 0x02) && !(co & 0x10);
  }
  if (goi.giaoThuc === 'udp' && (goi.congDich === 53 || goi.congNguon === 53) && t + 8 <= du.length) {
    const q = docDns(du.subarray(t + 8));
    if (q) { goi.tenDns = q.ten; goi.kieuDns = q.tenKieu; }
  }
  return goi;
}

// docPcapng(buffer) -> { goi: [{ t (ms epoch), ho, src, dst, giaoThuc, congNguon, congDich, syn, tenDns }], khongDocDuoc, tongGoi, tongKhoi }
function docPcapng(buf) {
  const goi = [];
  let khongDocDuoc = 0;
  let tongGoi = 0; // mọi gói (EPB/SPB), kể cả không phải IP — mẫu số cho tỷ lệ không đọc được
  let tongKhoi = 0;
  let le = true;
  let giaoDien = [];
  let i = 0;
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  while (i + 12 <= buf.length) {
    const kieuTho = buf.readUInt32LE(i);
    if (kieuTho === 0x0a0d0d0a) { // SHB: xác định thứ tự byte
      const magic = buf.readUInt32LE(i + 8);
      if (magic === 0x1a2b3c4d) le = true; else if (magic === 0x4d3c2b1a) le = false; else throw new Error('pcapng: SHB hỏng');
      giaoDien = [];
    }
    const kieu = u32(i);
    const dai = u32(i + 4);
    if (dai < 12 || dai % 4 !== 0 || i + dai > buf.length) throw new Error(`pcapng: khối hỏng tại byte ${i}`);
    if (u32(i + dai - 4) !== dai) throw new Error(`pcapng: độ dài cuối khối không khớp tại byte ${i}`);
    const toiThieu = { 0x00000001: 20, 0x00000006: 32, 0x00000003: 16 }[kieu];
    if (toiThieu && dai < toiThieu) throw new Error(`pcapng: khối kiểu ${kieu} quá ngắn tại byte ${i}`);
    tongKhoi += 1;
    if (kieu === 0x00000001) { // IDB
      const lienKet = u16(i + 8);
      let tsresol = 6; // mặc định micro giây
      let o = i + 16;
      while (o + 4 <= i + dai - 4) {
        const ma = u16(o);
        const dd = u16(o + 2);
        if (ma === 0) break;
        if (ma === 9 && dd >= 1) tsresol = buf[o + 4];
        o += 4 + dd + ((4 - (dd % 4)) % 4);
      }
      giaoDien.push({ lienKet, tsresol });
    } else if (kieu === 0x00000006 || kieu === 0x00000003) { // EPB, SPB
      const epb = kieu === 0x00000006;
      const gd = giaoDien[epb ? u32(i + 8) : 0];
      const capLen = epb ? u32(i + 20) : Math.min(u32(i + 8), dai - 16);
      const batDau = i + (epb ? 28 : 12);
      // dữ liệu gói phải nằm trọn trong khối (không đọc tràn sang khối sau)
      if (batDau + capLen > i + dai - 4) throw new Error(`pcapng: độ dài gói vượt khối tại byte ${i}`);
      let t = null;
      if (epb && gd) {
        const ts = (BigInt(u32(i + 12)) << 32n) | BigInt(u32(i + 16));
        const r = gd.tsresol;
        const moiGiay = r & 0x80 ? 2n ** BigInt(r & 0x7f) : 10n ** BigInt(r);
        t = Number((ts * 1000n) / moiGiay);
      }
      // Gói bị cắt (độ dài ghi < độ dài gốc; pktmon chạy --pkt-size 0 nên lẽ ra không có) => không dùng làm bằng chứng.
      const doDaiGoc = epb ? u32(i + 24) : u32(i + 8);
      const biCat = capLen < doDaiGoc;
      const p = gd && !biCat ? docGoi(buf.subarray(batDau, batDau + capLen), gd.lienKet) : null;
      tongGoi += 1;
      if (!p) khongDocDuoc += 1;
      else if (!p.khongPhaiIp) goi.push({ t, ...p });
    }
    i += dai;
  }
  // Còn byte thừa không đủ một khối: tệp bị cắt (VD pktmon dừng đột ngột) => bằng chứng không trọn, báo lỗi.
  if (i !== buf.length) throw new Error(`pcapng: tệp hỏng/bị cắt, còn ${buf.length - i} byte cuối không thành khối`);
  return { goi, khongDocDuoc, tongGoi, tongKhoi };
}

module.exports = { docPcapng, docGoi, LINK };
