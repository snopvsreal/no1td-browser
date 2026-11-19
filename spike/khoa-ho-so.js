'use strict';

// M2 B3b — MÃ THỬ NGHIỆM: khóa hồ sơ + quyết định khi gặp khóa cũ (Phụ lục A.1 "Khóa hồ sơ", Phụ lục C, kế hoạch tổng thể 5.3).
//
// Tệp khóa của no1td: <thư mục hồ sơ>.no1td-lock (CẠNH thư mục dữ liệu Chromium), tạo NGUYÊN TỬ bằng cờ 'wx'.
// Nội dung: { phien, buoc, app: {pid, taoUs}, troGiup: {pid, taoUs}, chromium: {pid, taoUs} }.
// taoUs: thời điểm tạo tiến trình tính bằng MICRO GIÂY từ 1601 (FILETIME/10), dạng CHUỖI chữ số (vượt 2^53 nên không để số).
// Thứ tự mở: [khóa dọn] -> xử lý khóa cũ nếu có -> kiểm khóa riêng của Chromium -> lấy khóa (buoc 'lay-khoa') -> [nhả khóa dọn]
//            -> chạy trợ giúp -> trợ giúp báo danh tính -> ghi danh tính trợ giúp + "choPhep" vào khóa (buoc 'cho-tao')
//            -> trợ giúp thấy cho phép mới tạo Chromium (đã trong Job) -> ghi danh tính Chromium -> sẵn sàng.
// Bất biến: khóa ở bước 'lay-khoa' (chưa có danh tính trợ giúp) => CHẮC CHẮN chưa có Chromium nào của phiên đó được tạo.
// "Khóa dọn" (<tệp khóa>.don) tuần tự hóa toàn bộ đoạn đọc–dọn–tạo khóa: hai lệnh không thể cùng dọn rồi cùng tạo khóa.
//
// Nguyên tắc (NT9): 0 lần mở khi chưa chắc; 0 lần đóng nhầm tiến trình không thuộc hồ sơ.
//   - Kiểm và dừng tiến trình đi qua trợ giúp (no1td-job.exe --kiem/--giet): mở handle, đọc thời điểm tạo TỪ handle, dừng
//     TRÊN handle đó => PID không thể bị dùng lại giữa lúc kiểm và lúc dừng. So thời điểm tạo chính xác tới micro giây.
//   - Bằng chứng "cả cây đã thoát" là JOB RỖNG (ActiveProcesses = 0), do trợ giúp xác nhận: báo cho app khi app còn sống, và
//     ghi tệp <tệp khóa>.job-rong (danh tính trợ giúp) để người dọn khóa sau dùng khi app đã chết. Ảnh chụp cây tiến trình chỉ
//     là lớp kiểm thêm (không chứng minh được cháu đã mất liên hệ cha).
//   - Thiếu danh tính trợ giúp (app chết trước khi kịp ghi), trạng thái không biết, không dừng được, khóa Chromium còn giữ hoặc
//     không kiểm được => GIỮ KHÓA + hướng dẫn. Mọi thao tác tiến trình qua `ops` (tiêm được để kiểm thử).
//   - Đóng: chỉ gỡ khóa khi trợ giúp BÁO "job-rong" (đã xác nhận Job không còn tiến trình nào).
// Mô hình tin cậy: tiến trình CÙNG người dùng Windows được tin (chúng sửa được thẳng dữ liệu hồ sơ, xóa khóa, giết tiến trình);
// tệp khóa / tệp xác nhận Job rỗng chống TAI NẠN (app chết, máy tắt, hai lệnh mở), không chống mã độc chạy cùng người dùng.
// Giới hạn đã biết (chấp nhận cho M2): Chromium mở NGOÀI app đúng lúc giữa "kiểm lockfile" và "tạo Chromium của ta" thì
// lockfile chưa tồn tại => ta không thấy. Khi đó Chromium thứ hai gặp ProcessSingleton của Chromium thứ nhất (cùng thư mục) và
// chuyển lệnh sang nó rồi thoát, KHÔNG có hai Chromium cùng ghi một thư mục; app nhận ra vì Chromium của ta thoát ngay.

