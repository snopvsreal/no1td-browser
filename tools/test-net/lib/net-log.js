'use strict';

// Đọc NHẬT KÝ MẠNG của Chromium (`--log-net-log=<tệp>`, chế độ mặc định) cho M2 B4 (Phụ lục B.3 "bằng chứng theo từng loại ca").
// Định dạng (đã xem trên CfT 158.0.8127.36): dòng 1 `{"constants":{...},`, dòng 2 `"events": [`, rồi MỖI DÒNG MỘT SỰ KIỆN kết thúc
// bằng dấu phẩy; khi Chromium đóng bình thường, tệp kết thúc bằng `]`, `"polledData": ...}`. Chromium bị dừng đột ngột => tệp
// CỤT (không có phần kết) và dòng cuối có thể ghi dở: đọc từng dòng, ghi lại `catCut` và số dòng hỏng — KHÔNG đoán.
//
// Thời điểm: `time` là ms theo đồng hồ nhịp; ms Unix = time + constants.timeTickOffset.
// Liên kết một yêu cầu với proxy đã dùng: URL_REQUEST --HTTP_STREAM_JOB_CONTROLLER_BOUND--> HTTP_STREAM_JOB_CONTROLLER, trên đó có
// PROXY_RESOLUTION_SERVICE_RESOLVED_PROXY_LIST (proxy_info: "PROXY a:b" | "DIRECT" | ...) và
// HTTP_STREAM_JOB_CONTROLLER_PROXY_SERVER_RESOLVED (proxy_chain: "[a:b]" | "[direct://]").
// Kết nối mạng thật: TCP_CONNECT_ATTEMPT (address), UDP_CONNECT (address — với UDP, connect() có thể KHÔNG gửi gói nào: Chromium
// dùng nó để thử có IPv6 không; cần bản ghi gói tin xác nhận). Phân giải tên trong trình duyệt: HOST_RESOLVER_MANAGER_REQUEST.

const { phanTichDiaChi } = require('./dia-chi');

function docNetLog(vanBan) {
  const s = Buffer.isBuffer(vanBan) ? vanBan.toString('utf8') : String(vanBan);
  const kq = { hopLe: false, catCut: true, jsonHong: false, dongHong: 0, phienBan: null, tickOffset: null, suKien: [], loi: null };
  let hangSo = null;
  let dsTho = null;
  // Thử đọc trọn tệp (đóng bình thường).
  try {
    const j = JSON.parse(s);
    hangSo = j.constants;
    dsTho = Array.isArray(j.events) ? j.events : null;
    kq.catCut = false;
  } catch {
    // Tệp cụt: dòng 1 là constants (kết thúc bằng "},"), sau "events": [ là các dòng sự kiện.
    const dong = s.split(/\r?\n/);
    const d1 = (dong[0] || '').replace(/,\s*$/, '');
    try { hangSo = JSON.parse(`${d1}}`).constants; } catch { kq.loi = 'không đọc được phần constants'; return kq; }
    const i = dong.findIndex((x) => /^"events":\s*\[$/.test(x.trim()));
    if (i < 0) { kq.loi = 'không thấy danh sách events'; return kq; }
    dsTho = [];
    for (let k = i + 1; k < dong.length; k += 1) {
      const x = dong[k].trim().replace(/,$/, '');
      if (!x) continue;
      if (x.startsWith(']')) { kq.catCut = false; kq.jsonHong = true; break; } // có phần kết mà JSON tổng hỏng => HỎNG (không coi là đủ)
      try { dsTho.push(JSON.parse(x)); } catch { kq.dongHong += 1; }
    }
  }
  if (!hangSo || !hangSo.logEventTypes || hangSo.timeTickOffset === undefined || !dsTho) { kq.loi = kq.loi || 'thiếu constants/events'; return kq; }
  const tenSuKien = {};
  for (const [k, v] of Object.entries(hangSo.logEventTypes)) tenSuKien[v] = k;
  const tenNguon = {};
  for (const [k, v] of Object.entries(hangSo.logSourceType || {})) tenNguon[v] = k;
  const goc = Number(hangSo.timeTickOffset);
  kq.tickOffset = goc;
  kq.phienBan = (hangSo.clientInfo && hangSo.clientInfo.version) || null;
  // Số chặt: chỉ số hữu hạn hoặc chuỗi chữ số thập phân (không nhận null, '', '  ', true… mà Number() vẫn đổi được thành số).
  const laSo = (x) => (typeof x === 'number' && Number.isFinite(x)) || (typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x));
  if (!laSo(hangSo.timeTickOffset)) { kq.loi = 'timeTickOffset không phải số'; return kq; }
  for (const e of dsTho) {
    // Sự kiện thiếu nguồn hoặc thời điểm không đọc được: HỎNG (đếm), không lặng lẽ bỏ qua.
    if (!e || typeof e !== 'object' || !e.source || !laSo(e.time)) { kq.dongHong += 1; continue; }
    kq.suKien.push({ t: Number(e.time) + goc, ten: tenSuKien[e.type] || `#${e.type}`, nguon: { id: e.source.id, loai: tenNguon[e.source.type] || `#${e.source.type}` },
      pha: e.phase, params: e.params || {} });
  }
  kq.hopLe = true;
  return kq;
}

