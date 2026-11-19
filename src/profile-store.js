'use strict';

// Metadata hồ sơ (đợt 1): lưu cục bộ trong một tệp SQLite bằng `node:sqlite`
// (có sẵn trong Node ≥ 22.13 và trong Node nhúng của Electron nếu bản build bật nó;
// kiểm tra bằng `npm run check:electron-sqlite`).
//
// Chỉ lưu METADATA (tên, partition, ghi chú, thời điểm). Cookie/localStorage/IndexedDB
// của từng hồ sơ vẫn do Electron lưu trong <userData>/Partitions/<partition>.
// src/main.js mở CSDL này khi khởi động; src/profile-service.js dùng nó cho cửa sổ quản lý.
//
// Phiên bản schema lưu ở `PRAGMA user_version`. Mỗi migration chạy trong một
// transaction riêng cùng với việc tăng user_version, nên hoặc xong hẳn hoặc không đổi gì.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DB_FILE_NAME = 'no1td-profiles.sqlite';
const NAME_MAX = 100;
const NOTES_MAX = 2000;
const PARTITION_RE = /^persist:[A-Za-z0-9_-]{1,100}$/;

const MIGRATIONS = Object.freeze([
  Object.freeze({
    version: 1,
    description: 'bảng profiles: id, tên, partition, thời điểm tạo/sửa',
    up(db) {
      db.exec(`
        CREATE TABLE profiles (
          id         TEXT PRIMARY KEY,
          name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND ${NAME_MAX}),
          partition  TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        ) STRICT;
      `);
    },
  }),
  Object.freeze({
    version: 2,
    description: 'thêm ghi chú và thời điểm mở gần nhất',
    up(db) {
      db.exec(`
        ALTER TABLE profiles ADD COLUMN notes TEXT NOT NULL DEFAULT '';
        ALTER TABLE profiles ADD COLUMN last_opened_at TEXT;
      `);
    },
  }),
  Object.freeze({
    version: 3,
    description: 'trạng thái đang xóa bền vững (xóa dở do lỗi hoặc thoát app được làm tiếp)',
    up(db) {
      db.exec('ALTER TABLE profiles ADD COLUMN deleting_at TEXT;');
    },
  }),
]);

const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
MIGRATIONS.forEach((m, i) => {
  if (m.version !== i + 1) throw new Error(`profile-store: migration thứ ${i} phải có version ${i + 1}`);
});

function loadSqlite() {
  try {
    return require('node:sqlite');
  } catch (err) {
    const e = new Error(`node:sqlite không có trong runtime này (Node ${process.versions.node}`
      + `${process.versions.electron ? `, Electron ${process.versions.electron}` : ''}): ${err.message}`);
    e.code = 'NO1TD_SQLITE_UNAVAILABLE';
    throw e;
  }
}

function getSchemaVersion(db) {
  return db.prepare('PRAGMA user_version').get().user_version;
}

function assertSupportedVersion(db) {
  const current = getSchemaVersion(db);
  if (current > LATEST_SCHEMA_VERSION) {
    const e = new Error(`CSDL hồ sơ có schema v${current}, mới hơn bản này hỗ trợ (v${LATEST_SCHEMA_VERSION}). Không mở để tránh hỏng dữ liệu.`);
    e.code = 'NO1TD_SCHEMA_TOO_NEW';
    throw e;
  }
  return current;
}