const crypto = require('node:crypto');
const fs = require('node:fs');

const CHO_DON_MS = 10_000;
const CHO_TRO_GIUP_MS = 15_000; // trợ giúp cũ tự dọn Job (≤ 10 giây) rồi thoát
const HUONG_DAN_CHUNG = (udd, tep) => `Đóng mọi cửa sổ trình duyệt của hồ sơ; mở Task Manager kiểm không còn chrome.exe hay no1td-job.exe `
  + `của hồ sơ (${udd}); nếu còn thì kết thúc chúng hoặc khởi động lại máy; sau đó xóa ${tep} rồi mở lại.`;

// Thao tác thật trên Windows: kiểm/dừng qua trợ giúp (cùng handle); khóa riêng của Chromium qua tệp lockfile.
function opsWindows() {
  const { execFileSync } = require('node:child_process');
  const { bienDich } = require('./job/bien-dich');
  const troGiup = bienDich();
  const goi = (cheDo, x) => {
    if (!laDanhTinh(x)) return 'khong-biet';
    try { return execFileSync(troGiup, [cheDo, String(x.pid), x.taoUs], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return 'khong-biet'; }
  };
  return {
    trangThai: (id) => goi('--kiem', id), // song | chet | khac | khong-biet
    giet: (id) => goi('--giet', id),      // da-giet | chet | khac | khong-chet | khong-biet
    dongLichSu: (id) => goi('--dong', id), // da-gui-dong | khong-co-cua-so | chet | khac | khong-biet (WM_CLOSE qua handle đã kiểm)
    // Chromium trên Windows mở <thư mục>/lockfile độc quyền khi đang chạy. true (còn giữ) | false (không) | null (không biết)
    // Chromium mở lockfile với "xóa khi đóng": ngay sau khi tiến trình bị dừng, tệp ở trạng thái CHỜ XÓA vài chục ms — mở lúc đó
    // bị từ chối (EPERM) dù không còn ai giữ (gặp 19/11/2026, B4b: mở lại ngay sau khi Job được dọn). Vì vậy thử lại tới 2 giây;
    // Chromium còn sống thật thì tệp vẫn bị giữ suốt 2 giây => vẫn trả true (không làm yếu kiểm tra).
    chromiumGiuThuMuc(userDataDir) {
      const ngu = new Int32Array(new SharedArrayBuffer(4));
      for (let lan = 0; ; lan += 1) {
        try { const fd = fs.openSync(`${userDataDir}\\lockfile`, 'r+'); fs.closeSync(fd); return false; } catch (e) {
          if (e.code === 'ENOENT') return false; // Chromium tạo lockfile ngay khi khởi động; không có tệp = không có Chromium dùng thư mục
          if (e.code !== 'EBUSY' && e.code !== 'EPERM' && e.code !== 'EACCES') return null;
          if (lan >= 20) return true;
          Atomics.wait(ngu, 0, 0, 100);
        }
      }
    },
    // Hậu duệ CÒN SỐNG của một tiến trình (gốc có thể đã chết): theo PID cha + thời điểm tạo (con tạo SAU cha — PID cha bị
    // dùng lại chỉ làm danh sách DÀI hơn, tức thiên về giữ khóa). Bắt cả tiến trình đã lọt khỏi Job. -> mảng | null (không biết)
    hauDue(id) {
      try { return timHauDue(require('./cay-tien-trinh').danhSachTienTrinh(), id); } catch { return null; }
    },
    // Thời điểm máy khởi động (micro giây từ 1601, chuỗi) | null
    khoiDongLuc() {
      try {
        const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', '(Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToFileTimeUtc()'],
          { encoding: 'utf8', windowsHide: true, timeout: 30_000 }).trim();
        return /^[1-9][0-9]{8,19}$/.test(out) ? (BigInt(out) / 10n).toString() : null;
      } catch { return null; }
    },
    ngu: (ms) => new Promise((r) => setTimeout(r, ms)),
    bayGio: Date.now,
  };
}

// Hậu duệ CÒN SỐNG của id trong ảnh chụp ds = [{pid, ppid, taoUs}] (gốc có thể đã chết): theo PID cha + thời điểm tạo (con tạo
// SAU cha). -> mảng | null (không biết). Lớp kiểm THÊM: không thấy được cháu mà cha trung gian đã thoát — bằng chứng chính là
// Job rỗng.
function timHauDue(ds, id) {
  if (!laDanhTinh(id)) return null;
  const kq = [];
  const hang = [{ pid: id.pid, taoUs: id.taoUs }];
  while (hang.length) {
    const cha = hang.shift();
    // PID cha đã bị một tiến trình MỚI hơn dùng lại => con tạo từ lúc tiến trình mới ra đời là con của nó, không tính;
    // con tạo trước mốc đó (sót lại của tiến trình cũ) vẫn tính.
    const chuMoi = ds.find((x) => x.pid === cha.pid && x.taoUs !== cha.taoUs);
    if (chuMoi && chuMoi.taoUs === '0') return null; // không biết PID cha bị dùng lại từ lúc nào => không biết
    const moc = chuMoi && BigInt(chuMoi.taoUs) > BigInt(cha.taoUs) ? BigInt(chuMoi.taoUs) : null;
    for (const p of ds) {
      if (p.ppid !== cha.pid || p.pid === cha.pid || kq.some((x) => x.pid === p.pid)) continue;
      if (p.taoUs === '0') return null; // không đọc được thời điểm tạo của một tiến trình con => không biết
      const t = BigInt(p.taoUs);
      if (t >= BigInt(cha.taoUs) && (moc === null || t < moc)) { kq.push(p); hang.push(p); }
    }
  }
  return kq;
}

// Chờ tới khi mọi tiến trình trong danhTinh (và mọi hậu duệ còn sống của chúng) đã thoát. -> null (xong) | lý do giữ khóa
async function choHetHauDue(dsDanhTinh, ops, hetMs) {
  const bayGio = ops.bayGio || Date.now;
  const t0 = bayGio();
  for (;;) {
    let con = 0;
    for (const id of dsDanhTinh) {
      const t = ops.trangThai(id);
      if (t === 'khong-biet') return 'không xác định được tiến trình cũ đã thoát chưa';
      if (t === 'song') con += 1;
      const h = ops.hauDue ? ops.hauDue(id) : [];
      if (h === null) return 'không liệt kê được tiến trình con của phiên cũ';
      con += h.length;
    }
    if (con === 0) return null;
    if (bayGio() - t0 >= hetMs) return `còn ${con} tiến trình của phiên cũ không thoát sau ${hetMs / 1000} giây (treo hoặc thiếu quyền đóng)`;
    await ops.ngu(250);
  }
}

const tepKhoa = (userDataDir) => `${userDataDir}.no1td-lock`;
const laDanhTinh = (x) => Boolean(x) && Number.isInteger(x.pid) && x.pid > 0 && typeof x.taoUs === 'string' && /^[1-9][0-9]{0,18}$/.test(x.taoUs);

function docKhoa(tep) {
  let tho;
  try { tho = fs.readFileSync(tep, 'utf8'); } catch (e) { return e.code === 'ENOENT' ? { khong: true } : { hong: `không đọc được: ${e.code}` }; }
  try {
    const k = JSON.parse(tho);
    if (!k || typeof k.phien !== 'string' || !laDanhTinh(k.app)) return { hong: 'thiếu trường nhận diện' };
    return { khoa: k };
  } catch { return { hong: 'không phải JSON hợp lệ (có thể ghi dở)' }; }
}

// Tạo tệp MỚI với nội dung đầy đủ ngay từ lúc nó xuất hiện: ghi tệp tạm rồi tạo liên kết cứng (nguyên tử, EEXIST nếu đã có).
// Ghi thẳng bằng cờ 'wx' thì tệp có thể tồn tại mà RỖNG/ghi dở nếu app chết giữa chừng => khóa kẹt mãi.
function taoNguyenTu(tep, noiDung) {
  const tam = `${tep}.${crypto.randomBytes(4).toString('hex')}.tam`;
  fs.writeFileSync(tam, noiDung, { flag: 'wx' });
  try { fs.linkSync(tam, tep); } finally { try { fs.rmSync(tam); } catch { /* bỏ qua */ } }
}

function ghiKhoa(tep, k) {
  const tam = `${tep}.${crypto.randomBytes(4).toString('hex')}.tam`;
  fs.writeFileSync(tam, JSON.stringify(k));
  fs.renameSync(tam, tep); // thay nguyên tử
}

const giuKhoa = (lyDo, udd, tep, huongDan) => ({ hanhDong: 'giu-khoa', lyDo, huongDan: huongDan || HUONG_DAN_CHUNG(udd, tep) });

// Quyết định khi tệp khóa đã tồn tại (gọi khi ĐANG GIỮ khóa dọn).
// -> { hanhDong: 'dang-mo' | 'giu-khoa' | 'da-don' | 'khong-co-khoa', lyDo, huongDan? }
async function xuLyKhoaCu(userDataDir, ops) {
  const tep = tepKhoa(userDataDir);
  let k = null;
  // Chỉ app chủ ghi khóa của nó (người dọn còn giữ khóa dọn). Vì vậy: xác định app ĐÃ CHẾT rồi ĐỌC LẠI khóa — bản đọc lần đầu có
  // thể cũ (app ghi cho phép tạo Chromium rồi chết ngay sau lần đọc đó); bản đọc sau khi app chết là bản cuối cùng.
  for (let lan = 0; lan < 3 && !k; lan += 1) {
    const d = docKhoa(tep);
    if (d.khong) return { hanhDong: 'khong-co-khoa' };
    if (d.hong) return giuKhoa(`tệp khóa ${d.hong}`, userDataDir, tep);
    const app = ops.trangThai(d.khoa.app);
    if (app === 'song') return { hanhDong: 'dang-mo', lyDo: 'hồ sơ đang được một phiên app khác mở' };
    if (app !== 'chet' && app !== 'khac') return giuKhoa('không xác định được app giữ khóa còn sống không', userDataDir, tep);
    const d2 = docKhoa(tep);
    if (d2.khoa && JSON.stringify(d2.khoa) === JSON.stringify(d.khoa)) k = d.khoa;
  }
  if (!k) return giuKhoa('tệp khóa thay đổi trong lúc kiểm', userDataDir, tep);

  // App đã chết. Khóa còn ở bước 'lay-khoa' (không có danh tính trợ giúp, không có cho phép) => chưa Chromium nào được tạo
  // (trợ giúp chỉ tạo khi thấy cho phép của nó trong khóa) => chỉ cần kiểm thư mục được nhả.
  // Ở bước khác mà thiếu danh tính trợ giúp => mất thông tin nhận diện => giữ khóa.
  if (!laDanhTinh(k.troGiup)) {
    if (k.buoc !== 'lay-khoa' || 'choPhep' in k || 'chromium' in k) return giuKhoa('khóa thiếu danh tính trình duyệt (mất thông tin nhận diện)', userDataDir, tep);
  }
  if (laDanhTinh(k.troGiup)) {
    if ('chromium' in k && !laDanhTinh(k.chromium)) return giuKhoa('danh tính chromium trong khóa không hợp lệ', userDataDir, tep);
    // 1. KHÔNG giết trợ giúp cũ (giết thì mất bằng chứng). App đã chết => trợ giúp tự kết thúc cả Job, chờ Job rỗng, ghi tệp
    //    xác nhận rồi thoát. Chờ nó thoát; không tự thoát (treo/thiếu quyền) => giữ khóa.
    const bayGio = ops.bayGio || Date.now;
    const t0 = bayGio();
    for (;;) {
      const t = ops.trangThai(k.troGiup);
      if (t === 'khong-biet') return giuKhoa('không xác định được trợ giúp cũ còn sống không', userDataDir, tep);
      if (t !== 'song') break;
      if (bayGio() - t0 >= CHO_TRO_GIUP_MS) return giuKhoa(`trợ giúp cũ không tự kết thúc sau ${CHO_TRO_GIUP_MS / 1000} giây (treo hoặc thiếu quyền đóng)`, userDataDir, tep);
      await ops.ngu(250);
    }
    // 2. Bằng chứng Job rỗng: tệp xác nhận mang ĐÚNG danh tính trợ giúp này (ActiveProcesses = 0 tính MỌI tiến trình từng vào
    //    Job, kể cả cháu đã mất liên hệ cha — điều mà ảnh chụp cây tiến trình không chứng minh được). Ngoại lệ duy nhất: máy đã
    //    khởi động lại sau khi trợ giúp được tạo => mọi tiến trình cũ chắc chắn đã hết.
    const coXacNhan = docXacNhan(tep) === `${k.troGiup.pid}-${k.troGiup.taoUs}`;
    let sauKhoiDong = false;
    if (!coXacNhan && ops.khoiDongLuc) { const kd = ops.khoiDongLuc(); sauKhoiDong = Boolean(kd) && BigInt(kd) > BigInt(k.troGiup.taoUs); }
    if (!coXacNhan && !sauKhoiDong) return giuKhoa('không có xác nhận Job của phiên cũ đã rỗng (trợ giúp bị dừng đột ngột?)', userDataDir, tep);
    // 3. Thêm một lớp (không thay bằng chứng ở bước 2): Chromium và mọi hậu duệ còn thấy được phải đã thoát.
    const lyDoCon = await choHetHauDue([k.troGiup, ...(k.chromium ? [k.chromium] : [])], ops, CHO_DON_MS);
    if (lyDoCon) return giuKhoa(lyDoCon, userDataDir, tep);
  }
  const giu = ops.chromiumGiuThuMuc(userDataDir);
  if (giu !== false) {
    return giuKhoa(giu === null ? 'không kiểm được khóa riêng của Chromium' : 'thư mục dữ liệu vẫn bị một Chromium giữ (không thuộc phiên ghi trong khóa)', userDataDir, tep);
  }
  fs.renameSync(tep, `${tep}.cu-${k.phien}-${crypto.randomBytes(3).toString('hex')}`); // an toàn: đang giữ khóa dọn
  if (k.troGiup) goXacNhan(tep, k.troGiup);
  return { hanhDong: 'da-don', lyDo: 'khóa cũ của phiên đã chết, đã dọn và kiểm thư mục được nhả' };
}

// Tệp xác nhận Job rỗng do trợ giúp ghi: <tệp khóa>.job-rong, nội dung "<pid>-<taoUs>" của trợ giúp.
function docXacNhan(tep) {
  try { return fs.readFileSync(`${tep}.job-rong`, 'utf8').trim(); } catch { return null; }
}
function goXacNhan(tep, troGiup) {
  if (docXacNhan(tep) === `${troGiup.pid}-${troGiup.taoUs}`) { try { fs.rmSync(`${tep}.job-rong`); } catch { /* đã gỡ */ } }
}

// Khóa dọn: tuần tự hóa đoạn đọc–dọn–tạo khóa. Nội dung { app, the } — "the" ngẫu nhiên của MỖI lần lấy.
//   - Chủ gỡ khóa dọn của mình: chỉ gỡ khi thẻ trong tệp là thẻ của mình.
//   - Khóa dọn sót (chủ CHẮC CHẮN đã chết): phải lấy "khóa cướp" (<khóa dọn>.cuop, 'wx') trước, đọc lại khóa dọn, chỉ gỡ khi
//     thẻ VẪN là thẻ sót đã thấy. Hai lệnh không thể cùng gỡ, và không lệnh nào gỡ nhầm khóa dọn MỚI của lệnh khác.
//   - Khóa cướp sót (chủ đã chết giữa chừng — rất hiếm) => giữ khóa + hướng dẫn xóa tay; chủ còn sống/không rõ => chờ.
function docChu(tep) {
  try { const o = JSON.parse(fs.readFileSync(tep, 'utf8')); return o && typeof o.the === 'string' ? o : { hong: true }; } catch (e) { return e.code === 'ENOENT' ? null : { hong: true }; }
}

async function voiKhoaDon(userDataDir, app, ops, fn) {
  const tepDon = `${tepKhoa(userDataDir)}.don`;
  const tepCuop = `${tepDon}.cuop`;
  const the = crypto.randomBytes(8).toString('hex');
  const bayGio = ops.bayGio || Date.now;
  const t0 = bayGio();
  for (;;) {
    try {
      taoNguyenTu(tepDon, JSON.stringify({ app, the }));
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    const chu = docChu(tepDon);
    // Khóa dọn được tạo nguyên tử (đủ nội dung ngay khi xuất hiện) => đọc ra hỏng nghĩa là tệp bị hỏng thật: giữ khóa + hướng dẫn.
    if (chu && chu.hong) return giuKhoa('khóa dọn bị hỏng', userDataDir, tepDon, `Kiểm không còn app no1td nào đang mở hồ sơ ${userDataDir}; sau đó xóa ${tepDon} rồi mở lại.`);
    const t = !chu ? 'vua-go' : ops.trangThai(chu.app);
    if (t === 'khong-biet') return giuKhoa('không xác định được tiến trình đang giữ khóa dọn', userDataDir, tepDon);
    if (t === 'chet' || t === 'khac') {
      const cuop = await cuopKhoaDon(tepDon, tepCuop, chu.the, app, ops);
      if (cuop) return giuKhoa(cuop, userDataDir, tepCuop, `Kiểm không còn app no1td nào đang mở hồ sơ ${userDataDir}; sau đó xóa ${tepCuop} và ${tepDon} rồi mở lại.`);
    }
    if (bayGio() - t0 >= 5000) return { hanhDong: 'dang-mo', lyDo: 'một lệnh mở khác đang xử lý hồ sơ này' };
    await ops.ngu(50);
  }
  try { return await fn(); } finally {
    const chu = docChu(tepDon);
    if (chu && chu.the === the) { try { fs.rmSync(tepDon); } catch { /* không gỡ được: lần sau xử lý như khóa sót */ } }
  }
}

// -> null (đã gỡ khóa dọn sót, hoặc khóa dọn đã đổi chủ — thử lại) | chuỗi lý do phải giữ khóa
async function cuopKhoaDon(tepDon, tepCuop, theSot, app, ops) {
  try {
    taoNguyenTu(tepCuop, JSON.stringify({ app }));
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    let ct = null;
    try { ct = JSON.parse(fs.readFileSync(tepCuop, 'utf8')).app; } catch (e2) {
      if (e2.code === 'ENOENT') { await ops.ngu(50); return null; } // vừa được gỡ
      return 'khóa cướp bị hỏng'; // tạo nguyên tử => hỏng là hỏng thật
    }
    const t = ct ? ops.trangThai(ct) : 'khong-biet';
    if (t === 'chet' || t === 'khac') return 'khóa cướp của một lệnh mở đã chết giữa chừng còn sót';
    if (t === 'khong-biet') return 'không xác định được tiến trình đang giữ khóa cướp';
    await ops.ngu(50); // lệnh khác đang gỡ khóa dọn sót
    return null;
  }
  try {
    const chu = docChu(tepDon);
    if (chu && chu.the === theSot) fs.rmSync(tepDon); // vẫn là khóa sót đã thấy (chủ chết) — không ai khác gỡ được lúc này
    return null;
  } finally { fs.rmSync(tepCuop, { force: true }); }
}

// moHoSo({ userDataDir, khoiChayFn, app, ops, hook }) -> { mo, lichSu } | { tuChoi, lichSu }
//   khoiChayFn() -> đối tượng của cdp-pipe.khoiChay (qua trợ giúp Job); hook(tenBuoc, ctx) để kiểm thử chèn khoảng chờ.
async function moHoSo({ userDataDir, khoiChayFn, app, ops = opsWindows(), hook = async () => {} }) {
  const tep = tepKhoa(userDataDir);
  const phien = crypto.randomBytes(8).toString('hex');
  const khoa = { phien, buoc: 'lay-khoa', app, t: new Date().toISOString() };
  const lichSu = [];
  const layKhoa = await voiKhoaDon(userDataDir, app, ops, async () => {
    for (let lan = 0; lan < 2; lan += 1) {
      if (!fs.existsSync(tep)) {
        // Không có khóa no1td: vẫn phải chắc không Chromium nào đang dùng thư mục (VD Chromium mở ngoài app).
        const giu = ops.chromiumGiuThuMuc(userDataDir);
        if (giu !== false) return giuKhoa(giu === null ? 'không kiểm được khóa riêng của Chromium' : 'thư mục dữ liệu đang bị một Chromium khác giữ', userDataDir, tep);
        taoNguyenTu(tep, JSON.stringify(khoa));
        // Xác nhận Job rỗng còn sót từ trước (của phiên khác) không bao giờ được dùng cho phiên này: gỡ khi vừa lấy khóa.
        try { fs.rmSync(`${tep}.job-rong`, { force: true }); } catch { /* bỏ qua */ }
        return { hanhDong: 'da-lay' };
      }
      const q = await xuLyKhoaCu(userDataDir, ops);
      lichSu.push(q);
      if (q.hanhDong !== 'da-don' && q.hanhDong !== 'khong-co-khoa') return q;
    }
    return giuKhoa('khóa đổi liên tục, không mở', userDataDir, tep);
  });
  if (layKhoa.hanhDong !== 'da-lay') return { tuChoi: layKhoa, lichSu };

  await hook('lay-khoa');
  let b = null;
  let bd = null;
  let daChoPhep = false;
  let tao = null;
  // Mọi lần ghi khóa sau khi lấy: tệp ở đường dẫn phải VẪN là khóa của phiên này (không ghi đè khóa của phiên khác).
  const ghiCuaPhien = () => {
    const d = docKhoa(tep);
    if (!d.khoa || d.khoa.phien !== phien) throw new Error('tệp khóa không còn là của phiên này');
    ghiKhoa(tep, khoa);
  };
  try {
    b = khoiChayFn({ tepKhoa: tep, app });
    bd = await coHan(b.batDau, 30_000, 'trợ giúp Job không báo bắt đầu');
    await hook('bat-dau', { bd });
    Object.assign(khoa, { buoc: 'cho-tao', troGiup: { pid: b.pid, taoUs: bd.taoUsTroGiup }, choPhep: `${b.pid}-${bd.taoUsTroGiup}` });
    if (!laDanhTinh(khoa.troGiup) || bd.pidTroGiup !== b.pid) throw new Error('trợ giúp Job báo danh tính không hợp lệ');
    daChoPhep = true; // (đặt TRƯỚC khi ghi: ghi lỗi giữa chừng vẫn bị coi là có thể đã cho phép)
    ghiCuaPhien(); // từ đây trợ giúp mới được tạo Chromium
    await hook('da-cho-phep');
    tao = await coHan(b.daTao, 30_000, 'trợ giúp Job không báo đã tạo Chromium');
    await hook('da-tao', { tao });
    if (tao.taoUsTroGiup !== bd.taoUsTroGiup) throw new Error('trợ giúp Job báo danh tính không khớp');
    Object.assign(khoa, { buoc: 'da-gan-job', chromium: { pid: tao.pid, taoUs: tao.taoUs } });
    if (!laDanhTinh(khoa.chromium)) throw new Error('trợ giúp Job báo danh tính Chromium không hợp lệ');
    ghiCuaPhien();
    await hook('da-ghi-danh-tinh', { tao });
    await b.gui('Browser.getVersion');
    khoa.buoc = 'san-sang';
    ghiCuaPhien();
    await hook('san-sang', { tao });
  } catch (e) {
    // Khởi chạy hỏng (VD Chromium thoát ngay vì thư mục bị một Chromium NGOÀI app chiếm đúng lúc đó): KHÔNG mở. Dọn phiên của
    // chính mình; chỉ gỡ khóa khi xác nhận được mọi tiến trình của phiên đã thoát, không thì giữ khóa.
    const daDon = b ? await donSauLoi(b, { bd, daChoPhep, tao }, ops) : true;
    if (daDon) { const d = docKhoa(tep); if (d.khoa && d.khoa.phien === phien) fs.rmSync(tep, { force: true }); }
    const giu = ops.chromiumGiuThuMuc(userDataDir);
    return {
      lichSu,
      tuChoi: {
        hanhDong: daDon ? 'loi-khoi-chay' : 'giu-khoa',
        lyDo: `khởi chạy không thành công: ${e.message}${giu === true ? ' — thư mục dữ liệu đang bị một Chromium khác giữ' : ''}`,
        ...(daDon ? {} : { huongDan: HUONG_DAN_CHUNG(userDataDir, tep) }),
      },
    };
  }
  return {
    lichSu,
    mo: {
      phien, b, tep,
      // -> { daDong: true, khoaDaGo, cachDong } | { daDong: false, lyDo } — chỉ gỡ khóa khi trợ giúp ĐÃ BÁO Job rỗng (mọi tiến
      //    trình đã thoát). khoaDaGo: false khi tệp khóa không còn là của phiên này (không đụng tới).
      //    cachDong: 'lich-su' (Browser.close, xác nhận trong 10 giây) | 'cham' (xác nhận đến muộn, VD máy bận) |
      //              'dung-chromium' (phải dừng đúng tiến trình Chromium chính theo danh tính để trợ giúp dọn Job).
      async dong() {
        let cachDong = 'lich-su';
        let xong = (await b.dong()) !== null;
        if (!xong && await b.choXacNhan(CHO_TRO_GIUP_MS)) { xong = true; cachDong = 'cham'; }
        if (!xong) {
          const g = ops.giet(khoa.chromium); // cùng handle: chỉ dừng đúng Chromium của phiên này
          if (g !== 'khong-chet' && g !== 'khong-biet' && await b.choXacNhan(CHO_TRO_GIUP_MS)) { xong = true; cachDong = 'dung-chromium'; }
        }
        if (!xong) return { daDong: false, lyDo: 'chưa xác nhận được mọi tiến trình trình duyệt đã thoát — giữ khóa, lần mở sau sẽ xử lý' };
        const d = docKhoa(tep);
        const cuaMinh = Boolean(d.khoa && d.khoa.phien === phien);
        if (cuaMinh) fs.rmSync(tep, { force: true }); // chỉ gỡ khóa của CHÍNH phiên này
        goXacNhan(tep, khoa.troGiup);
        return { daDong: true, khoaDaGo: cuaMinh, cachDong };
      },
    },
  };
}

function coHan(p, ms, thongBao) {
  let hen;
  return Promise.race([p, new Promise((_, tuChoi) => { hen = setTimeout(() => tuChoi(new Error(thongBao)), ms); })]).finally(() => clearTimeout(hen));
}

// Sau khi khởi chạy hỏng: -> true khi đã XÁC NHẬN mọi tiến trình của phiên này đã thoát.
//   1. Đóng lịch sự qua CDP; trợ giúp báo Job rỗng => xác nhận.
//   2. Chưa từng cho phép tạo Chromium => chỉ có trợ giúp: dừng nó, chờ nó thoát => xong.
//   3. Đã cho phép, biết danh tính Chromium => dừng ĐÚNG tiến trình Chromium đó; trợ giúp thấy Chromium thoát => kết thúc cả Job,
//      chờ Job rỗng, báo "job-rong" => xác nhận. (Không giết trợ giúp: giết thì mất bằng chứng Job rỗng.)
//   4. Đã cho phép mà chưa biết danh tính Chromium, hoặc không xác nhận được => KHÔNG xác nhận (giữ khóa). Trợ giúp còn sống
//      sẽ tự dọn Job khi app thoát; lần mở sau dùng tệp xác nhận của nó.
async function donSauLoi(b, { daChoPhep, tao }, ops) {
  if (!Number.isInteger(b.pid)) return true; // không tạo được tiến trình trợ giúp (spawn lỗi) => không có gì đã chạy
  if ((await b.dong(tao ? 10_000 : 3_000)) !== null) return true;
  if (!daChoPhep) {
    try { b.proc.kill(); } catch { /* đã thoát */ }
    return Boolean(await Promise.race([b.daThoat, ops.ngu(5000).then(() => null)]));
  }
  if (!tao) return false;
  const g = ops.giet({ pid: tao.pid, taoUs: tao.taoUs });
  if (g === 'khong-chet' || g === 'khong-biet') return false;
  return (await b.choXacNhan(CHO_TRO_GIUP_MS)) === true;
}

module.exports = { moHoSo, xuLyKhoaCu, opsWindows, tepKhoa, docKhoa, timHauDue, CHO_DON_MS, CHO_TRO_GIUP_MS };
