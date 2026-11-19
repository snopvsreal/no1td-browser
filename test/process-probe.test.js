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

const WIN_DIST_VI = 'C:\\Dự án\\no1td\\node_modules\\electron\\dist';
const codes = (s) => Array.from({ length: s.length }, (_, i) => s.charCodeAt(i)).join(',');
const winOut = (distDir, ...rows) => [`DIST\t${codes(distDir)}`, ...rows, ''].join('\r\n');

test('Windows: dùng PowerShell, truyền distDir qua biến môi trường, đọc cờ khớp do PowerShell tính', () => {
  let cmd; let args; let env;
  const out = winOut('C:\\Proj\\node_modules\\electron\\dist',
    `${SELF}\t0\tC:\\Program Files\\nodejs\\node.exe`,
    '55\t1\tc:\\proj\\NODE_MODULES\\electron\\dist\\electron.exe');
  const r = probeElectronProcesses({
    distDir: 'C:\\Proj\\node_modules\\electron\\dist', platform: 'win32', selfPid: SELF,
    run: (c, a, e) => { cmd = c; args = a; env = e; return out; },
  });
  assert.equal(cmd, 'powershell.exe');
  assert.deepEqual(env, { NO1TD_PROBE_DIST: 'C:\\Proj\\node_modules\\electron\\dist', NO1TD_PROBE_EXE: 'electron.exe' });
  assert.doesNotMatch(args.join(' '), /Proj/, 'distDir không được nằm trong dòng lệnh');
  assert.equal(r.state, 'running');
  assert.equal(r.processes.length, 1);
});

test('Windows: Node ở đường dẫn ASCII, Electron ở đường dẫn tiếng Việt bị hiển thị lỗi => vẫn running (cờ khớp)', () => {
  // Đường dẫn hiển thị bị hỏng mã hóa, nhưng kết luận dựa vào cờ khớp của PowerShell nên không ra "clear" giả.
  const out = winOut(WIN_DIST_VI,
    `${SELF}\t0\tC:\\Program Files\\nodejs\\node.exe`,
    '55\t1\tC:\\D? ?n\\no1td\\node_modules\\electron\\dist\\electron.exe');
  const r = probeElectronProcesses({ distDir: WIN_DIST_VI, platform: 'win32', selfPid: SELF, run: () => out });
  assert.equal(r.state, 'running');
});

test('Windows: PowerShell nhận sai/thiếu distDir => unobservable, KHÔNG báo clear giả', () => {
  // Gồm cả chuỗi sai nhưng CÙNG độ dài ("?" thay cho "ự", "á").
  const sameLengthWrong = WIN_DIST_VI.replace('ự', '?').replace('á', '?');
  for (const header of ['DIST\t', `DIST\t${codes(sameLengthWrong)}`, 'LEN\t40', '']) {
    const out = [header, `${SELF}\t0\tC:\\node.exe`, ''].join('\r\n');
    const r = probeElectronProcesses({ distDir: WIN_DIST_VI, platform: 'win32', selfPid: SELF, run: () => out });
    assert.equal(r.state, 'unobservable', `header ${JSON.stringify(header)}`);
  }
});

test('Windows: không thấy chính tiến trình kiểm thử => unobservable', () => {
  const out = winOut(WIN_DIST_VI, '4\t0\tSystem');
  const r = probeElectronProcesses({ distDir: WIN_DIST_VI, platform: 'win32', selfPid: SELF, run: () => out });
  assert.equal(r.state, 'unobservable');
});

test('Windows: electron.exe không đọc được đường dẫn => unobservable, KHÔNG báo clear giả', () => {
  const out = winOut(WIN_DIST_VI, `${SELF}\t0\tC:\\node.exe`, '4\t0\t', '77\t?\t');
  const r = probeElectronProcesses({ distDir: WIN_DIST_VI, platform: 'win32', selfPid: SELF, run: () => out });
  assert.equal(r.state, 'unobservable');
  assert.match(r.reason, /không đọc được đường dẫn/);
});

