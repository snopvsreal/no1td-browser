'use strict';

// no1td Browser - đợt 1.
// Cửa sổ "Quản lý hồ sơ" (trang cục bộ, có preload + IPC hẹp) đọc/ghi metadata hồ sơ
// trong SQLite (src/profile-store.js). Mỗi hồ sơ một session "persist:" riêng, mở trong
// cửa sổ có tiêu đề "no1td · <tên>". Cửa sổ hồ sơ duyệt web: sandbox, contextIsolation,
// không nodeIntegration, KHÔNG preload, KHÔNG IPC bridge.
//
// Chế độ kiểm thử đợt 0 (NO1TD_TEST_PHASE=write|read) vẫn mở cố định hai hồ sơ A/B
// từ src/profiles.js như trước. NO1TD_TEST_PHASE=manager kiểm thử cửa sổ quản lý.
//
// Tham số (dòng lệnh hoặc biến môi trường):
//   --no1td-data-dir=<dir>   | NO1TD_DATA_DIR      thư mục dữ liệu (userData)
//   --start-url=<url>        | NO1TD_START_URL     URL mở ở cả hai hồ sơ (mặc định: fixture)
//   NO1TD_FIXTURE_PORT                             cổng fixture (mặc định 47321)
// Chỉ dùng cho kiểm thử tự động:
//   NO1TD_TEST_PHASE=write|read|manager, NO1TD_TEST_MARKER_A, NO1TD_TEST_MARKER_B,
//   NO1TD_TEST_RESULT=<file json>, NO1TD_TEST_SHOW=1

const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, session, ipcMain, Menu, dialog } = require('electron');
const { PROFILES } = require('./profiles');
const { startFixtureServer, DEFAULT_PORT } = require('./fixture-server');
const { openProfileStore, defaultProfileDbPath } = require('./profile-store');
const { LEGACY_PROFILES, windowTitle, createProfileService, toIpcError } = require('./profile-service');

const MANAGER_HTML = path.join(__dirname, 'manager', 'index.html');
const MANAGER_URL = pathToFileURL(MANAGER_HTML).href;
const MANAGER_PRELOAD = path.join(__dirname, 'manager', 'preload.js');
const MANAGER_PARTITION = 'no1td-manager'; // không "persist:" => chỉ trong bộ nhớ

function argValue(name) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

const TEST_PHASE = process.env.NO1TD_TEST_PHASE || null; // 'write' | 'read' | 'manager' | null
const LEGACY_TEST = TEST_PHASE === 'write' || TEST_PHASE === 'read';
const TEST_RESULT = process.env.NO1TD_TEST_RESULT || null;
const TEST_SHOW = process.env.NO1TD_TEST_SHOW === '1';
const FIXTURE_PORT = Number(process.env.NO1TD_FIXTURE_PORT || DEFAULT_PORT);

// --- Thư mục dữ liệu: phải đặt trước 'ready' và trước single-instance lock. ---
const rawDataDir = argValue('no1td-data-dir') || process.env.NO1TD_DATA_DIR
  || (app.isPackaged ? null : path.join(app.getAppPath(), '.no1td-data'));
if (rawDataDir) {
  const dataDir = path.resolve(rawDataDir);
  fs.mkdirSync(dataDir, { recursive: true });
  app.setPath('userData', dataDir);
  app.setPath('sessionData', dataDir);
  app.setPath('crashDumps', path.join(dataDir, 'Crashpad'));
  app.setAppLogsPath(path.join(dataDir, 'logs'));
}

function writeTestResult(obj) {
  if (!TEST_RESULT) return;
  fs.writeFileSync(TEST_RESULT, JSON.stringify(obj, null, 2));
}

// Một thư mục dữ liệu chỉ được dùng bởi một tiến trình tại một thời điểm.
// Trong kiểm thử, lock này còn chứng minh lần chạy trước đã thoát hẳn.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  writeTestResult({ ok: false, error: 'single-instance-lock-failed: một tiến trình khác đang dùng thư mục dữ liệu này' });
  console.error('[no1td] Thư mục dữ liệu đang được dùng bởi tiến trình khác. Thoát.');
  app.exit(3);
}

const WEB_PREFERENCES_BASE = Object.freeze({
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  webviewTag: false,
  // Không có preload => không có IPC bridge nào được expose cho trang.
});

const ALLOWED_PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write']);

