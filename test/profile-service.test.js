'use strict';

// Thuần Node: logic quản lý hồ sơ (src/profile-service.js) với runtime giả.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openProfileStore } = require('../src/profile-store');
const {
  createProfileService, windowTitle, toIpcError, LEGACY_PROFILES,
} = require('../src/profile-service');

function fakeRuntime() {
  const openIds = new Set();
  const calls = [];
  return {
    openIds,
    calls,
    isOpen: (id) => openIds.has(id),
    open(profile) { openIds.add(profile.id); calls.push(['open', profile.id]); },
    retitle(profile) { calls.push(['retitle', profile.id, windowTitle(profile)]); },
    async clearData(profile) { calls.push(['clearData', profile.partition]); },
  };
}

// Xóa sau khi mọi test đã đóng CSDL (Windows không cho xóa tệp SQLite đang mở).
const tempDirs = [];
test.after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

function tmpDb(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'no1td-svc-'));
  tempDirs.push(dir);
  return path.join(dir, 'p.sqlite');
}

const openSeeded = (file) => openProfileStore(file, { seedOnCreate: LEGACY_PROFILES });

test('CSDL mới: tạo sẵn hồ sơ A/B trỏ vào partition đợt 0; mở lại không tạo thêm', (t) => {
  const file = tmpDb(t);
  const s1 = openSeeded(file);
  const seeded = s1.seededOnCreate();
  assert.deepEqual(seeded.map((p) => [p.name, p.partition]), LEGACY_PROFILES.map((p) => [p.name, p.partition]));
  s1.close();

  const s2 = openSeeded(file);
  t.after(() => s2.close());
  assert.equal(s2.initialSchemaVersion() > 0, true);
  assert.deepEqual(s2.seededOnCreate(), []);
  assert.equal(s2.listProfiles().length, 2);
});

test('xóa hết hồ sơ rồi mở lại: không tự tạo lại A/B', (t) => {
  const file = tmpDb(t);
  const s1 = openSeeded(file);
  for (const p of s1.seededOnCreate()) s1.deleteProfile(p.id);
  s1.close();
  const s2 = openSeeded(file);
  t.after(() => s2.close());
  assert.deepEqual(s2.seededOnCreate(), []);
  assert.equal(s2.listProfiles().length, 0);
});

test('tạo sẵn hỏng giữa chừng: không ghi gì (schema vẫn 0), lần mở sau tạo đủ A và B', (t) => {
  const file = tmpDb(t);
  // Hồ sơ thứ hai trùng partition => lệnh tạo thứ hai lỗi SAU khi migration và hồ sơ thứ nhất đã chạy.
  const broken = [LEGACY_PROFILES[0], { name: 'Trùng', partition: LEGACY_PROFILES[0].partition }];
  assert.throws(() => openProfileStore(file, { seedOnCreate: broken }), /UNIQUE/);

  const s = openSeeded(file);
  t.after(() => s.close());
  assert.equal(s.initialSchemaVersion(), 0, 'lần lỗi trước không được để lại schema');
  assert.deepEqual(s.listProfiles().map((p) => p.partition), LEGACY_PROFILES.map((p) => p.partition));
  assert.deepEqual(s.seededOnCreate().map((p) => p.name), LEGACY_PROFILES.map((p) => p.name));
});

test('create: partition do ứng dụng sinh, renderer không chọn được; từ chối trường lạ và kiểu sai', (t) => {
  const store = openProfileStore(':memory:');
  t.after(() => store.close());
  const svc = createProfileService(store, fakeRuntime());

  const p = svc.create({ name: '  Shop 1 ', notes: 'n' });
  assert.equal(p.name, 'Shop 1');
  assert.equal(p.partition, `persist:no1td-profile-${p.id}`);
  assert.equal(p.isOpen, false);

  for (const bad of [
    { name: 'x', partition: 'persist:no1td-profile-a' },
    { name: 'x', id: 'chosen' },
    { name: 42 },
    {},
    null,
    ['x'],
    'x',
  ]) {
    assert.throws(() => svc.create(bad), (e) => e.code === 'NO1TD_INVALID_PROFILE', JSON.stringify(bad));
  }
  assert.throws(() => svc.create({ name: '   ' }), (e) => e.code === 'NO1TD_INVALID_PROFILE');
  assert.equal(svc.list().length, 1);
});

