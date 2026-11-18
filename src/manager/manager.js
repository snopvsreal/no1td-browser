'use strict';

// Renderer của cửa sổ quản lý hồ sơ. Chỉ dùng window.no1td (do preload expose).
// Mọi văn bản từ dữ liệu được gán qua textContent, không dùng innerHTML.

// window.no1td trả envelope; bọc lại thành hàm ném Error có `code`.
const api = Object.fromEntries(['list', 'create', 'update', 'open', 'remove'].map((k) => [k, async (...args) => {
  const res = await window.no1td[k](...args);
  if (res.ok) return res.value;
  const err = new Error(res.error.message);
  err.code = res.error.code;
  throw err;
}]));
api.onChanged = window.no1td.onChanged;
const $ = (id) => document.getElementById(id);
const rowsEl = $('rows');
const errorEl = $('error');

function showError(err) {
  errorEl.textContent = err ? err.message : '';
  errorEl.hidden = !err;
}

function fmt(ts) {
  if (!ts) return 'Chưa mở';
  return new Date(ts).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
}

function button(label, onClick, cls) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  if (cls) b.className = cls;
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { showError(null); await onClick(); } catch (err) { showError(err); } finally { if (b.isConnected) b.disabled = false; }
  });
  return b;
}

function cell(cls, text) {
  const td = document.createElement('td');
  if (cls) td.className = cls;
  if (text !== undefined) td.textContent = text;
  return td;
}

let editingId = null;

function input(value, max, label) {
  const el = document.createElement('input');
  el.value = value;
  el.maxLength = max;
  el.setAttribute('aria-label', label);
  return el;
}

function renderEditRow(p) {
  const tr = document.createElement('tr');
  tr.dataset.id = p.id;
  const nameIn = input(p.name, 100, 'Tên hồ sơ');
  const notesIn = input(p.notes, 2000, 'Ghi chú');
  const save = async () => {
    await api.update(p.id, { name: nameIn.value, notes: notesIn.value });
    editingId = null;
    await refresh();
  };
  const cancel = () => { editingId = null; showError(null); return refresh(); };
  for (const el of [nameIn, notesIn]) {
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); save().catch(showError); }
      if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    });
  }
  const nameTd = cell('name'); nameTd.append(nameIn);
  const notesTd = cell(); notesTd.append(notesIn);
  const actions = document.createElement('div');
  actions.className = 'actions';
  actions.append(button('Lưu', save, 'primary'), button('Hủy', cancel));
  const actionsTd = cell(); actionsTd.append(actions);
  tr.append(nameTd, notesTd, cell('when', fmt(p.lastOpenedAt)), actionsTd);
  queueMicrotask(() => nameIn.focus());
  return tr;
}

function renderRow(p) {
  if (p.id === editingId) return renderEditRow(p);
  const tr = document.createElement('tr');
  tr.dataset.id = p.id;

  const nameTd = cell('name');
  const nameSpan = document.createElement('span');
  nameSpan.textContent = p.name;
  nameTd.append(nameSpan);
  if (p.isOpen || p.deletingAt) {
    const badge = document.createElement('span');
    badge.className = p.deletingAt ? 'badge warn' : 'badge';
    badge.textContent = p.deletingAt ? '● xóa chưa xong' : '● đang mở';
    nameTd.append(badge);
  }

  const notesTd = cell('notes', p.notes);
  notesTd.title = p.notes;

  const actions = document.createElement('div');
  actions.className = 'actions';
  const del = button(p.deletingAt ? 'Xóa lại' : 'Xóa', async () => {
    const ok = window.confirm(`Xóa hồ sơ "${p.name}"?\n\nCookie, đăng nhập, localStorage, IndexedDB và cache của hồ sơ này sẽ bị xóa. Không hoàn tác được.`);
    if (!ok) return;
    try {
      await api.remove(p.id);
    } finally {
      await refresh(); // kể cả khi lỗi: hiện ngay trạng thái "xóa chưa xong"
    }
  }, 'danger');
  if (p.isOpen) { del.disabled = true; del.title = 'Đóng cửa sổ hồ sơ trước khi xóa'; }
  const openBtn = button(p.isOpen ? 'Chuyển tới' : 'Mở', () => api.open(p.id), 'primary');
  const editBtn = button('Sửa', () => { editingId = p.id; return refresh(); });
  if (p.deletingAt) {
    for (const b of [openBtn, editBtn]) { b.disabled = true; b.title = 'Hồ sơ xóa chưa xong'; }
  }
  actions.append(openBtn, editBtn, del);
  const actionsTd = cell();
  actionsTd.append(actions);

  tr.append(nameTd, notesTd, cell('when', fmt(p.lastOpenedAt)), actionsTd);
  return tr;
}

async function refresh() {
  const list = await api.list();
  rowsEl.replaceChildren(...list.map(renderRow));
  $('empty').hidden = list.length > 0;
}

$('create').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  try {
    showError(null);
    await api.create({ name: form.name.value, notes: form.notes.value });
    form.reset();
    await refresh();
    form.name.focus();
  } catch (err) {
    showError(err);
  }
});

api.onChanged(() => { refresh().catch(showError); });
refresh().catch(showError);
