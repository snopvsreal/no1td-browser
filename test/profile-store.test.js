'use strict';

// Kiểm thử thuần Node cho src/profile-store.js (metadata hồ sơ trong SQLite):
//   node --test test/profile-store.test.js
// Tệp CSDL tạm nằm trong .test-data/node-store-*/ và bị xóa sau mỗi test.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  openProfileStore, migrate, getSchemaVersion, defaultProfileDbPath, loadSqlite,
  MIGRATIONS, LATEST_SCHEMA_VERSION, DB_FILE_NAME,
} = require('../src/profile-store');

const TEST_ROOT = path.join(__dirname, '..', '.test-data');

// Xóa thư mục tạm sau khi MỌI test đã đóng CSDL: hook t.after chạy theo thứ tự đăng ký,
// nên xóa trong t.after sẽ chạy trước store.close() và Windows từ chối xóa tệp đang mở (EPERM).
const tempDirs = [];
test.after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

function tempDbFile(t) {
  fs.mkdirSync(TEST_ROOT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(TEST_ROOT, 'node-store-'));
  tempDirs.push(dir);
  return path.join(dir, 'userData', DB_FILE_NAME);
}

// Đồng hồ giả, tăng 1 giây mỗi lần gọi => updatedAt luôn thay đổi, thứ tự xác định.
function fakeClock(start = Date.UTC(2026, 10, 17, 0, 0, 0)) {
  let t = start;
  return () => { const s = new Date(t).toISOString(); t += 1000; return s; };
}

function columns(file) {
  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(file);
  try {
    return db.prepare('PRAGMA table_info(profiles)').all().map((c) => c.name);
  } finally {
    db.close();
  }
}

test('migration: danh sách version liên tục, bản mới nhất = 2', () => {
  assert.deepEqual(MIGRATIONS.map((m) => m.version), [1, 2, 3]);
  assert.equal(LATEST_SCHEMA_VERSION, 3);
  assert.equal(defaultProfileDbPath('/tmp/ud'), path.join('/tmp/ud', DB_FILE_NAME));
});

test('CSDL mới: tạo tệp trên đĩa, schema ở bản mới nhất, mở lại không chạy lại migration', (t) => {
  const file = tempDbFile(t);
  const s = openProfileStore(file);
  assert.equal(s.schemaVersion(), LATEST_SCHEMA_VERSION);
  assert.deepEqual(s.listProfiles(), []);
  s.close();
  s.close(); // gọi lần hai không lỗi
  assert.ok(fs.existsSync(file));
  assert.deepEqual(columns(file),
    ['id', 'name', 'partition', 'created_at', 'updated_at', 'notes', 'last_opened_at', 'deleting_at']);

  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(file);
  t.after(() => db.close());
  assert.equal(getSchemaVersion(db), LATEST_SCHEMA_VERSION);
  assert.deepEqual(migrate(db), [], 'đã ở bản mới nhất thì không áp dụng gì');
});

test('CRUD tối thiểu', (t) => {
  const s = openProfileStore(tempDbFile(t), { now: fakeClock() });
  t.after(() => s.close());

  const a = s.createProfile({ name: '  Hồ sơ A  ', partition: 'persist:no1td-profile-a' });
  assert.deepEqual(a, {
    id: a.id, name: 'Hồ sơ A', partition: 'persist:no1td-profile-a', notes: '',
    createdAt: '2026-11-17T00:00:00.000Z', updatedAt: '2026-11-17T00:00:00.000Z', lastOpenedAt: null,
    deletingAt: null,
  });
  assert.match(a.id, /^[0-9a-f-]{36}$/);

  const b = s.createProfile({ name: 'Hồ sơ B', notes: 'tài khoản thử' });
  assert.equal(b.partition, `persist:no1td-profile-${b.id}`, 'partition mặc định suy ra từ id');

  assert.deepEqual(s.listProfiles().map((p) => p.name), ['Hồ sơ A', 'Hồ sơ B']);
  assert.deepEqual(s.getProfile(b.id), b);
  assert.deepEqual(s.getProfileByPartition('persist:no1td-profile-a'), a);
  assert.equal(s.getProfile('khong-co'), null);

  const opened = '2026-11-18T08:30:00.000Z';
  const a2 = s.updateProfile(a.id, { name: 'A đổi tên', notes: 'ghi chú', lastOpenedAt: opened });
  assert.equal(a2.name, 'A đổi tên');
  assert.equal(a2.notes, 'ghi chú');
  assert.equal(a2.lastOpenedAt, opened);
  assert.equal(a2.partition, a.partition);
  assert.equal(a2.createdAt, a.createdAt);
  assert.notEqual(a2.updatedAt, a.updatedAt);
  assert.equal(s.updateProfile(a.id, { notes: '' }).name, 'A đổi tên', 'chỉ đổi trường được truyền');
  assert.equal(s.updateProfile(a.id, { lastOpenedAt: null }).lastOpenedAt, null);
  assert.equal(s.updateProfile('khong-co', { name: 'x' }), null);

  assert.equal(s.deleteProfile(b.id), true);
  assert.equal(s.deleteProfile(b.id), false);
  assert.deepEqual(s.listProfiles().map((p) => p.id), [a.id]);
});

