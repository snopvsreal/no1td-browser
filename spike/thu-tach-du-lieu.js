#!/usr/bin/env node
'use strict';

// M2 B3b — tách dữ liệu tối thiểu giữa hai Chromium (NT11; Phụ lục A.1), CfT qua khóa hồ sơ + trợ giúp Job, cùng một origin:
//   lần chạy #1: hồ sơ A ghi "A-<nonce>", hồ sơ B ghi "B-<nonce>" vào cookie JS (có hạn), cookie HttpOnly (máy chủ đặt),
//                localStorage, IndexedDB; đóng bình thường.
//   lần chạy #2: mở lại A và B từ đĩa: mỗi bên đọc đủ 4 giá trị của MÌNH, không thấy giá trị của bên kia; cookie HttpOnly không
//                lộ ra document.cookie; trang không thấy Node/IPC.
//   đối chứng: hồ sơ C mới tinh không thấy gì (chứng minh lần #2 thật sự đọc từ đĩa).
// Trang thử là fixture của M0 (src/fixture-server.js), chạy ở 127.0.0.1 cổng riêng.
//
//   node spike/thu-tach-du-lieu.js

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { khoiChay } = require('./cdp-pipe');
const { moHoSo, opsWindows } = require('./khoa-ho-so');
const { danhSachTienTrinh } = require('./cay-tien-trinh');
const { bienDich } = require('./job/bien-dich');
const { startFixtureServer } = require('../src/fixture-server');

const GOC = path.resolve(__dirname, '..');
const { cftDaKiem } = require('./tai-cft');
let CFT; // gán trong chay() sau khi kiểm mã băm chrome.exe
const CONG = 47331;
const ketQua = [];
const ghi = (ten, dat, chiTiet) => { ketQua.push({ ten, dat, chiTiet }); console.log(`  ${dat ? 'ĐẠT ' : 'TRƯỢT'}  ${ten}${!dat && chiTiet !== undefined ? `  -> ${JSON.stringify(chiTiet)}` : ''}`); };

async function mo(troGiup, hoSo) {
  const toi = danhSachTienTrinh().find((p) => p.pid === process.pid);
  const r = await moHoSo({
    userDataDir: hoSo, app: { pid: process.pid, taoUs: toi.taoUs }, ops: opsWindows(),
    khoiChayFn: (x) => khoiChay({ exe: CFT, userDataDir: hoSo, coThem: ['--headless=new'], troGiupJob: { exe: troGiup, tenJob: `no1td-thu-${crypto.randomBytes(4).toString('hex')}`, ...x } }),
  });
  if (!r.mo) throw new Error(`không mở được ${hoSo}: ${JSON.stringify(r.tuChoi)}`);
  dangMo.add(r.mo);
  return r.mo;
}

// Phiên đang mở: lỗi giữa chừng vẫn được đóng ở finally. Đóng phải được trợ giúp xác nhận Job rỗng (daDong) — tính vào kết quả.
const dangMo = new Set();
async function dongVaKiem(p, ten) {
  dangMo.delete(p);
  const d = await p.dong();
  ghi(`${ten}: đóng có xác nhận (Job rỗng, khóa của phiên đã gỡ, không còn tệp khóa)`, d.daDong === true && d.khoaDaGo === true && !fs.existsSync(p.tep), d);
}

// Mở trang fixture trong hồ sơ, chạy biểu thức (await) trong trang, trả giá trị.
async function trongTrang(phien, url, bieuThuc) {
  const { b } = phien;
  const { targetInfos } = await b.gui('Target.getTargets');
  const trang = targetInfos.find((x) => x.type === 'page');
  const { sessionId } = await b.gui('Target.attachToTarget', { targetId: trang.targetId, flatten: true });
  await b.gui('Page.enable', {}, sessionId);
  const daTai = new Promise((resolve) => {
    const bo = b.onSuKien((e) => { if (e.sessionId === sessionId && e.method === 'Page.loadEventFired') { bo(); resolve(); } });
  });
  await b.gui('Page.navigate', { url }, sessionId);
  await daTai;
  const r = await b.gui('Runtime.evaluate', { expression: bieuThuc, awaitPromise: true, returnByValue: true }, sessionId);
  if (r.exceptionDetails) throw new Error(`lỗi trong trang: ${JSON.stringify(r.exceptionDetails).slice(0, 300)}`);
  return r.result.value;
}

