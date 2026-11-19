'use strict';

// M2 B3b — "app giả" cho phép thử app chết: tiến trình này khởi chạy Chromium qua trợ giúp Job (nó là PID cha mà trợ giúp
// theo dõi), in một dòng JSON { troGiup, chromium, taoLuc, job } rồi đứng chờ để bị giết từ bên ngoài.
//   node spike/app-gia.js <no1td-job.exe> <tên Job> <chrome.exe> <thư mục hồ sơ>

const { khoiChay } = require('./cdp-pipe');
const { danhTinhToi } = require('./cay-tien-trinh');

const [troGiup, tenJob, exe, hoSo] = process.argv.slice(2);
const b = khoiChay({ exe, userDataDir: hoSo, coThem: ['--headless=new'], troGiupJob: { exe: troGiup, tenJob, app: danhTinhToi() } });
b.daTao.then(async (t) => {
  const v = await b.gui('Browser.getVersion');
  process.stdout.write(`${JSON.stringify({ troGiup: b.pid, chromium: t.pid, taoLuc: t.taoLuc, job: t.job, cdp: v.product })}\n`);
}).catch((e) => { process.stdout.write(`${JSON.stringify({ loi: e.message })}\n`); process.exit(1); });
setInterval(() => {}, 1 << 30); // đứng chờ bị giết
