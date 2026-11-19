#!/usr/bin/env node
'use strict';

// PHÂN TÍCH ĐỘ PHỦ GHI NHẬN — M2 B2b (Phụ lục B.3, B.4). Với từng mục lưu lượng đối chứng (doi-chung.js), kiểm mỗi nguồn
// ghi nhận có THẤY nó không: máy đích, bẫy loopback, bản ghi gói tin (pktmon -> pcapng), kiểm toán WFP 5156/5157.
// Đối chiếu CHÍNH XÁC theo cổng nguồn cục bộ (DNS do hệ thống gửi: theo tên truy vấn). Thiếu một tín hiệu BẮT BUỘC của loại
// đó (bảng B.4) => loại đó "CHƯA CHỨNG MINH" (công cụ đo hỏng cho loại đó). Kích thích tự lỗi => cũng "CHƯA CHỨNG MINH".
//
//   node tools/test-net/do-phu.js --ke-khai=<doi-chung.json> --may-dich=<tệp .jsonl hoặc http://…/nhat-ky.jsonl>
//        [--bay=<bay-loopback.jsonl>] [--pcap=<.pcapng>] [--wfp=<wfp.json>] --ip-may-thu=<IPv4>[,<IPv6>…]

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chuanHoaDiaChi } = require('./lib/dia-chi');
const { docPcapng } = require('./lib/pcapng');

// Bảng B.4: nguồn nào BẮT BUỘC cho từng loại. 'tuy-chon' = ghi kết quả nhưng không làm trượt.
//   pktmon --comp nics không thấy loopback (kế hoạch: "Bắt buộc nếu card loopback được ghi") => tùy chọn.
//   DNS do dịch vụ hệ thống gửi: WFP "nếu có" => tùy chọn.
const BAT_BUOC = {
  'tcp-http': { mayDich: 1, goi: 1, wfp: 1 },
  'tcp-https': { mayDich: 1, goi: 1, wfp: 1 },
  websocket: { mayDich: 1, goi: 1, wfp: 1 },
  stun: { mayDich: 1, goi: 1, wfp: 1 },
  'udp-443': { mayDich: 1, goi: 1, wfp: 1 },
  'dns-truc-tiep': { mayDich: 1, goi: 1, wfp: 1 },
  'dns-he-thong': { mayDich: 1, goi: 1, wfp: 'tuy-chon' },
  'loopback-tcp': { bay: 1, goi: 'tuy-chon', wfp: 1 },
  'loopback-udp': { bay: 1, goi: 'tuy-chon', wfp: 1 },
};
const NGUON = ['mayDich', 'bay', 'goi', 'wfp'];

// MỌI tín hiệu phải rơi trong khoảng thời gian của CHÍNH mục đó (trừ hao lệch đồng hồ giữa hai máy), để tín hiệu cũ hoặc của
// lần khác — cổng nguồn có thể được dùng lại — không được tính.
const LECH_TRUOC = 2000;
const LECH_SAU = 3000;
const thoiDiem = (t) => (typeof t === 'number' ? t : typeof t === 'string' ? Date.parse(t) : NaN);
const trongKhoang = (t, m) => {
  const x = thoiDiem(t);
  return Number.isFinite(x) && x >= Date.parse(m.tBatDau) - LECH_TRUOC && x <= Date.parse(m.tKetThuc) + LECH_SAU;
};

// Máy đích ghi IP NGUỒN nó thấy => phải là một IP của máy thử (không phải IP của máy đích). Ràng buộc: cổng nguồn, cổng dịch
// vụ của máy đích, khoảng thời gian, và MÃ THỬ ở tầng ứng dụng khi có (HTTP/HTTPS: yêu cầu /t/<mã>; WebSocket: /ws?ma=<mã>;
// DNS: đúng tên truy vấn) — để không ghép nhầm sang lưu lượng khác cùng cổng.
// Loại truy vấn DNS mà mục DNS hệ thống phải gây ra (A hay AAAA), suy từ mã do doi-chung.js đặt.
const kieuDnsCan = (m) => (/-dnshethong-aaaa\./i.test(m.ma) ? 'AAAA' : 'A');

