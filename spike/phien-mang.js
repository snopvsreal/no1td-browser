'use strict';

// M2 B4b — PHIÊN CÓ CẦU PROXY (kế hoạch con docs/plans/M2_B4_RANH_GIOI_MANG.md mục 2.2). Mã THỬ NGHIỆM, không vào sản phẩm.
//
// Ghép: cầu proxy (spike/cau-proxy.js) + khóa hồ sơ & trợ giúp Job (spike/khoa-ho-so.js) + Chromium qua pipe với cờ ranh giới
// mạng (spike/cdp-pipe.js, congCau). Thứ tự:
//   1. dựng cầu (cặp tên/mật khẩu mới) → 2. lấy khóa hồ sơ, khởi chạy Chromium trong Job với --proxy-server=cầu
//   3. lệnh CDP ĐẦU TIÊN (ghi vào pipe ngay khi khởi chạy): Fetch.enable ở MỨC TRÌNH DUYỆT với handleAuthRequests — phủ mọi
//      target. Phiên CHỈ được trả cho người gọi khi Chromium đã xác nhận Fetch.enable; không xác nhận ⇒ đóng, từ chối phiên.
//   4. Fetch.authRequired: CHỈ trả cặp của cầu khi source = "Proxy" VÀ origin đúng là cầu của phiên (quyetDinhXacThuc).
//      Yêu cầu bị Fetch giữ (requestPaused) được cho đi tiếp ngay (Chromium không cho bật xác thực mà không giữ yêu cầu).
//   5. MẤT CDP — pipe đóng/lỗi, HOẶC kênh không trả lời lệnh kiểm tra (bộ canh mỗi giây, quá HAN_TRA_LOI_MS) — khi phiên đang
//      mở: khóa cầu NGAY (cắt mọi kết nối), ra lệnh trợ giúp dọn cả Job ("don", fd 6), dự phòng dừng Chromium chính theo danh
//      tính, chờ trợ giúp xác nhận Job rỗng. NT6: Job rỗng ≤ 5 giây.
//   Trạng thái chung 'khoi-chay' → 'mo' → 'dang-dong' | 'mat-cdp'. Kênh mất ở BẤT KỲ trạng thái nào ⇒ cầu khóa ngay (đồng bộ);
//   đóng lịch sự cũng khóa cầu trước khi đóng trình duyệt. Kết quả mất CDP không bị đóng lịch sự ghi đè.
//   Không có CDP thì không ai trả mật khẩu cho cầu: Chromium chỉ nhận ERR_INVALID_AUTH_CREDENTIALS (đã thử 19/11/2026), không
//   có đường lùi về mạng thẳng (cờ không có DIRECT/PAC).

const fs = require('node:fs');
const path = require('node:path');
const { khoiChay } = require('./cdp-pipe');
const { taoCauProxy } = require('./cau-proxy');
const { moHoSo, opsWindows } = require('./khoa-ho-so');

const HAN_JOB_RONG_MAT_CDP_MS = 5000; // NT6
const HAN_CAT_CAU_MS = 1000;          // kế hoạch con 2.2: cầu cắt ≤ 1 giây
const CHU_KY_CANH_MS = 1000;
const HAN_TRA_LOI_MS = 3000;

// Quyết định trả lời một thử thách xác thực (Fetch.authRequired). CHỈ trả cặp của cầu khi source = "Proxy" VÀ origin đúng
// "http://127.0.0.1:<cổng cầu>". -> { response, username?, password? }
function quyetDinhXacThuc(a, goc, cap) {
  if (a && a.source === 'Proxy' && a.origin === goc) return { response: 'ProvideCredentials', username: cap.ten, password: cap.matKhau };
  return { response: a && a.source === 'Server' ? 'Default' : 'CancelAuth' };
}

