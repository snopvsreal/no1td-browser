'use strict';

// Kiểm thử Electron cho cửa sổ quản lý hồ sơ (đợt 1), HAI lần khởi động cùng thư mục dữ liệu:
//  1. CSDL mới: phải có sẵn "Hồ sơ A"/"Hồ sơ B" trỏ vào partition đợt 0. Qua API của trang
//     quản lý (preload + IPC thật): tạo C, mở C, kiểm cửa sổ C (partition riêng, không preload,
//     trang web không thấy window.no1td), đổi tên C (tiêu đề cửa sổ đổi theo), không xóa được
//     khi đang mở, đóng rồi xóa, tạo D. Thoát.
//  2. Mở lại: danh sách là A, B, D (không tạo lại A/B, C đã mất, D còn).
//
//   node test/manager.test.js [--show]

const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
require('./support/path-guard').assertShortProjectPath(ROOT);
const ELECTRON = require('electron');
const SHOW = process.argv.includes('--show');
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const RUN_DIR = path.join(ROOT, '.test-data', `manager-${runId}`);
const DATA_DIR = path.join(RUN_DIR, 'data');
const nonce = crypto.randomBytes(4).toString('hex');

let failed = 0;
let passed = 0;
function check(name, ok, detail) {
  if (ok) passed++; else failed++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  -> ${JSON.stringify(detail)}`}`);
}

function runElectron(label) {
  const resultFile = path.join(RUN_DIR, `result-${label}.json`);
  const env = {
    ...process.env,
    NO1TD_TEST_PHASE: 'manager',
    NO1TD_TEST_RESULT: resultFile,
    NO1TD_TEST_MARKER_A: nonce,
    NO1TD_TEST_SHOW: SHOW ? '1' : '0',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  return new Promise((resolve, reject) => {
    const child = spawn(ELECTRON, [ROOT, `--no1td-data-dir=${DATA_DIR}`], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = (d) => console.log(d.toString().split('\n').filter(Boolean).map((l) => `    [electron:${label}] ${l}`).join('\n'));
    child.stdout.on('data', out);
    child.stderr.on('data', out);
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`Electron ${label} quá 60s`)); }, 60_000);
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      let result = null;
      try { result = JSON.parse(fs.readFileSync(resultFile, 'utf8')); } catch { /* kiểm ở dưới */ }
      resolve({ code, signal, result });
    });
  });
}

const names = (list) => (list?.value || []).map((p) => p.name);