function kiemMayDich(m, ev, ipCuaToi) {
  // Mọi sự kiện: IP nguồn của máy thử, đúng khoảng thời gian, đúng CỔNG DỊCH VỤ của máy đích (congDich).
  const cua = (e) => ipCuaToi.has(e.ip) && trongKhoang(e.t, m);
  if (m.loai === 'dns-he-thong') {
    return ev.some((e) => e.loai === 'dns' && e.giaoThuc === 'udp' && e.ten === m.ma.toLowerCase() && e.kieu === kieuDnsCan(m) && e.congDich === m.congDich && cua(e));
  }
  if (m.congNguon === null) return false;
  const cungLuong = (e) => e.cong === m.congNguon && e.congDich === m.congDich && cua(e);
  if (m.loai === 'dns-truc-tiep') return ev.some((e) => e.loai === 'dns' && e.giaoThuc === 'udp' && e.ten === m.ma.toLowerCase() && cungLuong(e));
  if (m.loai === 'stun') return ev.some((e) => e.loai === 'stun' && e.hopLe === true && cungLuong(e));
  if (m.loai === 'udp-443') return ev.some((e) => e.loai === 'udp' && cungLuong(e));
  // TCP: kết nối VÀ yêu cầu tầng ứng dụng mang mã thử, cả hai cùng cổng nguồn + cổng dịch vụ.
  const tcp = ev.some((e) => e.loai === 'tcp' && cungLuong(e));
  const ungDung = m.loai === 'websocket'
    ? ev.some((e) => e.loai === 'ws' && e.suKien === 'mo' && e.ma === m.ma && cungLuong(e))
    : ev.some((e) => e.loai === 'http' && e.ma === m.ma && e.dich === (m.loai === 'tcp-https' ? 'https' : 'http') && cungLuong(e));
  return tcp && ungDung;
}

// Bẫy loopback: kết nối tới 127.0.0.1 / ::1 có nguồn cũng chính là địa chỉ đó.
function kiemBay(m, ev) {
  const loaiSuKien = m.giaoThuc === 'udp' ? 'udp' : 'tcp';
  return m.congNguon !== null && ev.some((e) => e.loai === loaiSuKien && e.cong === m.congNguon && e.ip === m.dich && trongKhoang(e.t, m));
}

// Gói tin: nguồn phải là IP của máy thử, đích đúng máy đích, đúng cổng, đúng khoảng thời gian.
// DNS hệ thống: đúng tên truy vấn VÀ gửi tới chính DNS bẫy (một trong các IP máy đích của lần chạy).
function kiemGoi(m, goi, ipMayThu, dichDns) {
  if (m.loai === 'dns-he-thong') {
    return goi.some((p) => p.giaoThuc === 'udp' && p.congDich === m.congDich && p.tenDns === m.ma.toLowerCase() && p.kieuDns === kieuDnsCan(m)
      && ipMayThu.has(p.src) && dichDns.has(p.dst) && trongKhoang(p.t, m));
  }
  return m.congNguon !== null && goi.some((p) => p.giaoThuc === m.giaoThuc && p.congNguon === m.congNguon
    && p.congDich === m.congDich && p.dst === m.dich && ipMayThu.has(p.src) && trongKhoang(p.t, m));
}

// wfp: [{ t, ung (đường dẫn ứng dụng), src, congNguon, dich, congDich, giaoThuc (6|17) }] — địa chỉ đã chuẩn hóa (xem phanTich).
// Ràng buộc thêm: ứng dụng (lưu lượng đối chứng do node.exe gửi; DNS hệ thống do svchost.exe) và IP nguồn của máy thử.
const laNode = (w) => /(^|[\\/])node(\.exe)?$/i.test(String(w.ung || ''));
const laSvchost = (w) => /(^|[\\/])svchost\.exe$/i.test(String(w.ung || ''));
function kiemWfp(m, wfp, dichDns, ipCuaToi) {
  const proto = m.giaoThuc === 'tcp' ? 6 : 17;
  if (m.loai === 'dns-he-thong') {
    // Dịch vụ hệ thống gửi: không biết cổng nguồn; khớp theo đích là DNS bẫy :53 trong khoảng thời gian (khớp yếu, tùy chọn).
    return wfp.some((w) => w.giaoThuc === proto && w.congDich === m.congDich && dichDns.has(w.dich) && laSvchost(w) && ipCuaToi.has(w.src) && trongKhoang(w.t, m));
  }
  const loopback = m.loai.startsWith('loopback-');
  return m.congNguon !== null && wfp.some((w) => w.giaoThuc === proto && w.congNguon === m.congNguon && w.dich === m.dich
    && w.congDich === m.congDich && laNode(w) && (loopback ? w.src === m.dich : ipCuaToi.has(w.src)) && trongKhoang(w.t, m));
}

