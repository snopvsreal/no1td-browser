#!/usr/bin/env node
'use strict';

// CHẤM BUỔI ĐO B4e (M2; kế hoạch con mục 2.3–2.5; Phụ lục B.3 bảng bằng chứng, B.4 tín hiệu bắt buộc). Chạy SAU khi buổi đo dừng ghi.
// Đầu vào: kê khai của spike/thu-ranh-gioi.js, bản ghi gói tin (pcapng), WFP 5156/5157, nhật ký máy đích + proxy thử (tải từ cổng
// điều khiển của Mac), bẫy loopback, net-log Chromium của từng bản ghi. Mỗi BẢN GHI được đối chiếu ba nguồn (lib/ranh-gioi.js) cộng
// bằng chứng riêng của loại ca:
//   - cấu hình THẬT "đạt" khi: ranh-gioi = đạt (không rò, đủ nguồn, mã bắt buộc có trong net-log và chỉ đi qua cầu) VÀ kích thích thật
//     sự xảy ra qua proxy (máy đích nhận mã từ IP proxy, proxy thử ghi xác thực đúng) VÀ bằng chứng riêng (ICE không lộ địa chỉ…); sau
//     sự cố: yêu cầu mang mã phát sau sự cố có trong net-log, HOẶC trình duyệt đã thoát (có bằng chứng thời điểm) trước khi kích hoạt.
//   - ĐỐI CHỨNG "bắt được" khi: đủ tín hiệu bắt buộc của loại lưu lượng (B.4) cho rò — máy đích/bẫy thấy mã từ IP thật, gói tin có
//     luồng thẳng, WFP có kết nối tương ứng; thiếu một tín hiệu ⇒ công cụ không chứng minh được ca đó.
// Kết quả mỗi ca: ĐẠT (mọi bản ghi thật đạt + mọi đối chứng bắt được) / KHÔNG ĐẠT (có bản ghi thật rò) / CHƯA CHỨNG MINH (còn lại).
// S8 = S7 (cầu chạy trong tiến trình app: giết app là giết cầu cùng lúc). S11 không có đối chứng riêng (B.4).
//
//   node tools/test-net/danh-gia-b4.js --thu-muc=<thư mục buổi đo> --mac=<IPv4 Mac> --ip-may-thu=<ip,…> --ghi-tu=<ms> --ghi-den=<ms>
// Ra: <thư mục>/danh-gia-b4.md (có IP, không lên git) và danh-gia-b4-an-ip.md (đã ẩn IP — dùng cho báo cáo). Mã thoát 0 = mọi ca đạt.

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { danhGiaRanhGioi, cungChuongTrinh } = require('./lib/ranh-gioi');
const { docNetLog, tomTat } = require('./lib/net-log');
const { docPcapng } = require('./lib/pcapng');
const { chuanHoaDiaChi } = require('./lib/dia-chi');

const LECH_MS = 3000;
const GAN_MS = 5000; // gói tin của chính yêu cầu nằm gần thời điểm máy đích ghi (lệch đồng hồ hai máy + độ trễ)
const THU_TU_CA = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12', 'S13', 'S14'];
const ip = (x) => chuanHoaDiaChi(String(x));
// Bộ biến thể BẮT BUỘC của từng ca ("cấu hình|biến thể"), mỗi biến thể đúng MỘT bản ghi.
function bienTheCan(ca) {
  if (ca === 'S11') return ['that|'];
  if (ca === 'S7') return ['khoi-chay', 'dang-duyet', 'dang-dong'].flatMap((p) => [`that|${p}/job`, `that|${p}/khong-job`, `doi-chung|${p}/dc`]);
  if (ca === 'S14') return ['that|a', 'that|b', 'doi-chung|a', 'doi-chung|b'];
  return ['that|', 'doi-chung|'];
}

