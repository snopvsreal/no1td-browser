'use strict';

// Đọc tệp pcapng (định dạng `pktmon etl2pcap` xuất ra) để đối chiếu lưu lượng đối chứng M2 B2b. Chỉ lấy phần cần:
// thời điểm, IPv4/IPv6 nguồn-đích, TCP/UDP cổng nguồn-đích, cờ TCP SYN, và tên DNS trong gói UDP cổng 53.
// Hỗ trợ: SHB (hai thứ tự byte), IDB (kiểu liên kết, tsresol), EPB, SPB; Ethernet (kể cả VLAN 802.1Q), khung dữ liệu 802.11
// + LLC/SNAP (nhãn 105, hoặc nhãn Ethernet mà nội dung là 802.11 — pktmon trên card Wi-Fi), IP thô (101/228/229).
// Gói không hiểu được thì ĐẾM (khongDocDuoc), không bỏ qua lặng lẽ: nhiều gói không đọc được => bản ghi không đáng tin.

const { byteSangIpv6 } = require('./dia-chi');
const { docDns } = require('./giao-thuc');

const LINK = { ETHERNET: 1, RAW: 101, IEEE80211: 105, IPV4: 228, IPV6: 229 };

// Đọc gói IP bắt đầu tại i0. hoMongDoi (4/6, từ loại tầng trên của khung) phải khớp phiên bản trong gói. Kiểm IHL và độ dài
// khai báo nằm trong dữ liệu (byte đệm sau gói được phép) — byte rác không được nhận là IP.
function docIp(du, i0, hoMongDoi = null) {
  if (i0 >= du.length) return null;
  const ver = du[i0] >> 4;
  if (hoMongDoi !== null && ver !== hoMongDoi) return null;
  if (ver === 4) {
    if (i0 + 20 > du.length) return null;
    const ihl = (du[i0] & 0x0f) * 4;
    const tongDai = du.readUInt16BE(i0 + 2);
    if (ihl < 20 || tongDai < ihl || i0 + tongDai > du.length) return null;
    const proto = du[i0 + 9];
    const src = [...du.subarray(i0 + 12, i0 + 16)].join('.');
    const dst = [...du.subarray(i0 + 16, i0 + 20)].join('.');
    const manh = du.readUInt16BE(i0 + 6) & 0x1fff; // mảnh không phải đầu: không có tiêu đề TCP/UDP
    return { ho: 4, src, dst, proto, i: i0 + ihl, het: i0 + tongDai, manhSau: manh !== 0 };
  }
  if (ver === 6) {
    if (i0 + 40 > du.length) return null;
    const het = i0 + 40 + du.readUInt16BE(i0 + 4);
    if (het > du.length) return null;
    let next = du[i0 + 6];
    const src = byteSangIpv6(du.subarray(i0 + 8, i0 + 24));
    const dst = byteSangIpv6(du.subarray(i0 + 24, i0 + 40));
    let i = i0 + 40;
    let manhSau = false;
    // tiêu đề mở rộng: hop-by-hop 0, routing 43, fragment 44, destination 60
    for (let buoc = 0; buoc < 8 && [0, 43, 44, 60].includes(next); buoc += 1) {
      if (i + 8 > het) return null;
      if (next === 44) { manhSau = (du.readUInt16BE(i + 2) & 0xfff8) !== 0; next = du[i]; i += 8; continue; }
      const dai = (du[i + 1] + 1) * 8;
      next = du[i];
      i += dai;
    }
    if (i > het) return null;
    return { ho: 6, src, dst, proto: next, i, het, manhSau };
  }
  return null;
}

// Tháo thẻ VLAN (802.1Q / 802.1ad) sau loại tầng trên et ở vị trí i. Trả { et, i } hoặc null nếu thiếu byte.
function thaoVlan(du, et, i) {
  while (et === 0x8100 || et === 0x88a8) { if (du.length < i + 4) return null; et = du.readUInt16BE(i + 2); i += 4; }
  return { et, i };
}

