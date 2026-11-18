'use strict';

// Kiểm thử thuần Node cho test/support/process-probe.js (không chạy ps thật):
//   node --test test/process-probe.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { probeElectronProcesses, waitForElectronExit } = require('./support/process-probe');

const DIST = '/Users/x/no1td-browser/node_modules/electron/dist';
const SELF = 4242;

function psOutput(...extra) {
  return [`    1 /sbin/launchd`, ` ${SELF} node test/persistence.test.js`, ...extra, ''].join('\n');
}

function epermError() {
  const err = new Error('spawnSync ps EPERM');
  err.code = 'EPERM';
  err.syscall = 'spawnSync ps';
  return err;
}

test('ps bị EPERM => unobservable, không phải running', () => {
  const r = probeElectronProcesses({ distDir: DIST, platform: 'darwin', selfPid: SELF, run: () => { throw epermError(); } });
  assert.equal(r.state, 'unobservable');
  assert.deepEqual(r.processes, []);
  assert.match(r.reason, /EPERM/);
});

test('ps thoát mã khác 0 (vd. "Operation not permitted") => unobservable', () => {
  const run = () => {
    const err = new Error('Command failed: ps -axww -o pid=,command=');
    err.status = 1;
    err.stderr = 'ps: Operation not permitted\n';
    throw err;
  };
  const r = probeElectronProcesses({ distDir: DIST, platform: 'darwin', selfPid: SELF, run });
  assert.equal(r.state, 'unobservable');
  assert.match(r.reason, /exit 1/);
  assert.match(r.reason, /Operation not permitted/);
});

test('ps chạy được nhưng không thấy chính tiến trình kiểm thử => unobservable', () => {
  const r = probeElectronProcesses({
    distDir: DIST, platform: 'darwin', selfPid: SELF, run: () => '    1 /sbin/launchd\n',
  });
  assert.equal(r.state, 'unobservable');
  assert.match(r.reason, /pid 4242/);
});

test('ps rỗng => unobservable', () => {
  const r = probeElectronProcesses({ distDir: DIST, platform: 'linux', selfPid: SELF, run: () => '' });
  assert.equal(r.state, 'unobservable');
});

test('quan sát được, không có Electron => clear', () => {
  let called;
  const run = (cmd, args) => { called = [cmd, ...args]; return psOutput(' 777 /Applications/Other.app/Contents/MacOS/Other'); };
  const r = probeElectronProcesses({ distDir: DIST, platform: 'darwin', selfPid: SELF, run });
  assert.equal(r.state, 'clear');
  assert.deepEqual(r.processes, []);
  assert.equal(r.reason, null);
  assert.deepEqual(called, ['ps', '-axww', '-o', 'pid=,command=']);
});

test('quan sát được, còn helper Electron => running, liệt kê đúng dòng', () => {
  const helper = ` 901 ${DIST}/Electron.app/Contents/Frameworks/Electron Helper (GPU).app/Contents/MacOS/Electron Helper (GPU) --type=gpu-process`;
  const r = probeElectronProcesses({ distDir: DIST, platform: 'darwin', selfPid: SELF, run: () => psOutput(helper) });
  assert.equal(r.state, 'running');
  assert.deepEqual(r.processes, [helper]);
});

test('Windows: so khớp không phân biệt hoa thường, dùng PowerShell', () => {
  const winDist = 'C:\\Proj\\node_modules\\electron\\dist';
  let cmd;
  const out = [
    `${SELF}\tC:\\Program Files\\nodejs\\node.exe\tnode test\\persistence.test.js`,
    '55\tc:\\proj\\NODE_MODULES\\electron\\dist\\electron.exe\t"electron.exe" --type=renderer',
    '',
  ].join('\r\n');
  const r = probeElectronProcesses({ distDir: winDist, platform: 'win32', selfPid: SELF, run: (c) => { cmd = c; return out; } });
  assert.equal(cmd, 'powershell.exe');
  assert.equal(r.state, 'running');
  assert.equal(r.processes.length, 1);
});

test('waitForElectronExit: chờ tới khi helper thoát', async () => {
  const helper = ` 901 ${DIST}/Electron.app/Contents/MacOS/Electron`;
  let calls = 0;
  const run = () => (++calls < 3 ? psOutput(helper) : psOutput());
  const r = await waitForElectronExit({ distDir: DIST, platform: 'darwin', selfPid: SELF, run }, { timeoutMs: 2000, intervalMs: 1 });
  assert.equal(r.state, 'clear');
  assert.equal(calls, 3);
});

test('waitForElectronExit: không quan sát được thì trả về ngay, không chờ hết hạn', async () => {
  let calls = 0;
  const run = () => { calls += 1; throw epermError(); };
  const started = Date.now();
  const r = await waitForElectronExit({ distDir: DIST, platform: 'darwin', selfPid: SELF, run }, { timeoutMs: 5000, intervalMs: 1 });
  assert.equal(r.state, 'unobservable');
  assert.equal(calls, 1);
  assert.ok(Date.now() - started < 1000);
});

test('waitForElectronExit: vẫn còn tiến trình khi hết hạn => running', async () => {
  const helper = ` 901 ${DIST}/Electron.app/Contents/MacOS/Electron`;
  const r = await waitForElectronExit(
    { distDir: DIST, platform: 'darwin', selfPid: SELF, run: () => psOutput(helper) }, { timeoutMs: 20, intervalMs: 5 });
  assert.equal(r.state, 'running');
});