function isWebUrl(u) {
  try {
    const { protocol } = new URL(u);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

// iframe: ngoài http(s) chỉ cho thêm nội dung trong trang mà trang web thường dùng:
//   about:blank, about:srcdoc; data:; blob: có nguồn http(s).
// Chặn mọi thứ khác (file:, chrome:, devtools:, about: khác, giao thức gọi ứng dụng ngoài…).
const SUBFRAME_ABOUT = new Set(['about:blank', 'about:srcdoc']);
function isSubframeUrl(u) {
  if (isWebUrl(u)) return true;
  let url;
  try { url = new URL(u); } catch { return false; }
  if (url.protocol === 'data:') return true;
  if (url.protocol === 'about:') return SUBFRAME_ABOUT.has(`about:${url.pathname}`);
  if (url.protocol === 'blob:') return isWebUrl(url.pathname);
  return false;
}

// Lỗi -> chữ đọc được cho tệp kết quả kiểm thử. Lỗi từ trong trang (executeJavaScript, vd. lỗi IndexedDB)
// có thể là object thường không có stack; String() khi đó chỉ ra "[object Object]".
function errorText(err) {
  if (err && (err.stack || err.message)) return String(err.stack || err.message);
  if (err && typeof err === 'object') {
    try { return JSON.stringify(err); } catch { /* vòng tham chiếu */ }
  }
  return String(err);
}

// Dạng an toàn để ghi log: chỉ scheme và máy chủ. Bỏ tên đăng nhập/mật khẩu, đường dẫn, query, fragment
// (đều có thể chứa token, vd. /reset/<mã>). URL không phải http(s) chỉ ghi scheme.
function redactUrl(u) {
  try {
    const { protocol, host } = new URL(u);
    if (protocol !== 'http:' && protocol !== 'https:') return `${protocol} (đã ẩn nội dung)`;
    return `${protocol}//${host}/…`;
  } catch {
    return '(URL không hợp lệ, không ghi nội dung)';
  }
}

function hardenSession(ses) {
  // Từ chối mặc định các quyền nhạy cảm (camera, mic, vị trí, thông báo…).
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission));
  });
  ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));
}

// Khi app đang thoát, trang web không được dùng beforeunload để hủy việc thoát (nếu hủy được, app sẽ kẹt ở
// trạng thái đã ngừng nhận thao tác). Ngoài lúc thoát, trang vẫn hỏi người dùng như bình thường.
let appQuitting = false;
function allowUnloadWhenQuitting(wc) {
  wc.on('will-prevent-unload', (event) => { if (appQuitting) event.preventDefault(); });
}

function hardenWebContents(wc, profile) {
  allowUnloadWhenQuitting(wc);
  wc.on('will-navigate', (event, url) => {
    if (!isWebUrl(url)) event.preventDefault();
  });
  // Chuyển hướng từ máy chủ và điều hướng trong iframe không đi qua will-navigate.
  wc.on('will-redirect', (event, legacyUrl) => {
    const url = event.url ?? legacyUrl;
    if (!(event.isMainFrame === false ? isSubframeUrl(url) : isWebUrl(url))) event.preventDefault();
  });
  wc.on('will-frame-navigate', (event) => {
    if (event.isMainFrame) return; // khung chính: will-navigate ở trên
    if (!isSubframeUrl(event.url)) event.preventDefault();
  });
  wc.on('will-attach-webview', (event) => event.preventDefault());
  // Popup (vd. cửa sổ đăng nhập OAuth do trang mở) vẫn ở cùng hồ sơ,
  // cùng cấu hình bảo mật.
  wc.setWindowOpenHandler(({ url }) => {
    if (!isWebUrl(url)) return { action: 'deny' };
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        title: profile.title,
        webPreferences: { ...WEB_PREFERENCES_BASE, partition: profile.partition },
      },
    };
  });
  wc.on('did-create-window', (child) => {
    hardenWebContents(child.webContents, profile);
    lockTitle(child, profile);
    if (typeof profile.onWindow === 'function') profile.onWindow(child);
  });
}

const pageTitles = new WeakMap(); // BrowserWindow -> tiêu đề trang gần nhất

function applyTitle(win, profile) {
  const pageTitle = pageTitles.get(win);
  win.setTitle(pageTitle ? `${profile.title} — ${pageTitle}` : profile.title);
}