// CHÍNH SÁCH WebRTC ghi vào hồ sơ TRƯỚC mỗi lần khởi chạy (B4e, buổi đo 1 — 19/11/2026: chỉ có cờ
// --force-webrtc-ip-handling-policy thì trang WebRTC vẫn làm dịch vụ mạng của Chromium TỰ tra tên máy chủ STUN qua DNS hệ thống và
// gửi STUN UDP thẳng từ IP thật; thí nghiệm spike/thu-webrtc.js: khi Preferences có các khóa dưới đây thì không còn truy vấn DNS,
// không gói STUN, không ứng viên ICE). Gộp vào Preferences sẵn có (giữ các khóa khác). Tệp hỏng / không ghi được ⇒ NÉM LỖI (phiên
// bị từ chối — fail-closed). Gọi khi đã GIỮ khóa hồ sơ (không ghi vào hồ sơ đang được trình duyệt khác dùng).
const CHINH_SACH_WEBRTC = Object.freeze({ ip_handling_policy: 'disable_non_proxied_udp', multiple_routes_enabled: false, nonproxied_udp_enabled: false });
function datChinhSachWebRtc(userDataDir) {
  const thuMuc = path.join(userDataDir, 'Default');
  const tep = path.join(thuMuc, 'Preferences');
  fs.mkdirSync(thuMuc, { recursive: true });
  let p = {};
  if (fs.existsSync(tep)) {
    p = JSON.parse(fs.readFileSync(tep, 'utf8')); // hỏng ⇒ ném (không đè lên thiết lập không đọc được)
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('Preferences của hồ sơ không phải đối tượng JSON');
  }
  p.webrtc = { ...(p.webrtc && typeof p.webrtc === 'object' ? p.webrtc : {}), ...CHINH_SACH_WEBRTC };
  const tam = `${tep}.no1td-tam`;
  fs.writeFileSync(tam, JSON.stringify(p));
  fs.renameSync(tam, tep);
  const doc = JSON.parse(fs.readFileSync(tep, 'utf8')).webrtc || {};
  for (const [k, v] of Object.entries(CHINH_SACH_WEBRTC)) if (doc[k] !== v) throw new Error(`chính sách WebRTC không ghi được (${k})`);
}