test('update: đổi tên/ghi chú, đổi tiêu đề cửa sổ đang mở; không sửa được partition', (t) => {
  const store = openProfileStore(':memory:');
  t.after(() => store.close());
  const rt = fakeRuntime();
  const svc = createProfileService(store, rt);
  const p = svc.create({ name: 'Cũ' });

  const u = svc.update(p.id, { name: 'Mới', notes: 'ghi chú' });
  assert.equal(u.name, 'Mới');
  assert.equal(u.notes, 'ghi chú');
  assert.deepEqual(rt.calls.at(-1), ['retitle', p.id, 'no1td · Mới']);

  assert.throws(() => svc.update(p.id, { partition: 'persist:x' }), (e) => e.code === 'NO1TD_INVALID_PROFILE');
  assert.throws(() => svc.update('khong-co', { name: 'x' }), (e) => e.code === 'NO1TD_PROFILE_NOT_FOUND');
  assert.throws(() => svc.update('../etc', { name: 'x' }), (e) => e.code === 'NO1TD_INVALID_PROFILE');
  assert.throws(() => svc.update({ id: p.id }, { name: 'x' }), (e) => e.code === 'NO1TD_INVALID_PROFILE');
});

test('open: ghi lastOpenedAt và gọi runtime.open', (t) => {
  const store = openProfileStore(':memory:');
  t.after(() => store.close());
  const rt = fakeRuntime();
  const svc = createProfileService(store, rt, { now: () => '2026-11-17T10:00:00.000Z' });
  const p = svc.create({ name: 'X' });
  const o = svc.open(p.id);
  assert.equal(o.lastOpenedAt, '2026-11-17T10:00:00.000Z');
  assert.equal(o.isOpen, true);
  assert.deepEqual(rt.calls.at(-1), ['open', p.id]);
  assert.equal(store.getProfile(p.id).lastOpenedAt, '2026-11-17T10:00:00.000Z');
});

test('remove: từ chối khi đang mở; khi đã đóng thì xóa dữ liệu partition rồi xóa metadata', async (t) => {
  const store = openProfileStore(':memory:');
  t.after(() => store.close());
  const rt = fakeRuntime();
  const svc = createProfileService(store, rt);
  const p = svc.create({ name: 'X' });
  svc.open(p.id);

  await assert.rejects(svc.remove(p.id), (e) => e.code === 'NO1TD_PROFILE_OPEN');
  assert.ok(store.getProfile(p.id));
  assert.equal(rt.calls.some((c) => c[0] === 'clearData'), false);

  rt.openIds.delete(p.id);
  assert.equal(await svc.remove(p.id), true);
  assert.deepEqual(rt.calls.at(-1), ['clearData', p.partition]);
  assert.equal(store.getProfile(p.id), null);
  await assert.rejects(svc.remove(p.id), (e) => e.code === 'NO1TD_PROFILE_NOT_FOUND');
});

test('remove: clearData lỗi thì KHÔNG xóa metadata', async (t) => {
  const store = openProfileStore(':memory:');
  t.after(() => store.close());
  const rt = fakeRuntime();
  rt.clearData = async () => { throw new Error('disk'); };
  const svc = createProfileService(store, rt);
  const p = svc.create({ name: 'X' });
  await assert.rejects(svc.remove(p.id), /disk/);
  assert.ok(store.getProfile(p.id));
});

test('remove đồng thời: trong lúc đang dọn dữ liệu, không mở/sửa/xóa lần hai được', async (t) => {
  const store = openProfileStore(':memory:');
  t.after(() => store.close());
  const rt = fakeRuntime();
  let release;
  rt.clearData = () => new Promise((resolve) => { release = resolve; });
  const svc = createProfileService(store, rt);
  const p = svc.create({ name: 'X' });

  const pending = svc.remove(p.id);
  assert.throws(() => svc.open(p.id), (e) => e.code === 'NO1TD_PROFILE_BUSY');
  assert.throws(() => svc.update(p.id, { name: 'Y' }), (e) => e.code === 'NO1TD_PROFILE_BUSY');
  await assert.rejects(svc.remove(p.id), (e) => e.code === 'NO1TD_PROFILE_BUSY');
  assert.equal(rt.openIds.has(p.id), false);

  release();
  assert.equal(await pending, true);
  assert.equal(store.getProfile(p.id), null);
});

test('remove lỗi giữa chừng: hồ sơ vẫn "đang xóa" (không mở/sửa được), xóa lại thì xong', async (t) => {
  const store = openProfileStore(':memory:');
  t.after(() => store.close());
  const rt = fakeRuntime();
  let fail = true;
  rt.clearData = async () => { if (fail) throw new Error('disk'); };
  const svc = createProfileService(store, rt);
  const p = svc.create({ name: 'X' });
  const other = svc.create({ name: 'Khác' });

  await assert.rejects(svc.remove(p.id), /disk/);
  assert.ok(store.getProfile(p.id).deletingAt);
  assert.throws(() => svc.open(p.id), (e) => e.code === 'NO1TD_PROFILE_BUSY');
  assert.throws(() => svc.update(p.id, { name: 'Y' }), (e) => e.code === 'NO1TD_PROFILE_BUSY');
  assert.equal(store.getProfile(p.id).name, 'X');
  assert.equal(store.getProfile(p.id).lastOpenedAt, null);
  assert.equal(svc.open(other.id).isOpen, true); // hồ sơ khác không bị ảnh hưởng

  fail = false;
  assert.equal(await svc.remove(p.id), true);
  assert.equal(store.getProfile(p.id), null);
});

