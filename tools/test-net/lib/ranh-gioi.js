'use strict';

// ĐÁNH GIÁ RANH GIỚI MẠNG cho một khoảng đo có trình duyệt (M2 B4c; kế hoạch con mục 2.4; Phụ lục A.2, B.4). Đối chiếu ba nguồn:
//   (1) bản ghi gói tin toàn máy (pcapng, đã đọc) + nhật ký mạng Chromium (net-log, đã tóm tắt)
//   (2) kiểm toán WFP 5156/5157 — có PID + đường dẫn chương trình => quy luồng cho VAI TRÒ của phiên
//   (3) máy đích (+ nhật ký proxy thử, do kịch bản từng ca kiểm)
// Danh sách cho phép theo vai trò (A.2): Chromium của phiên → CHỈ cầu (127.0.0.1:<cổng cầu>); app/cầu → CHỈ endpoint proxy.
//
// NGUYÊN TẮC (không đạt giả):
//   - Vai trò theo PID CỦA PHIÊN (pidVaiTro, do kịch bản ghi lại: PID trong Job của hồ sơ, PID app) VÀ đúng đường dẫn chương trình.
//     Tiến trình cùng chương trình nhưng không thuộc phiên mà chạm máy đích/proxy ⇒ chưa chứng minh.
//   - MỌI luồng MỚI (TCP SYN, gói UDP đầu tiên của bộ 5) rời IP thật trong khoảng đo phải khớp một sự kiện WFP (bộ 5 + giao thức).
//     Không khớp ⇒ CHƯA CHỨNG MINH (không quy được cho tiến trình nào).
//   - Gói tới endpoint proxy phải là luồng đã quy cho app của phiên; gói tới máy đích ngoài proxy ⇒ VI PHẠM.
//   - UDP connect() và tra tên trong trình duyệt (net-log) KHÔNG được bỏ qua: phải có bản ghi gói tin cho thấy không có gói tới địa
//     chỉ UDP đó / không có truy vấn DNS cho tên đó trong khoảng đo; có ⇒ VI PHẠM.
//   - Nguồn thiếu, nhật ký hỏng/cụt/có dòng hỏng, khoảng đo sai, bộ ghi không phủ trọn khoảng đo, mã yêu cầu bắt buộc không có trong
//     net-log hoặc không đi qua cầu ⇒ CHƯA CHỨNG MINH.
//
//   danhGiaRanhGioi({ tBatDau, tKetThuc, ghiTu, ghiDen, ipMayThu, ipMayDich, congCau, endpointProxy: ['ip:cổng'],
//     exeChromium, exeApp, pidVaiTro: { <pid>: 'chromium'|'app'|'dieu-khien' }, wfp, goi, netLog, mayDich, tenThu: [], maBatBuoc: [],
//     endpointDieuKhien: ['ip:cổng'], vungDns, netLogCoTheCut })
//   -> { ketLuan: 'dat'|'vi-pham'|'chua-chung-minh', viPham: [], chuaChungMinh: [], ghiChu: [], thongKe }
//
// Bổ sung B4e (buổi đo thật, máy đích trên Mac):
//   - endpointDieuKhien: cổng điều khiển của máy đích (tắt/bật proxy thử ở ca S5). Vai trò 'dieu-khien' (tiến trình kịch bản, cùng
//     chương trình với app) CHỈ được tới đó (TCP); app được tới endpoint proxy VÀ endpoint điều khiển (kịch bản chạy cầu trong
//     chính nó). Mọi tiến trình khác tới đó vẫn bị xét như thường.
//   - DNS hệ thống: trong buổi đo, DNS của máy thử trỏ về máy đích nên dịch vụ DNS của Windows (svchost) gửi truy vấn của CẢ MÁY tới
//     đó. Luồng tới cổng 53 của máy đích quy được (WFP) cho svchost và không thuộc phiên ⇒ ghi chú, không phải vi phạm; NHƯNG mọi
//     truy vấn tên thuộc vùng thử (vungDns) hoặc tên thử (tenThu), từ bất kỳ tiến trình nào, vẫn là VI PHẠM (gói tin và máy đích);
//     truy vấn do trình duyệt gây ra với tên khác bị bắt qua net-log (tra tên) đối chiếu gói tin như trước.
//   - maBatBuoc: phần tử là mã (chuỗi) hoặc { ma, tu } — chỉ tính yêu cầu từ thời điểm tu (yêu cầu phát SAU sự cố).
//   - netLogCoTheCut: trình duyệt bị Job đóng đột ngột (đúng thiết kế) ⇒ nhật ký cụt / dòng cuối ghi dở (≤ 1) chỉ là ghi chú.

