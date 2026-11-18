'use strict';

// Preload CHỈ của cửa sổ quản lý hồ sơ (trang cục bộ src/manager/index.html).
// Cửa sổ hồ sơ duyệt web KHÔNG dùng preload này (không có preload nào).
// Expose một API hẹp; không expose ipcRenderer hay bất kỳ đối tượng Electron nào.

const { contextBridge, ipcRenderer } = require('electron');

// Trả về envelope { ok: true, value } | { ok: false, error: { code, message } }.
// Không ném Error qua contextBridge vì cầu nối chỉ giữ message, làm mất `code`.
async function call(channel, ...args) {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (res && res.ok === true) return { ok: true, value: res.value };
  return {
    ok: false,
    error: { code: String(res?.error?.code || 'NO1TD_INTERNAL'), message: String(res?.error?.message || 'Lỗi không xác định') },
  };
}

contextBridge.exposeInMainWorld('no1td', Object.freeze({
  list: () => call('profiles:list'),
  create: (input) => call('profiles:create', input),
  update: (id, patch) => call('profiles:update', id, patch),
  open: (id) => call('profiles:open', id),
  remove: (id) => call('profiles:remove', id),
  onChanged: (fn) => {
    if (typeof fn !== 'function') return;
    ipcRenderer.on('profiles:changed', () => fn());
  },
}));