// Khung Ethernet: trả { et, i } (loại tầng trên, vị trí sau tiêu đề), hoặc null nếu ngắn.
function ethernet(du) {
  if (du.length < 14) return null;
  return thaoVlan(du, du.readUInt16BE(12), 14);
}

// Khung 802.11. Trả:
//   null            — không phải khung DỮ LIỆU 802.11 (phiên bản 0, kiểu dữ liệu);
//   { hong: true }  — có dạng khung dữ liệu nhưng không đọc được an toàn: thiếu byte tiêu đề, mã hóa, phân mảnh 802.11
//                     (More Fragments hoặc số mảnh ≠ 0), A-MSDU, LLC không phải SNAP aa aa 03 00 00 00;
//   { khongTai: true } — kiểu con "không dữ liệu" (Null, QoS Null…) với tiêu đề đủ;
//   { et, i }       — loại tầng trên (đã tháo VLAN) và vị trí bắt đầu gói tầng trên.
const SNAP = Buffer.from([0xaa, 0xaa, 0x03, 0x00, 0x00, 0x00]);
function wifi(du) {
  if (du.length < 2) return null;
  const fc0 = du[0];
  const fc1 = du[1];
  if ((fc0 & 0x03) !== 0 || (fc0 & 0x0c) !== 0x08) return null; // phiên bản 0, kiểu dữ liệu
  const qos = Boolean(fc0 & 0x80);
  let dai = 24;
  if ((fc1 & 0x03) === 0x03) dai += 6; // ToDS + FromDS: có địa chỉ thứ 4
  const viTriQos = dai;
  if (qos) dai += 2;
  if (qos && (fc1 & 0x80)) dai += 4; // HT Control (Order + QoS)
  if (du.length < dai) return { hong: true }; // kiểm đủ tiêu đề TRƯỚC mọi kết luận khác
  if (fc1 & 0x40) return { hong: true }; // được bảo vệ (mã hóa)
  if ((fc1 & 0x04) || (du.readUInt16LE(22) & 0x000f) !== 0) return { hong: true }; // phân mảnh 802.11
  if (fc0 & 0x40) return { khongTai: true };
  if (qos && (du[viTriQos] & 0x80)) return { hong: true }; // A-MSDU: tải là các khung con, không đọc
  if (du.length < dai + 8 || !du.subarray(dai, dai + 6).equals(SNAP)) return { hong: true };
  const v = thaoVlan(du, du.readUInt16BE(dai + 6), dai + 8);
  return v || { hong: true };
}

const laIp = (et) => et === 0x0800 || et === 0x86dd;

// Kiểu khung THẬT của một giao diện mang nhãn Ethernet: pktmon trên một số card Wi-Fi (đã gặp: Ugreen WIFI6 USB, B2b
// 19/11/2026) ghi khung 802.11 nhưng gắn nhãn Ethernet. Quyết định cho CẢ giao diện, không đoán từng gói:
//   - "phiếu" của một cách đọc = gói đọc TRỌN VẸN ra IP + cổng TCP/UDP theo cách đó (docGoi đầy đủ, không chỉ EtherType;
//     mảnh IP sau, ICMP… không có cổng nên không bỏ phiếu);
//   - gói đọc trọn vẹn được theo CẢ HAI cách là mơ hồ: không bỏ phiếu, và luôn bị đếm là không đọc được (xem docGoi);
//   - chỉ chọn một cách khi cách kia KHÔNG có phiếu nào; cả hai cùng có phiếu => lẫn lộn => ném lỗi (bản ghi không đáng tin);
//   - không có phiếu nào => 'khong-ro': mọi gói của giao diện bị đếm là không đọc được (không đọc được IP theo cách nào cả,
//     nên không có bằng chứng; đếm để báo cáo thấy rõ thay vì lặng lẽ coi là "không phải IP").
// Giới hạn còn lại: khung 802.11 KHÔNG đọc được (mã hóa, A-MSDU…) mà byte của nó tình cờ đọc trọn vẹn thành IP theo Ethernet
// sẽ bị chọn Ethernet nếu giao diện không có khung 802.11 đọc được nào; để thành bằng chứng giả nó còn phải khớp đúng IP,
// cổng nguồn và cổng đích của một mục đối chứng.
function kieuKhungGiaoDien(dsDuLieu) {
  let eth = 0;
  let w = 0;
  for (const du of dsDuLieu) {
    const e = coCong(docGoi(du, LINK.ETHERNET, 'ethernet', false));
    const x = coCong(docGoi(du, LINK.ETHERNET, 'wifi', false));
    if (e && !x) eth += 1;
    if (x && !e) w += 1;
  }
  if (eth > 0 && w > 0) throw new Error(`pcapng: giao diện nhãn Ethernet lẫn lộn khung Ethernet (${eth}) và 802.11 (${w}) — không xác định được kiểu khung`);
  if (w > 0) return 'wifi';
  return eth > 0 ? 'ethernet' : 'khong-ro';
}
const laGoiIp = (p) => Boolean(p && !p.khongPhaiIp);
const coCong = (p) => laGoiIp(p) && p.congNguon !== undefined;