function lockTitle(win, profile) {
  // Luôn giữ nhãn hồ sơ ở đầu tiêu đề cửa sổ. profile.title có thể đổi (đổi tên hồ sơ).
  win.on('page-title-updated', (event, pageTitle) => {
    event.preventDefault();
    pageTitles.set(win, pageTitle);
    applyTitle(win, profile);
  });
}

// profile: { id, partition, title, onWindow? } (title có thể đổi khi đang mở)
function createProfileWindow(profile, index, url) {
  const ses = session.fromPartition(profile.partition);
  hardenSession(ses);

  const win = new BrowserWindow({
    title: profile.title,
    width: 1100,
    height: 800,
    x: 60 + (index % 8) * 80,
    y: 60 + (index % 8) * 60,
    show: TEST_PHASE ? TEST_SHOW : true,
    webPreferences: { ...WEB_PREFERENCES_BASE, partition: profile.partition },
  });
  lockTitle(win, profile);
  hardenWebContents(win.webContents, profile);
  if (typeof profile.onWindow === 'function') profile.onWindow(win);
  // loadURL có thể reject (vd. ERR_ABORTED khi trang tự chuyển hướng);
  // giữ lỗi lại thay vì để thành unhandled rejection.
  const loaded = win.loadURL(url).then(() => null, (err) => {
    // Không ghi err.message: Electron đưa nguyên URL (có thể có token) vào đó.
    if (!TEST_PHASE) console.warn(`[no1td] ${profile.id}: loadURL: ${err.code || 'lỗi'} ${redactUrl(err.url || url)}`);
    return err;
  });
  return { profile, win, ses, loaded };
}

async function flushAll(sessions) {
  for (const ses of sessions) {
    await ses.cookies.flushStore();
    ses.flushStorageData();
  }
}

async function runTestPhase(opened, fixtureOrigin) {
  const markers = { A: process.env.NO1TD_TEST_MARKER_A, B: process.env.NO1TD_TEST_MARKER_B };
  const result = {
    ok: true,
    phase: TEST_PHASE,
    platform: `${process.platform}-${process.arch}`,
    versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node },
    userData: app.getPath('userData'),
    fixtureOrigin,
    profiles: {},
  };

  for (const { profile, win, ses, loaded } of opened) {
    const loadErr = await loaded;
    if (loadErr) throw new Error(`Hồ sơ ${profile.id} không tải được fixture: ${loadErr.message}`);
    const wc = win.webContents;
    let page;
    if (TEST_PHASE === 'write') {
      const marker = markers[profile.id];
      if (!marker) throw new Error(`Thiếu NO1TD_TEST_MARKER_${profile.id}`);
      page = await wc.executeJavaScript(`window.fixture.write(${JSON.stringify(marker)})`, true);
    } else {
      page = await wc.executeJavaScript('window.fixture.read()', true);
    }
    const cookies = await ses.cookies.get({ url: fixtureOrigin });
    const prefs = wc.getLastWebPreferences() || {};
    result.profiles[profile.id] = {
      windowTitle: win.getTitle(),
      partition: profile.partition,
      isPersistent: ses.isPersistent(),
      storagePath: ses.storagePath,
      url: wc.getURL(),
      page,
      cookies: cookies.map((c) => ({
        name: c.name, value: c.value, session: c.session, expirationDate: c.expirationDate, httpOnly: c.httpOnly,
      })),
      webPreferences: {
        sandbox: prefs.sandbox,
        contextIsolation: prefs.contextIsolation,
        nodeIntegration: prefs.nodeIntegration,
        preload: prefs.preload ?? null,
      },
    };
  }

  // Session mặc định (không thuộc hồ sơ nào) không được nhận dữ liệu fixture.
  const defaultCookies = await session.defaultSession.cookies.get({ url: fixtureOrigin });
  result.defaultSessionCookieNames = defaultCookies.map((c) => c.name);

  await flushAll(opened.map((o) => o.ses));
  return result;
}


// ---------------------------------------------------------------------------
// Đợt 1: cửa sổ quản lý hồ sơ + mở hồ sơ theo yêu cầu.
// ---------------------------------------------------------------------------

let managerWin = null;
let profileStore = null;
let profileService = null;
const openProfiles = new Map(); // id -> { ctx, windows: Set<BrowserWindow>, ses }
let startUrl = null;
let openCounter = 0;