async function main() {
  fs.mkdirSync(RUN_DIR, { recursive: true });

  console.log('== 1. Lần khởi động #1: CSDL mới ==');
  const r1 = await runElectron('first');
  check('Electron thoát code 0', r1.code === 0 && r1.signal === null, { code: r1.code, signal: r1.signal });
  check('kết quả ok', r1.result?.ok === true, r1.result?.error);
  if (!r1.result?.ok) return;
  const s = r1.result.steps;

  check('trang quản lý: có window.no1td, đúng 6 hàm',
    s.managerEnv.hasApi && JSON.stringify(s.managerEnv.apiKeys) === JSON.stringify(['create', 'list', 'onChanged', 'open', 'remove', 'update']),
    s.managerEnv.apiKeys);
  check('trang quản lý: không thấy require/process/ipcRenderer',
    s.managerEnv.typeofRequire === 'undefined' && s.managerEnv.typeofProcess === 'undefined' && s.managerEnv.typeofIpcRenderer === 'undefined',
    s.managerEnv);
  check('trang quản lý: sandbox + contextIsolation, không nodeIntegration',
    s.managerPrefs.sandbox === true && s.managerPrefs.contextIsolation === true && s.managerPrefs.nodeIntegration === false, s.managerPrefs);

  const init = s.initialList.value || [];
  check('CSDL mới có sẵn Hồ sơ A, Hồ sơ B', JSON.stringify(names(s.initialList)) === JSON.stringify(['Hồ sơ A', 'Hồ sơ B']), names(s.initialList));
  check('A/B trỏ vào partition đợt 0',
    init[0]?.partition === 'persist:no1td-profile-a' && init[1]?.partition === 'persist:no1td-profile-b',
    init.map((p) => p.partition));

  check('không tạo được hồ sơ với partition tự chọn', s.createBadPartition.ok === false && s.createBadPartition.code === 'NO1TD_INVALID_PROFILE', s.createBadPartition);
  check('không tạo được hồ sơ tên rỗng', s.createEmpty.ok === false && s.createEmpty.code === 'NO1TD_INVALID_PROFILE', s.createEmpty);
  check('tạo C', s.createC.ok && /^persist:no1td-profile-/.test(s.createC.value.partition), s.createC);
  check('mở C', s.openC.ok && s.openC.value.isOpen === true && !!s.openC.value.lastOpenedAt, s.openC);

  const cw = s.cWindow;
  check('cửa sổ C: tiêu đề "no1td · Thử C …"', cw.title.startsWith(`no1td · Thử C ${nonce}`), cw.title);
  check('cửa sổ C: partition persist riêng của C', cw.isPersistent && cw.partition === s.createC.value.partition, cw.partition);
  check('cửa sổ C: sandbox, contextIsolation, không nodeIntegration, KHÔNG preload',
    cw.webPreferences.sandbox === true && cw.webPreferences.contextIsolation === true
      && cw.webPreferences.nodeIntegration === false && !cw.webPreferences.preload, cw.webPreferences);
  check('trang web trong C không thấy window.no1td/require/process',
    Object.values(cw.pageEnv).every((v) => v === 'undefined'), cw.pageEnv);

  const cInList = (s.listWhileOpen.value || []).find((p) => p.id === s.createC.value.id);
  check('danh sách báo C đang mở', cInList?.isOpen === true, cInList);
  check('đổi tên C', s.renameC.ok && s.renameC.value.name === 'Thử C đổi tên', s.renameC);
  check('tiêu đề cửa sổ C đổi theo tên mới', s.cTitleAfterRename.startsWith('no1td · Thử C đổi tên'), s.cTitleAfterRename);
  check('không sửa được partition', s.updateForbiddenField.ok === false && s.updateForbiddenField.code === 'NO1TD_INVALID_PROFILE', s.updateForbiddenField);
  check('không xóa được C khi đang mở', s.removeWhileOpen.ok === false && s.removeWhileOpen.code === 'NO1TD_PROFILE_OPEN', s.removeWhileOpen);

  const rr = s.realRedirect;
  check('chuyển hướng thật: sự kiện will-redirect có url và isMainFrame (đối chứng)',
    typeof rr.url === 'string' && rr.url === rr.expectedUrl && rr.isMainFrame === true, rr);
  check('chuyển hướng http hợp lệ không bị chặn', rr.loadError === null && rr.finalUrl === rr.expectedUrl, rr);
  const np = s.navPolicy;
  const mustBlock = ['redirectMainFile', 'redirectMainMailto', 'redirectMainData', 'redirectSubFile',
    'frameSubFile', 'frameSubCustom', 'frameSubChrome', 'frameSubAboutOther', 'frameSubBlobFile'];
  const mustAllow = ['redirectMainHttps', 'redirectSubData', 'frameSubAbout', 'frameSubAboutBlank', 'frameSubBlob', 'frameSubHttps'];
  check('chặn chuyển hướng/điều hướng iframe sang file:, mailto:, chrome:, giao thức lạ; khung chính chặn cả data:',
    mustBlock.every((k) => np[k] === true), np);
  check('không chặn nhầm: https; iframe về about:, data:, blob:', mustAllow.every((k) => np[k] === false), np);

  // Điều hướng iframe thật trong Chromium (trang /frame-test, CSP cho phép giao thức thử => chỉ app chặn).
  const rf = s.realFrameNav;
  const evOf = (ev, url) => rf.events.find((e) => e.ev === ev && e.url === url);
  const redir = evOf('will-redirect', 'no1td-thu:chuyen-huong');
  const direct = evOf('will-frame-navigate', 'no1td-thu:truc-tiep');
  check('iframe thật: chuyển hướng máy chủ sang giao thức lạ phát will-redirect (khung con) và bị app chặn',
    redir?.isMainFrame === false && redir?.prevented === true, rf);
  check('iframe thật: src trực tiếp sang giao thức lạ phát will-frame-navigate (khung con) và bị app chặn',
    direct?.isMainFrame === false && direct?.prevented === true, rf);
  check('iframe thật: không khung nào kết thúc ở giao thức lạ; iframe hợp lệ vẫn tải được',
    !rf.frameUrls.some((u) => u.startsWith('no1td-thu:')) && rf.frameUrls.includes(new URL('/', s.realRedirect.expectedUrl).href), rf);
  check('đóng cửa sổ rồi xóa C được', s.removeAfterClose.ok === true, s.removeAfterClose);
  check('xóa C lần nữa: không tìm thấy', s.removeAgain.ok === false && s.removeAgain.code === 'NO1TD_PROFILE_NOT_FOUND', s.removeAgain);
  check('partition của C không còn cookie sau khi xóa', s.cPartitionCookiesAfterRemove === 0, s.cPartitionCookiesAfterRemove);
  check('tạo D', s.createD.ok, s.createD);
  check('danh sách cuối lần #1: A, B, D', JSON.stringify(names(s.finalList)) === JSON.stringify(['Hồ sơ A', 'Hồ sơ B', `Giữ lại D ${nonce}`]), names(s.finalList));
  check('tệp CSDL hồ sơ có trên đĩa', fs.existsSync(path.join(DATA_DIR, 'no1td-profiles.sqlite')));

  console.log('== 2. Lần khởi động #2: cùng thư mục dữ liệu ==');
  const r2 = await runElectron('second');
  check('Electron thoát code 0', r2.code === 0 && r2.signal === null, { code: r2.code, signal: r2.signal });
  check('kết quả ok', r2.result?.ok === true, r2.result?.error);
  if (!r2.result?.ok) return;
  const list2 = names(r2.result.steps.initialList);
  check('mở lại: A, B, D còn nguyên; không tạo lại A/B; C không quay lại',
    JSON.stringify(list2) === JSON.stringify(['Hồ sơ A', 'Hồ sơ B', `Giữ lại D ${nonce}`]), list2);
}

main().catch((err) => { failed++; console.error(err); }).finally(() => {
  console.log(`\nKết quả: ${passed}/${passed + failed} PASS, ${failed} FAIL`);
  console.log(`Thư mục: ${path.relative(ROOT, RUN_DIR)}`);
  process.exitCode = failed ? 1 : 0;
});