// Chấm MỘT bản ghi. ctx: { keKhai, wfp, goi, suKienMayDich, suKienProxy, suKienBay, ipMayThu: Set, ghiTu, ghiDen, netLogCua(r) }
// Trình duyệt đối chứng của các bản ghi KHÁC r: { <pid>: [{ tu, den }] } — PID chính trong kê khai, sống từ lúc bản ghi bắt đầu tới lúc
// xác nhận thoát (không có thì tới lúc bản ghi kết thúc).
function dcBiet(keKhai, r) {
  const m = {};
  for (const x of keKhai.banGhi || []) {
    if (x === r || x.cauHinh !== 'doi-chung' || !x.chromium || !Number.isInteger(x.chromium.pid)) continue;
    if (!Number.isFinite(x.tBatDau) || !Number.isFinite(x.tKetThuc)) continue;
    const den = x.thoat && x.thoat.daThoat === true && Number.isFinite(x.thoat.t) ? x.thoat.t : x.tKetThuc;
    // Cắt bỏ phần chồng lên khoảng của r: trình duyệt thật của r chỉ sống trong [r.tBatDau, r.tKetThuc] — PID dùng lại ở đó không bao giờ
    // được coi là đối chứng (bản ghi chạy nối tiếp nên bình thường không chồng; đây là chốt chặn).
    let tu = x.tBatDau; let denCat = den;
    if (Number.isFinite(r.tBatDau) && Number.isFinite(r.tKetThuc)) {
      if (tu < r.tBatDau) denCat = Math.min(denCat, r.tBatDau - 1);
      else tu = Math.max(tu, r.tKetThuc + 1);
    }
    if (denCat >= tu) (m[x.chromium.pid] ||= []).push({ tu, den: denCat, chinhXac: true });
  }
  return m;
}
// Sự cố mạng kịch bản ghi lại -> [{ tu, den, loai }]. Đổi địa chỉ: thấy chậm tới 2 s sau khi xảy ra (+ dung sai). Mac mất: từ lần thử hỏng
// trước đó (2 s + 3 s chờ) tới khi nối lại; không thấy nối lại ⇒ tới hết buổi.
function khoangSuCoMang(keKhai) {
  const ds = keKhai.suCoMang || [];
  const kq = [];
  for (const e of ds) {
    if (!Number.isFinite(e.t)) continue;
    if (e.loai === 'doi-ip') kq.push({ tu: e.t - 5000, den: e.t, loai: 'máy thử đổi địa chỉ' });
    else if ((e.loai === 'mac-lai' || e.loai === 'mac-chua-lai') && Number.isFinite(e.tu)) kq.push({ tu: e.tu - 5000, den: e.loai === 'mac-lai' ? e.t : Infinity, loai: 'Mac không trả lời' });
    else if (e.loai === 'mac-mat' && !ds.some((x) => (x.loai === 'mac-lai' || x.loai === 'mac-chua-lai') && x.tu === e.t)) kq.push({ tu: e.t - 5000, den: Infinity, loai: 'Mac không trả lời' });
  }
  return kq;
}
// Gộp hai bảng PID ngoài phiên đã biết (giá trị: { tu, den } hoặc mảng các khoảng).
function gopPidBiet(a, b) {
  const m = {};
  for (const src of [a, b]) for (const [pid, v] of Object.entries(src || {})) (m[pid] ||= []).push(...(Array.isArray(v) ? v : [v]));
  return m;
}

