'use strict';

// M2 B4d/B4e — "app giả" ĐỐI CHỨNG cho S7/S8 (CỐ Ý KHÔNG AN TOÀN): mở một Chromium đối chứng TÁCH khỏi app rồi đứng chờ để bị giết.
// CHỈ dùng trong kịch bản thử đối chứng.
//
// Chế độ dòng lệnh (B4d, spike/thu-doi-chung.js): không proxy; báo DANH TÍNH trình duyệt ra stdout (một dòng JSON).
//   node spike/app-doi-chung.js <chrome.exe> <thư mục hồ sơ> <url> <tệp net-log>
// Chế độ IPC (B4e, spike/thu-ranh-gioi.js; cấu hình nhận qua IPC, không qua dòng lệnh): cầu "hỏng mở" + PAC `PROXY <cầu>; DIRECT`
// chạy TRONG app; app chết => PAC/cầu chết => Chromium lùi về DIRECT (rò cố ý). { lenh: 'mo-phien', cauHinh } -> { giai:
// 'da-khoi-chay', danhTinh }; { lenh: 'dong' } -> app bắt đầu "đóng": tắt cầu trước (KHÔNG đóng trình duyệt), báo 'bat-dau-dong'.

const { khoiChayDoiChung, taoCauHoMo, taoMayChuPac } = require('./doi-chung-trinh-duyet');

const XN = { khongAnToan: 'DOI-CHUNG' };

if (process.argv[2] !== '--ipc') {
  const [exe, hoSo, url, netLog] = process.argv.slice(2);
  const b = khoiChayDoiChung({ ...XN, exe, userDataDir: hoSo, kieu: 'khong-proxy', url, netLog, coCuaSo: true });
  process.stdout.write(`${JSON.stringify({ danhTinh: b.danhTinh })}\n`);
  setInterval(() => {}, 1 << 30); // đứng chờ để bị giết
} else {
  const bao = (x) => { try { process.send(x); } catch { /* kịch bản đã đi */ } };
  let cau = null;
  process.on('message', async (m) => {
    try {
      if (m.lenh === 'mo-phien') {
        const ch = m.cauHinh;
        cau = await taoCauHoMo({ ...XN, upstream: ch.upstream });
        const pac = await taoMayChuPac({ ...XN, proxy: `127.0.0.1:${cau.cong}` });
        const b = khoiChayDoiChung({ ...XN, exe: ch.exe, userDataDir: ch.userDataDir, kieu: 'pac-direct', pacUrl: pac.url, url: ch.url,
          netLog: ch.netLog, spkiTin: ch.spkiTin, coCuaSo: true });
        bao({ giai: 'da-khoi-chay', danhTinh: b.danhTinh, congCau: cau.cong });
      } else if (m.lenh === 'dong' && cau) {
        await cau.dung(); // "đang đóng": tắt cầu trước; trình duyệt (tách) còn sống với PAC có DIRECT
        bao({ giai: 'bat-dau-dong' });
      }
    } catch (e) {
      bao({ giai: 'loi', loi: String(e && e.message).slice(0, 300) });
    }
  });
  bao({ giai: 'san-sang', pid: process.pid });
  setInterval(() => {}, 1 << 30);
}