test('path-guard: Windows chặn thư mục dự án > 80 ký tự; ≤ 80 hoặc OS khác thì cho qua', () => {
  const { assertShortProjectPath, MAX_PROJECT_PATH } = require('./support/path-guard');
  const codes2 = [];
  const exit = (c) => codes2.push(c);
  const longRoot = `C:\\${'a'.repeat(MAX_PROJECT_PATH)}`;
  const origError = console.error;
  console.error = () => {};
  try {
    assert.equal(assertShortProjectPath(longRoot, { platform: 'win32', exit }), false);
    assert.equal(assertShortProjectPath('C:\\Users\\Dell\\Desktop\\no1td-browser', { platform: 'win32', exit }), true);
    assert.equal(assertShortProjectPath(longRoot, { platform: 'darwin', exit }), true);
  } finally {
    console.error = origError;
  }
  assert.deepEqual(codes2, [2]);
});

// ---- Chạy script PowerShell THẬT (chỉ trên Windows) ----
// Một tiến trình node.exe chạy từ thư mục tên tiếng Việt; tìm nó từ node.exe hiện tại.
const winOnly = { skip: process.platform !== 'win32' && 'chỉ chạy trên Windows' };
test('Windows thật: tìm đúng tiến trình trong thư mục tiếng Việt, không khớp thư mục cùng tiền tố, clear sau khi dừng', winOnly, async (t) => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { spawn } = require('node:child_process');
  // Đăng ký dọn dẹp TRƯỚC khi tạo gì: tạo thư mục/liên kết lỗi giữa chừng vẫn được dọn.
  const kids = [];
  const stop = (k) => (k.exitCode !== null || k.signalCode !== null
    ? Promise.resolve()
    : new Promise((r) => { k.once('exit', r); k.kill(); }));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'no1td-probe-'));
  t.after(async () => {
    await Promise.all(kids.map(stop)); // chờ thoát thật rồi mới xóa tệp đang chạy
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const dist = path.join(root, 'Dự án ốc', 'dist');
  const distOld = `${dist}-old`;
  fs.mkdirSync(dist, { recursive: true });
  fs.mkdirSync(distOld, { recursive: true });
  const exe = path.join(dist, 'node.exe');
  const exeOld = path.join(distOld, 'node.exe');
  for (const target of [exe, exeOld]) {
    try { fs.linkSync(process.execPath, target); } catch { fs.copyFileSync(process.execPath, target); }
  }
  // Junction trỏ tới dist: tìm qua đường dẫn junction vẫn phải ra đúng tiến trình.
  const viaJunction = path.join(root, 'loi-tat');
  fs.symlinkSync(dist, viaJunction, 'junction');

  const startIn = async (file) => {
    const k = spawn(file, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
    kids.push(k);
    await new Promise((resolve, reject) => { k.once('spawn', resolve); k.once('error', reject); });
    return k;
  };
  const opts = { distDir: dist, exeName: 'node.exe' };
  // Khi cả bộ kiểm thử chạy song song, các tệp khác liên tục mở/đóng node.exe: một tiến trình vừa thoát đúng lúc liệt kê thì không
  // đọc được đường dẫn => probe (đúng ra) trả 'unobservable'. Chỉ với ĐÚNG lý do đó, thử lại (tối đa 10 lần) — không nới tính thận trọng.
  const probe = async (o) => {
    let r;
    for (let lan = 0; lan < 10; lan += 1) {
      r = probeElectronProcesses(o);
      if (!(r.state === 'unobservable' && /không đọc được đường dẫn/.test(r.reason || ''))) return r;
      await new Promise((x) => setTimeout(x, 300));
    }
    return r;
  };

  const oldOnly = await startIn(exeOld);
  const oldProbe = await probe({ distDir: distOld, exeName: 'node.exe' });
  assert.equal(oldProbe.state, 'running', 'đối chứng: tiến trình "dist-old" phải đang chạy và nhìn thấy được');
  assert.equal((await probe(opts)).state, 'clear', 'tiến trình trong "dist-old" không được tính là "dist"');

  const kid = await startIn(exe);
  const running = await probe(opts);
  assert.equal(running.state, 'running', running.reason || '');
  assert.equal(running.processes.length, 1);
  assert.ok(running.processes[0].startsWith(`${kid.pid}\t1\t`), running.processes[0]);
  const junction = await probe({ distDir: viaJunction, exeName: 'node.exe' });
  assert.equal(junction.state, 'running', `tìm qua junction: ${junction.reason || junction.state}`);

  await stop(kid);
  assert.equal(oldOnly.exitCode, null, 'đối chứng "dist-old" vẫn còn chạy khi kiểm "clear"');
  assert.equal((await probe(opts)).state, 'clear');
  await stop(oldOnly);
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