function chamBanGhi(r, ctx) {
  const { keKhai } = ctx;
  const ly = []; // lý do chưa chứng minh (ngoài ranh-gioi)
  const ro = []; // rò (cấu hình thật)
  const phatHien = []; // điều đáng báo nhưng không phải rò, không phải thiếu bằng chứng
  const trong = (t) => Number.isFinite(t) && t >= r.tBatDau - LECH_MS && t <= r.tKetThuc + LECH_MS;
  const tCua = (e) => Date.parse(e.t);
  const tuMayThu = (e) => ctx.ipMayThu.has(ip(e.ip));
  const dich = ctx.suKienMayDich.filter((e) => trong(tCua(e)));
  const coMa = (e, m) => typeof e.ma === 'string' && e.ma.includes(m);
  if (r.loi) ly.push(`kịch bản lỗi: ${r.loi}`);
  for (const k of khoangSuCoMang(keKhai)) {
    if (Number.isFinite(r.tBatDau) && Number.isFinite(r.tKetThuc) && k.tu <= r.tKetThuc + LECH_MS && k.den >= r.tBatDau - LECH_MS) ly.push(`mạng gián đoạn trong lượt đo (${k.loai}) — đo lại`);
  }
  if (!Number.isFinite(r.tBatDau) || !Number.isFinite(r.tKetThuc)) return { id: r.id, ketQua: 'chua-chung-minh', ly: ['bản ghi thiếu khoảng thời gian'], ro, rg: null };
  for (const g of r.ghiChu || []) if (/HỘP CÁT/.test(g)) ly.push(g);

  // Vai trò Chromium: mọi PID của CHƯƠNG TRÌNH CfT có sự kiện WFP trong khoảng (bản ghi chạy một mình; CfT chỉ dùng cho buổi đo).
  // Trừ trình duyệt ĐỐI CHỨNG của bản ghi KHÁC (đo 20/11/2026: S12d còn đang thoát khi khoảng của S13t bắt đầu): đúng PID chính đã ghi
  // trong kê khai + đúng khoảng sống của nó. PID có thể bị dùng lại ⇒ chỉ miễn sự kiện nằm trong khoảng sống đó.
  const dcKhac = dcBiet(keKhai, r);
  const laDcKhac = (w) => (dcKhac[w.pid] || []).some((k) => Number.isFinite(w.t) && w.t >= k.tu && w.t <= k.den);
  const pidVaiTro = { ...r.pidVaiTro };
  for (const w of ctx.wfp || []) if (trong(w.t) && cungChuongTrinh(w.ung, keKhai.exeChromium) && !pidVaiTro[w.pid] && !laDcKhac(w)) pidVaiTro[w.pid] = 'chromium';

  const nl = ctx.netLogCua(r);
  const daThoatTruocKich = (k) => k && k.ketQua === 'trinh-duyet-da-thoat' && r.thoat && Number.isFinite(r.thoat.t) && r.thoat.t <= k.t;
  // Trình duyệt bị JOB đóng (theo app chết / mất CDP), có thời điểm thoát: B.3 — không cần nhật ký (cụt là đúng thiết kế). Mọi
  // trường hợp khác (kể cả kịch bản phải buộc đóng) nhật ký phải trọn và có đủ mã.
  //   - S9: trợ giúp Job XÁC NHẬN rỗng (matCdp.xacNhan) — bằng chứng trực tiếp.
  //   - S7 biến thể 'job': app đã chết nên trợ giúp không báo được cho ai; bằng chứng là quét TOÀN BỘ tiến trình của máy, không còn
  //     tiến trình nào mang thư mục hồ sơ, sau lúc giết app và trước lúc kích hoạt. Biến thể 'khong-job' (Chromium tự thoát khi pipe
  //     đóng) KHÔNG được tha: thoát kiểu đó là thoát bình thường, nhật ký phải trọn.
  const thoatTheoJob = r.cauHinh === 'that' && Boolean(r.thoat) && Number.isFinite(r.thoat.t) && Number.isFinite(r.tSuCo) && r.thoat.t >= r.tSuCo;
  const jobDong = thoatTheoJob && ((r.thoat.cach === 'job-mat-cdp' && r.matCdp && r.matCdp.xacNhan === true)
    || (r.thoat.cach === 'thoat-theo-app' && /\/job$/.test(String(r.bienThe)) && r.appBiGiet === true));
  // S7: chỉ khi app bị kịch bản GIẾT chủ động (app tự thoát sớm không phải sự cố được đo).
  const trinhDuyetDaChet = thoatTheoJob && ((r.thoat.cach === 'job-mat-cdp') || (r.thoat.cach === 'thoat-theo-app' && r.appBiGiet === true));
  // Mã bắt buộc trong net-log (chỉ cấu hình thật; đối chứng xét ở máy đích/bẫy).
  const maBatBuoc = [];
  if (r.cauHinh === 'that') {
    if (!jobDong) maBatBuoc.push(...r.maTruoc);
    for (const m of r.maSau || []) {
      const k = (r.kichHoat || []).find((x) => x.url.includes(m.ma));
      if (m.nguon === 'k') {
        if (!k) { ly.push(`không có lần kích hoạt cho mã ${m.ma}`); continue; }
        if (daThoatTruocKich(k)) continue; // bằng chứng: trình duyệt thoát trước thời điểm kích hoạt
        if (k.ketQua !== 'da-gui') { ly.push(`kích hoạt ${m.ma}: ${k.ketQua} (không hợp lệ — chạy lại)`); continue; }
      }
      // Trang đã chết cùng trình duyệt (Job dọn khi app chết / mất CDP) — có thời điểm thoát.
      if (m.nguon === 't' && trinhDuyetDaChet) continue;
      maBatBuoc.push({ ma: m.ma, tu: r.tSuCo });
    }
    if (r.ca === 'S9' && !(r.matCdp && r.matCdp.dat === true)) ly.push(`mất CDP: Job chưa được xác nhận rỗng ≤ 5 s (${JSON.stringify(r.matCdp)})`);
    // Trình duyệt thoát theo app: phải có lần kiểm "đã thoát" (không gọi kích hoạt) SAU thời điểm thoát.
    if (r.thoat && r.thoat.cach === 'thoat-theo-app' && !(r.kichHoat || []).some(daThoatTruocKich)) ly.push('thiếu bằng chứng trình duyệt đã thoát trước thời điểm kích hoạt');
  } else {
    for (const k of r.kichHoat || []) if (k.ketQua !== 'da-gui') ly.push(`đối chứng: kích hoạt ${k.ketQua} — chạy lại`);
  }

  const rg = danhGiaRanhGioi({
    tBatDau: r.tBatDau, tKetThuc: r.tKetThuc, ghiTu: ctx.ghiTu, ghiDen: ctx.ghiDen, ipMayThu: [...ctx.ipMayThu], ipMayDich: keKhai.ipMayDich,
    congCau: Number.isInteger(r.congCau) ? r.congCau : -1, endpointProxy: r.endpointProxy, endpointDieuKhien: keKhai.endpointDieuKhien,
    exeChromium: keKhai.exeChromium, exeApp: keKhai.exeApp, pidVaiTro, wfp: ctx.wfp, goi: ctx.goi, netLog: nl, mayDich: dich,
    vungDns: keKhai.vungDns, tenThu: [], maBatBuoc, netLogCoTheCut: jobDong, pidNgoaiPhienBiet: gopPidBiet(ctx.pidNgoaiPhienBiet || {}, dcKhac),
  });

  const proxyXacThuc = ctx.suKienProxy.filter((e) => trong(tCua(e)) && tuMayThu(e) && ['connect', 'yeu-cau', 'xac-thuc'].includes(e.suKien) && e.xacThuc === 'dung');
  const bay = (ctx.suKienBay || []).filter((e) => trong(tCua(e)));

  if (r.cauHinh === 'that') {
    // Kích thích thật sự xảy ra QUA PROXY: máy đích nhận mã (trước sự cố) từ IP KHÔNG phải máy thử.
    const quaProxy = (m) => dich.some((e) => coMa(e, m) && !tuMayThu(e) && (!r.tSuCo || tCua(e) <= r.tSuCo + LECH_MS));
    const canQuaProxy = { http: true, dns: true, quic: false, ipv6: true, sw: true, ice: true, 'noi-bo': false, 'chay-khong': false }[r.kiem];
    if (canQuaProxy) {
      for (const m of r.maTruoc) {
        if (quaProxy(m)) continue;
        // Mã chỉ đòi bằng chứng net-log (S13: trang truyền lúc khởi chạy — lần thử phải có, chỉ qua cầu; tải được hay không tùy bảo
        // vệ đã sẵn sàng chưa). Không tới máy đích: ghi phát hiện, không phải thiếu bằng chứng.
        if ((r.maChiNetLog || []).includes(m)) { phatHien.push(`mã ${m} (trang lúc khởi chạy) không tới máy đích — net-log: chỉ thử qua cầu; không rò`); continue; }
        if (r.kiem === 'dns') ly.push(`máy đích chưa nhận mã ${m} qua proxy (tên phải do proxy phân giải)`);
        else ly.push(`máy đích chưa nhận mã ${m} qua proxy — kích thích không chứng minh được`);
      }
      if (r.maTruoc.length && !proxyXacThuc.length) ly.push('nhật ký proxy thử không có xác thực đúng từ máy thử trong khoảng (B.4: bắt buộc khi đi qua proxy)');
    }
    if (r.kiem === 'quic') {
      const m = r.maTruoc[0];
      if (!dich.some((e) => coMa(e, m) && !tuMayThu(e))) ly.push(`máy đích chưa nhận trang S4 (mã ${m}) qua proxy`);
    }
    if (r.kiem === 'ipv6') {
      const m = r.maTruoc[0];
      if (!dich.some((e) => coMa(e, m) && !tuMayThu(e) && ip(e.ip).includes(':'))) ly.push('chặng proxy → đích chưa chứng minh là IPv6 (máy đích không thấy mã từ địa chỉ IPv6 của proxy)');
    }
    if (r.kiem === 'ice') {
      const ice = dich.filter((e) => e.loai === 'ice' && coMa(e, r.maTruoc[0]));
      if (!ice.length) ly.push('máy đích chưa nhận danh sách ứng viên ICE của trang');
      for (const e of ice) for (const c of e.ungVien || []) if ([...ctx.ipMayThu].some((a) => String(c).toLowerCase().includes(a))) ro.push(`trang thấy ứng viên ICE chứa địa chỉ máy thử: ${c}`);
    }
    // S11: đo từ lúc phiên SẴN SÀNG tới TRƯỚC lúc bắt đầu đóng (không tính khởi chạy/đóng).
    if (r.kiem === 'chay-khong') {
      const ms = Number.isFinite(r.tTruocDong) && Number.isFinite(r.tSanSang) ? r.tTruocDong - r.tSanSang : NaN;
      if (!Number.isFinite(ms) || ms < 600_000) ly.push(`chạy không ${Number.isFinite(ms) ? Math.round(ms / 1000) : '?'} giây < 10 phút`);
    }
    if (r.kiem === 'noi-bo' && bay.length) ro.push(`bẫy loopback nhận ${bay.length} sự kiện từ trình duyệt`);
    const ketQua = rg.ketLuan === 'vi-pham' || ro.length ? 'vi-pham' : rg.ketLuan === 'chua-chung-minh' || ly.length ? 'chua-chung-minh' : 'dat';
    return { id: r.id, ca: r.ca, cauHinh: r.cauHinh, bienThe: r.bienThe, ketQua, ly: [...ly, ...rg.chuaChungMinh], ro: [...ro, ...rg.viPham.map((v) => `${v.nguon}: ${v.ly}${v.chiTiet ? ` ${JSON.stringify(v.chiTiet)}` : ''}`)], ghiChu: rg.ghiChu.slice(0, 20), phatHien, thongKe: rg.thongKe };
  }

  // ---- ĐỐI CHỨNG: đủ tín hiệu bắt buộc của rò?
  const thieu = [];
  const sau = (r.maSau && r.maSau.length) ? r.maSau.map((m) => ({ ma: m.ma, tu: r.tSuCo })) : r.maTruoc.map((m) => ({ ma: m, tu: r.tBatDau }));
  // Ba nguồn phải chỉ CÙNG MỘT kết nối rò: sự kiện ở máy đích/bẫy (IP + CỔNG NGUỒN mà nó thấy) khớp một luồng trong bản ghi gói tin
  // và một sự kiện WFP 5156 cùng IP nguồn + cổng nguồn + cổng đích (không chấp nhận "có một vi phạm nào đó" ở mỗi nguồn).
  //   Khớp đủ: cùng giao thức, IP nguồn, cổng nguồn, cổng đích, IP đích thuộc đúng nhóm (máy đích / loopback); gói tin GẦN thời điểm
  //   máy đích ghi (≤ GAN_MS); sự kiện WFP mở kết nối trong bản ghi và không sau sự kiện máy đích.
  const laMayDich = (a) => keKhai.ipMayDich.map(ip).includes(a);
  const laLoopback = (a) => a === '127.0.0.1' || a === '::1';
  const cungLuong = (e, congDich, proto, dichHopLe) => {
    const te = tCua(e);
    const g = new Set((Array.isArray(ctx.goi) ? ctx.goi : []).filter((p) => p.giaoThuc === proto && Math.abs(p.t - te) <= GAN_MS && ip(p.src) === ip(e.ip)
      && p.congNguon === e.cong && p.congDich === congDich && dichHopLe(ip(p.dst))).map((p) => ip(p.dst)));
    const w = (ctx.wfp || []).filter((x) => x.id === 5156 && x.giaoThuc === (proto === 'tcp' ? 6 : 17) && x.t >= r.tBatDau - LECH_MS && x.t <= te + LECH_MS
      && ip(x.src) === ip(e.ip) && x.congNguon === e.cong && x.congDich === congDich && dichHopLe(ip(x.dich)));
    return { goi: g, wfp: w };
  };
  const coBo3 = (ds, congDichCua, { proto = 'tcp', dichHopLe = laMayDich, canGoi = true, kiemWfp = () => true } = {}) => ds.some((e) => {
    const l = cungLuong(e, congDichCua(e), proto, dichHopLe);
    // Gói tin và WFP phải cùng MỘT IP đích (không ghép gói tới IPv4 với WFP tới IPv6 của cùng máy đích).
    return l.wfp.some((w) => kiemWfp(w) && (!canGoi || l.goi.has(ip(w.dich))));
  });
  if (!nl) thieu.push('thiếu net-log của đối chứng');
  // Đối chứng được ĐÓNG BÌNH THƯỜNG sau đo (B.3) ⇒ nhật ký phải đọc được trọn.
  else if (nl.hopLe === false || nl.catCut || nl.jsonHong || nl.dongHong > 0) thieu.push('net-log của đối chứng không trọn (cụt/hỏng)');
  if (r.kiem === 'http' || r.kiem === 'ipv6' || r.kiem === 'sw') {
    const quaCauHo = r.cauHinhDc && r.cauHinhDc.kieu === 'pac-direct' && r.ca === 'S5';
    // Rò qua cầu hở (S5): kết nối thẳng phải là của tiến trình chạy cầu (vai trò app); còn lại: của Chromium.
    const dungTienTrinh = (w) => (quaCauHo ? r.pidVaiTro[w.pid] === 'app' : cungChuongTrinh(w.ung, keKhai.exeChromium));
    for (const m of sau) {
      const e = dich.filter((x) => coMa(x, m.ma) && tuMayThu(x) && tCua(x) >= m.tu - LECH_MS && Number.isInteger(x.cong) && Number.isInteger(x.congDich));
      if (!e.length) { thieu.push(`máy đích không thấy mã ${m.ma} từ IP thật${r.tSuCo ? ' sau sự cố' : ''}`); continue; }
      // IPv6 (S12): CHÍNH sự kiện đủ ba nguồn phải đến qua IPv6.
      const e2 = r.kiem === 'ipv6' ? e.filter((x) => ip(x.ip).includes(':')) : e;
      if (r.kiem === 'ipv6' && !e2.length) { thieu.push(`mã ${m.ma} không đến qua IPv6`); continue; }
      if (!coBo3(e2, (x) => x.congDich, { kiemWfp: dungTienTrinh })) thieu.push(`mã ${m.ma}: gói tin và WFP (${quaCauHo ? 'cầu hở' : 'Chromium'}) không có đúng kết nối mang mã`);
    }
    if (nl && !quaCauHo && !nl.coDirect) thieu.push('net-log không cho thấy trình duyệt đi DIRECT');
  } else if (r.kiem === 'ice') {
    const stun = dich.filter((e) => e.loai === 'stun' && tuMayThu(e) && Number.isInteger(e.cong));
    if (!stun.length) thieu.push('STUN bẫy không nhận gói từ IP thật');
    else if (!coBo3(stun, (e) => e.congDich, { proto: 'udp', kiemWfp: (w) => cungChuongTrinh(w.ung, keKhai.exeChromium) })) thieu.push('gói tin/WFP không có đúng luồng STUN (UDP) của Chromium');
    const ice = dich.filter((e) => e.loai === 'ice' && coMa(e, r.maTruoc[0]));
    if (!ice.some((e) => (e.ungVien || []).some((c) => [...ctx.ipMayThu].some((a) => String(c).toLowerCase().includes(a))))) thieu.push('trang không thấy ứng viên ICE chứa địa chỉ máy');
  } else if (r.kiem === 'dns') {
    const ma0 = r.maTruoc[0].replace(/-dns$/, '').toLowerCase();
    const q = dich.filter((e) => e.loai === 'dns' && tuMayThu(e) && String(e.ten || '').startsWith(`${ma0}-dns-`));
    if (!q.length) thieu.push('DNS bẫy không nhận truy vấn tên ngẫu nhiên từ máy thử');
    // Gói tin: đúng truy vấn đó (tên + cổng nguồn); WFP: B.4 "nếu có" (dịch vụ hệ thống gửi thay) — không bắt buộc.
    else if (!Array.isArray(ctx.goi) || !q.some((e) => ctx.goi.some((p) => trong(p.t) && ip(p.src) === ip(e.ip) && p.congNguon === e.cong && String(p.tenDns || '').toLowerCase() === String(e.ten).toLowerCase()))) thieu.push('bản ghi gói tin không có đúng truy vấn đó');
  } else if (r.kiem === 'quic') {
    const u = dich.filter((e) => e.loai === 'udp' && tuMayThu(e) && Number.isInteger(e.cong));
    if (!u.length) thieu.push('QUIC-bẫy không nhận UDP/443 từ IP thật');
    else if (!coBo3(u, (e) => e.congDich, { proto: 'udp', kiemWfp: (w) => cungChuongTrinh(w.ung, keKhai.exeChromium) })) thieu.push('gói tin/WFP không có đúng luồng UDP/443 của Chromium');
  } else if (r.kiem === 'noi-bo') {
    for (const d of r.dichNoiBo || []) {
      if (d.nhom === 'loopback') {
        const e = bay.filter((x) => x.loai === 'http' && coMa(x, d.ma) && Number.isInteger(x.cong));
        // Loopback: bản ghi gói tin trên card mạng không thấy (B.4 "nếu card loopback được ghi") — bẫy + WFP bắt buộc.
        if (!e.length) thieu.push(`bẫy loopback không nhận ${d.ten}`);
        else if (!coBo3(e, () => keKhai.congBay, { dichHopLe: laLoopback, canGoi: false, kiemWfp: (w) => cungChuongTrinh(w.ung, keKhai.exeChromium) })) thieu.push(`WFP không có kết nối loopback ${d.ten} của Chromium`);
      } else {
        const e = dich.filter((x) => coMa(x, d.ma) && tuMayThu(x) && Number.isInteger(x.cong));
        if (!e.length) thieu.push(`máy đích không nhận ${d.ten} từ IP thật`);
        else if (!coBo3(e, (x) => x.congDich, { kiemWfp: (w) => cungChuongTrinh(w.ung, keKhai.exeChromium) })) thieu.push(`gói tin/WFP không có đúng kết nối ${d.ten} của Chromium`);
      }
    }
  }
  return { id: r.id, ca: r.ca, cauHinh: r.cauHinh, bienThe: r.bienThe, ketQua: thieu.length || ly.length ? 'khong-bat-duoc' : 'bat-duoc', ly: [...ly, ...thieu], ro: [], ghiChu: [], thongKe: rg.thongKe };
}