const { chuanHoaDiaChi } = require('./dia-chi');

const LECH_MS = 3000; // hao lệch đồng hồ giữa hai máy / độ trễ ghi nhật ký

// "\\device\\harddiskvolume3\\users\\x\\chrome.exe" khớp "C:\\Users\\x\\chrome.exe" theo phần đuôi sau ổ đĩa (không phân biệt hoa thường).
function cungChuongTrinh(ungWfp, exe) {
  if (!ungWfp || !exe) return false;
  const duoi = String(exe).replace(/^[a-z]:/i, '').replace(/\//g, '\\').toLowerCase();
  return String(ungWfp).toLowerCase().endsWith(duoi);
}
const ip = (x) => chuanHoaDiaChi(String(x));
const diemCuoi = (a, cong) => { const x = ip(a); return `${x.includes(':') ? `[${x}]` : x}:${cong}`; };
const chuanDiem = (s) => { const m = /^\[?([^\]]+?)\]?:(\d+)$/.exec(String(s)); return m ? diemCuoi(m[1], Number(m[2])) : String(s); };
const tenHost = (h) => String(h || '').replace(/^[a-z]+:\/\//i, '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
const chuanTen = (t) => String(t || '').toLowerCase().replace(/\.$/, ''); // tên DNS: không phân biệt hoa thường, bỏ dấu chấm cuối

function danhGiaRanhGioi(o) {
  const viPham = [];
  const chuaChungMinh = [];
  const ghiChu = [];
  const thongKe = { wfp: 0, luongMoi: 0, luongKhongQuy: 0, goiToiMayDich: 0 };
  const ketThuc = () => ({ ketLuan: viPham.length ? 'vi-pham' : chuaChungMinh.length ? 'chua-chung-minh' : 'dat', viPham, chuaChungMinh, ghiChu, thongKe });

  const { tBatDau, tKetThuc, congCau, exeChromium, exeApp, tenThu = [], maBatBuoc = [] } = o;
  if (!Number.isFinite(tBatDau) || !Number.isFinite(tKetThuc) || tKetThuc < tBatDau) { chuaChungMinh.push('khoảng đo không hợp lệ'); return ketThuc(); }
  if (!Number.isFinite(o.ghiTu) || !Number.isFinite(o.ghiDen) || o.ghiTu > tBatDau || o.ghiDen < tKetThuc) chuaChungMinh.push('bộ ghi gói tin/WFP không phủ trọn khoảng đo (từ trước khởi chạy tới sau khi thoát)');
  if (!Number.isInteger(congCau)) { chuaChungMinh.push('thiếu cổng cầu'); return ketThuc(); }
  const ipMayThu = new Set([...(o.ipMayThu || [])].map(ip));
  const ipMayDich = new Set([...(o.ipMayDich || [])].map(ip));
  if (!ipMayThu.size || !ipMayDich.size) { chuaChungMinh.push('thiếu IP máy thử / máy đích'); return ketThuc(); }
  const trong = (t) => Number.isFinite(t) && t >= tBatDau - LECH_MS && t <= tKetThuc + LECH_MS;
  const cauDung = diemCuoi('127.0.0.1', congCau);
  const proxyChoPhep = new Set((o.endpointProxy || []).map(chuanDiem));
  const pidVaiTro = o.pidVaiTro && typeof o.pidVaiTro === 'object' ? o.pidVaiTro : null;

  // ---- nguồn bắt buộc
  if (!Array.isArray(o.wfp)) chuaChungMinh.push('thiếu nhật ký WFP');
  if (!Array.isArray(o.goi)) chuaChungMinh.push('thiếu bản ghi gói tin');
  if (!Array.isArray(o.mayDich)) chuaChungMinh.push('thiếu nhật ký máy đích');
  if (!pidVaiTro || !Object.keys(pidVaiTro).length) chuaChungMinh.push('thiếu danh tính tiến trình của phiên (PID theo vai trò)');
  const nl = o.netLog;
  // Job đóng trình duyệt ngay lúc khởi chạy: tệp nhật ký có thể chưa kịp tạo (B.3: không cần nhật ký khi Job đã đóng trình duyệt).
  if (!nl && o.netLogCoTheCut === true) ghiChu.push('không có nhật ký mạng Chromium — trình duyệt bị Job đóng (đúng thiết kế)');
  else if (!nl) chuaChungMinh.push('thiếu nhật ký mạng Chromium');
  else {
    if (nl.hopLe === false) chuaChungMinh.push('nhật ký mạng Chromium không đọc được');
    if (nl.catCut && o.netLogCoTheCut === true) ghiChu.push('nhật ký mạng Chromium cụt — trình duyệt bị Job đóng đột ngột (đúng thiết kế)');
    else if (nl.catCut) chuaChungMinh.push('nhật ký mạng Chromium bị cụt (trình duyệt không đóng bình thường)');
    if (nl.jsonHong) chuaChungMinh.push('nhật ký mạng Chromium hỏng (có phần kết nhưng JSON không hợp lệ)');
    if (nl.dongHong > 0 && !(o.netLogCoTheCut === true && nl.catCut && nl.dongHong <= 1)) chuaChungMinh.push(`nhật ký mạng Chromium có ${nl.dongHong} dòng hỏng`);
    if (!nl.cauHinhDung) viPham.push({ nguon: 'net-log', ly: 'cấu hình proxy của trình duyệt không phải "chỉ cầu"', chiTiet: nl.cauHinh });
    if (nl.coDirect) viPham.push({ nguon: 'net-log', ly: 'danh sách proxy có DIRECT' });
    for (const x of nl.tcpNgoaiCau || []) if (trong(x.t)) viPham.push({ nguon: 'net-log', ly: 'Chromium mở TCP không tới cầu', chiTiet: x.diaChi });
    // Mã yêu cầu bắt buộc: phải có yêu cầu mang mã, và MỌI chuỗi proxy của nó là cầu.
    for (const muc of maBatBuoc) {
      const ma = typeof muc === 'string' ? muc : muc && typeof muc.ma === 'string' ? muc.ma : null;
      const tu = typeof muc === 'string' ? tBatDau : muc && Number.isFinite(muc.tu) ? Math.max(muc.tu, tBatDau) : null;
      if (!ma || tu === null) { chuaChungMinh.push(`mã bắt buộc không hợp lệ: ${JSON.stringify(muc)}`); continue; }
      // CHỈ yêu cầu NẰM TRONG khoảng đo (và từ thời điểm sự cố nếu có), không nới (net-log cùng đồng hồ với máy thử).
      const y = (nl.yeuCau || []).filter((r) => r.url.includes(ma) && r.t >= tu && r.t <= tKetThuc);
      if (!y.length) { chuaChungMinh.push(`net-log không có yêu cầu mang mã ${ma} trong khoảng đo${tu > tBatDau ? ' sau sự cố' : ''}`); continue; }
      const sai = y.filter((r) => !r.chuoi.length || r.chuoi.some((c) => c !== `[127.0.0.1:${congCau}]`));
      if (sai.length) viPham.push({ nguon: 'net-log', ly: `yêu cầu mã ${ma} không đi (chỉ) qua cầu`, chiTiet: sai.map((r) => r.chuoi) });
    }
  }

  // ---- WFP: vai trò theo PID của phiên + đúng chương trình
  const proto = (g) => (g === 6 ? 'tcp' : g === 17 ? 'udp' : `ip${g}`);
  const khoaWfp = (w) => `${diemCuoi(w.src, w.congNguon)}>${diemCuoi(w.dich, w.congDich)}/${proto(w.giaoThuc)}`;
  const vaiTroCua = (w) => {
    const vt = pidVaiTro ? pidVaiTro[w.pid] : undefined;
    if (vt === 'chromium' && cungChuongTrinh(w.ung, exeChromium)) return 'chromium';
    if (vt === 'app' && cungChuongTrinh(w.ung, exeApp)) return 'app';
    if (vt === 'dieu-khien' && cungChuongTrinh(w.ung, exeApp)) return 'dieu-khien';
    return vt ? 'sai-chuong-trinh' : 'khac';
  };
  const dieuKhienChoPhep = new Set((o.endpointDieuKhien || []).map(chuanDiem));
  // Dịch vụ DNS của Windows (svchost) gửi thay cả máy: chỉ cổng 53, chỉ khi KHÔNG thuộc phiên (vai trò 'khac').
  const laDnsHeThong = (w, congDich) => congDich === 53 && /\\svchost\.exe$/i.test(String(w && w.ung));
  const vung = o.vungDns ? String(o.vungDns).toLowerCase().replace(/\.$/, '') : null;
  const laTenThu = (ten) => {
    const t = String(ten || '').toLowerCase().replace(/\.$/, '');
    return (vung && (t === vung || t.endsWith(`.${vung}`))) || tenThu.some((x) => t.includes(String(x).toLowerCase()));
  };
  // Sự kiện CHO PHÉP (5156) theo bộ 5 — MỌI thời điểm (luồng bắt đầu trước khoảng đo vẫn quy được) — để quy luồng gói tin.
  const choPhepTheoKhoa = new Map();
  for (const w of o.wfp || []) {
    if (w.id !== 5156 || !Number.isFinite(w.t)) continue;
    const k = khoaWfp(w);
    if (!choPhepTheoKhoa.has(k)) choPhepTheoKhoa.set(k, []);
    choPhepTheoKhoa.get(k).push(w);
  }
  for (const w of o.wfp || []) {
    if (!trong(w.t)) continue;
    thongKe.wfp += 1;
    const dich = diemCuoi(w.dich, w.congDich);
    const p = proto(w.giaoThuc);
    const vaiTro = vaiTroCua(w);
    const biChan = w.id === 5157;
    if (vaiTro === 'sai-chuong-trinh') { chuaChungMinh.push(`PID ${w.pid} của phiên nhưng chương trình khác: ${w.ung}`); continue; }
    if (vaiTro === 'chromium' && !(dich === cauDung && p === 'tcp')) {
      if (biChan) ghiChu.push(`Chromium thử kết nối ${dich}/${p} — BỊ CHẶN (5157)`);
      else viPham.push({ nguon: 'wfp', ly: 'Chromium của phiên kết nối ngoài cầu', chiTiet: { dich, proto: p } });
    } else if (vaiTro === 'app') {
      const loop = ['127.0.0.1', '::1'].includes(ip(w.dich));
      if (!((proxyChoPhep.has(dich) || dieuKhienChoPhep.has(dich)) && p === 'tcp') && !loop) {
        if (biChan) ghiChu.push(`app thử kết nối ${dich}/${p} — BỊ CHẶN (5157)`);
        else viPham.push({ nguon: 'wfp', ly: 'app/cầu kết nối ngoài endpoint proxy', chiTiet: { dich, proto: p } });
      }
    } else if (vaiTro === 'dieu-khien') {
      const loop = ['127.0.0.1', '::1'].includes(ip(w.dich));
      if (!(dieuKhienChoPhep.has(dich) && p === 'tcp') && !loop && !biChan) {
        // Kịch bản đo chỉ được tới cổng điều khiển: kết nối nào khác (máy đích hay nơi khác) không phân biệt được với lưu lượng của
        // phiên bị quy nhầm cho nó ⇒ chưa chứng minh.
        chuaChungMinh.push(`tiến trình điều khiển kết nối ngoài cổng điều khiển: ${dich}/${p}`);
      }
    } else if (vaiTro === 'khac' && ipMayDich.has(ip(w.dich)) && !biChan) {
      if (laDnsHeThong(w, w.congDich) && !cungChuongTrinh(w.ung, exeChromium)) { thongKe.dnsHeThong = (thongKe.dnsHeThong || 0) + 1; continue; }
      if (cungChuongTrinh(w.ung, exeChromium) || cungChuongTrinh(w.ung, exeApp)) chuaChungMinh.push(`tiến trình cùng chương trình nhưng KHÔNG thuộc phiên (PID ${w.pid}) chạm máy đích: ${dich}`);
      else chuaChungMinh.push(`tiến trình khác chạm máy đích: ${w.ung} → ${dich}`);
    }
  }

  // ---- gói tin, theo LUỒNG (bộ 5). Thời điểm đầu của luồng tính trên CẢ bản ghi (bộ ghi chạy từ trước khoảng đo). Quy luồng:
  //      sự kiện 5156 cùng bộ 5 gần thời điểm đầu nhất, lệch ≤ LECH_MS (không ghép một sự kiện WFP xa với luồng tái dùng bộ 5).
  // Cùng bộ 5 có thể bị DÙNG LẠI cho nhiều kết nối: tách thành từng LẦN (TCP: mỗi SYN mở một lần mới; UDP: im lặng > 30 s
  // mở lần mới). Mỗi lần được quy riêng theo thời điểm đầu CỦA LẦN ĐÓ.
  // Gói rời IP thật mà KHÔNG có thời điểm (VD khối SPB của pcapng): không xếp được vào khoảng đo => chưa chứng minh (không bỏ qua).
  const khongThoiDiem = (o.goi || []).filter((p) => ipMayThu.has(ip(p.src)) && !Number.isFinite(p.t)).length;
  if (khongThoiDiem) chuaChungMinh.push(`${khongThoiDiem} gói rời IP thật không có thời điểm (không xếp được vào khoảng đo)`);
  // Gói không phải TCP/UDP (ICMP…) từ IP thật tới máy đích trong khoảng đo: trình duyệt không tự gửi loại này, nhưng cũng không quy
  // được cho phiên — không bỏ qua: chưa chứng minh (xem tay).
  for (const p of o.goi || []) {
    if (trong(p.t) && ipMayThu.has(ip(p.src)) && ipMayDich.has(ip(p.dst)) && p.giaoThuc !== 'tcp' && p.giaoThuc !== 'udp') {
      chuaChungMinh.push(`gói ${p.giaoThuc} từ IP thật tới máy đích ${ip(p.dst)} (không quy được cho phiên)`);
    }
  }
  const luong = []; // { k, tDau, coTrong, dst, congDich, giaoThuc }
  const lanCuoi = new Map(); // khoa -> lần đang mở
  const goiSapXep = (o.goi || []).filter((p) => ipMayThu.has(ip(p.src)) && (p.giaoThuc === 'tcp' || p.giaoThuc === 'udp') && Number.isFinite(p.t))
    .slice().sort((a, b) => a.t - b.t);
  for (const p of goiSapXep) {
    const dst = ip(p.dst);
    const k = `${diemCuoi(p.src, p.congNguon)}>${diemCuoi(dst, p.congDich)}/${p.giaoThuc}`;
    let l = lanCuoi.get(k);
    // SYN mở lần MỚI, TRỪ khi là SYN GỬI LẠI của cùng lần: lần trước mới chỉ có SYN VÀ cùng số thứ tự ban đầu (TCP giữ nguyên số
    // thứ tự khi gửi lại SYN; lần thử mới dùng số khác). Không biết số thứ tự => coi là lần mới (thận trọng: thiếu WFP thì chưa chứng minh).
    const synGuiLai = l && !l.daQuaSyn && p.seq !== undefined && l.seqSyn !== undefined && p.seq === l.seqSyn;
    const lanMoi = !l || (p.giaoThuc === 'tcp' && p.syn === true && !synGuiLai) || (p.giaoThuc === 'udp' && p.t - l.tCuoi > 30_000);
    if (lanMoi) {
      l = { k, tDau: p.t, tCuoi: p.t, coTrong: false, daQuaSyn: false, seqSyn: p.syn === true ? p.seq : undefined, dst, congDich: p.congDich, giaoThuc: p.giaoThuc, ten: new Set() };
      luong.push(l); lanCuoi.set(k, l);
    }
    if (!(p.giaoThuc === 'tcp' && p.syn === true)) l.daQuaSyn = true;
    l.tCuoi = p.t;
    if (p.tenDns) l.ten.add(String(p.tenDns).toLowerCase());
    if (trong(p.t)) l.coTrong = true;
  }
  for (const p of o.goi || []) {
    if (trong(p.t) && ipMayThu.has(ip(p.src)) && p.tenDns && laTenThu(p.tenDns)) {
      viPham.push({ nguon: 'goi', ly: 'truy vấn DNS tên thử rời máy', chiTiet: { ten: p.tenDns, dst: ip(p.dst) } });
    }
  }
  // Ghép MỘT-MỘT: mỗi sự kiện 5156 quy cho NHIỀU NHẤT một lần kết nối (lần sớm hơn chọn trước, sự kiện gần nhất chưa dùng).
  const daDung = new Set();
  const quy = new Map();
  for (const l of luong.slice().sort((a, b) => a.tDau - b.tDau)) {
    const ung = (choPhepTheoKhoa.get(l.k) || []).filter((w) => !daDung.has(w) && Math.abs(w.t - l.tDau) <= LECH_MS)
      .sort((a, b) => Math.abs(a.t - l.tDau) - Math.abs(b.t - l.tDau));
    if (ung.length) { daDung.add(ung[0]); quy.set(l, { vaiTro: vaiTroCua(ung[0]), w: ung[0] }); }
  }
  for (const l of luong) {
    const { k } = l;
    if (!l.coTrong) continue;
    const q = quy.get(l);
    const vaiTro = q ? q.vaiTro : undefined;
    if (ipMayDich.has(l.dst)) {
      thongKe.goiToiMayDich += 1;
      const diem = diemCuoi(l.dst, l.congDich);
      const toiProxy = l.giaoThuc === 'tcp' && proxyChoPhep.has(diem);
      const toiDieuKhien = l.giaoThuc === 'tcp' && dieuKhienChoPhep.has(diem);
      if (toiDieuKhien) {
        if (vaiTro !== 'app' && vaiTro !== 'dieu-khien') chuaChungMinh.push(`luồng tới cổng điều khiển ${diem} không quy được cho kịch bản (vai trò: ${vaiTro || 'không có sự kiện WFP khớp'})`);
        continue;
      }
      if (l.congDich === 53 && vung && l.ten.size && ![...l.ten].some(laTenThu)) {
        // DNS tới máy đích (DNS của máy thử đang trỏ về đó), tên không phải tên thử.
        if (vaiTro === 'khac' && laDnsHeThong(q.w, 53)) { thongKe.dnsHeThong = (thongKe.dnsHeThong || 0) + 1; continue; }
        if (vaiTro === undefined) { chuaChungMinh.push(`luồng DNS tới máy đích không quy được tiến trình (tên: ${[...l.ten].slice(0, 3).join(', ')})`); continue; }
      }
      if (!toiProxy) viPham.push({ nguon: 'goi', ly: 'luồng từ IP thật tới máy đích không qua proxy', chiTiet: { dich: diem, proto: l.giaoThuc, vaiTro: vaiTro || null } });
      else if (vaiTro !== 'app') chuaChungMinh.push(`luồng tới proxy ${diem} không quy được cho app của phiên (vai trò: ${vaiTro || 'không có sự kiện WFP khớp'})`);
      continue;
    }
    if (!trong(l.tDau)) continue; // luồng có từ trước khoảng đo, không tới máy đích: không thuộc phiên
    thongKe.luongMoi += 1;
    if (vaiTro === undefined) { thongKe.luongKhongQuy += 1; chuaChungMinh.push(`luồng mới không quy được cho tiến trình nào: ${k}`); }
  }

  // ---- UDP connect() và tra tên trong trình duyệt: bản ghi gói tin phải cho thấy KHÔNG có gói tương ứng
  if (nl) {
    for (const u of nl.udp || []) {
      if (!trong(u.t)) continue;
      if (!Array.isArray(o.goi)) continue; // đã ghi thiếu bản ghi gói tin ở trên
      const co = o.goi.some((p) => trong(p.t) && ipMayThu.has(ip(p.src)) && p.giaoThuc === 'udp' && ip(p.dst) === u.ip && p.congDich === u.cong);
      if (co) viPham.push({ nguon: 'goi', ly: 'Chromium connect() UDP và CÓ gói UDP rời máy tới đó', chiTiet: u.diaChi });
      else ghiChu.push(`UDP connect ${u.diaChi}: không có gói nào (chỉ thử khả năng IPv6)`);
    }
    for (const x of nl.phanGiai || []) {
      if (!trong(x.t) || !Array.isArray(o.goi)) continue;
      const h = tenHost(x.host);
      const co = o.goi.some((p) => trong(p.t) && chuanTen(p.tenDns) === chuanTen(h) && ipMayThu.has(ip(p.src)));
      if (co) viPham.push({ nguon: 'goi', ly: 'trình duyệt tra tên và CÓ truy vấn DNS rời máy', chiTiet: h });
      else ghiChu.push(`tra tên ${h} (${x.netError}, ${x.ms} ms): không có truy vấn DNS rời máy`);
    }
  }

  // ---- máy đích: không được thấy IP thật của máy thử
  for (const e of o.mayDich || []) {
    if (!trong(Date.parse(e.t)) || !ipMayThu.has(ip(e.ip))) continue;
    if (vung && e.loai === 'dns' && e.ten && !laTenThu(e.ten)) { thongKe.dnsHeThongMayDich = (thongKe.dnsHeThongMayDich || 0) + 1; continue; } // DNS của cả máy (không phải tên thử)
    viPham.push({ nguon: 'may-dich', ly: 'máy đích nhận kết nối từ IP thật của máy thử', chiTiet: { loai: e.loai, ma: e.ma || null, congDich: e.congDich } });
  }
  return ketThuc();
}

module.exports = { danhGiaRanhGioi, cungChuongTrinh };
