'use strict';

// Script của trang fixture. Chạy như mọi script web thông thường: không có
// Node, không có IPC. Tiến trình chính chỉ gọi window.fixture.* qua
// webContents.executeJavaScript trong chế độ kiểm thử.
(() => {
  const DB_NAME = 'no1td-fixture';
  const STORE = 'kv';
  const IDB_KEY = 'marker';
  const JS_COOKIE = 'no1td_js';
  const LS_KEY = 'no1td_marker';
  const MAX_AGE = 30 * 24 * 60 * 60; // 30 ngày => cookie bền, không phải session cookie

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPut(value) {
    const db = await openDb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
        tx.objectStore(STORE).put(value, IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }

  async function idbGet() {
    const db = await openDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(IDB_KEY);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  }

  function readJsCookie() {
    const hit = document.cookie.split('; ').find((c) => c.startsWith(JS_COOKIE + '='));
    return hit ? decodeURIComponent(hit.slice(JS_COOKIE.length + 1)) : null;
  }

  async function read() {
    const res = await fetch('/api/echo-cookie', { cache: 'no-store', credentials: 'same-origin' });
    const server = await res.json();
    return {
      origin: location.origin,
      jsCookie: readJsCookie(),
      httpOnlyCookie: server.httpOnlyCookie,
      cookieNamesSeenByServer: server.cookieNames,
      documentCookie: document.cookie,
      localStorage: localStorage.getItem(LS_KEY),
      indexedDB: await idbGet(),
      // Kiểm tra cô lập: trang web không được thấy Node hay cầu nối IPC.
      env: {
        typeofRequire: typeof require,
        typeofProcess: typeof process,
        typeofModule: typeof module,
        typeofGlobalNodeBuffer: typeof Buffer,
        typeofIpcRenderer: typeof window.ipcRenderer,
        typeofElectron: typeof window.electron,
        isSecureContext: window.isSecureContext,
      },
    };
  }

  async function write(marker) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(marker)) throw new Error('Giá trị không hợp lệ');
    document.cookie = `${JS_COOKIE}=${encodeURIComponent(marker)}; Max-Age=${MAX_AGE}; Path=/; SameSite=Lax`;
    const res = await fetch('/api/set-cookie?value=' + encodeURIComponent(marker), {
      method: 'POST',
      credentials: 'same-origin',
    });
    if (!res.ok) throw new Error('set-cookie thất bại: ' + res.status);
    localStorage.setItem(LS_KEY, marker);
    await idbPut(marker);
    return read();
  }

  window.fixture = Object.freeze({ read, write });

  // Giao diện cho kiểm thử thủ công.
  const out = document.getElementById('out');
  const show = (p) => p.then(
    (r) => { out.textContent = JSON.stringify(r, null, 2); },
    (e) => { out.textContent = 'Lỗi: ' + e.message; },
  );
  document.getElementById('write').addEventListener('click', () => {
    show(write(document.getElementById('marker').value.trim()));
  });
  document.getElementById('read').addEventListener('click', () => show(read()));
  show(read());
})();