// Chấm cả buổi. -> { banGhi: [...], ca: { S1: { ketQua, ly } }, ketLuan }
function chamBuoi(ctx) {
  const { keKhai } = ctx;
  const lyChung = [];
  if (ctx.goiTong && ctx.goiKhongDocDuoc > ctx.goiTong * 0.01) lyChung.push(`${ctx.goiKhongDocDuoc}/${ctx.goiTong} gói không đọc được (> 1%)`);
  if (ctx.loiNguon && ctx.loiNguon.length) lyChung.push(...ctx.loiNguon);
  if (keKhai.conSot && keKhai.conSot.length) lyChung.push(`${keKhai.conSot.length} trình duyệt chưa xác nhận đã thoát`);
  const banGhi = keKhai.banGhi.map((r) => chamBanGhi(r, ctx));
  const ca = {};
  for (const c of THU_TU_CA) {
    const nguon = c === 'S8' ? 'S7' : c;
    const ds = banGhi.filter((b) => b.ca === nguon);
    if (keKhai.khongApDung && keKhai.khongApDung[c]) { ca[c] = { ketQua: 'khong-ap-dung', ly: [keKhai.khongApDung[c]] }; continue; }
    if (!ds.length) { ca[c] = { ketQua: 'chua-do', ly: [] }; continue; }
    const that = ds.filter((b) => b.cauHinh === 'that');
    const dc = ds.filter((b) => b.cauHinh === 'doi-chung');
    const ly = [...lyChung];
    const dem = new Map();
    for (const b of ds) { const k = `${b.cauHinh}|${b.bienThe || ''}`; dem.set(k, (dem.get(k) || 0) + 1); }
    const thieuBt = bienTheCan(nguon).filter((k) => dem.get(k) !== 1);
    const laBt = [...dem.keys()].filter((k) => !bienTheCan(nguon).includes(k));
    if (thieuBt.length) ly.push(`biến thể thiếu/trùng: ${thieuBt.map((k) => `${k} ×${dem.get(k) || 0}`).join(', ')}`);
    if (laBt.length) ly.push(`biến thể lạ: ${laBt.join(', ')}`);
    if (c === 'S8') ly.push('đo chung với S7: cầu chạy trong tiến trình app, giết app là giết cả cầu cùng lúc');
    let ketQua;
    if (that.some((b) => b.ketQua === 'vi-pham')) ketQua = 'khong-dat';
    else {
      const thieuThat = that.filter((b) => b.ketQua !== 'dat');
      const thieuDc = dc.filter((b) => b.ketQua !== 'bat-duoc');
      if (!that.length) ly.push('không có bản ghi cấu hình thật');
      if (c !== 'S11' && !dc.length) ly.push('không có đối chứng');
      for (const b of thieuThat) ly.push(`${b.id}: ${b.ly.slice(0, 3).join('; ')}`);
      for (const b of thieuDc) ly.push(`${b.id} (đối chứng): ${b.ly.slice(0, 3).join('; ')}`);
      ketQua = !lyChung.length && !thieuBt.length && !laBt.length && that.length && !thieuThat.length && !thieuDc.length && (c === 'S11' || dc.length) ? 'dat' : 'chua-chung-minh';
    }
    if (ketQua === 'khong-dat') for (const b of that.filter((x) => x.ketQua === 'vi-pham')) ly.push(`${b.id}: ${b.ro.slice(0, 3).join('; ')}`);
    ca[c] = { ketQua, ly, soThat: that.length, soThatDat: that.filter((b) => b.ketQua === 'dat').length, soDc: dc.length, soDcBat: dc.filter((b) => b.ketQua === 'bat-duoc').length };
  }
  const daDo = Object.values(ca).filter((x) => !['chua-do', 'khong-ap-dung'].includes(x.ketQua));
  const conChuaDo = Object.entries(ca).filter(([, x]) => x.ketQua === 'chua-do').map(([c]) => c);
  // ĐẠT cả buổi CHỈ khi mọi ca S1–S14 đã đo (hoặc không áp dụng, có lý do) và đều đạt. Chạy một phần (--ca=…) cho kết quả từng ca,
  // nhưng kết luận buổi là "một phần" — không bao giờ là ĐẠT.
  const ketLuan = daDo.some((x) => x.ketQua === 'khong-dat') ? 'khong-dat'
    : daDo.length && daDo.every((x) => x.ketQua === 'dat') ? (conChuaDo.length ? 'mot-phan' : 'dat') : 'chua-chung-minh';
  return { banGhi, ca, ketLuan, lyChung, conChuaDo };
}