test('CRUD: từ chối dữ liệu không hợp lệ và trùng lặp', (t) => {
  const s = openProfileStore(tempDbFile(t));
  t.after(() => s.close());
  const a = s.createProfile({ name: 'A', partition: 'persist:no1td-profile-a' });

  const invalid = { code: 'NO1TD_INVALID_PROFILE' };
  assert.throws(() => s.createProfile({ name: '   ' }), invalid);
  assert.throws(() => s.createProfile({ name: 'x'.repeat(101) }), invalid);
  assert.throws(() => s.createProfile({}), invalid);
  assert.throws(() => s.createProfile({ name: 'C', partition: 'no1td-profile-c' }), invalid, 'thiếu persist:');
  assert.throws(() => s.createProfile({ name: 'C', partition: 'persist:../evil' }), invalid);
  assert.throws(() => s.updateProfile(a.id, { partition: 'persist:khac' }), invalid, 'partition không đổi được');
  assert.throws(() => s.updateProfile(a.id, { lastOpenedAt: 'hôm qua' }), invalid);
  assert.throws(() => s.updateProfile(a.id, { name: '' }), invalid);

  const conflict = { code: 'NO1TD_PROFILE_CONFLICT' };
  assert.throws(() => s.createProfile({ name: 'A2', partition: 'persist:no1td-profile-a' }), conflict);
  assert.throws(() => s.createProfile({ name: 'A3', id: a.id, partition: 'persist:no1td-profile-x' }), conflict);

  assert.equal(s.listProfiles().length, 1, 'thao tác lỗi không để lại bản ghi');
  assert.deepEqual(s.getProfile(a.id), a, 'thao tác lỗi không sửa bản ghi');
});

test('lưu qua lần mở lại: đóng, mở lại, sửa, đóng, mở lại', (t) => {
  const file = tempDbFile(t);
  const s1 = openProfileStore(file, { now: fakeClock() });
  const a = s1.createProfile({ name: 'A', partition: 'persist:no1td-profile-a' });
  const b = s1.createProfile({ name: 'B', partition: 'persist:no1td-profile-b' });
  s1.close();

  const s2 = openProfileStore(file);
  assert.deepEqual(s2.listProfiles(), [a, b]);
  const b2 = s2.updateProfile(b.id, { notes: 'sau lần mở lại #1' });
  assert.equal(s2.deleteProfile(a.id), true);
  s2.close();

  const s3 = openProfileStore(file);
  t.after(() => s3.close());
  assert.equal(s3.schemaVersion(), LATEST_SCHEMA_VERSION);
  assert.deepEqual(s3.listProfiles(), [b2]);
  assert.equal(s3.getProfile(a.id), null);
});

test('nâng cấp schema v1 -> mới nhất giữ nguyên dữ liệu cũ', (t) => {
  const file = tempDbFile(t);
  fs.mkdirSync(path.dirname(file), { recursive: true });

  // Dựng một CSDL v1 như bản cũ đã ghi.
  const { DatabaseSync } = loadSqlite();
  const v1 = new DatabaseSync(file);
  assert.deepEqual(migrate(v1, { targetVersion: 1 }), [1]);
  assert.equal(getSchemaVersion(v1), 1);
  v1.prepare(`INSERT INTO profiles (id, name, partition, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`)
    .run('legacy-a', 'Hồ sơ A', 'persist:no1td-profile-a', '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z');
  v1.close();
  assert.deepEqual(columns(file), ['id', 'name', 'partition', 'created_at', 'updated_at']);

  const s = openProfileStore(file);
  assert.equal(s.schemaVersion(), LATEST_SCHEMA_VERSION);
  assert.deepEqual(s.getProfile('legacy-a'), {
    id: 'legacy-a', name: 'Hồ sơ A', partition: 'persist:no1td-profile-a', notes: '',
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', lastOpenedAt: null,
    deletingAt: null,
  });
  s.updateProfile('legacy-a', { notes: 'dùng cột mới v2' });
  s.close();

  const again = openProfileStore(file);
  t.after(() => again.close());
  assert.equal(again.schemaVersion(), LATEST_SCHEMA_VERSION);
  assert.equal(again.getProfile('legacy-a').notes, 'dùng cột mới v2');
});

test('migration lỗi được rollback: user_version và schema không đổi', (t) => {
  const file = tempDbFile(t);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(file);
  t.after(() => db.close());
  // Bảng trùng tên nhưng không phải của ta => CREATE TABLE ở v1 thất bại.
  db.exec('CREATE TABLE profiles (x INTEGER)');

  assert.throws(() => migrate(db), /migration v1 thất bại/);
  assert.equal(getSchemaVersion(db), 0);
  assert.deepEqual(db.prepare('PRAGMA table_info(profiles)').all().map((c) => c.name), ['x']);
  assert.throws(() => migrate(db, { targetVersion: LATEST_SCHEMA_VERSION + 1 }), RangeError);
});

test('markDeleting/listDeleting: trạng thái đang xóa ghi xuống đĩa', (t) => {
  const file = tempDbFile(t);
  const s1 = openProfileStore(file, { now: fakeClock() });
  const a = s1.createProfile({ name: 'A' });
  s1.createProfile({ name: 'B' });
  assert.equal(s1.markDeleting(a.id), true);
  assert.equal(s1.markDeleting('khong-co'), false);
  s1.close();
  const s2 = openProfileStore(file);
  t.after(() => s2.close());
  assert.deepEqual(s2.listDeleting().map((p) => p.name), ['A']);
  assert.ok(s2.getProfile(a.id).deletingAt);
});

test('từ chối mở CSDL có schema mới hơn bản đang chạy, không sửa tệp', (t) => {
  const file = tempDbFile(t);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(file);
  db.exec('PRAGMA user_version = 99');
  db.close();

  assert.throws(() => openProfileStore(file), { code: 'NO1TD_SCHEMA_TOO_NEW' });

  const check = new DatabaseSync(file);
  t.after(() => check.close());
  assert.equal(getSchemaVersion(check), 99);
  assert.equal(check.prepare('PRAGMA journal_mode').get().journal_mode, 'delete', 'không bị chuyển sang WAL');
});
