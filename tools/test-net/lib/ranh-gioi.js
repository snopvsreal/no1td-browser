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
  const ketThuc = () => (thongKe.ctNgoaiPhien instanceof Set && (thongKe.ctNgoaiPhien = [...thongKe.ctNgoaiPhien]), { ketLuan: viPham.length ? 'vi-pham' : chuaChungMinh.length ? 'chua-chung-minh' : 'dat', viPham, chuaChungMinh, ghiChu, thongKe });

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
  // Tên DNS máy đích (bẫy DNS) đọc được trên CÙNG kết nối (IP + cổng nguồn mà nó thấy, giao thức): bổ sung cho bản ghi gói tin khi gói
  // không mang trọn tên (VD DNS qua TCP chia đoạn) và cho sự kiện "có kết nối dns-tcp" (không có tên).
  // Chỉ lấy tên trong [tu, den] — khoảng của CHÍNH lần kết nối (cổng nguồn có thể được dùng lại cho lần sau).
  const tenTuMayDich = (ipNguon, congNguon, giaoThuc, tu, den) => new Set((o.mayDich || [])
    .filter((e) => e.loai === 'dns' && e.ten && ip(e.ip) === ip(ipNguon) && e.cong === congNguon && (e.giaoThuc === 'tcp' ? 'tcp' : 'udp') === giaoThuc
      && Number.isFinite(tu) && Number.isFinite(den) && Date.parse(e.t) >= tu && Date.parse(e.t) <= den)
    .map((e) => String(e.ten).toLowerCase()));
  const vung = o.vungDns ? String(o.vungDns).toLowerCase().replace(/\.$/, '') : null;
  // NGOÀI PHIÊN (B4e, buổi đo 1: DNS cả máy trỏ về máy đích nên ứng dụng khác — Chrome thật, Claude, Parsec... — cũng nối tới
  // đó): sự kiện WFP của tiến trình KHÔNG thuộc phiên, chương trình KHÔNG phải Chromium thử và KHÔNG phải chương trình app (node).
  // Chỉ những luồng QUY ĐƯỢC cho chương trình như vậy mới được bỏ qua; luồng không quy được vẫn là chưa chứng minh/vi phạm.
  // Chỉ ỨNG DỤNG NGƯỜI DÙNG (ngoài thư mục \windows\): dịch vụ hệ thống có thể làm thay trình duyệt ⇒ không bao giờ được bỏ qua
  // (trừ DNS svchost với tên không phải tên thử, xử lý riêng).
  const pidNgoaiPhienBiet = o.pidNgoaiPhienBiet && typeof o.pidNgoaiPhienBiet === 'object' ? o.pidNgoaiPhienBiet : {};
  // pidNgoaiPhienBiet: { <pid>: { tu, den } } (ms) — PID có thể bị dùng lại: chỉ miễn kết nối mà sự kiện 5156 ĐẦU TIÊN của bộ 5 + PID đó
  // nằm trong khoảng sống đã biết của tiến trình.
  // Giá trị có thể là một khoảng hoặc mảng khoảng (cùng PID dùng lại ở nhiều bản ghi): đúng khi khớp MỘT khoảng.
  const trongDoiBiet = (w) => {
    const v = pidNgoaiPhienBiet[w.pid];
    return (Array.isArray(v) ? v : [v]).some((k) => trongMotDoi(w, k));
  };
  const trongMotDoi = (w, k) => {
    if (!k || !Number.isFinite(k.tu) || !Number.isFinite(k.den)) return false;
    // chinhXac: khoảng sống đo trên CÙNG đồng hồ máy thử (bắt đầu bản ghi → xác nhận thoát) ⇒ không nới; nới có thể trùm PID dùng lại.
    const truoc = k.chinhXac === true ? 0 : LECH_MS; const sau = k.chinhXac === true ? 0 : 1000;
    const trongDoi = (t) => Number.isFinite(t) && t >= k.tu - truoc && t <= k.den + sau;
    if (trongDoi(w.t)) return true; // chính sự kiện này mở trong khoảng sống
    if (k.chinhXac === true) return false; // khoảng chính xác: chỉ sự kiện nằm TRONG khoảng (không suy từ kết nối cũ)
    if (w.giaoThuc !== 6) return false; // UDP: không có dấu hiệu "lần mới" ⇒ chỉ tin sự kiện trong khoảng sống
    // Windows ghi lại 5156 của kết nối TCP cũ ~2 phút sau khi đóng (đo 20/11/2026): chỉ chấp nhận tới 5 phút sau khoảng sống.
    if (!(w.t <= k.den + 300_000)) return false;
    // Sự kiện ghi lại muộn của kết nối TCP CŨ (VD lúc đóng): bộ 5 + PID có sự kiện mở trong khoảng sống VÀ không có SYN mở lại sau đó.
    const coMoTrongDoi = (o.wfp || []).some((x) => x.id === 5156 && x.pid === w.pid && x.giaoThuc === 6 && x.congNguon === w.congNguon
      && x.congDich === w.congDich && ip(x.src) === ip(w.src) && ip(x.dich) === ip(w.dich) && trongDoi(x.t) && x.t <= w.t);
    const synSau = Array.isArray(o.goi) && o.goi.some((p) => p.giaoThuc === 'tcp' && p.syn === true && p.t > k.den && ip(p.src) === ip(w.src)
      && p.congNguon === w.congNguon && p.congDich === w.congDich && ip(p.dst) === ip(w.dich));
    return coMoTrongDoi && !synSau;
  };
  const laNgoaiPhien = (w) => Boolean(w) && !(pidVaiTro && pidVaiTro[w.pid]) && (trongDoiBiet(w) || laUngDungNgoai(w));
  const laUngDungNgoai = (w) => !(pidVaiTro && pidVaiTro[w.pid]) && !cungChuongTrinh(w.ung, exeChromium) && !cungChuongTrinh(w.ung, exeApp)
    && !/\\windows\\/i.test(String(w.ung));
  // Kết nối có TỪ TRƯỚC bản ghi: cùng bộ 5 đã có sự kiện 5156 trước khoảng đo (VD lưu lượng đối chứng độ phủ đầu buổi — WFP ghi lại
  // khi kết nối cũ đóng). Chỉ dùng cho tiến trình KHÔNG thuộc phiên và KHÔNG phải Chromium thử.
  const coTuTruoc = (w) => Boolean(w) && laNgoaiPhien(w)
    && (o.wfp || []).some((x) => x.id === 5156 && x.pid === w.pid && x.giaoThuc === w.giaoThuc && x.congNguon === w.congNguon && x.congDich === w.congDich
      && ip(x.src) === ip(w.src) && ip(x.dich) === ip(w.dich) && Number.isFinite(x.t) && x.t < tBatDau - LECH_MS);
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
      if (coTuTruoc(w)) { thongKe.tuTruocBanGhi = (thongKe.tuTruocBanGhi || 0) + 1; continue; }
      // PID đã biết (VD trình duyệt đối chứng của bản ghi khác) trong đúng khoảng sống: không phải phiên này.
      if (trongDoiBiet(w)) { thongKe.ngoaiPhien = (thongKe.ngoaiPhien || 0) + 1; (thongKe.ctNgoaiPhien ||= new Set()).add(`PID đã biết ${w.pid}`); continue; }
      if (cungChuongTrinh(w.ung, exeChromium) || cungChuongTrinh(w.ung, exeApp)) chuaChungMinh.push(`tiến trình cùng chương trình nhưng KHÔNG thuộc phiên (PID ${w.pid}) chạm máy đích: ${dich}`);
      else if (laNgoaiPhien(w)) { thongKe.ngoaiPhien = (thongKe.ngoaiPhien || 0) + 1; (thongKe.ctNgoaiPhien ||= new Set()).add(String(w.ung).split('\\').pop()); }
      else chuaChungMinh.push(`tiến trình hệ thống chạm máy đích (có thể làm thay trình duyệt): ${w.ung} → ${dich}`);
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
      l = { k, tDau: p.t, tCuoi: p.t, coTrong: false, daQuaSyn: false, seqSyn: p.syn === true ? p.seq : undefined, moBangSyn: p.syn === true, dst, src: ip(p.src), congNguon: p.congNguon, congDich: p.congDich, giaoThuc: p.giaoThuc, ten: new Set() };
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
    if (ung.length) { daDung.add(ung[0]); quy.set(l, { vaiTro: vaiTroCua(ung[0]), w: ung[0] }); continue; }
    // Không có sự kiện gần: luồng UDP dài (im > 30 s thì bị tách lần) — dùng sự kiện 5156 GẦN NHẤT TRƯỚC ĐÓ cùng bộ 5, nhưng CHỈ để
    // nhận ra luồng của chương trình ngoài phiên (không bao giờ dùng để cho một luồng là "của phiên, hợp lệ").
    // CHỈ kết nối TCP ĐÃ CÓ (không mở bằng SYN trong bản ghi gói tin): kết nối TCP mới bắt buộc có SYN, nên bộ 5 của nó không thể bị một
    // kết nối mới chiếm mà không lộ ra; sự kiện 5156 GẦN NHẤT TRƯỚC đó là sự kiện mở của chính kết nối. UDP không có dấu hiệu "lần mới"
    // ⇒ KHÔNG BAO GIỜ quy theo sự kiện cũ (luồng UDP dài của ứng dụng khác — VD Parsec — thành "chưa chứng minh": tắt ứng dụng đó khi đo).
    const cungBo5 = (choPhepTheoKhoa.get(l.k) || []);
    const daCo = l.giaoThuc === 'tcp' && l.moBangSyn !== true;
    const truoc = !daCo ? undefined : cungBo5.filter((w) => w.t <= l.tDau && !daDung.has(w)).sort((a, b) => b.t - a.t)[0];
    if (truoc) daDung.add(truoc);
    if (truoc && laNgoaiPhien(truoc)) quy.set(l, { vaiTro: 'khac', w: truoc, theoBo5: true });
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
      if (l.congDich === 53) {
        // Cửa sổ ±dung sai, nhưng KHÔNG vượt qua lần trước/lần sau cùng bộ 5 (cổng nguồn dùng lại): tên của lần khác không được gắn.
        // Có lần khác cùng bộ 5 trong vòng 30 s (cổng nguồn dùng lại): không phân biệt được tên thuộc lần nào ⇒ KHÔNG gắn tên từ Mac.
        const keCan = luong.some((x) => x !== l && x.src === l.src && x.congNguon === l.congNguon && x.giaoThuc === l.giaoThuc
          && x.tDau <= l.tCuoi + 30_000 && x.tCuoi >= l.tDau - 30_000);
        if (!keCan) for (const t of tenTuMayDich(l.src, l.congNguon, l.giaoThuc, l.tDau - LECH_MS, l.tCuoi + LECH_MS)) l.ten.add(t);
      }
      if (l.congDich === 53 && vung && l.ten.size && ![...l.ten].some(laTenThu)) {
        // DNS tới máy đích (DNS của máy thử đang trỏ về đó), tên không phải tên thử.
        if (vaiTro === 'khac' && laDnsHeThong(q.w, 53)) { thongKe.dnsHeThong = (thongKe.dnsHeThong || 0) + 1; continue; }
        if (vaiTro === undefined) { chuaChungMinh.push(`luồng DNS tới máy đích không quy được tiến trình (tên: ${[...l.ten].slice(0, 3).join(', ')})`); continue; }
      }
      const dnsTenThu = l.congDich === 53 && vung && [...l.ten].some(laTenThu);
      if (dnsTenThu && !(vaiTro === 'khac' && trongDoiBiet(q.w))) { viPham.push({ nguon: 'goi', ly: 'truy vấn DNS tên thử tới máy đích từ IP thật', chiTiet: { dich: diem, ten: [...l.ten].filter(laTenThu).slice(0, 3), vaiTro: vaiTro || null } }); continue; }
      if (!toiProxy && vaiTro === 'khac' && coTuTruoc(q.w)) { thongKe.tuTruocBanGhi = (thongKe.tuTruocBanGhi || 0) + 1; continue; }
      if (!toiProxy && vaiTro === 'khac' && !laNgoaiPhien(q.w) && !cungChuongTrinh(q.w.ung, exeChromium) && !cungChuongTrinh(q.w.ung, exeApp) && !dnsTenThu) { chuaChungMinh.push(`luồng tới máy đích ${diem}/${l.giaoThuc} của tiến trình ngoài phiên không loại trừ được: ${String(q.w.ung).split('\\').pop()} (PID ${q.w.pid})`); continue; }
      if (!toiProxy && vaiTro === 'khac' && laNgoaiPhien(q.w)) { thongKe.ngoaiPhien = (thongKe.ngoaiPhien || 0) + 1; (thongKe.ctNgoaiPhien ||= new Set()).add(String(q.w.ung).split('\\').pop()); continue; }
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
      // Gói DNS mang tên đó: bỏ những gói QUY ĐƯỢC (WFP: cùng IP + cổng nguồn tới cổng 53) cho ứng dụng người dùng ngoài phiên — tên
      // phổ biến (VD clients2.google.com) cũng có thể do Chrome thật / ứng dụng khác hỏi cùng lúc.
      const cuaNgoaiPhien = (p) => (o.wfp || []).some((w) => w.id === 5156 && ip(w.src) === ip(p.src) && w.congNguon === p.congNguon && w.congDich === 53
        && ip(w.dich) === ip(p.dst) && w.giaoThuc === (p.giaoThuc === 'tcp' ? 6 : 17) && Math.abs(w.t - p.t) <= LECH_MS && laNgoaiPhien(w));
      const co = o.goi.some((p) => trong(p.t) && chuanTen(p.tenDns) === chuanTen(h) && ipMayThu.has(ip(p.src)) && !cuaNgoaiPhien(p));
      // Chromium chỉ gây ra truy vấn DNS rời máy qua một tác vụ tra tên thật (hệ điều hành hoặc bộ DNS riêng) — net-log ghi lại mọi
      // tác vụ đó. Nhật ký ĐỦ (đọc được, không cụt, không dòng hỏng) và KHÔNG có tác vụ nào ⇒ gói cùng tên là của tiến trình khác
      // (VD svchost hỏi thay ứng dụng khác): ghi chú, không tính rò. Nhật ký không đủ ⇒ giữ nguyên mức nghiêm.
      const nhatKyDu = nl.hopLe !== false && !nl.catCut && !nl.jsonHong && !(nl.dongHong > 0) && Number.isInteger(nl.tacVuTraTen);
      if (co && nhatKyDu && nl.tacVuTraTen === 0) ghiChu.push(`tra tên ${h} bị chặn trong Chromium (không có tác vụ tra tên nào); gói DNS cùng tên là của tiến trình khác`);
      else if (co) viPham.push({ nguon: 'goi', ly: 'trình duyệt tra tên và CÓ truy vấn DNS rời máy', chiTiet: h });
      else ghiChu.push(`tra tên ${h} (${x.netError}, ${x.ms} ms): không có truy vấn DNS rời máy`);
    }
  }

  // ---- máy đích: không được thấy IP thật của máy thử
  for (const e of o.mayDich || []) {
    if (!trong(Date.parse(e.t)) || !ipMayThu.has(ip(e.ip))) continue;
    const dnsTenThuong = vung && e.loai === 'dns' && e.ten && !laTenThu(e.ten); // DNS của cả máy (không phải tên thử) — xét quy bên dưới
    // Kết nối DNS qua TCP (sự kiện kết nối không có tên): mọi tên bẫy DNS đọc được trên CHÍNH kết nối đó đều không phải tên thử ⇒ như trên.
    const tenKetNoiDns = () => {
      const t0 = Date.parse(e.t);
      const keCan = (o.mayDich || []).some((x) => x !== e && x.loai === 'tcp' && x.congDich === 53 && ip(x.ip) === ip(e.ip) && x.cong === e.cong
        && Math.abs(Date.parse(x.t) - t0) <= 30_000);
      return keCan ? new Set() : tenTuMayDich(e.ip, e.cong, 'tcp', t0, t0 + 30_000);
    };
    const tenTcp = vung && e.loai === 'tcp' && e.congDich === 53 ? tenKetNoiDns() : new Set();
    const dnsTcpTenThuong = tenTcp.size > 0 && ![...tenTcp].some(laTenThu);
    // Quy theo LẦN KẾT NỐI trong bản ghi gói tin chứa sự kiện này (cùng IP nguồn + cổng nguồn mà máy đích thấy, cổng đích, giao thức,
    // IP đích là máy đích, đang mở quanh thời điểm sự kiện ±5 s). Lần đó đã được quy (quy: sự kiện WFP mở của CHÍNH lần đó) cho ứng
    // dụng/tiến trình ngoài phiên ⇒ không phải rò của trình duyệt. Không tìm được đúng một lần kết nối như vậy ⇒ giữ nguyên tín hiệu.
    const te = Date.parse(e.t);
    const protoSk = ['tcp', 'http', 'ws'].includes(e.loai) ? 'tcp' : ['stun', 'udp'].includes(e.loai) ? 'udp' : e.loai === 'dns' ? (e.giaoThuc === 'tcp' ? 'tcp' : 'udp') : null;
    const lanCo = Number.isInteger(e.cong) && Number.isInteger(e.congDich) && protoSk
      ? luong.filter((l) => l.giaoThuc === protoSk && l.congDich === e.congDich && ipMayDich.has(l.dst) && l.k.startsWith(`${diemCuoi(e.ip, e.cong)}>`)
        && l.tDau <= te + 5000 && l.tCuoi >= te - 5000)
      : [];
    const qk = lanCo.length === 1 ? quy.get(lanCo[0]) : null;
    const wk = qk ? qk.w : null;
    // Tên thử (sự kiện DNS, hoặc kết nối dns-tcp bẫy đọc được tên thử): rò — xét TRƯỚC nhánh miễn, chỉ trừ PID đã biết trong khoảng sống.
    const tenThuSk = vung && ((e.loai === 'dns' && e.ten && laTenThu(e.ten)) || (e.loai === 'tcp' && e.congDich === 53 && [...tenKetNoiDns()].some(laTenThu)));
    if (tenThuSk && !(qk && qk.vaiTro === 'khac' && trongDoiBiet(wk))) {
      viPham.push({ nguon: 'may-dich', ly: 'bẫy DNS nhận tên thử từ IP thật của máy thử', chiTiet: { loai: e.loai, congDich: e.congDich, chuongTrinh: wk ? String(wk.ung).split('\\').pop() : null } });
      continue;
    }
    if (dnsTenThuong || dnsTcpTenThuong) {
      // Tên thường: chỉ bỏ qua khi kết nối QUY ĐƯỢC cho DNS hệ thống (svchost) hoặc tiến trình ngoài phiên. Quy cho Chromium thử/app ⇒ rò
      // (rơi xuống dưới); không quy được ⇒ chưa chứng minh (không bỏ qua chỉ vì tên).
      if (qk && qk.vaiTro === 'khac' && !cungChuongTrinh(wk.ung, exeChromium) && !cungChuongTrinh(wk.ung, exeApp)
        && (laDnsHeThong(wk, 53) || laNgoaiPhien(wk) || coTuTruoc(wk))) { thongKe.dnsHeThongMayDich = (thongKe.dnsHeThongMayDich || 0) + 1; continue; }
      if (!qk) { chuaChungMinh.push(`máy đích nhận DNS tên thường từ IP thật nhưng không quy được kết nối (${e.loai} cổng ${e.cong})`); continue; }
    }
    // Quy theo bộ 5 (sự kiện cũ, kết nối có từ trước khi ghi): chỉ chấp nhận cho ỨNG DỤNG NGƯỜI DÙNG.
    if (qk && qk.vaiTro === 'khac' && !(e.ma && maBatBuoc.length) && (!qk.theoBo5 || laUngDungNgoai(wk))) {
      if (coTuTruoc(wk)) { thongKe.tuTruocBanGhi = (thongKe.tuTruocBanGhi || 0) + 1; continue; }
      if (laNgoaiPhien(wk)) { thongKe.ngoaiPhienMayDich = (thongKe.ngoaiPhienMayDich || 0) + 1; continue; }
      // Quy được cho tiến trình KHÔNG thuộc phiên nhưng không loại trừ được (VD dịch vụ hệ thống): không phải bằng chứng rò của trình
      // duyệt, nhưng cũng không chứng minh được sạch. Chromium thử / chương trình app ngoài phiên: vẫn là rò.
      if (!cungChuongTrinh(wk.ung, exeChromium) && !cungChuongTrinh(wk.ung, exeApp) && !tenThuSk) {
        chuaChungMinh.push(`máy đích thấy IP thật qua kết nối của tiến trình ngoài phiên: ${String(wk.ung).split('\\').pop()} (PID ${wk.pid})`);
        continue;
      }
    }
    viPham.push({ nguon: 'may-dich', ly: 'máy đích nhận kết nối từ IP thật của máy thử', chiTiet: { loai: e.loai, ma: e.ma || null, congDich: e.congDich, chuongTrinh: wk ? String(wk.ung).split('\\').pop() : null } });
  }
  return ketThuc();
}

module.exports = { danhGiaRanhGioi, cungChuongTrinh };