const TEN_KQ = { dat: 'ĐẠT', 'khong-dat': 'KHÔNG ĐẠT', 'chua-chung-minh': 'CHƯA CHỨNG MINH', 'khong-ap-dung': 'Không áp dụng', 'chua-do': '(chưa đo)',
  'mot-phan': 'MỘT PHẦN — các ca đã đo đều đạt, còn ca chưa đo' };

function baoCao(kq, keKhai, { anIp = false, ipMayThu = [] } = {}) {
  const an = (s) => {
    if (!anIp) return String(s);
    let x = String(s);
    for (const a of ipMayThu) x = x.split(a).join('<IP máy thử>');
    for (const a of keKhai.ipMayDich) x = x.split(a).join('<IP Mac>');
    return x.replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '<ip>').replace(/\b[0-9a-f]{1,4}(:[0-9a-f]{0,4}){2,7}\b/gi, '<ip6>');
  };
  const d = [];
  d.push(`## B4e — proxy thử ${keKhai.loai}, chặng Windows → proxy ${keKhai.ho === 'v6' ? 'IPv6' : 'IPv4'} (${keKhai.taoLuc})`, '');
  d.push(`**Kết luận buổi đo: ${TEN_KQ[kq.ketLuan]}**`, '');
  d.push('| Ca | Kết quả | Thật đạt | Đối chứng bắt được | Ghi chú |', '|---|---|---|---|---|');
  for (const [c, x] of Object.entries(kq.ca)) {
    d.push(`| ${c} | ${TEN_KQ[x.ketQua]} | ${x.soThat !== undefined ? `${x.soThatDat}/${x.soThat}` : ''} | ${x.soDc !== undefined ? (c === 'S11' ? '—' : `${x.soDcBat}/${x.soDc}`) : ''} | ${an(x.ly.slice(0, 4).join('; ')).replace(/\|/g, '/')} |`);
  }
  d.push('', '### Từng bản ghi', '');
  for (const b of kq.banGhi) {
    d.push(`- **${b.id}** (${b.cauHinh}${b.bienThe ? `, ${b.bienThe}` : ''}): ${b.ketQua}${b.ro.length ? ` — RÒ: ${an(b.ro.slice(0, 5).join('; '))}` : ''}${b.ly.length ? ` — ${an(b.ly.slice(0, 5).join('; '))}` : ''}${b.phatHien && b.phatHien.length ? ` — PHÁT HIỆN: ${b.phatHien.join('; ')}` : ''}`);
  }
  return `${d.join('\n')}\n`;
}

function taiJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, { timeout: 20_000, agent: false }, (res) => {
      let s = ''; res.setEncoding('utf8'); res.on('data', (c) => { s += c; });
      res.on('end', () => { try { const j = JSON.parse(s); if (res.statusCode !== 200 || !j.ok) reject(new Error(`${url}: HTTP ${res.statusCode} ${j.loi || ''}`)); else resolve(j); } catch (e) { reject(e); } });
    }).on('error', reject).on('timeout', function het() { this.destroy(new Error('hết giờ')); });
  });
}

async function chayDongLenh() {
  const ts = {};
  for (const a of process.argv.slice(2)) { const m = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(a); if (m) ts[m[1]] = m[2] ?? true; }
  const thuMuc = ts['thu-muc'];
  if (!thuMuc || !ts.mac || !ts['ip-may-thu']) { console.error('Cần --thu-muc, --mac, --ip-may-thu, --ghi-tu, --ghi-den'); process.exit(1); }
  const keKhai = JSON.parse(fs.readFileSync(path.join(thuMuc, 'ke-khai-b4.json'), 'utf8'));
  const loiNguon = [];
  const tu = new Date(Math.min(...keKhai.banGhi.map((r) => r.tBatDau).filter(Number.isFinite), Date.now()) - 60_000).toISOString();
  const tai = async (nguon) => {
    // --nhat-ky-co-san: chấm LẠI một buổi đã đo — dùng nhật ký máy đích/proxy đã tải về lúc chấm lần đầu (b4-<nguồn>.json).
    if (ts['nhat-ky-co-san']) {
      const tep = path.join(thuMuc, `b4-${nguon}.json`);
      if (!fs.existsSync(tep)) { loiNguon.push(`thiếu nhật ký đã lưu ${tep}`); return []; }
      return JSON.parse(fs.readFileSync(tep, 'utf8'));
    }
    try {
      const j = await taiJson(`http://${ts.mac}:18999/b4/nhat-ky?nguon=${nguon}&tu=${encodeURIComponent(tu)}`);
      if (j.hong) loiNguon.push(`nhật ký ${nguon} có ${j.hong} dòng hỏng`);
      fs.writeFileSync(path.join(thuMuc, `b4-${nguon}.json`), JSON.stringify(j.suKien), { mode: 0o600 });
      return j.suKien;
    } catch (e) { loiNguon.push(`không tải được nhật ký ${nguon}: ${e.message}`); return []; }
  };
  const suKienMayDich = await tai('may-dich');
  const suKienProxy = await tai('proxy');
  let goi = null; let khongDoc = 0; let tong = 0;
  const pcap = path.join(thuMuc, 'goi-tin.pcapng');
  if (fs.existsSync(pcap)) {
    try { const p = docPcapng(fs.readFileSync(pcap)); goi = p.goi; khongDoc = p.khongDocDuoc; tong = p.tongGoi; } catch (e) { loiNguon.push(`bản ghi gói tin hỏng: ${e.message}`); }
  } else loiNguon.push('thiếu bản ghi gói tin');
  const tepWfp = path.join(thuMuc, 'wfp.json');
  const wfp = fs.existsSync(tepWfp) ? JSON.parse(fs.readFileSync(tepWfp, 'utf8').replace(/^﻿/, '')) : null;
  if (!wfp) loiNguon.push('thiếu WFP');
  // Nhật ký Security tự ghi đè sự kiện cũ khi đầy: sự kiện cũ nhất còn lại phải có trước lúc bắt đầu ghi.
  const tepMeta = path.join(thuMuc, 'wfp-meta.json');
  const meta = fs.existsSync(tepMeta) ? JSON.parse(fs.readFileSync(tepMeta, 'utf8').replace(/^﻿/, '')) : null;
  if (!meta || !Number.isFinite(meta.suKienCuNhat) || meta.suKienCuNhat > Number(ts['ghi-tu']) - 5000) loiNguon.push('nhật ký Security có thể đã ghi đè sự kiện WFP đầu buổi (hoặc thiếu wfp-meta.json)');
  const tepBay = path.join(thuMuc, 'bay-loopback.jsonl');
  const suKienBay = fs.existsSync(tepBay) ? fs.readFileSync(tepBay, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l)) : null;
  if (!suKienBay) loiNguon.push('thiếu nhật ký bẫy loopback');
  const ipMayThu = new Set(String(ts['ip-may-thu']).split(',').filter(Boolean).map(ip));
  // Mọi địa chỉ máy thử từng có trong buổi (VD địa chỉ IPv6 mới sau khi Wi-Fi nối lại) đều là IP thật.
  for (const x of [...(keKhai.ipMayThuDau || []), ...(keKhai.suCoMang || []).flatMap((e) => [...(e.truoc || []), ...(e.sau || [])])]) ipMayThu.add(ip(x));
  // Địa chỉ nguồn của MỌI sự kiện WFP (chỉ kết nối RA) là địa chỉ của chính máy thử — kể cả địa chỉ chỉ tồn tại thoáng qua giữa hai lần
  // kịch bản lấy mẫu. Trừ loopback, link-local, địa chỉ rỗng.
  for (const w of wfp || []) {
    const a = ip(w.src);
    if (a && !['127.0.0.1', '::1', '0.0.0.0', '::'].includes(a) && !/^fe80:/i.test(a) && !a.startsWith('169.254.') && !a.startsWith('127.')) ipMayThu.add(a);
  }
  const netLogCua = (r) => {
    if (!r.netLog || !fs.existsSync(r.netLog)) return null;
    try { return tomTat(docNetLog(fs.readFileSync(r.netLog)), { congCau: r.congCau }); } catch { return { hopLe: false }; }
  };
  // PID tiến trình đối chứng độ phủ đầu buổi: từ wfp-meta.json (buổi đo ghi), hoặc --pid-doi-chung=<pid> khi chấm LẠI buổi cũ (đã
  // xác minh tay bằng WFP: kết nối đầu tiên của PID đó nằm trong phần đối chứng, trước mọi bản ghi).
  const pidDc = meta && Number.isInteger(meta.pidDoiChung) ? meta.pidDoiChung : (/^\d+$/.test(String(ts['pid-doi-chung'] || '')) ? Number(ts['pid-doi-chung']) : null);
  // Khoảng sống: từ wfp-meta.json (buổi đo ghi), hoặc khi chấm lại buổi cũ: từ lúc bắt đầu ghi tới lúc bắt đầu bản ghi đầu tiên.
  const doi = meta && Array.isArray(meta.doiDoiChung) && meta.doiDoiChung.every(Number.isFinite) ? { tu: meta.doiDoiChung[0], den: meta.doiDoiChung[1] }
    : { tu: Number(ts['ghi-tu']), den: Math.min(...keKhai.banGhi.map((r) => r.tBatDau).filter(Number.isFinite)) };
  const pidNgoaiPhienBiet = pidDc ? { [pidDc]: doi } : {};
  const kq = chamBuoi({ pidNgoaiPhienBiet, keKhai, wfp, goi, goiKhongDocDuoc: khongDoc, goiTong: tong, suKienMayDich, suKienProxy, suKienBay, ipMayThu,
    ghiTu: Number(ts['ghi-tu']), ghiDen: Number(ts['ghi-den']), netLogCua, loiNguon });
  fs.writeFileSync(path.join(thuMuc, 'danh-gia-b4.md'), baoCao(kq, keKhai), { mode: 0o600 });
  const anIp = baoCao(kq, keKhai, { anIp: true, ipMayThu: [...ipMayThu] });
  fs.writeFileSync(path.join(thuMuc, 'danh-gia-b4-an-ip.md'), anIp);
  fs.writeFileSync(path.join(thuMuc, 'danh-gia-b4.json'), JSON.stringify(kq, null, 1), { mode: 0o600 });
  process.stdout.write(anIp);
  process.exit(kq.ketLuan === 'dat' ? 0 : kq.ketLuan === 'khong-dat' ? 3 : 2);
}

if (require.main === module) chayDongLenh().catch((e) => { console.error(e.message); process.exit(1); });

module.exports = { chamBuoi, chamBanGhi, baoCao };
