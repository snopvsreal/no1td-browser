'use strict';

// Kiểm thử bền vững + cô lập hồ sơ A/B qua BA lần khởi động Electron
// (cần Electron và màn hình; phần thuần Node nằm ở `npm run test:node`).
//
//  1. write  : khởi động Electron với thư mục dữ liệu thử mới, ghi dữ liệu giả
//              (cookie JS có hạn, cookie HttpOnly có hạn, localStorage, IndexedDB)
//              khác nhau vào A và B, rồi thoát.
//  2. exit   : mã thoát 0 + tệp kết quả trên đĩa; rồi quan sát tiến trình: không còn
//              tiến trình Electron (kể cả helper) nào của bản cài này.
//              Nếu môi trường không cho xem tiến trình (vd. `ps` bị EPERM), kiểm tra
//              helper được ghi là SKIP kèm lý do, KHÔNG bị coi là "đang có tiến trình".
//  3. read   : khởi động lại với CÙNG thư mục dữ liệu, đọc lại; A phải thấy
//              đúng dữ liệu A, B đúng dữ liệu B, không lẫn. Lần này còn phải giành được
//              single-instance lock của thư mục dữ liệu (tiến trình chính lần 1 đã thoát).
//  4. control: khởi động với thư mục dữ liệu MỚI, trống; phải không thấy gì
//              (chứng minh bước 3 thực sự đọc từ đĩa).
//
// Tùy chọn:
//   --show                     hiện cửa sổ
//   --keep-only-last           xóa các lần chạy cũ trong .test-data trước khi chạy
//   --require-process-check    coi việc không quan sát được tiến trình là FAIL (mã thoát 1)

const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { probeElectronProcesses, waitForElectronExit } = require('./support/process-probe');

const ROOT = path.resolve(__dirname, '..');
require('./support/path-guard').assertShortProjectPath(ROOT);
const ELECTRON = require('electron'); // đường dẫn tới binary Electron
const ELECTRON_DIST = path.resolve(path.dirname(require.resolve('electron')), 'dist');
const SHOW = process.argv.includes('--show');
const REQUIRE_PROCESS_CHECK = process.argv.includes('--require-process-check');
const TEST_ROOT = path.join(ROOT, '.test-data');
const PROBE_OPTS = { distDir: ELECTRON_DIST };

const runId = new Date().toISOString().replace(/[:.]/g, '-');
const RUN_DIR = path.join(TEST_ROOT, `run-${runId}`);
const nonce = crypto.randomBytes(6).toString('hex');
const MARKERS = { A: `A-${nonce}`, B: `B-${nonce}` };
const OTHER = { A: 'B', B: 'A' };
const PARTITION_DIRS = { A: 'no1td-profile-a', B: 'no1td-profile-b' };

const checks = [];
function record(name, status, detail) {
  checks.push({ name, status, detail });
  const showDetail = status !== 'pass' && detail !== undefined;
  console.log(`  ${status.toUpperCase().padEnd(4)}  ${name}${showDetail ? `  -> ${JSON.stringify(detail)}` : ''}`);
}
function check(name, pass, detail) { record(name, pass ? 'pass' : 'fail', detail); }
function skip(name, reason) { record(name, 'skip', reason); }

const processObservations = [];

function runElectron(phase, dataDir) {
  const resultFile = path.join(RUN_DIR, `result-${phase}-${path.basename(dataDir)}.json`);
  fs.rmSync(resultFile, { force: true });
  const env = {
    ...process.env,
    NO1TD_TEST_PHASE: phase,
    NO1TD_TEST_RESULT: resultFile,
    NO1TD_TEST_MARKER_A: MARKERS.A,
    NO1TD_TEST_MARKER_B: MARKERS.B,
    NO1TD_TEST_SHOW: SHOW ? '1' : '0',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const child = spawn(ELECTRON, [ROOT, `--no1td-data-dir=${dataDir}`], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const prefix = (s) => s.toString().split('\n').filter(Boolean).map((l) => `    [electron:${phase}] ${l}`).join('\n');
    child.stdout.on('data', (d) => console.log(prefix(d)));
    child.stderr.on('data', (d) => console.log(prefix(d)));
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`Electron phase ${phase} quá 60s`)); }, 60_000);
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      const resultOnDisk = fs.existsSync(resultFile);
      let result = null;
      let parseError = null;
      if (resultOnDisk) {
        try { result = JSON.parse(fs.readFileSync(resultFile, 'utf8')); } catch (err) { parseError = err.message; }
      }
      resolve({ code, signal, result, resultFile, resultOnDisk, parseError, ms: Date.now() - started });
    });
  });
}

