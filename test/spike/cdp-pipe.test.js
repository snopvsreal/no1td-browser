'use strict';

// Kiểm thử thuần Node cho spike/cdp-pipe.js: cờ thêm chỉ theo DANH SÁCH CHO PHÉP (không mở cổng debug, không đổi thư mục hồ
// sơ), kể cả các dạng tiền tố khác mà Chromium trên Windows nhận ("-" và "/"); url không được giống một cờ.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { khoiChay } = require('../../spike/cdp-pipe');

const SPIKE = path.join(__dirname, '..', '..', '.spike-data');

test('cờ thêm ngoài danh sách cho phép bị từ chối TRƯỚC khi chạy bất cứ gì (mọi dạng tiền tố)', (t) => {
  fs.mkdirSync(SPIKE, { recursive: true });
  const d = fs.mkdtempSync(path.join(SPIKE, 'cdp-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  let daSpawn = false;
  const spawnFn = () => { daSpawn = true; throw new Error('không được gọi'); };
  const udd = path.join(d, 'p');
  for (const co of [
    '--remote-debugging-port=9222', '-remote-debugging-port=9222', '/remote-debugging-port=9222', '--REMOTE-DEBUGGING-PORT=9222',
    '--remote-debugging-address=0.0.0.0', '-user-data-dir=C:\\khac', '/user-data-dir=C:\\khac', '--user-data-dir=C:\\khac',
    '--profile-directory=Default', '--remote-allow-origins=*', '--remote-debugging-pipe=cbor', '--headless', '--headless=old', '',
  ]) {
    assert.throws(() => khoiChay({ exe: process.execPath, userDataDir: udd, coThem: [co], spawnFn }), /cờ bị cấm/, JSON.stringify(co));
  }
  for (const url of ['--remote-debugging-port=1', '-remote-debugging-port=1', '/remote-debugging-port=1', 'file:///C:/x', 'about:blank --x', '']) {
    assert.throws(() => khoiChay({ exe: process.execPath, userDataDir: udd, url, spawnFn }), /url không hợp lệ/, JSON.stringify(url));
  }
  assert.equal(daSpawn, false);
  assert.ok(!fs.existsSync(udd), 'bị từ chối thì không tạo cả thư mục hồ sơ');
});

test('cờ trong danh sách cho phép và url hợp lệ thì đi tiếp tới bước chạy', (t) => {
  fs.mkdirSync(SPIKE, { recursive: true });
  const d = fs.mkdtempSync(path.join(SPIKE, 'cdp-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  for (const url of ['about:blank', 'http://127.0.0.1:47331/']) {
    let goi = null;
    const spawnFn = (exe, args) => { goi = args; throw new Error('dừng ở đây'); };
    assert.throws(() => khoiChay({ exe: process.execPath, userDataDir: path.join(d, 'p'), coThem: ['--headless=new'], url, spawnFn }), /dừng ở đây/);
    assert.equal(goi[goi.length - 1], url);
    assert.ok(goi.includes('--remote-debugging-pipe') && !goi.some((a) => /remote-debugging-port/i.test(a)));
  }
});
