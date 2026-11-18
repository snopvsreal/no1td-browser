'use strict';

// Kiểm tra src/profile-store.js chạy được với node:sqlite NHÚNG TRONG Electron đã cài
// (không phải Node của máy):  npm run check:electron-sqlite
//
// Cách làm: chạy chính binary Electron với ELECTRON_RUN_AS_NODE=1 (chế độ Node của
// Electron, cùng bản build Node mà tiến trình chính dùng), mở một CSDL tạm trong
// .test-data/, tạo/sửa/đóng/mở lại/xóa hồ sơ, rồi in phiên bản.
// Không mở cửa sổ, không cần màn hình. Mã thoát 0 = tương thích.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

if (process.argv[2] === '--inside-electron') {
  insideElectron(process.argv[3]);
} else {
  launch();
}

function launch() {
  const electron = require('electron');
  const testRoot = path.join(ROOT, '.test-data');
  fs.mkdirSync(testRoot, { recursive: true });
  const dir = fs.mkdtempSync(path.join(testRoot, 'electron-sqlite-'));
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  const r = spawnSync(electron, [__filename, '--inside-electron', path.join(dir, 'no1td-profiles.sqlite')],
    { env, stdio: 'inherit', timeout: 60_000 });
  fs.rmSync(dir, { recursive: true, force: true });
  if (r.error) {
    console.error(`FAIL  không chạy được Electron: ${r.error.message}`);
    process.exit(1);
  }
  if (r.status !== 0) {
    console.error(`FAIL  Electron (chế độ Node) thoát: code=${r.status} signal=${r.signal}`);
    process.exit(1);
  }
}

function insideElectron(file) {
  const assert = require('node:assert/strict');
  const v = process.versions;
  console.log(`runtime: Electron ${v.electron || '(không phải Electron!)'} / Node ${v.node} / SQLite ${v.sqlite || '?'}`);
  if (!v.electron) {
    console.error('FAIL  script này phải chạy bên trong Electron');
    process.exit(1);
  }
  try {
    const { openProfileStore, LATEST_SCHEMA_VERSION } = require(path.join(ROOT, 'src', 'profile-store'));
    const s1 = openProfileStore(file);
    assert.equal(s1.schemaVersion(), LATEST_SCHEMA_VERSION);
    const a = s1.createProfile({ name: 'Hồ sơ A', partition: 'persist:no1td-profile-a' });
    s1.updateProfile(a.id, { notes: 'electron-check' });
    s1.close();
    const s2 = openProfileStore(file);
    const again = s2.getProfile(a.id);
    assert.equal(again.notes, 'electron-check');
    assert.equal(s2.deleteProfile(a.id), true);
    s2.close();
    console.log('PASS  node:sqlite trong Electron: tạo, sửa, mở lại, xóa hồ sơ đều chạy');
  } catch (err) {
    console.error(`FAIL  ${err.code ? `[${err.code}] ` : ''}${err.message}`);
    process.exit(1);
  }
}