// Đặc tính bắt buộc của từng loại: giao thức, cổng dịch vụ, đích, họ địa chỉ. Mục không khớp loại nó khai => không tính
// (không lấp được ô loại bắt buộc). Trả null nếu hợp lệ, ngược lại lý do.
function saiDacTinh(m, kk) {
  const cong = kk.cong || {};
  const v4 = kk.mayDich ? chuanHoaDiaChi(kk.mayDich) : null;
  const v6 = kk.mayDichV6 ? chuanHoaDiaChi(kk.mayDichV6) : null;
  const dich = m.dich ? chuanHoaDiaChi(m.dich) : null;
  const vung = kk.vungDns ? `.${String(kk.vungDns).toLowerCase()}` : null;
  const mang = { 'tcp-http': ['tcp', cong.http], 'tcp-https': ['tcp', cong.https], websocket: ['tcp', cong.http],
    stun: ['udp', cong.stun], 'udp-443': ['udp', cong.quic], 'dns-truc-tiep': ['udp', cong.dns] };
  if (mang[m.loai]) {
    const [gt, c] = mang[m.loai];
    if (m.giaoThuc !== gt || m.congDich !== c || !c) return `cần ${gt} cổng ${c}`;
    if (!dich || (dich !== v4 && dich !== v6)) return 'đích không phải máy đích của lần chạy';
    if (m.loai === 'dns-truc-tiep' && (!vung || !m.ma.toLowerCase().endsWith(vung))) return 'tên không thuộc vùng DNS bẫy';
    return null;
  }
  if (m.loai === 'dns-he-thong') {
    if (dich !== null || m.giaoThuc !== 'udp' || m.congDich !== cong.dns || !cong.dns || !vung || !/-dnshethong-(a|aaaa)\./i.test(m.ma) || !m.ma.toLowerCase().endsWith(vung)) return 'mục DNS hệ thống sai dạng';
    return null;
  }
  if (m.loai === 'loopback-tcp' || m.loai === 'loopback-udp') {
    if (m.giaoThuc !== (m.loai === 'loopback-tcp' ? 'tcp' : 'udp') || m.congDich !== kk.congBay || (dich !== '127.0.0.1' && dich !== '::1')) return 'mục loopback sai dạng';
    return null;
  }
  return 'loại không biết';
}

// Bộ loại tối thiểu một lần chạy phải có (B.4 bắt buộc cả IPv4 và IPv6). Thiếu => kết luận không thể ĐẠT.
const LOAI_MANG = ['tcp-http', 'tcp-https', 'websocket', 'stun', 'udp-443', 'dns-truc-tiep'];
function loaiCanCo() {
  const can = [];
  for (const ho of ['IPv4', 'IPv6']) for (const l of LOAI_MANG) can.push(`${l} (${ho})`);
  can.push('dns-he-thong (A)', 'dns-he-thong (AAAA)', 'loopback-tcp (IPv4)', 'loopback-tcp (IPv6)', 'loopback-udp (IPv4)', 'loopback-udp (IPv6)');
  return can;
}
const khoaLoai = (h) => (h.loai === 'dns-he-thong'
  ? `dns-he-thong (${/-dnshethong-aaaa\./i.test(h.ma) ? 'AAAA' : 'A'})`
  : `${h.loai} (${h.dich && h.dich.includes(':') ? 'IPv6' : 'IPv4'})`);