function notifyManager() {
  if (managerWin && !managerWin.isDestroyed()) managerWin.webContents.send('profiles:changed');
}

function mainWindowOf(entry) {
  for (const w of entry.windows) if (!w.isDestroyed()) return w;
  return null;
}

const runtime = {
  isOpen: (id) => openProfiles.has(id),

  open(profile) {
    const existing = openProfiles.get(profile.id);
    if (existing) {
      const w = mainWindowOf(existing);
      if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); }
      return;
    }
    const entry = { windows: new Set(), ses: null, ctx: null };
    const track = (w) => {
      entry.windows.add(w);
      w.on('closed', () => {
        entry.windows.delete(w);
        if (entry.windows.size === 0 && openProfiles.get(profile.id) === entry) {
          openProfiles.delete(profile.id);
          entry.ses.cookies.flushStore().catch(() => {}).finally(() => entry.ses.flushStorageData());
          notifyManager();
        }
      });
    };
    entry.ctx = { id: profile.id, partition: profile.partition, title: windowTitle(profile), onWindow: track };
    openProfiles.set(profile.id, entry);
    const opened = createProfileWindow(entry.ctx, openCounter++, startUrl);
    entry.ses = opened.ses;
    entry.loaded = opened.loaded;
    notifyManager();
  },

  retitle(profile) {
    const entry = openProfiles.get(profile.id);
    if (!entry) return;
    entry.ctx.title = windowTitle(profile);
    for (const w of entry.windows) if (!w.isDestroyed()) applyTitle(w, entry.ctx);
  },

  async clearData(profile) {
    const ses = session.fromPartition(profile.partition);
    await ses.clearStorageData();
    await ses.clearCache();
    await ses.clearAuthCache();
    await ses.cookies.flushStore();
    ses.flushStorageData();
  },
};

function registerManagerIpc() {
  const handle = (channel, fn) => {
    ipcMain.handle(channel, async (event, ...args) => {
      // Chỉ nhận từ khung chính của cửa sổ quản lý, đúng trang cục bộ của nó.
      const fromManager = managerWin && !managerWin.isDestroyed()
        && event.sender === managerWin.webContents
        && event.senderFrame && event.senderFrame === event.sender.mainFrame
        && event.senderFrame.url === MANAGER_URL;
      if (!fromManager) return { ok: false, error: { code: 'NO1TD_FORBIDDEN', message: 'Không được phép' } };
      try {
        const value = await fn(...args);
        notifyManager();
        return { ok: true, value };
      } catch (err) {
        const e = toIpcError(err);
        if (e.code === 'NO1TD_INTERNAL') console.error('[no1td]', channel, err);
        return { ok: false, error: e };
      }
    });
  };
  handle('profiles:list', () => profileService.list());
  handle('profiles:create', (input) => profileService.create(input));
  handle('profiles:update', (id, patch) => profileService.update(id, patch));
  handle('profiles:open', (id) => profileService.open(id));
  handle('profiles:remove', (id) => profileService.remove(id));
}