function verifyIsolationConfig(res, phase) {
  for (const id of ['A', 'B']) {
    const p = res.profiles[id];
    check(`[${phase}] ${id}: tiêu đề cửa sổ chứa "Hồ sơ ${id}"`, p.windowTitle.includes(`Hồ sơ ${id}`), p.windowTitle);
    check(`[${phase}] ${id}: session persist`, p.isPersistent === true && p.partition.startsWith('persist:'), p.partition);
    check(`[${phase}] ${id}: sandbox=true, contextIsolation=true, nodeIntegration=false, không preload`,
      p.webPreferences.sandbox === true && p.webPreferences.contextIsolation === true
        && p.webPreferences.nodeIntegration === false && !p.webPreferences.preload,
      p.webPreferences);
    const env = p.page.env;
    check(`[${phase}] ${id}: trang không thấy require/process/module/Buffer/IPC`,
      ['typeofRequire', 'typeofProcess', 'typeofModule', 'typeofGlobalNodeBuffer', 'typeofIpcRenderer', 'typeofElectron']
        .every((k) => env[k] === 'undefined'), env);
  }
  check(`[${phase}] A và B dùng cùng origin fixture`,
    res.profiles.A.page.origin === res.profiles.B.page.origin && res.profiles.A.page.origin === res.fixtureOrigin,
    [res.profiles.A.page.origin, res.profiles.B.page.origin]);
  check(`[${phase}] A và B có thư mục storage khác nhau`,
    res.profiles.A.storagePath && res.profiles.A.storagePath !== res.profiles.B.storagePath,
    [res.profiles.A.storagePath, res.profiles.B.storagePath]);
  check(`[${phase}] session mặc định không có cookie fixture`, res.defaultSessionCookieNames.length === 0, res.defaultSessionCookieNames);
}

function verifyData(res, phase) {
  for (const id of ['A', 'B']) {
    const p = res.profiles[id];
    const mine = MARKERS[id];
    const theirs = MARKERS[OTHER[id]];
    const pg = p.page;
    check(`[${phase}] ${id}: cookie JS = ${mine}`, pg.jsCookie === mine, pg.jsCookie);
    check(`[${phase}] ${id}: cookie HttpOnly (server thấy) = ${mine}`, pg.httpOnlyCookie === mine, pg.httpOnlyCookie);
    check(`[${phase}] ${id}: localStorage = ${mine}`, pg.localStorage === mine, pg.localStorage);
    check(`[${phase}] ${id}: IndexedDB = ${mine}`, pg.indexedDB === mine, pg.indexedDB);
    const persistent = p.cookies.filter((c) => c.name === 'no1td_js' || c.name === 'no1td_http');
    check(`[${phase}] ${id}: 2 cookie đều có hạn (không phải session cookie), còn > 29 ngày`,
      persistent.length === 2 && persistent.every((c) => c.session === false
        && typeof c.expirationDate === 'number' && c.expirationDate > Date.now() / 1000 + 29 * 86400),
      persistent);
    check(`[${phase}] ${id}: cookie HttpOnly không lộ ra document.cookie`, !pg.documentCookie.includes('no1td_http'), pg.documentCookie);
    const blob = JSON.stringify(p);
    check(`[${phase}] ${id}: không chứa bất kỳ dữ liệu nào của hồ sơ ${OTHER[id]}`, !blob.includes(theirs), theirs);
  }
}

function verifyEmpty(res, phase) {
  for (const id of ['A', 'B']) {
    const pg = res.profiles[id].page;
    check(`[${phase}] ${id}: thư mục dữ liệu mới không có cookie/localStorage/IndexedDB`,
      pg.jsCookie === null && pg.httpOnlyCookie === null && pg.localStorage === null && pg.indexedDB === null
        && res.profiles[id].cookies.length === 0,
      { jsCookie: pg.jsCookie, httpOnlyCookie: pg.httpOnlyCookie, localStorage: pg.localStorage, indexedDB: pg.indexedDB });
  }
}

// Dữ liệu từng hồ sơ phải nằm trên đĩa, trong thư mục partition riêng, sau khi Electron đã thoát.
function verifyPartitionsOnDisk(dataDir) {
  return (_res, phase) => {
    for (const id of ['A', 'B']) {
      const dir = path.join(dataDir, 'Partitions', PARTITION_DIRS[id]);
      check(`[${phase}] ${id}: thư mục partition tồn tại trên đĩa (${path.relative(RUN_DIR, dir)})`, fs.existsSync(dir), dir);
    }
  };
}

function recordProcessCheck(phaseName, probe) {
  processObservations.push({ phase: phaseName, state: probe.state, reason: probe.reason, processes: probe.processes });
  const name = `[${phaseName}] sau khi thoát không còn tiến trình Electron/helper nào`;
  if (probe.state === 'unobservable') {
    const reason = `không quan sát được tiến trình — ${probe.reason}`;
    if (REQUIRE_PROCESS_CHECK) check(name, false, reason);
    else skip(name, reason);
    return;
  }
  check(name, probe.state === 'clear', probe.processes);
}