// phanTich({ keKhai, suKienMayDich, suKienBay, goi (null = không có bản ghi gói tin), wfp (null = không có), ipMayThu })
// phanTich({ ..., goiKhongDocDuoc, goiTong }) — goiTong: tổng số gói trong pcapng (kể cả không phải IP); gói không đọc được
// > 1% tổng => không đạt (bản ghi không đáng tin), ít hơn => ghi chú.
function phanTich({ keKhai, suKienMayDich = [], suKienBay = null, goi = null, wfp: wfpGoc = null, ipMayThu = [], goiKhongDocDuoc = 0, goiTong = null }) {
  const ipCuaToi = new Set(ipMayThu.map(chuanHoaDiaChi));
  const dichDns = new Set([keKhai.mayDich, keKhai.mayDichV6].filter(Boolean).map(chuanHoaDiaChi));
  // WFP ghi địa chỉ theo cách viết của Windows; chuẩn hóa để so cùng dạng với bản kê khai.
  const wfp = wfpGoc ? [].concat(wfpGoc).map((w) => ({ ...w, dich: chuanHoaDiaChi(String(w.dich)), src: chuanHoaDiaChi(String(w.src)) })) : null;
  const hang = keKhai.muc.map((m) => {
    const can = BAT_BUOC[m.loai];
    const sai = saiDacTinh(m, keKhai);
    const kichThichLoi = !(m.ketQua === 'ok' || m.ketQua === 'đã gửi');
    const ketQua = {};
    for (const n of NGUON) {
      if (!can || !can[n] || sai) { ketQua[n] = null; continue; } // không áp dụng / mục sai dạng
      if (n === 'mayDich') ketQua[n] = kiemMayDich(m, suKienMayDich, ipCuaToi);
      if (n === 'bay') ketQua[n] = suKienBay ? kiemBay(m, suKienBay) : 'thieu-nguon';
      if (n === 'goi') ketQua[n] = goi ? kiemGoi(m, goi, ipCuaToi, dichDns) : 'thieu-nguon';
      if (n === 'wfp') ketQua[n] = wfp ? kiemWfp(m, wfp, dichDns, ipCuaToi) : 'thieu-nguon';
    }
    const thieuBatBuoc = sai ? [`bản kê sai: ${sai}`] : NGUON.filter((n) => can[n] === 1 && ketQua[n] !== true);
    return { ...m, ketQuaNguon: ketQua, thieuBatBuoc, kichThichLoi, saiDacTinh: sai, dat: !sai && !kichThichLoi && thieuBatBuoc.length === 0 };
  });
  const theoLoai = {};
  for (const h of hang) {
    if (h.saiDacTinh) continue; // mục sai dạng không lấp được ô loại bắt buộc
    const k = khoaLoai(h);
    theoLoai[k] = theoLoai[k] || { dat: true, muc: 0 };
    theoLoai[k].muc += 1;
    if (!h.dat) theoLoai[k].dat = false;
  }
  const thieuLoai = loaiCanCo().filter((k) => !theoLoai[k]);
  const lyDo = [];
  if (thieuLoai.length) lyDo.push(`thiếu loại lưu lượng bắt buộc: ${thieuLoai.join(', ')}`);
  if (hang.some((h) => !h.dat)) lyDo.push('có mục chưa đủ tín hiệu hoặc sai dạng');
  const tong = goiTong ?? (goi ? goi.length + goiKhongDocDuoc : 0);
  if (goiKhongDocDuoc > 0 && goiKhongDocDuoc > tong * 0.01) lyDo.push(`${goiKhongDocDuoc}/${tong} gói không đọc được (> 1%)`);
  return {
    maChay: keKhai.maChay, hang, theoLoai, thieuLoai, goiKhongDocDuoc, goiTong: tong, lyDo,
    ketLuan: hang.length > 0 && lyDo.length === 0 ? 'ĐẠT' : 'CHƯA CHỨNG MINH',
  };
}

const kyHieu = (v) => (v === true ? '✔' : v === false ? '✘' : v === null ? '—' : 'thiếu nguồn');

// Bản ẩn IP: thay mọi chuỗi giống IPv4/IPv6 — kể cả trong thông báo lỗi, kể cả IPv6 có IPv4 nhúng (::ffff:a.b.c.d) — trừ đúng
// hai địa chỉ loopback dùng trong báo cáo: 127.0.0.1 và ::1.
const IPV6_V4_RE = /(?<![\w:.])(?:[0-9a-f]{0,4}:){2,6}\d{1,3}(?:\.\d{1,3}){3}(?![\w.])/gi;
const IPV4_RE = /(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?![\w.])/g;
const IPV6_RE = /(?<![\w:])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?![\w:])/gi;
const anDiaChi = (s) => String(s)
  .replace(IPV6_V4_RE, '<IPv6>')
  .replace(IPV6_RE, (x) => (x === '::1' ? x : '<IPv6>'))
  .replace(IPV4_RE, (x) => (x === '127.0.0.1' ? x : '<IPv4>'));

function baoCaoMarkdown(kq, { anIp = false } = {}) {
  const loc = (s) => (anIp ? anDiaChi(s) : String(s));
  const dong = [
    `# Độ phủ ghi nhận — lần chạy ${kq.maChay}`,
    '',
    `**Kết luận: ${kq.ketLuan}**${kq.lyDo.length ? ` — ${kq.lyDo.join('; ')}` : ''}`,
    '',
    '✔ thấy · ✘ KHÔNG thấy · — không áp dụng theo bảng B.4 · "thiếu nguồn" = không có tệp của nguồn đó.'
      + ` Gói pcapng không đọc được: ${kq.goiKhongDocDuoc}.`,
    '',
    '| Loại | Đích | Kích thích | Máy đích | Bẫy loopback | Gói tin (pktmon) | WFP 5156/5157 | Kết quả |',
    '|---|---|---|---|---|---|---|---|',
    ...kq.hang.map((h) => `| ${h.loai} | ${loc(h.dich ?? '(hệ thống)')} | ${loc(h.ketQua)} | ${kyHieu(h.ketQuaNguon.mayDich)} | ${kyHieu(h.ketQuaNguon.bay)} | `
      + `${kyHieu(h.ketQuaNguon.goi)} | ${kyHieu(h.ketQuaNguon.wfp)} | ${h.dat ? 'ĐẠT' : `CHƯA CHỨNG MINH${h.kichThichLoi ? ' (kích thích lỗi)' : ''}${h.thieuBatBuoc.length ? ` — thiếu: ${h.thieuBatBuoc.join(', ')}` : ''}`} |`),
    '',
    '## Theo loại',
    ...Object.entries(kq.theoLoai).map(([k, v]) => `- ${k}: ${v.dat ? 'ĐẠT' : 'CHƯA CHỨNG MINH'} (${v.muc} mục)`),
    ...kq.thieuLoai.map((k) => `- ${k}: **THIẾU — không có mục nào**`),
  ];
  const md = `${dong.join('\n')}\n`;
  return anIp ? anDiaChi(md) : md; // bản ẩn IP: lọc TOÀN BỘ nội dung, không chỉ vài cột
}