async function chay() {
  CFT = cftDaKiem();
  const troGiup = bienDich();
  const goc = fs.mkdtempSync(path.join(GOC, '.spike-data', 'tach-'));
  const { server, origin } = await startFixtureServer(CONG);
  const nonce = crypto.randomBytes(6).toString('hex');
  const hoSo = { A: path.join(goc, 'A'), B: path.join(goc, 'B'), C: path.join(goc, 'C') };
  try {
    console.log('\nLần chạy #1: ghi');
    for (const ten of ['A', 'B']) {
      const p = await mo(troGiup, hoSo[ten]);
      const kq = await trongTrang(p, `${origin}/`, `window.fixture.write(${JSON.stringify(`${ten}-${nonce}`)})`);
      ghi(`${ten}: ghi đủ 4 giá trị`, kq.jsCookie === `${ten}-${nonce}` && kq.httpOnlyCookie === `${ten}-${nonce}` && kq.localStorage === `${ten}-${nonce}` && kq.indexedDB === `${ten}-${nonce}`, kq);
      await dongVaKiem(p, ten);
    }

    console.log('\nLần chạy #2: mở lại từ đĩa, đọc');
    for (const ten of ['A', 'B']) {
      const khac = ten === 'A' ? 'B' : 'A';
      const p = await mo(troGiup, hoSo[ten]);
      const kq = await trongTrang(p, `${origin}/`, 'window.fixture.read()');
      const giaTri = `${ten}-${nonce}`;
      ghi(`${ten}: đọc lại đủ 4 giá trị của mình sau khi khởi động lại`, kq.jsCookie === giaTri && kq.httpOnlyCookie === giaTri && kq.localStorage === giaTri && kq.indexedDB === giaTri, kq);
      ghi(`${ten}: không thấy bất kỳ giá trị nào của ${khac}`, !JSON.stringify(kq).includes(`${khac}-${nonce}`), kq);
      ghi(`${ten}: cookie HttpOnly không lộ ra document.cookie`, !String(kq.documentCookie).includes('no1td_http'), kq.documentCookie);
      ghi(`${ten}: trang không thấy require/process/module/Buffer/IPC`, Object.entries(kq.env).filter(([k]) => k.startsWith('typeof')).every(([, v]) => v === 'undefined'), kq.env);
      await dongVaKiem(p, ten);
    }

    console.log('\nLần chạy #3: A và B chạy ĐỒNG THỜI, ghi/đọc xen kẽ');
    {
      const pA = await mo(troGiup, hoSo.A);
      const pB = await mo(troGiup, hoSo.B);
      const giaA = `A3-${nonce}`;
      const giaB = `B3-${nonce}`;
      // Đủ BỐN loại dữ liệu (cookie JS, cookie HttpOnly, localStorage, IndexedDB) đều bằng giá trị chờ đợi.
      const du4 = (kq, gia) => kq.jsCookie === gia && kq.httpOnlyCookie === gia && kq.localStorage === gia && kq.indexedDB === gia;
      const ghiA = await trongTrang(pA, `${origin}/`, `window.fixture.write(${JSON.stringify(giaA)})`);
      ghi('đồng thời: A ghi đủ 4 giá trị mới', du4(ghiA, giaA), ghiA);
      const docB1 = await trongTrang(pB, `${origin}/`, 'window.fixture.read()');
      ghi('đồng thời: A vừa ghi, B (đang chạy) không thấy giá trị mới của A, vẫn thấy đủ 4 giá trị cũ của mình',
        !JSON.stringify(docB1).includes(giaA) && du4(docB1, `B-${nonce}`), docB1);
      const ghiB = await trongTrang(pB, `${origin}/`, `window.fixture.write(${JSON.stringify(giaB)})`);
      ghi('đồng thời: B ghi đủ 4 giá trị mới', du4(ghiB, giaB), ghiB);
      const docA1 = await trongTrang(pA, `${origin}/`, 'window.fixture.read()');
      ghi('đồng thời: B vừa ghi, A (đang chạy) không thấy giá trị mới của B, thấy đủ 4 giá trị mới của mình',
        !JSON.stringify(docA1).includes(giaB) && du4(docA1, giaA), docA1);
      const docB2 = await trongTrang(pB, `${origin}/`, 'window.fixture.read()');
      ghi('đồng thời: B đọc lại thấy đủ 4 giá trị mới của mình, không thấy gì của A',
        !JSON.stringify(docB2).includes(giaA) && !JSON.stringify(docB2).includes(`A-${nonce}`) && du4(docB2, giaB), docB2);
      await dongVaKiem(pA, 'A (đồng thời)');
      await dongVaKiem(pB, 'B (đồng thời)');
    }

    console.log('\nĐối chứng: hồ sơ C mới tinh');
    {
      const p = await mo(troGiup, hoSo.C);
      const kq = await trongTrang(p, `${origin}/`, 'window.fixture.read()');
      ghi('C: không thấy cookie / localStorage / IndexedDB nào', kq.jsCookie === null && kq.httpOnlyCookie === null && kq.localStorage === null && kq.indexedDB === null, kq);
      await dongVaKiem(p, 'C');
    }
  } finally {
    for (const p of dangMo) { let d = null; try { d = await p.dong(); } catch (e) { d = { loi: e.message }; } ghi("dọn phiên còn mở sau lỗi", Boolean(d && d.daDong), d); }
    server.close();
  }
  fs.writeFileSync(path.join(goc, 'ket-qua.json'), JSON.stringify(ketQua, null, 2));
  console.log(`\nKết quả: ${ketQua.filter((k) => k.dat).length}/${ketQua.length} ĐẠT`);
  return ketQua.every((k) => k.dat);
}

if (require.main === module) chay().then((d) => process.exit(d ? 0 : 1), (e) => { console.error(e); process.exit(1); });

module.exports = { chay };
