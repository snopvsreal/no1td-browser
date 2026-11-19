'use strict';

// M2 B3b — "app giả" có khóa hồ sơ, cho phép thử vòng đời thật (Phụ lục C): mở hồ sơ bằng moHoSo (khóa + trợ giúp Job),
// báo từng bước ra stdout (một dòng JSON), có thể đứng chờ ở một bước để bị giết đúng lúc đó.
//   node spike/app-khoa.js <no1td-job.exe> <chrome.exe> <thư mục hồ sơ> [bước-dừng | dong-roi-cho]
//     bước-dừng: lay-khoa | bat-dau | da-cho-phep | da-tao | da-ghi-danh-tinh | san-sang — đứng chờ ở bước đó (để bị giết lúc khởi chạy / đang chạy)
//     dong-roi-cho: mở xong, gửi Browser.close rồi đứng chờ (để bị giết lúc đang đóng)

const crypto = require('node:crypto');
const { khoiChay } = require('./cdp-pipe');
const { moHoSo, opsWindows } = require('./khoa-ho-so');
const { danhSachTienTrinh } = require('./cay-tien-trinh');

const [troGiup, exe, hoSo, dung] = process.argv.slice(2);
const bao = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
// Đứng chờ mãi: phải giữ một bộ hẹn giờ, nếu không Node tự thoát khi không còn gì để chờ (VD đứng ở bước lay-khoa).
const choMai = () => new Promise(() => { setInterval(() => {}, 1 << 30); });

(async () => {
  const toi = danhSachTienTrinh().find((p) => p.pid === process.pid);
  const app = { pid: process.pid, taoUs: toi.taoUs };
  const r = await moHoSo({
    userDataDir: hoSo,
    app,
    ops: opsWindows(),
    khoiChayFn: (x) => khoiChay({ exe, userDataDir: hoSo, coThem: ['--headless=new'], troGiupJob: { exe: troGiup, tenJob: `no1td-thu-${crypto.randomBytes(4).toString('hex')}`, ...x } }),
    hook: async (ten, ctx = {}) => {
      bao({ buoc: ten, ...(ctx.bd ? { troGiup: ctx.bd.pidTroGiup, taoUsTroGiup: ctx.bd.taoUsTroGiup } : {}), ...(ctx.tao ? { chromium: ctx.tao.pid, taoLuc: ctx.tao.taoLuc, taoUs: ctx.tao.taoUs } : {}) });
      if (ten === dung) await choMai();
    },
  });
  if (!r.mo) { bao({ tuChoi: r.tuChoi, lichSu: r.lichSu }); process.exit(2); }
  const tao = await r.mo.b.daTao;
  bao({ mo: true, troGiup: r.mo.b.pid, chromium: tao.pid, taoLuc: tao.taoLuc, taoUs: tao.taoUs, lichSu: r.lichSu });
  if (dung === 'dong-roi-cho') {
    await new Promise((x) => setTimeout(x, 1500)); // cho bên kiểm thử kịp ghi lại cây tiến trình trước khi đóng
    r.mo.b.gui('Browser.close').catch(() => {});
    bao({ buoc: 'dang-dong' });
    await choMai();
  }
  await choMai();
})().catch((e) => { bao({ loi: e.message }); process.exit(1); });