// kieuKhung: 'ethernet' | 'wifi' — chỉ dùng khi kieuLienKet là Ethernet (mặc định 'ethernet').
// kiemMoHo: với nhãn Ethernet, gói cũng đọc ra IP (kể cả mảnh IP không cổng) theo cách CÒN LẠI => mơ hồ => không đọc
// được (null). Cố ý rộng hơn điều kiện bỏ phiếu (coCong): nghi ngờ thì bỏ gói — thiếu gói chỉ dẫn tới "CHƯA CHỨNG MINH",
// không bao giờ tới ĐẠT giả.
function docGoi(du, kieuLienKet, kieuKhung = 'ethernet', kiemMoHo = true) {
  if (kieuLienKet === LINK.ETHERNET && kieuKhung === 'khong-ro') return null;
  if (kiemMoHo && kieuLienKet === LINK.ETHERNET) {
    const p = docGoi(du, kieuLienKet, kieuKhung, false);
    if (laGoiIp(p) && laGoiIp(docGoi(du, kieuLienKet, kieuKhung === 'wifi' ? 'ethernet' : 'wifi', false))) return null;
    return p;
  }
  let i = 0;
  let hoMongDoi = null;
  if (kieuLienKet === LINK.IEEE80211 || (kieuLienKet === LINK.ETHERNET && kieuKhung === 'wifi')) {
    const w = wifi(du);
    if (!w || w.hong) return null; // khung không phải dữ liệu 802.11 hoặc không đọc được an toàn: ĐẾM
    if (w.khongTai || !laIp(w.et)) return { khongPhaiIp: true };
    i = w.i;
    hoMongDoi = w.et === 0x0800 ? 4 : 6;
  } else if (kieuLienKet === LINK.ETHERNET) {
    const e = ethernet(du);
    if (!e) return null;
    if (!laIp(e.et)) return { khongPhaiIp: true };
    i = e.i;
    hoMongDoi = e.et === 0x0800 ? 4 : 6;
  } else if (![LINK.RAW, LINK.IPV4, LINK.IPV6].includes(kieuLienKet)) {
    return null;
  } else if (kieuLienKet !== LINK.RAW) {
    hoMongDoi = kieuLienKet === LINK.IPV4 ? 4 : 6;
  }
  const ip = docIp(du, i, hoMongDoi);
  if (!ip) return null;
  const goi = { ho: ip.ho, src: ip.src, dst: ip.dst, giaoThuc: ip.proto === 6 ? 'tcp' : ip.proto === 17 ? 'udp' : ip.proto === 1 || ip.proto === 58 ? 'icmp' : `ip${ip.proto}` };
  if (ip.manhSau || (goi.giaoThuc !== 'tcp' && goi.giaoThuc !== 'udp')) return goi;
  const t = ip.i;
  // TCP/UDP mà tiêu đề tầng vận chuyển bị cắt hoặc độ dài khai báo sai => không đọc được.
  // UDP: độ dài ≥ 8 và nằm trong gói IP. TCP: data offset ≥ 5 (20 byte) và tiêu đề nằm trong gói IP.
  let hetL4 = ip.het;
  if (goi.giaoThuc === 'udp') {
    if (t + 8 > ip.het) return null;
    const dl = du.readUInt16BE(t + 4);
    if (dl < 8 || t + dl > ip.het) return null;
    hetL4 = t + dl;
  } else if (t + 20 > ip.het || (du[t + 12] >> 4) < 5 || t + (du[t + 12] >> 4) * 4 > ip.het) return null;
  goi.congNguon = du.readUInt16BE(t);
  goi.congDich = du.readUInt16BE(t + 2);
  if (goi.giaoThuc === 'tcp') {
    const co = du[t + 13];
    goi.syn = Boolean(co & 0x02) && !(co & 0x10);
    goi.seq = du.readUInt32BE(t + 4); // số thứ tự: SYN gửi lại giữ nguyên, lần thử kết nối mới có số khác (B4c)
  }
  if (goi.giaoThuc === 'udp' && (goi.congDich === 53 || goi.congNguon === 53)) {
    const q = docDns(du.subarray(t + 8, hetL4));
    if (q) { goi.tenDns = q.ten; goi.kieuDns = q.tenKieu; }
  }
  // DNS qua TCP (Windows chuyển sang TCP khi trả lời UDP bị cắt — đo 20/11/2026): đoạn mang trọn MỘT thông điệp có tiền tố độ dài 2 byte.
  // Thông điệp bị chia nhiều đoạn: không đọc (không đoán) — luồng vẫn được quy theo WFP như mọi luồng không có tên.
  if (goi.giaoThuc === 'tcp' && (goi.congDich === 53 || goi.congNguon === 53)) {
    const tai = du.subarray(t + (du[t + 12] >> 4) * 4, hetL4);
    if (tai.length >= 14) {
      const dai = tai.readUInt16BE(0);
      if (dai >= 12 && dai <= tai.length - 2) {
        const q = docDns(tai.subarray(2, 2 + dai));
        if (q) { goi.tenDns = q.ten; goi.kieuDns = q.tenKieu; }
      }
    }
  }
  return goi;
}

