'use strict';

// M2 B3a — chạy cùng phép thử pipe (thu-pipe.js) từ TIẾN TRÌNH CHÍNH CỦA ELECTRON (môi trường của app thật), không phải Node.
//   node_modules/electron/dist/electron.exe spike/thu-pipe-electron.js <đường dẫn chrome.exe>

const { app } = require('electron');
const { thuMot } = require('./thu-pipe');

app.whenReady().then(async () => {
  const exe = process.argv[process.argv.length - 1];
  console.log(`Electron ${process.versions.electron} (tiến trình chính) -> ${exe}`);
  const kq = await thuMot(exe);
  app.exit(kq.dat ? 0 : 1);
});
app.on('window-all-closed', () => {});