// moPhienMang({ exe, userDataDir, upstream, app, troGiup, tenJob, coThem, ops, nhatKy, capXacThuc })
//   capXacThuc (CHỈ kịch bản thử A.3): cặp đưa cho trình duyệt THAY cặp của cầu (VD cặp của phiên cũ / hồ sơ khác) — để chứng
//   minh cầu từ chối. Không truyền = cặp đúng của cầu.
//   doLuong (CHỈ buổi đo B4e): { netLog, spkiTin } — cờ đo lường do cdp-pipe dựng và kiểm (không đổi đường mạng).
//   urlKhoiDong: trang mở ngay khi khởi chạy (ca S13: trang khởi động; có thể tải TRƯỚC khi Fetch sẵn sàng — khi đó proxy đòi xác
//     thực mà không ai trả lời ⇒ lỗi, không có đường lùi). onDaKhoiChay(): gọi ngay sau khi tiến trình được tạo (ca S7 pha khởi chạy).
//   -> { phien } | { tuChoi }
async function moPhienMang({ exe, userDataDir, upstream, app, troGiup, tenJob = '-', coThem = [], ops = opsWindows(), nhatKy = null, capXacThuc = null,
  doLuong = null, urlKhoiDong = 'about:blank', onDaKhoiChay = null }) {
  const cau = taoCauProxy({ upstream, nhatKy });
  const c = await cau.batDau();
  const goc = `http://127.0.0.1:${c.cong}`;
  const capDua = capXacThuc || c;
  const thongKe = { capXacThuc: 0, tuChoiXacThuc: [], choDiTiep: 0, loiCdp: 0, tFetchSanSang: null, tCauNhanDau: null };
  let b = null;
  let trangThai = 'khoi-chay';
  let ketQuaMatCdp = null; // Promise, đặt MỘT lần
  let canh = null;
  const ghi = (suKien, ct = {}) => { if (nhatKy) nhatKy.ghi('phien', { suKien, ...ct }); };
  const tBatDau = Date.now();

  function xuLySuKien(m) {
    if (m.method === 'Fetch.requestPaused') {
      thongKe.choDiTiep += 1;
      b.gui('Fetch.continueRequest', { requestId: m.params.requestId }, m.sessionId).catch(() => { thongKe.loiCdp += 1; });
    } else if (m.method === 'Fetch.authRequired') {
      const { requestId, authChallenge: a = {} } = m.params;
      const traLoi = quyetDinhXacThuc(a, goc, capDua);
      if (traLoi.response === 'ProvideCredentials') thongKe.capXacThuc += 1;
      else thongKe.tuChoiXacThuc.push({ source: a.source ?? null, origin: a.origin ?? null, traLoi: traLoi.response });
      b.gui('Fetch.continueWithAuth', { requestId, authChallengeResponse: traLoi }, m.sessionId).catch(() => { thongKe.loiCdp += 1; });
    }
  }

  // Mất kênh: gọi được từ pipe đóng/lỗi, bộ canh, hoặc khởi chạy hỏng. Khóa cầu luôn chạy ĐỒNG BỘ, trước mọi thứ khác.
  //   tDauHieu: lúc dấu hiệu mất kênh bắt đầu (pipe đóng: = lúc phát hiện; treo: lúc gửi lệnh kiểm tra không được trả lời).
  //   msCat: từ lúc PHÁT HIỆN tới khi cầu khóa xong (≤ 1 s). msJobRong: từ DẤU HIỆU tới khi Job được xác nhận rỗng (≤ 5 s).
  function matKenh(lyDo, tDauHieu = Date.now()) {
    const tPhatHien = Date.now();
    cau.khoa();
    const msCat = Date.now() - tPhatHien;
    if (canh) { clearInterval(canh); canh = null; }
    if (ketQuaMatCdp) return;
    // Kênh mất khi ĐANG ĐÓNG lịch sự (bình thường: Chromium thoát xong; bất thường: đóng treo/pipe hỏng): vẫn ra lệnh dọn Job
    // ngay để không phải chờ các lần thử của đường đóng chuẩn; không ghi là "mất CDP".
    if (trangThai === 'dang-dong') { if (b) b.donNgay(); return; }
    const truoc = trangThai;
    trangThai = 'mat-cdp';
    ketQuaMatCdp = (async () => {
      ghi('mat-cdp', { lyDo, msCat, trangThaiTruoc: truoc });
      const daGuiDon = b ? b.donNgay() : false; // trợ giúp kết thúc cả Job ngay, xác nhận rỗng
      let giet = 'khong-can';
      const chromium = danhTinh();
      if (!daGuiDon && chromium) giet = ops.giet(chromium); // dự phòng: dừng đúng Chromium của phiên (PID + thời điểm tạo)
      const xacNhan = b ? await b.choXacNhan(HAN_JOB_RONG_MAT_CDP_MS) : true;
      const msJobRong = Date.now() - tDauHieu;
      ghi('mat-cdp-xong', { xacNhan, msJobRong, daGuiDon, giet });
      return { lyDo, trangThaiTruoc: truoc, msPhatHien: tPhatHien - tDauHieu, msCat, msJobRong, xacNhan, daGuiDon, giet,
        dat: xacNhan === true && msCat <= HAN_CAT_CAU_MS && msJobRong <= HAN_JOB_RONG_MAT_CDP_MS };
    })();
  }

  let tepKhoaPhien = null;
  const danhTinh = () => { try { return JSON.parse(fs.readFileSync(tepKhoaPhien, 'utf8')).chromium || null; } catch { return null; } };
  let fetchSanSang = null;

  const r = await moHoSo({
    userDataDir, app, ops,
    khoiChayFn: (x) => {
      tepKhoaPhien = x.tepKhoa;
      datChinhSachWebRtc(userDataDir); // trước khởi chạy, khi đã giữ khóa hồ sơ; lỗi ⇒ phiên bị từ chối
      b = khoiChay({ exe, userDataDir, coThem, congCau: c.cong, troGiupJob: { exe: troGiup, tenJob, ...x }, doLuong, url: urlKhoiDong });
      b.onSuKien(xuLySuKien);
      // Theo dõi mất kênh NGAY từ lúc khởi chạy (không chờ khóa hồ sơ xong).
      b.kenhDong.then((lyDo) => matKenh(`pipe:${lyDo}`));
      // Lệnh đầu tiên trong pipe: Chromium đọc ngay khi khởi động, trước lệnh của khóa hồ sơ.
      fetchSanSang = b.gui('Fetch.enable', { handleAuthRequests: true, patterns: [{ urlPattern: '*' }] })
        .then(() => { thongKe.tFetchSanSang = Date.now() - tBatDau; return true; }, (e) => { thongKe.loiFetch = e.message; return false; });
      // Báo người gọi SAU khi lệnh bảo vệ đầu tiên đã vào pipe.
      if (onDaKhoiChay) { try { onDaKhoiChay({ pidTroGiup: b.proc.pid }); } catch { /* người gọi lỗi không ảnh hưởng phiên */ } }
      return b;
    },
  });
  if (r.tuChoi) { await cau.dung(); return { tuChoi: r.tuChoi, lichSu: r.lichSu, thongKe }; }
  const mo = r.mo;

  // Bảo vệ phải SẴN SÀNG trước khi trả phiên: Fetch.enable được Chromium xác nhận.
  if (!(await fetchSanSang) || trangThai !== 'khoi-chay') {
    trangThai = 'dang-dong';
    cau.khoa();
    const d = await mo.dong();
    await cau.dung();
    return { tuChoi: { hanhDong: 'bao-ve-chua-san-sang', lyDo: thongKe.loiFetch || `trạng thái ${trangThai}`, dong: d }, thongKe };
  }
  trangThai = 'mo';
  // Hộp cát / dịch vụ mạng của Chromium phải chạy bình thường (B4d: thiếu quyền hộp cát làm dịch vụ mạng sập liên tục). Ghi lại
  // để kịch bản đo coi phiên là không đại diện (kiểm lại khi đóng).
  const kiemHopCat = () => /Sandbox cannot access|Network service crashed/i.test(b.layStderr());
  thongKe.loiHopCat = kiemHopCat();
  // Bằng chứng thứ tự: kết nối đầu tiên vào cầu xảy ra trước hay sau khi Fetch sẵn sàng (đọc từ nhật ký cầu nếu có).
  if (nhatKy) {
    const dau = nhatKy.suKien.find((e) => e.loai === 'cau');
    thongKe.tCauNhanDau = dau ? Date.parse(dau.t) - tBatDau : null;
  }

  // Bộ canh: kênh mở nhưng không trả lời cũng là mất CDP.
  let dangHoi = false;
  canh = setInterval(() => {
    if (dangHoi || trangThai !== 'mo') return;
    dangHoi = true;
    const t = Date.now();
    let hen;
    Promise.race([b.gui('Browser.getVersion'), new Promise((_, tc) => { hen = setTimeout(() => tc(new Error('het-gio')), HAN_TRA_LOI_MS); })])
      .then(() => {}, () => { if (trangThai === 'mo') matKenh('khong-tra-loi', t); })
      .finally(() => { clearTimeout(hen); dangHoi = false; });
  }, CHU_KY_CANH_MS);
  canh.unref();

  return {
    phien: {
      // capCau: cặp của cầu (chỉ trong bộ nhớ; kịch bản thử A.3 dùng làm "cặp của phiên cũ / hồ sơ khác")
      b, cau, congCau: c.cong, capCau: { ten: c.ten, matKhau: c.matKhau }, thongKe, tep: mo.tep,
      get trangThai() { return trangThai; },
      get matCdp() { return ketQuaMatCdp; },
      // Chờ tới khi có kết quả mất CDP (hoặc hết giờ -> null).
      async choMatCdp(ms = 15000) {
        const han = Date.now() + ms;
        while (!ketQuaMatCdp && Date.now() < han) await new Promise((r) => setTimeout(r, 20));
        return ketQuaMatCdp ? ketQuaMatCdp : null;
      },
      chromium: danhTinh(),
      // Mở URL trong tab mới. -> { targetId, sessionId, nav }
      async mo(url, { choDieuHuong = true } = {}) {
        const { targetId } = await b.gui('Target.createTarget', { url: 'about:blank' });
        const { sessionId } = await b.gui('Target.attachToTarget', { targetId, flatten: true });
        await b.gui('Page.enable', {}, sessionId);
        const p = b.gui('Page.navigate', { url }, sessionId);
        const nav = choDieuHuong ? await p : (p.catch(() => {}), null);
        return { targetId, sessionId, nav };
      },
      // Đóng lịch sự: khóa cầu trước, đóng trình duyệt qua khóa hồ sơ (xác nhận Job rỗng), tắt cầu.
      async dong() {
        if (trangThai === 'mat-cdp') return this.donSauMatCdp();
        trangThai = 'dang-dong';
        if (canh) { clearInterval(canh); canh = null; }
        thongKe.loiHopCat = thongKe.loiHopCat || kiemHopCat(); // lỗi hộp cát xuất hiện trong lúc chạy cũng được ghi
        cau.khoa();
        const kq = await mo.dong();
        await cau.dung();
        return kq;
      },
      // Sau mất CDP: chờ kết quả dọn, rồi gỡ khóa hồ sơ qua đường chuẩn (chỉ gỡ khi Job đã xác nhận rỗng).
      async donSauMatCdp() {
        if (ketQuaMatCdp) await ketQuaMatCdp;
        const kq = await mo.dong();
        await cau.dung();
        return kq;
      },
    },
  };
}

module.exports = { moPhienMang, quyetDinhXacThuc, datChinhSachWebRtc, CHINH_SACH_WEBRTC, HAN_JOB_RONG_MAT_CDP_MS, HAN_CAT_CAU_MS };