// docPcapng(buffer) -> { goi: [{ t (ms epoch), ho, src, dst, giaoThuc, congNguon, congDich, syn, tenDns }], khongDocDuoc, tongGoi,
//   tongKhoi, kieuKhung (kiểu khung thật đã chọn cho các giao diện nhãn Ethernet: 'ethernet' / 'wifi' / 'khong-ro') }
function docPcapng(buf) {
  const goi = [];
  const choDoc = []; // gói giữ lại để đọc SAU khi biết kiểu khung thật của từng giao diện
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
      const du = buf.subarray(batDau, batDau + capLen);
      choDoc.push({ gd, t, du, biCat });
      if (gd && !biCat) (gd.dsDuLieu ??= []).push(du);
      tongGoi += 1;
    }
    i += dai;
  }
  // Còn byte thừa không đủ một khối: tệp bị cắt (VD pktmon dừng đột ngột) => bằng chứng không trọn, báo lỗi.
  if (i !== buf.length) throw new Error(`pcapng: tệp hỏng/bị cắt, còn ${buf.length - i} byte cuối không thành khối`);
  for (const x of choDoc) {
    const gd = x.gd;
    if (gd && gd.lienKet === LINK.ETHERNET && !gd.kieuKhung) gd.kieuKhung = kieuKhungGiaoDien(gd.dsDuLieu ?? []);
    const p = gd && !x.biCat ? docGoi(x.du, gd.lienKet, gd.kieuKhung) : null;
    if (!p) khongDocDuoc += 1;
    else if (!p.khongPhaiIp) goi.push({ t: x.t, ...p });
  }
  const kieuKhung = [...new Set(choDoc.map((x) => x.gd?.kieuKhung).filter(Boolean))];
  return { goi, khongDocDuoc, tongGoi, tongKhoi, kieuKhung };
}

module.exports = { docPcapng, docGoi, kieuKhungGiaoDien, LINK };
