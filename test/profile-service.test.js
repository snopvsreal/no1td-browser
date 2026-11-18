'use strict';

// Thuần Node: logic quản lý hồ sơ (src/profile-service.js) với runtime giả.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openProfileStore } = require('../src/profile-store');
const {
  seedLegacyProfiles, createProfileService, windowTitle, toIpcError, LEGACY_PROFILES,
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

function tmpDb(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'no1td-svc-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'p.sqlite');
}

test('CSDL mới: tạo sẵn hồ sơ A/B trỏ vào partition đợt 0; mở lại không tạo thêm', (t) => {
  const file = tmpDb(t);
  const s1 = openProfileStore(file);
  const seeded = seedLegacyProfiles(s1);
  assert.deepEqual(seeded.map((p) => [p.name, p.partition]), LEGACY_PROFILES.map((p) => [p.name, p.partition]));
  s1.close();

  const s2 = openProfileStore(file);
  t.after(() => s2.close());
  assert.equal(s2.initialSchemaVersion() > 0, true);
  assert.deepEqual(seedLegacyProfiles(s2), []);
  assert.equal(s2.listProfiles().length, 2);
});

test('xóa hết hồ sơ rồi mở lại: không tự tạo lại A/B', (t) => {
  const file = tmpDb(t);
  const s1 = openProfileStore(file);
  for (const p of seedLegacyProfiles(s1)) s1.deleteProfile(p.id);
  s1.close();
  const s2 = openProfileStore(file);
  t.after(() => s2.close());
  assert.deepEqual(seedLegacyProfiles(s2), []);
  assert.equal(s2.listProfiles().length, 0);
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

test('toIpcError: lỗi của ứng dụng giữ mã; lỗi khác bị ẩn chi tiết', () => {
  const e = new Error('Không tìm thấy hồ sơ');
  e.code = 'NO1TD_PROFILE_NOT_FOUND';
  assert.deepEqual(toIpcError(e), { code: 'NO1TD_PROFILE_NOT_FOUND', message: 'Không tìm thấy hồ sơ' });
  const internal = toIpcError(new Error('/Users/x/secret path'));
  assert.equal(internal.code, 'NO1TD_INTERNAL');
  assert.doesNotMatch(internal.message, /secret/);
  assert.equal(toIpcError(null).code, 'NO1TD_INTERNAL');
});
