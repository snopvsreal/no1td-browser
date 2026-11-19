'use strict';

// M2 B4d — "app giả" cho đối chứng S7/S8: mở một Chromium đối chứng (tách khỏi app) rồi đứng chờ để bị giết. Báo DANH TÍNH trình
// duyệt (PID + thời điểm tạo, lấy ngay sau khi tạo) ra stdout (một dòng JSON). CHỈ dùng trong kịch bản thử đối chứng.
//   node spike/app-doi-chung.js <chrome.exe> <thư mục hồ sơ> <url> <tệp net-log>

const { khoiChayDoiChung } = require('./doi-chung-trinh-duyet');

const [exe, hoSo, url, netLog] = process.argv.slice(2);
const b = khoiChayDoiChung({ khongAnToan: 'DOI-CHUNG', exe, userDataDir: hoSo, kieu: 'khong-proxy', url, netLog, coCuaSo: true });
process.stdout.write(`${JSON.stringify({ danhTinh: b.danhTinh })}\n`);
setInterval(() => {}, 1 << 30); // đứng chờ để bị giết