function createManagerWindow() {
  if (managerWin && !managerWin.isDestroyed()) {
    if (managerWin.isMinimized()) managerWin.restore();
    managerWin.show();
    managerWin.focus();
    return managerWin;
  }
  const ses = session.fromPartition(MANAGER_PARTITION);
  hardenSession(ses);
  managerWin = new BrowserWindow({
    title: 'no1td · Quản lý hồ sơ',
    width: 920,
    height: 620,
    show: TEST_PHASE ? TEST_SHOW : true,
    webPreferences: { ...WEB_PREFERENCES_BASE, partition: MANAGER_PARTITION, preload: MANAGER_PRELOAD },
  });
  const wc = managerWin.webContents;
  wc.on('will-navigate', (event) => event.preventDefault()); // trang quản lý không bao giờ rời đi
  wc.on('will-attach-webview', (event) => event.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  allowUnloadWhenQuitting(wc);
  managerWin.on('closed', () => { managerWin = null; });
  managerWin.loaded = managerWin.loadFile(MANAGER_HTML);
  return managerWin;
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'Hồ sơ',
      submenu: [
        { label: 'Quản lý hồ sơ', accelerator: 'CmdOrCtrl+Shift+M', click: () => createManagerWindow() },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function openStoreOrExit() {
  const dbFile = defaultProfileDbPath(app.getPath('userData'));
  try {
    profileStore = openProfileStore(dbFile, { seedOnCreate: LEGACY_PROFILES });
  } catch (err) {
    const msg = `Không mở được CSDL hồ sơ ${dbFile}: ${err.message}`;
    console.error('[no1td]', msg);
    writeTestResult({ ok: false, error: msg });
    if (!TEST_PHASE) dialog.showErrorBox('no1td', msg);
    app.exit(6);
    return false;
  }
  const seeded = profileStore.seededOnCreate();
  if (seeded.length) console.log(`[no1td] tạo sẵn ${seeded.length} hồ sơ từ đợt 0: ${seeded.map((p) => p.name).join(', ')}`);
  profileService = createProfileService(profileStore, runtime);
  // Làm tiếp các lượt xóa dở từ lần chạy trước (lỗi hoặc app thoát giữa chừng).
  profileService.resumePendingDeletions().then((res) => {
    for (const r of res) {
      if (!r.ok) console.error('[no1td] xóa tiếp hồ sơ thất bại:', r.id, r.error);
    }
    if (res.length) notifyManager();
  });
  return true;
}

// Kiểm thử cửa sổ quản lý: gọi API window.no1td TỪ TRONG trang quản lý (đi qua
// preload + IPC thật), mở/đổi tên/xóa hồ sơ, ghi lại dữ liệu thô để test bên ngoài kiểm.
async function runManagerTestPhase() {
  const win = createManagerWindow();
  await win.loaded;
  const wc = win.webContents;
  // expr trả envelope của preload; làm phẳng thành { ok, value } | { ok: false, code, message }.
  const call = (expr) => wc.executeJavaScript(
    `(async () => { const r = await (${expr});`
    + ` return r.ok ? { ok: true, value: r.value } : { ok: false, code: r.error.code, message: r.error.message }; })()`, true);

  const r = { ok: true, phase: 'manager', userData: app.getPath('userData'), steps: {} };
  r.steps.managerEnv = await wc.executeJavaScript(`({
    url: location.href,
    hasApi: typeof window.no1td === 'object',
    apiKeys: Object.keys(window.no1td || {}).sort(),
    typeofRequire: typeof require, typeofProcess: typeof process, typeofIpcRenderer: typeof ipcRenderer,
  })`, true);
  const mprefs = wc.getLastWebPreferences() || {};
  r.steps.managerPrefs = { sandbox: mprefs.sandbox, contextIsolation: mprefs.contextIsolation, nodeIntegration: mprefs.nodeIntegration };

  r.steps.initialList = await call('no1td.list()');
  const marker = process.env.NO1TD_TEST_MARKER_A || 'x';
  r.steps.createBadPartition = await call(`no1td.create({ name: 'xấu', partition: 'persist:no1td-profile-a' })`);
  r.steps.createEmpty = await call(`no1td.create({ name: '   ' })`);
  r.steps.createC = await call(`no1td.create({ name: ${JSON.stringify(`Thử C ${marker}`)}, notes: 'tạm' })`);
  const cId = r.steps.createC.value?.id;
  r.steps.openC = await call(`no1td.open(${JSON.stringify(cId)})`);

  const entry = openProfiles.get(cId);
  if (!entry) throw new Error('mở hồ sơ C không tạo cửa sổ');
  const loadErr = await entry.loaded;
  if (loadErr) throw new Error(`hồ sơ C không tải được trang: ${loadErr.message}`);
  const cWin = mainWindowOf(entry);
  const cPrefs = cWin.webContents.getLastWebPreferences() || {};
  r.steps.cWindow = {
    title: cWin.getTitle(),
    partition: entry.ctx.partition,
    isPersistent: entry.ses.isPersistent(),
    webPreferences: { sandbox: cPrefs.sandbox, contextIsolation: cPrefs.contextIsolation,
      nodeIntegration: cPrefs.nodeIntegration, preload: cPrefs.preload ?? null },
    pageEnv: await cWin.webContents.executeJavaScript(
      '({ no1td: typeof window.no1td, require: typeof require, process: typeof process })', true),
  };
  r.steps.listWhileOpen = await call('no1td.list()');
  r.steps.renameC = await call(`no1td.update(${JSON.stringify(cId)}, { name: 'Thử C đổi tên' })`);
  r.steps.cTitleAfterRename = cWin.getTitle();
  r.steps.updateForbiddenField = await call(`no1td.update(${JSON.stringify(cId)}, { partition: 'persist:x' })`);
  r.steps.removeWhileOpen = await call(`no1td.remove(${JSON.stringify(cId)})`);

  // Bộ lọc điều hướng trên cửa sổ hồ sơ thật (đã qua hardenWebContents).
  // (1) Đối chứng sự kiện thật: chuyển hướng http hợp lệ phải có event.url/isMainFrame và không bị chặn.
  const cWc = cWin.webContents;
  const realRedirect = {};
  const onRealRedirect = (event, legacyUrl) => {
    Object.assign(realRedirect, { url: event.url ?? legacyUrl, isMainFrame: event.isMainFrame });
  };
  cWc.on('will-redirect', onRealRedirect);
  const redirectErr = await cWc.loadURL(new URL('/redirect-web', startUrl).href).then(() => null, (e) => e.code || String(e));
  cWc.off('will-redirect', onRealRedirect);
  r.steps.realRedirect = { ...realRedirect, loadError: redirectErr, finalUrl: cWc.getURL(), expectedUrl: new URL('/', startUrl).href };
  // (2) Chính sách: phát sự kiện với URL nguy hiểm/hợp lệ tới đúng các listener đã gắn, ghi bị chặn hay không.
  const blocked = (name, url, isMainFrame) => {
    let prevented = false;
    cWc.emit(name, { url, isMainFrame, preventDefault() { prevented = true; } }, url);
    return prevented;
  };
  r.steps.navPolicy = {
    redirectMainFile: blocked('will-redirect', 'file:///C:/Windows/win.ini', true),
    redirectMainMailto: blocked('will-redirect', 'mailto:thu@example.invalid', true),
    redirectMainData: blocked('will-redirect', 'data:text/html,x', true),
    redirectMainHttps: blocked('will-redirect', 'https://example.invalid/', true),
    redirectSubFile: blocked('will-redirect', 'file:///C:/Windows/win.ini', false),
    redirectSubData: blocked('will-redirect', 'data:text/html,x', false),
    frameSubFile: blocked('will-frame-navigate', 'file:///C:/Windows/win.ini', false),
    frameSubCustom: blocked('will-frame-navigate', 'no1td-thu:mo-ung-dung', false),
    frameSubChrome: blocked('will-frame-navigate', 'chrome://settings', false),
    frameSubAboutOther: blocked('will-frame-navigate', 'about:settings', false),
    frameSubBlobFile: blocked('will-frame-navigate', 'blob:file:///x', false),
    frameSubAbout: blocked('will-frame-navigate', 'about:srcdoc', false),
    frameSubAboutBlank: blocked('will-frame-navigate', 'about:blank', false),
    frameSubBlob: blocked('will-frame-navigate', 'blob:https://example.invalid/x', false),
    frameSubHttps: blocked('will-frame-navigate', 'https://example.invalid/', false),
  };
  // (3) Điều hướng iframe THẬT trong Chromium: chuyển hướng máy chủ và src trực tiếp sang giao thức lạ.
  // Ghi lại sự kiện thật (listener gắn SAU bộ lọc của app) và URL cuối của từng iframe.
  const realNav = [];
  const recRedirect = (e, legacyUrl) => realNav.push({ ev: 'will-redirect', url: e.url ?? legacyUrl, isMainFrame: e.isMainFrame, prevented: e.defaultPrevented });
  const recFrame = (e) => realNav.push({ ev: 'will-frame-navigate', url: e.url, isMainFrame: e.isMainFrame, prevented: e.defaultPrevented });
  cWc.on('will-redirect', recRedirect);
  cWc.on('will-frame-navigate', recFrame);
  await cWc.loadURL(new URL('/frame-test', startUrl).href).catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 2000)); // chờ các iframe điều hướng xong
  cWc.off('will-redirect', recRedirect);
  cWc.off('will-frame-navigate', recFrame);
  r.steps.realFrameNav = {
    events: realNav,
    frameUrls: cWc.mainFrame.frames.map((f) => f.url),
  };

  // Đóng cửa sổ C rồi xóa.
  await new Promise((resolve) => { cWin.once('closed', resolve); cWin.close(); });
  r.steps.removeAfterClose = await call(`no1td.remove(${JSON.stringify(cId)})`);
  r.steps.removeAgain = await call(`no1td.remove(${JSON.stringify(cId)})`);
  r.steps.createD = await call(`no1td.create({ name: ${JSON.stringify(`Giữ lại D ${marker}`)} })`);
  r.steps.finalList = await call('no1td.list()');
  r.steps.cPartitionCookiesAfterRemove = (await session.fromPartition(entry.ctx.partition).cookies.get({})).length;
  return r;
}

app.on('window-all-closed', () => app.quit());

app.whenReady().then(async () => {
  if (!gotLock) return;
  // Fixture server chỉ mở khi cần: chế độ kiểm thử, hoặc không có start-url (trang mặc định là fixture).
  // Có start-url bên ngoài thì không phụ thuộc cổng fixture (cổng bận không làm app thoát).
  const externalStartUrl = TEST_PHASE ? null : (argValue('start-url') || process.env.NO1TD_START_URL || null);
  let fixtureOrigin = null;
  if (!externalStartUrl) {
    let server;
    try {
      ({ server, origin: fixtureOrigin } = await startFixtureServer(FIXTURE_PORT));
    } catch (err) {
      const msg = `Không mở được fixture server trên 127.0.0.1:${FIXTURE_PORT}: ${err.message}`;
      console.error('[no1td]', msg);
      writeTestResult({ ok: false, error: msg });
      if (!TEST_PHASE) dialog.showErrorBox('no1td', `${msg}\nCó thể một cửa sổ no1td khác đang chạy, hoặc chạy với --start-url=<địa chỉ web>.`);
      app.exit(4);
      return;
    }
    app.on('will-quit', () => server.close());
  }

  startUrl = externalStartUrl || `${fixtureOrigin}/`;
  if (!isWebUrl(startUrl)) {
    console.error('[no1td] start-url phải là http(s):', redactUrl(startUrl));
    app.exit(5);
    return;
  }

  console.log(`[no1td] userData = ${app.getPath('userData')}`);
  console.log(`[no1td] start URL = ${redactUrl(startUrl)}`);

  if (LEGACY_TEST) {
    await runLegacyTest(fixtureOrigin);
    return;
  }

  // --- Chế độ thường và NO1TD_TEST_PHASE=manager ---
  if (!openStoreOrExit()) return;
  app.on('will-quit', () => { if (profileStore) profileStore.close(); });
  registerManagerIpc();
  buildMenu();

  // Một luồng thoát duy nhất: chặn thao tác mới, chờ xóa dở + ghi dữ liệu, rồi mới đóng SQLite (will-quit).
  let quitState = 'running'; // running -> stopping -> done
  app.on('before-quit', (event) => {
    if (quitState === 'done') return;
    event.preventDefault();
    if (quitState === 'stopping') return;
    quitState = 'stopping';
    appQuitting = true;
    Promise.allSettled([profileService.shutdown(), flushAll([...openProfiles.values()].map((e) => e.ses))])
      .finally(() => { quitState = 'done'; app.quit(); });
  });

  if (TEST_PHASE !== 'manager') {
    createManagerWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createManagerWindow(); });
    return;
  }

  const watchdog = setTimeout(() => {
    writeTestResult({ ok: false, error: 'timeout trong tiến trình Electron' });
    app.exit(2);
  }, 45_000);
  try {
    writeTestResult(await runManagerTestPhase());
    clearTimeout(watchdog);
    app.quit();
  } catch (err) {
    clearTimeout(watchdog);
    writeTestResult({ ok: false, error: errorText(err) });
    app.exit(1);
  }
});

// Đợt 0: hai hồ sơ cố định A/B, dùng cho test/persistence.test.js.
async function runLegacyTest(fixtureOrigin) {
  const opened = PROFILES.map((p, i) => createProfileWindow(p, i, startUrl));

  const watchdog = setTimeout(() => {
    writeTestResult({ ok: false, error: 'timeout trong tiến trình Electron' });
    app.exit(2);
  }, 45_000);

  try {
    writeTestResult(await runTestPhase(opened, fixtureOrigin));
    clearTimeout(watchdog);
    app.quit(); // thoát bình thường (đóng cửa sổ, ghi storage), không app.exit()
  } catch (err) {
    clearTimeout(watchdog);
    writeTestResult({ ok: false, error: errorText(err) });
    app.exit(1);
  }
}
