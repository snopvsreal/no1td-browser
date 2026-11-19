'use strict';

// M2 B4c — KÍCH HOẠT TỪ NGOÀI (Phụ lục B.3, nguồn yêu cầu sau sự cố số 2): không phụ thuộc trang hay CDP. Gọi lại CHÍNH tệp
// chạy trình duyệt với CÙNG --user-data-dir và một URL có mã riêng; Chromium đang chạy nhận URL qua cơ chế "một phiên bản"
// (ProcessSingleton) và mở tab mới ⇒ phát yêu cầu mới. Lời gọi lại tự thoát ngay.
//   - CHỈ dùng với trình duyệt CÓ CỬA SỔ (đo trên CfT 158: --headless không nhận URL từ lời gọi lại, thoát mã 21).
//   - Trước khi gọi: tiến trình gốc còn sống (PID + thời điểm tạo). Đã thoát ⇒ KHÔNG gọi, 'trinh-duyet-da-thoat'.
//   - Sau khi gọi: kiểm lại tiến trình gốc còn sống; đã chết trong lúc gọi ⇒ 'khong-hop-le' (lời gọi có thể đã thành trình duyệt mới).
//   - Lời gọi lại vẫn sống sau hanMs ⇒ nó đã khởi động một trình duyệt MỚI ⇒ 'khong-hop-le'; dừng nó.
//   - Mã 0 chỉ nói "đã chuyển URL"; việc phiên gốc THẬT SỰ phát yêu cầu mang mã phải được kịch bản kiểm qua net-log/máy đích.
//   - Cấu hình mạng của lời gọi lại (phòng khi lỡ khởi động trình duyệt mới):
//       cauHinhMang 'cau' (mặc định, BẮT BUỘC congCau): mang đúng cờ chỉ-cầu của phiên => trình duyệt mới (nếu có) cũng chỉ biết cầu;
//         coThem chỉ được '--headless=new'.
//       cauHinhMang 'doi-chung' (CHỈ kịch bản đối chứng, cố ý không an toàn): không cờ cầu; coThem chỉ được --proxy-pac-url=<file:/http:>.
//
//   kichHoatNgoai({ exe, userDataDir, url, goc: {pid, taoUs}, ops, cauHinhMang, congCau, coThem }) ->
//     { ketQua: 'da-gui' | 'khong-gui-duoc' | 'trinh-duyet-da-thoat' | 'khong-hop-le' | 'loi', pidGoiLai, ms, chiTiet }

const { spawn } = require('node:child_process');
const { coRanhGioiMang } = require('./cdp-pipe');

const HAN_MS = 10_000;

function coChoLoiGoi(cauHinhMang, congCau, coThem) {
  if (cauHinhMang === 'cau') {
    if (!Number.isInteger(congCau)) throw new Error('kich-hoat-ngoai: cấu hình "cau" bắt buộc congCau');
    const la = coThem.filter((c) => c !== '--headless=new');
    if (la.length) throw new Error(`kich-hoat-ngoai: cờ không cho phép: ${la.join(' ')}`);
    return [...coRanhGioiMang(congCau), ...coThem];
  }
  if (cauHinhMang === 'doi-chung') {
    const la = coThem.filter((c) => !/^--proxy-pac-url=(file:|http:)/.test(c));
    if (la.length) throw new Error(`kich-hoat-ngoai: cờ đối chứng không cho phép: ${la.join(' ')}`);
    return [...coThem];
  }
  throw new Error('kich-hoat-ngoai: cauHinhMang phải là "cau" hoặc "doi-chung"');
}

async function kichHoatNgoai({ exe, userDataDir, url, goc, ops, cauHinhMang = 'cau', congCau = null, coThem = [], spawnFn = spawn, hanMs = HAN_MS }) {
  if (!/^https?:\/\/[^\s]+$/.test(String(url))) throw new Error('kich-hoat-ngoai: url không hợp lệ');
  const co = coChoLoiGoi(cauHinhMang, congCau, coThem);
  const tt = ops.trangThai(goc); // 'song' | 'chet' | 'khac' | 'khong-biet'
  if (tt !== 'song') return { ketQua: tt === 'khong-biet' ? 'loi' : 'trinh-duyet-da-thoat', chiTiet: tt };
  const t0 = Date.now();
  const p = spawnFn(exe, [`--user-data-dir=${userDataDir}`, ...co, url], { stdio: 'ignore', windowsHide: true });
  const thoat = await new Promise((r) => {
    const hen = setTimeout(() => r(null), hanMs);
    p.once('exit', (code) => { clearTimeout(hen); r({ code }); });
    p.once('error', (e) => { clearTimeout(hen); r({ loi: e.message }); });
  });
  const ms = Date.now() - t0;
  if (thoat && thoat.loi) return { ketQua: 'loi', ms, chiTiet: thoat.loi };
  if (!thoat) { try { p.kill(); } catch { /* đã thoát */ } return { ketQua: 'khong-hop-le', pidGoiLai: p.pid, ms, chiTiet: 'lời gọi lại vẫn sống: đã khởi động trình duyệt mới' }; }
  // Gốc chết trong lúc gọi ⇒ lời gọi có thể đã thành trình duyệt mới (đã thoát hay chưa) ⇒ không hợp lệ.
  const sau = ops.trangThai(goc);
  if (sau !== 'song') return { ketQua: 'khong-hop-le', pidGoiLai: p.pid, ms, chiTiet: `tiến trình gốc không còn sống sau lời gọi (${sau})` };
  // Mã 0 = đã chuyển URL cho trình duyệt đang chạy. Khác 0 (VD 21 ở --headless) => không gửi được.
  if (thoat.code !== 0) return { ketQua: 'khong-gui-duoc', pidGoiLai: p.pid, ms, chiTiet: thoat };
  return { ketQua: 'da-gui', pidGoiLai: p.pid, ms, chiTiet: thoat };
}

module.exports = { kichHoatNgoai, HAN_MS };