// ---------------------------------------------------------------- dòng lệnh
const docJsonl = (chu) => chu.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l));

function taiUrl(url) {
  return new Promise((resolve, reject) => {
    http.get(url, { timeout: 10_000 }, (res) => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`tải ${url}: HTTP ${res.statusCode} (máy đích có đặt --cho-tai-nhat-ky-tu=<IP máy này>?)`)); return; }
      let d = ''; res.setEncoding('utf8'); res.on('data', (c) => { d += c; }); res.on('end', () => resolve(d));
    }).on('error', reject).on('timeout', function hetGio() { this.destroy(new Error('hết giờ')); });
  });
}

async function chayDongLenh() {
  const ts = {};
  for (const a of process.argv.slice(2)) { const m = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(a); if (m) ts[m[1]] = m[2] ?? true; }
  if (!ts['ke-khai'] || !ts['may-dich'] || !ts['ip-may-thu']) {
    console.error('Cần --ke-khai, --may-dich, --ip-may-thu (xem đầu tệp).');
    process.exit(1);
  }
  const keKhai = JSON.parse(fs.readFileSync(ts['ke-khai'], 'utf8'));
  const chuMayDich = /^https?:\/\//.test(ts['may-dich']) ? await taiUrl(ts['may-dich']) : fs.readFileSync(ts['may-dich'], 'utf8');
  const thuMuc = path.dirname(path.resolve(ts['ke-khai']));
  fs.writeFileSync(path.join(thuMuc, `may-dich-${keKhai.maChay}.jsonl`), chuMayDich, { mode: 0o600 });
  let goi = null;
  let khongDoc = 0;
  let tongGoi = null;
  if (ts.pcap) {
    const p = docPcapng(fs.readFileSync(ts.pcap));
    goi = p.goi;
    khongDoc = p.khongDocDuoc;
    tongGoi = p.tongGoi;
    console.log(`Gói tin: ${p.tongGoi} gói (${p.goi.length} gói IP), ${p.khongDocDuoc} gói không đọc được, ${p.tongKhoi} khối${p.kieuKhung.length ? `, kiểu khung: ${p.kieuKhung.join('/')}` : ''}.`);
  }
  const kq = phanTich({
    keKhai,
    suKienMayDich: docJsonl(chuMayDich),
    suKienBay: ts.bay ? docJsonl(fs.readFileSync(ts.bay, 'utf8')) : null,
    goi,
    wfp: ts.wfp ? JSON.parse(fs.readFileSync(ts.wfp, 'utf8')) : null,
    ipMayThu: String(ts['ip-may-thu']).split(',').filter(Boolean),
    goiKhongDocDuoc: khongDoc,
    goiTong: tongGoi,
  });
  const tep = path.join(thuMuc, `do-phu-${keKhai.maChay}.md`);
  fs.writeFileSync(tep, baoCaoMarkdown(kq), { mode: 0o600 });
  fs.writeFileSync(path.join(thuMuc, `do-phu-${keKhai.maChay}-an-ip.md`), baoCaoMarkdown(kq, { anIp: true }));
  process.stdout.write(baoCaoMarkdown(kq, { anIp: true }));
  console.log(`\nBáo cáo đầy đủ (có IP, không lên git): ${tep}\nBản đã ẩn IP (dùng cho TEST-RESULTS): ${tep.replace(/\.md$/, '-an-ip.md')}`);
  process.exit(kq.ketLuan === 'ĐẠT' ? 0 : 2);
}

if (require.main === module) chayDongLenh().catch((e) => { console.error(e.message); process.exit(1); });

module.exports = { phanTich, baoCaoMarkdown, BAT_BUOC };