// Nâng schema lên targetVersion (mặc định: mới nhất). Trả về danh sách version đã áp dụng.
function migrate(db, { targetVersion = LATEST_SCHEMA_VERSION } = {}) {
  if (!Number.isInteger(targetVersion) || targetVersion < 0 || targetVersion > LATEST_SCHEMA_VERSION) {
    throw new RangeError(`targetVersion không hợp lệ: ${targetVersion}`);
  }
  const current = assertSupportedVersion(db);
  const applied = [];
  for (const m of MIGRATIONS) {
    if (m.version <= current || m.version > targetVersion) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      m.up(db);
      db.exec(`PRAGMA user_version = ${m.version}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      err.message = `migration v${m.version} thất bại: ${err.message}`;
      throw err;
    }
    applied.push(m.version);
  }
  return applied;
}

function validationError(message) {
  const e = new TypeError(message);
  e.code = 'NO1TD_INVALID_PROFILE';
  return e;
}

function normalizeName(name) {
  if (typeof name !== 'string') throw validationError('Tên hồ sơ phải là chuỗi');
  const n = name.trim();
  if (n.length < 1 || n.length > NAME_MAX) throw validationError(`Tên hồ sơ phải dài 1–${NAME_MAX} ký tự`);
  return n;
}

function normalizeNotes(notes) {
  if (typeof notes !== 'string') throw validationError('Ghi chú phải là chuỗi');
  if (notes.length > NOTES_MAX) throw validationError(`Ghi chú tối đa ${NOTES_MAX} ký tự`);
  return notes;
}

function normalizeTimestamp(v, field) {
  if (v === null) return null;
  if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) throw validationError(`${field} phải là thời điểm ISO hoặc null`);
  return v;
}

function rowToProfile(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    partition: row.partition,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastOpenedAt: row.last_opened_at ?? null,
    deletingAt: row.deleting_at ?? null,
  };
}

function defaultProfileDbPath(userDataDir) {
  return path.join(userDataDir, DB_FILE_NAME);
}

// CSDL vừa tạo (user_version = 0): chạy MỌI migration và tạo các hồ sơ có sẵn trong CÙNG một transaction.
// App chết hoặc lỗi giữa chừng thì không có gì được ghi, user_version vẫn 0, lần mở sau làm lại từ đầu.
// (Nếu tách riêng như migrate(), chết sau migration mà trước khi tạo hồ sơ thì lần sau sẽ không tạo nữa.)
function createFreshWithSeed(db, seed, ts) {
  const rows = seed.map((p) => {
    const id = p.id ?? crypto.randomUUID();
    const row = { id: String(id), name: normalizeName(p.name), partition: p.partition ?? `persist:no1td-profile-${id}`,
      notes: normalizeNotes(p.notes ?? ''), ts };
    if (!PARTITION_RE.test(row.partition)) throw validationError(`partition không hợp lệ: ${row.partition}`);
    return row;
  });
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const m of MIGRATIONS) m.up(db);
    db.exec(`PRAGMA user_version = ${LATEST_SCHEMA_VERSION}`);
    const insert = db.prepare(`INSERT INTO profiles (id, name, partition, notes, created_at, updated_at)
                               VALUES (:id, :name, :partition, :notes, :ts, :ts)`);
    for (const row of rows) insert.run(row);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    err.message = `tạo CSDL hồ sơ mới thất bại: ${err.message}`;
    throw err;
  }
  return rows.map((r) => r.id);
}

// Mở (hoặc tạo) CSDL hồ sơ và nâng schema lên bản mới nhất.
//   file        : đường dẫn tệp, hoặc ':memory:'
//   now         : hàm trả về thời điểm ISO (tiêm vào khi kiểm thử)
//   seedOnCreate: [{ name, partition?, notes?, id? }] — chỉ tạo khi CSDL vừa được tạo lần này,
//                 cùng transaction với migration (xem createFreshWithSeed). Xóa hết sau đó thì không tạo lại.
function openProfileStore(file, { now = () => new Date().toISOString(), seedOnCreate = [] } = {}) {
  const { DatabaseSync } = loadSqlite();
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  let initialSchemaVersion;
  let seededIds = [];
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    // Kiểm tra version TRƯỚC khi đổi journal_mode, để không chạm vào tệp của bản mới hơn.
    initialSchemaVersion = assertSupportedVersion(db);
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA synchronous = FULL');
    db.exec('PRAGMA foreign_keys = ON');
    if (initialSchemaVersion === 0 && seedOnCreate.length > 0) {
      seededIds = createFreshWithSeed(db, seedOnCreate, now());
    } else {
      migrate(db);
    }
  } catch (err) {
    db.close();
    throw err;
  }

  let closed = false;
  const stmt = {
    list: db.prepare('SELECT * FROM profiles ORDER BY created_at, rowid'),
    get: db.prepare('SELECT * FROM profiles WHERE id = ?'),
    getByPartition: db.prepare('SELECT * FROM profiles WHERE partition = ?'),
    insert: db.prepare(`INSERT INTO profiles (id, name, partition, notes, created_at, updated_at)
                        VALUES (:id, :name, :partition, :notes, :ts, :ts)`),
    update: db.prepare(`UPDATE profiles SET name = :name, notes = :notes, last_opened_at = :lastOpenedAt,
                        updated_at = :ts WHERE id = :id`),
    remove: db.prepare('DELETE FROM profiles WHERE id = ?'),
    markDeleting: db.prepare('UPDATE profiles SET deleting_at = :ts WHERE id = :id'),
    listDeleting: db.prepare('SELECT * FROM profiles WHERE deleting_at IS NOT NULL ORDER BY created_at, rowid'),
  };

  return {
    file,
    schemaVersion: () => getSchemaVersion(db),
    // Phiên bản schema lúc mở, trước migration. 0 = CSDL vừa được tạo lần này.
    initialSchemaVersion: () => initialSchemaVersion,
    // Hồ sơ tạo sẵn từ seedOnCreate trong lần mở này ([] nếu CSDL đã có từ trước).
    seededOnCreate: () => seededIds.map((id) => rowToProfile(stmt.get.get(id))).filter(Boolean),

    listProfiles: () => stmt.list.all().map(rowToProfile),
    getProfile: (id) => rowToProfile(stmt.get.get(String(id))),
    getProfileByPartition: (partition) => rowToProfile(stmt.getByPartition.get(String(partition))),

    // partition mặc định: persist:no1td-profile-<id>. Có thể truyền partition sẵn có
    // (vd. persist:no1td-profile-a của đợt 0) để giữ dữ liệu cũ. Partition không đổi được sau khi tạo.
    createProfile({ name, partition, notes = '', id = crypto.randomUUID() } = {}) {
      const row = {
        id: String(id),
        name: normalizeName(name),
        partition: partition ?? `persist:no1td-profile-${id}`,
        notes: normalizeNotes(notes),
        ts: now(),
      };
      if (!PARTITION_RE.test(row.partition)) throw validationError(`partition không hợp lệ: ${row.partition}`);
      try {
        stmt.insert.run(row);
      } catch (err) {
        if (/UNIQUE constraint failed/.test(err.message)) {
          const e = new Error(`Hồ sơ trùng id hoặc partition: ${err.message}`);
          e.code = 'NO1TD_PROFILE_CONFLICT';
          throw e;
        }
        throw err;
      }
      return rowToProfile(stmt.get.get(row.id));
    },

    // patch: { name?, notes?, lastOpenedAt? }. Trả về null nếu không có hồ sơ.
    updateProfile(id, patch = {}) {
      const cur = stmt.get.get(String(id));
      if (!cur) return null;
      const unknown = Object.keys(patch).filter((k) => !['name', 'notes', 'lastOpenedAt'].includes(k));
      if (unknown.length) throw validationError(`Không sửa được trường: ${unknown.join(', ')}`);
      stmt.update.run({
        id: cur.id,
        name: 'name' in patch ? normalizeName(patch.name) : cur.name,
        notes: 'notes' in patch ? normalizeNotes(patch.notes) : cur.notes,
        lastOpenedAt: 'lastOpenedAt' in patch ? normalizeTimestamp(patch.lastOpenedAt, 'lastOpenedAt') : cur.last_opened_at,
        ts: now(),
      });
      return rowToProfile(stmt.get.get(cur.id));
    },

    // Đánh dấu "đang xóa" TRƯỚC khi dọn dữ liệu; ghi xuống đĩa nên còn sau khi app thoát.
    markDeleting(id) {
      return stmt.markDeleting.run({ id: String(id), ts: now() }).changes > 0;
    },
    listDeleting: () => stmt.listDeleting.all().map(rowToProfile),

    // Chỉ xóa metadata; KHÔNG xóa thư mục partition trên đĩa.
    deleteProfile: (id) => stmt.remove.run(String(id)).changes > 0,

    close() {
      if (closed) return;
      closed = true;
      db.close();
    },
  };
}

module.exports = {
  openProfileStore,
  migrate,
  getSchemaVersion,
  defaultProfileDbPath,
  loadSqlite,
  MIGRATIONS,
  LATEST_SCHEMA_VERSION,
  DB_FILE_NAME,
};