// Tóm tắt nhật ký đã đọc. congCau: cổng cầu của phiên (kết nối hợp lệ duy nhất của trình duyệt là 127.0.0.1:<congCau>).
function tomTat(nl, { congCau } = {}) {
  const ev = nl.suKien;
  const cauHinh = ev.filter((e) => e.ten === 'PROXY_CONFIG_CHANGED').map((e) => ({ t: e.t, cauHinh: e.params.new_config || null }));
  const cauDung = `[127.0.0.1:${congCau}]`;
  const cauHinhDung = cauHinh.length > 0 && cauHinh.every(({ cauHinh: c }) => c
    && Array.isArray(c.single_proxy) && c.single_proxy.length === 1 && c.single_proxy[0] === cauDung
    && JSON.stringify(c.bypass_list) === JSON.stringify(['<-loopback>'])
    && !c.pac_url && !c.auto_detect && !c.proxy_per_scheme && Object.keys(c).every((k) => ['single_proxy', 'bypass_list', 'source'].includes(k)));

  // controller -> { danhSach (proxy_info), chuoi (proxy_chain) }
  const dk = new Map();
  const layDk = (id) => { if (!dk.has(id)) dk.set(id, { danhSach: [], chuoi: [] }); return dk.get(id); };
  for (const e of ev) {
    if (e.ten === 'PROXY_RESOLUTION_SERVICE_RESOLVED_PROXY_LIST' && e.params.proxy_info !== undefined) layDk(e.nguon.id).danhSach.push(String(e.params.proxy_info));
    if (e.ten === 'HTTP_STREAM_JOB_CONTROLLER_PROXY_SERVER_RESOLVED' && e.params.proxy_chain !== undefined) layDk(e.nguon.id).chuoi.push(String(e.params.proxy_chain));
  }
  const yeuCau = new Map();
  for (const e of ev) {
    if (e.ten === 'URL_REQUEST_START_JOB' && e.params.url) yeuCau.set(e.nguon.id, { id: e.nguon.id, t: e.t, url: e.params.url, method: e.params.method, dieuPhoi: [] });
  }
  for (const e of ev) {
    if (e.ten === 'HTTP_STREAM_JOB_CONTROLLER_BOUND' && e.nguon.loai === 'URL_REQUEST' && yeuCau.has(e.nguon.id) && e.params.source_dependency) {
      yeuCau.get(e.nguon.id).dieuPhoi.push(e.params.source_dependency.id);
    }
  }
  const dsYeuCau = [...yeuCau.values()].map((y) => {
    const danhSach = [];
    const chuoi = [];
    for (const id of y.dieuPhoi) { const d = dk.get(id); if (d) { danhSach.push(...d.danhSach); chuoi.push(...d.chuoi); } }
    return { ...y, danhSach, chuoi };
  });
  const laDirect = (x) => /\bDIRECT\b/i.test(x) || /direct:\/\//i.test(x);
  const coDirect = [...dk.values()].some((d) => d.danhSach.some(laDirect) || d.chuoi.some(laDirect));

  const tcp = ev.filter((e) => e.ten === 'TCP_CONNECT_ATTEMPT' && e.params.address).map((e) => ({ t: e.t, diaChi: String(e.params.address), nguon: e.nguon.id }));
  // Kết nối TCP ĐÃ THÀNH (sự kiện kết thúc TCP_CONNECT có local_address + remote_address): ghép với cổng nguồn máy đích thấy để chứng
  // minh CHÍNH trình duyệt đã nối thẳng tới đích (đối chứng B4d).
  const tcpKetNoi = ev.filter((e) => e.ten === 'TCP_CONNECT' && e.params.local_address && e.params.remote_address)
    .map((e) => ({ t: e.t, local: String(e.params.local_address), remote: String(e.params.remote_address) }));
  const laCau = (d) => d === `127.0.0.1:${congCau}`;
  const udp = ev.filter((e) => e.ten === 'UDP_CONNECT' && e.params.address).map((e) => {
    const m = /^\[?([^\]]+?)\]?:(\d+)$/.exec(String(e.params.address));
    const ip = m ? phanTichDiaChi(m[1]).ip : null;
    return { t: e.t, diaChi: String(e.params.address), ip, cong: m ? Number(m[2]) : null, nguon: e.nguon.id };
  });
  const phanGiai = [];
  const pg = new Map();
  for (const e of ev) {
    if (e.ten !== 'HOST_RESOLVER_MANAGER_REQUEST') continue;
    if (e.pha === 1) { const x = { t: e.t, host: e.params.host, nguonLoai: e.nguon.loai, netError: null, ms: null }; phanGiai.push(x); pg.set(e.nguon.id, x); }
    else if (e.pha === 2 && pg.has(e.nguon.id)) { const x = pg.get(e.nguon.id); x.netError = e.params.net_error ?? 0; x.ms = e.t - x.t; pg.delete(e.nguon.id); }
  }
  return {
    phienBan: nl.phienBan, hopLe: nl.hopLe, catCut: nl.catCut, jsonHong: nl.jsonHong, dongHong: nl.dongHong, soSuKien: ev.length,
    cauHinh, cauHinhDung, coDirect,
    yeuCau: dsYeuCau,
    tcp, tcpNgoaiCau: tcp.filter((x) => !laCau(x.diaChi)), tcpKetNoi,
    udp, // connect() UDP: cần bản ghi gói tin xác nhận có/không gửi gói
    phanGiai,
  };
}

// Các yêu cầu có URL chứa mã thử (mã ở đường dẫn hoặc tham số).
const yeuCauTheoMa = (tt, ma) => tt.yeuCau.filter((y) => y.url.includes(ma));

module.exports = { docNetLog, tomTat, yeuCauTheoMa };