test('app thoát giữa lúc xóa: khởi động lại vẫn chặn mở và tự xóa tiếp', async (t) => {
  const file = tmpDb(t);
  const s1 = openProfileStore(file);
  const rt1 = fakeRuntime();
  rt1.clearData = () => new Promise(() => {}); // không bao giờ xong: mô phỏng app chết giữa chừng
  const svc1 = createProfileService(s1, rt1);
  const p = svc1.create({ name: 'X' });
  svc1.remove(p.id);
  s1.close();

  const s2 = openProfileStore(file);
  t.after(() => s2.close());
  const rt2 = fakeRuntime();
  const svc2 = createProfileService(s2, rt2);
  assert.throws(() => svc2.open(p.id), (e) => e.code === 'NO1TD_PROFILE_BUSY');
  const res = await svc2.resumePendingDeletions();
  assert.deepEqual(res, [{ id: p.id, ok: true }]);
  assert.equal(s2.getProfile(p.id), null);
  assert.deepEqual(rt2.calls, [['clearData', p.partition]]);
});

// Tạo store có sẵn các hồ sơ ở trạng thái "đang xóa" (như sau khi app chết).
function storeWithPending(t, names) {
  const store = openProfileStore(':memory:');
  t.after(() => store.close());
  const ids = names.map((name) => store.createProfile({ name }).id);
  for (const id of ids) store.markDeleting(id);
  return { store, ids };
}

function controlledClear(rt) {
  const gates = new Map(); // partition -> resolve
  rt.clearData = (p) => {
    rt.calls.push(['clearData', p.partition]);
    return new Promise((r) => gates.set(p.partition, r));
  };
  return gates;
}

const tick = () => new Promise((r) => setImmediate(r));

test('tự xóa tiếp + người dùng xóa song song: mỗi hồ sơ chỉ dọn một lần', async (t) => {
  const { store, ids: [a, b] } = storeWithPending(t, ['A', 'B']);
  const rt = fakeRuntime();
  const gates = controlledClear(rt);
  const svc = createProfileService(store, rt);
  const pa = store.getProfile(a);
  const pb = store.getProfile(b);

  const resume = svc.resumePendingDeletions(); // đang dọn A
  await tick();
  const userRemoveB = svc.remove(b);           // người dùng bấm "Xóa lại" B
  await tick();
  gates.get(pb.partition)();
  assert.equal(await userRemoveB, true);
  gates.get(pa.partition)();
  const res = await resume;

  assert.deepEqual(rt.calls.filter((c) => c[0] === 'clearData').map((c) => c[1]).sort(),
    [pa.partition, pb.partition].sort());
  assert.deepEqual(res, [{ id: a, ok: true }]);
  assert.equal(store.listProfiles().length, 0);
});

test('shutdown(): từ chối thao tác mới, dừng vòng tự xóa, chờ lượt đang chạy', async (t) => {
  const { store, ids: [a, b] } = storeWithPending(t, ['A', 'B']);
  const rt = fakeRuntime();
  const gates = controlledClear(rt);
  const svc = createProfileService(store, rt);
  const keep = store.createProfile({ name: 'C' });

  const resume = svc.resumePendingDeletions();
  await tick();
  let stopped = false;
  const stop = svc.shutdown().then(() => { stopped = true; });
  assert.throws(() => svc.open(keep.id), (e) => e.code === 'NO1TD_SHUTTING_DOWN');
  assert.throws(() => svc.create({ name: 'D' }), (e) => e.code === 'NO1TD_SHUTTING_DOWN');
  await assert.rejects(svc.remove(keep.id), (e) => e.code === 'NO1TD_SHUTTING_DOWN');
  await tick();
  assert.equal(stopped, false, 'phải chờ lượt xóa A đang chạy');

  gates.get(store.getProfile(a).partition)();
  await stop;
  await resume;
  assert.equal(store.getProfile(a), null);
  assert.ok(store.getProfile(b).deletingAt, 'B chưa bắt đầu thì để lần khởi động sau');
  assert.equal(rt.calls.filter((c) => c[0] === 'clearData').length, 1);
});

test('toIpcError: lỗi của ứng dụng giữ mã; lỗi khác bị ẩn chi tiết', () => {
  const e = new Error('Không tìm thấy hồ sơ');
  e.code = 'NO1TD_PROFILE_NOT_FOUND';
  assert.deepEqual(toIpcError(e), { code: 'NO1TD_PROFILE_NOT_FOUND', message: 'Không tìm thấy hồ sơ' });
  const internal = toIpcError(new Error('/Users/x/secret path'));
  assert.equal(internal.code, 'NO1TD_INTERNAL');
  assert.doesNotMatch(internal.message, /secret/);
  assert.equal(toIpcError(null).code, 'NO1TD_INTERNAL');
});
