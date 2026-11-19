'use strict';

// Nhật ký của công cụ đo M2 (B2): mỗi sự kiện một dòng JSON (JSONL), ghi đồng bộ để không mất dòng khi tiến trình bị kill.
// Bảo vệ bí mật, hai lớp: (1) từ chối các trường có TÊN giống mật khẩu/token (TRUONG_CAM); (2) thay mọi lần xuất hiện của
// các GIÁ TRỊ bí mật đã biết (anGiaTri, VD mật khẩu proxy thử) trong bất kỳ chuỗi nào bằng "[ĐÃ ẨN]". Bí mật mà công cụ
// không biết (do bên ngoài tự đưa vào URL, tên miền…) vẫn có thể bị ghi — vì thế nhật ký chỉ được nằm trong .spike-data/.
//
// Một sự kiện: { t (ISO), nguon (vai trò công cụ: may-dich, proxy-1…), loai (tcp, http, ws, stun, dns, udp, ice, proxy, loi…),
//               ip (dạng chuẩn, xem dia-chi.js), zone (nếu có), cong, nhom (loopback | lan | link-local | public | unknown),
//               ma (mã thử nếu có), ...chi tiết }

const fs = require('node:fs');
const path = require('node:path');
const { phanTichDiaChi, chuanHoaDiaChi, phanNhom } = require('./dia-chi');

const TRUONG_CAM = /pass|mat-?khau|matkhau|secret|token|authorization|credential/i;
const AN = '[ĐÃ ẨN]';

// Nhật ký chỉ được ghi trong thư mục .spike-data (bị .gitignore chặn) của thư mục gốc dự án hoặc thư mục hiện tại.
// So theo ĐƯỜNG DẪN THẬT (đã đi theo symlink/junction) của thư mục chứa tệp; Windows so không phân biệt hoa thường.
// Tệp đích là liên kết thì từ chối. (Công cụ thử nghiệm: không chống được kẻ cố ý đổi liên kết giữa lúc kiểm và lúc mở.)
const giongNhau = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const nam_trong = (con, cha) => giongNhau(con, cha) || (process.platform === 'win32' ? con.toLowerCase() : con)
  .startsWith((process.platform === 'win32' ? cha.toLowerCase() : cha) + path.sep);
function moTepNhatKy(tep) {
  const tuyetDoi = path.resolve(tep);
  const goc = [path.resolve(__dirname, '..', '..', '..', '.spike-data'), path.resolve(process.cwd(), '.spike-data')];
  const loi = () => new Error(`nhat-ky: chỉ ghi nhật ký trong .spike-data/ (không lên git), không ghi vào ${tuyetDoi}`);
  if (!goc.some((d) => nam_trong(tuyetDoi, d))) throw loi();
  fs.mkdirSync(path.dirname(tuyetDoi), { recursive: true });
  const thuMucThat = fs.realpathSync.native(path.dirname(tuyetDoi));
  const gocThat = goc.filter((d) => fs.existsSync(d)).map((d) => fs.realpathSync.native(d));
  if (!gocThat.some((d) => nam_trong(thuMucThat, d))) throw loi();
  try {
    if (fs.lstatSync(tuyetDoi).isSymbolicLink()) throw loi();
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  return fs.openSync(tuyetDoi, 'a', 0o600);
}

function kiemTraKhongCoBiMat(obj, duongDan = '') {
  if (obj === null || typeof obj !== 'object') return;
  for (const [k, v] of Object.entries(obj)) {
    if (TRUONG_CAM.test(k)) throw new Error(`nhat-ky: không ghi trường có thể là bí mật: ${duongDan}${k}`);
    kiemTraKhongCoBiMat(v, `${duongDan}${k}.`);
  }
}

function anBiMat(v, giaTri) {
  if (typeof v === 'string') return giaTri.reduce((s, b) => s.split(b).join(AN), v);
  if (Array.isArray(v)) return v.map((x) => anBiMat(x, giaTri));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, anBiMat(x, giaTri)]));
  return v;
}

// taoNhatKy({ tep, nguon, onSuKien, anGiaTri }) — tep: đường dẫn .jsonl trong .spike-data/ (null = chỉ giữ trong bộ nhớ,
// dùng cho kiểm thử). anGiaTri: các chuỗi bí mật cần che ở mọi trường (bỏ qua chuỗi < 4 ký tự để không che nhầm).
function taoNhatKy({ tep = null, nguon, onSuKien = null, gioiHanBoNho = 10_000, anGiaTri = [] } = {}) {
  if (!nguon) throw new Error('nhat-ky: thiếu nguon');
  const giaTriAn = anGiaTri.filter((s) => typeof s === 'string' && s.length >= 4);
  let fd = tep ? moTepNhatKy(tep) : null;
  const suKien = [];
  const trangThai = { loiGhi: null }; // lỗi ghi tệp đầu tiên (VD đầy đĩa): lần đo đó KHÔNG đủ bằng chứng
  return {
    tep,
    suKien,
    trangThai,
    ghi(loai, chiTietGoc = {}) {
      kiemTraKhongCoBiMat(chiTietGoc);
      const chiTiet = giaTriAn.length ? anBiMat(chiTietGoc, giaTriAn) : chiTietGoc;
      const e = { t: new Date().toISOString(), nguon, loai, ...chiTiet };
      if (chiTiet.ip !== undefined) {
        const p = phanTichDiaChi(chiTiet.ip);
        e.ip = p.ip;
        e.nhom = phanNhom(p.ip);
        if (p.zone) e.zone = p.zone;
      }
      // Ghi tệp lỗi (đầy đĩa, lỗi I/O) không được làm sập công cụ: vẫn giữ trong bộ nhớ và màn hình, đánh dấu hỏng, báo một lần.
      if (fd !== null) {
        try {
          fs.writeSync(fd, `${JSON.stringify(e)}\n`);
        } catch (err) {
          if (!trangThai.loiGhi) {
            trangThai.loiGhi = `${err.code || ''} ${err.message}`.trim();
            console.error(`[nhat-ky] KHÔNG GHI ĐƯỢC ${tep}: ${trangThai.loiGhi} — lần đo này thiếu bằng chứng trên đĩa`);
          }
        }
      }
      suKien.push(e);
      if (suKien.length > gioiHanBoNho) suKien.shift();
      if (onSuKien) onSuKien(e);
      return e;
    },
    dong() {
      if (fd !== null) { fs.closeSync(fd); fd = null; }
    },
  };
}

// Mã thử: chỉ chữ, số, '-', '_' (tối đa 80). Lấy từ ?ma=… hoặc đường dẫn /t/<ma>.
const MA_RE = /^[A-Za-z0-9_-]{1,80}$/;
function layMaThu(urlTuongDoi) {
  try {
    const u = new URL(urlTuongDoi, 'http://x');
    const q = u.searchParams.get('ma');
    if (q && MA_RE.test(q)) return q;
    const m = /^\/t\/([^/?#]+)/.exec(u.pathname);
    if (m && MA_RE.test(m[1])) return m[1];
  } catch { /* URL hỏng: không có mã */ }
  return null;
}

module.exports = { taoNhatKy, chuanHoaDiaChi, phanNhom, layMaThu, MA_RE };