async function phase(label, phaseName, dataDir, verifiers) {
  console.log(`\n== ${label} ==`);
  const r = await runElectron(phaseName, dataDir);
  console.log(`  (Electron thoát: code=${r.code} signal=${r.signal}, ${r.ms} ms)`);
  check(`[${phaseName}] tiến trình chính Electron thoát với code 0`, r.code === 0 && r.signal === null,
    { code: r.code, signal: r.signal });
  check(`[${phaseName}] tệp kết quả được ghi xuống đĩa và đọc được`, r.resultOnDisk && r.result !== null,
    r.resultOnDisk ? `JSON lỗi: ${r.parseError}` : `không có ${path.relative(ROOT, r.resultFile)}`);
  check(`[${phaseName}] kết quả trong tệp báo ok`, Boolean(r.result && r.result.ok), r.result && r.result.error);
  recordProcessCheck(phaseName, await waitForElectronExit(PROBE_OPTS));
  if (r.result && r.result.ok) for (const v of verifiers) v(r.result, phaseName);
  return r.result;
}

(async () => {
  if (process.argv.includes('--keep-only-last') && fs.existsSync(TEST_ROOT)) {
    for (const d of fs.readdirSync(TEST_ROOT)) if (d.startsWith('run-')) fs.rmSync(path.join(TEST_ROOT, d), { recursive: true, force: true });
  }
  fs.mkdirSync(RUN_DIR, { recursive: true });
  const dataDir = path.join(RUN_DIR, 'profile-data');
  const emptyDir = path.join(RUN_DIR, 'control-empty-data');

  console.log(`no1td persistence test`);
  console.log(`  host     : ${os.type()} ${os.release()} (${process.platform}-${process.arch}), Node ${process.version}`);
  console.log(`  electron : ${ELECTRON}`);
  console.log(`  run dir  : ${RUN_DIR}`);
  console.log(`  markers  : A=${MARKERS.A}  B=${MARKERS.B}`);

  const before = probeElectronProcesses(PROBE_OPTS);
  processObservations.push({ phase: 'preflight', state: before.state, reason: before.reason, processes: before.processes });
  if (before.state === 'running') {
    console.error('\nĐang có tiến trình Electron của dự án này chạy, hãy đóng trước khi kiểm thử:\n' + before.processes.join('\n'));
    process.exit(2);
  }
  if (before.state === 'unobservable') {
    console.warn(`\n  CHÚ Ý: không quan sát được tiến trình (${before.reason}).`);
    console.warn('  Vẫn chạy đủ ba lần khởi động và kiểm tra mã thoát + dữ liệu trên đĩa;');
    console.warn('  kiểm tra "không còn helper" sẽ được ghi SKIP'
      + (REQUIRE_PROCESS_CHECK ? ' -> FAIL vì có --require-process-check.' : '.'));
  }

  let info = null;
  try {
    info = await phase('1. Ghi dữ liệu (lần khởi động #1)', 'write', dataDir,
      [verifyIsolationConfig, verifyData, verifyPartitionsOnDisk(dataDir)]);
    await phase('2. Khởi động lại, cùng thư mục dữ liệu (lần #2)', 'read', dataDir, [verifyIsolationConfig, verifyData]);
    await phase('3. Đối chứng: thư mục dữ liệu mới, trống (lần #3)', 'read', emptyDir, [verifyEmpty]);
  } catch (err) {
    check('Kiểm thử chạy không lỗi', false, String(err.stack || err));
  }

  const count = (s) => checks.filter((c) => c.status === s).length;
  const failed = count('fail');
  const skipped = count('skip');
  const processObservable = processObservations.every((o) => o.state !== 'unobservable');
  const report = {
    runId, nonce, markers: MARKERS,
    host: { os: `${os.type()} ${os.release()}`, platform: process.platform, arch: process.arch, node: process.version },
    electron: info && info.versions,
    processObservation: {
      observable: processObservable,
      requireProcessCheck: REQUIRE_PROCESS_CHECK,
      observations: processObservations,
    },
    total: checks.length, passed: count('pass'), failed, skipped, checks,
  };
  fs.writeFileSync(path.join(RUN_DIR, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`\nKết quả: ${report.passed}/${report.total} PASS, ${failed} FAIL, ${skipped} SKIP`);
  if (!processObservable) {
    console.log('CHÚ Ý: môi trường này không cho quan sát tiến trình, nên CHƯA xác minh được helper/GPU/renderer đã thoát.');
    console.log('       Chạy lại `npm run test:electron -- --require-process-check` từ Terminal macOS để xác minh đủ.');
  }
  console.log(`Báo cáo: ${path.relative(ROOT, path.join(RUN_DIR, 'report.json'))}`);
  process.exit(failed ? 1 : 0);
})();
