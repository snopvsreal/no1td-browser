"""SQLite: hồ sơ, nhóm, thẻ, proxy, tiện ích, nhật ký. 1 kết nối dùng chung, khoá quanh mọi lần ghi."""
from __future__ import annotations

import json
import sqlite3
import threading
import time
import unicodedata
import uuid

from . import paths

_lock = threading.RLock()
_conn: sqlite3.Connection | None = None

SCHEMA = """
CREATE TABLE IF NOT EXISTS groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, color TEXT DEFAULT '', created REAL);
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, engine TEXT NOT NULL DEFAULT 'chromium',
  os TEXT NOT NULL DEFAULT 'windows', group_id INTEGER, tags TEXT DEFAULT '[]', notes TEXT DEFAULT '',
  proxy_id TEXT DEFAULT '', pinned INTEGER DEFAULT 0, settings TEXT DEFAULT '{}', ua TEXT DEFAULT '',
  created REAL, last_run REAL, deleted_at REAL, seq INTEGER DEFAULT 0, last_ip TEXT DEFAULT '',
  last_country TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS ix_profiles_group ON profiles(group_id);
CREATE INDEX IF NOT EXISTS ix_profiles_deleted ON profiles(deleted_at);
CREATE TABLE IF NOT EXISTS proxies (
  id TEXT PRIMARY KEY, label TEXT DEFAULT '', kind TEXT NOT NULL DEFAULT 'static', scheme TEXT DEFAULT 'http',
  url TEXT DEFAULT '', change_url TEXT DEFAULT '', rot TEXT DEFAULT '{}', note TEXT DEFAULT '',
  status TEXT DEFAULT '', ip TEXT DEFAULT '', country TEXT DEFAULT '', city TEXT DEFAULT '', ms INTEGER,
  checked REAL, created REAL, seq INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS extensions (
  id TEXT PRIMARY KEY, name TEXT, version TEXT, source TEXT, enabled INTEGER DEFAULT 1, created REAL);
CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at REAL, level TEXT, profile_id TEXT DEFAULT '', msg TEXT);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS flows (id TEXT PRIMARY KEY, name TEXT NOT NULL, steps TEXT NOT NULL DEFAULT '[]',
  notes TEXT DEFAULT '', created REAL, updated REAL);
CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, name TEXT NOT NULL, flow_id TEXT, profiles TEXT DEFAULT '[]',
  schedule TEXT DEFAULT 'once', at REAL, every_min INTEGER DEFAULT 0, parallel INTEGER DEFAULT 1,
  close_after INTEGER DEFAULT 1, enabled INTEGER DEFAULT 1, last_run REAL, next_run REAL, status TEXT DEFAULT '',
  created REAL);
CREATE TABLE IF NOT EXISTS runs (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, flow_id TEXT, profile_id TEXT,
  started REAL, ended REAL, status TEXT, msg TEXT);
CREATE INDEX IF NOT EXISTS ix_runs_flow ON runs(flow_id, id);
CREATE TABLE IF NOT EXISTS flow_vers (id INTEGER PRIMARY KEY AUTOINCREMENT, flow_id TEXT, at REAL, name TEXT, graph TEXT);
CREATE INDEX IF NOT EXISTS ix_flow_vers ON flow_vers(flow_id, id);
CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, profile_id TEXT DEFAULT '', site TEXT NOT NULL, username TEXT NOT NULL,
  password TEXT DEFAULT '', totp TEXT DEFAULT '', notes TEXT DEFAULT '', created REAL, updated REAL);
CREATE INDEX IF NOT EXISTS ix_accounts_profile ON accounts(profile_id);
CREATE TABLE IF NOT EXISTS avatars (profile_id TEXT PRIMARY KEY, img BLOB);
"""
# cột thêm sau: (bảng, cột, kiểu)
ADDED = [("flows", "graph", "TEXT DEFAULT ''"), ("runs", "steps", "INTEGER DEFAULT 0"), ("runs", "test", "INTEGER DEFAULT 0"),
         ("profiles", "color", "TEXT DEFAULT ''"), ("profiles", "mark", "TEXT DEFAULT ''")]


def fold(v) -> str:
    """Bỏ dấu, chữ thường: gõ "nguyen" cũng ra "Nguyễn"."""
    s = unicodedata.normalize("NFD", str(v or "").lower())
    return "".join(c for c in s if not unicodedata.combining(c)).replace("đ", "d")


def like(*cols: str) -> str:
    """Điều kiện tìm: một trong các cột chứa chữ đang gõ (tham số là fold(chữ), mỗi cột 1 lần)."""
    return "(" + " OR ".join(f"instr(fold({c}), ?) > 0" for c in cols) + ")"


def conn() -> sqlite3.Connection:
    global _conn
    with _lock:
        if _conn is None:
            c = sqlite3.connect(paths.DB_FILE, check_same_thread=False, isolation_level=None)
            c.row_factory = sqlite3.Row
            c.create_function("fold", 1, fold, deterministic=True)
            c.execute("PRAGMA journal_mode=WAL")
            c.execute("PRAGMA foreign_keys=ON")
            c.executescript(SCHEMA)
            for t, col, kind in ADDED:
                if col not in {r[1] for r in c.execute(f"PRAGMA table_info({t})")}:
                    c.execute(f"ALTER TABLE {t} ADD COLUMN {col} {kind}")
            _conn = c
        return _conn


def q(sql: str, args=()) -> list[dict]:
    with _lock:
        return [dict(r) for r in conn().execute(sql, args).fetchall()]


def one(sql: str, args=()) -> dict | None:
    r = q(sql, args)
    return r[0] if r else None


def ex(sql: str, args=()) -> int:
    with _lock:
        cur = conn().execute(sql, args)
        return cur.lastrowid if sql.lstrip()[:6].upper() == "INSERT" else cur.rowcount


def rev() -> int:
    """Đổi mỗi lần có ghi -> giao diện tự làm mới (bỏ dòng nhật ký)."""
    with _lock:
        return conn().total_changes - _log_rows


_log_rows = 0


def new_id() -> str:
    return uuid.uuid4().hex


# ---------------- kv (cài đặt app) ----------------

def get(k: str, default=None):
    r = one("SELECT v FROM kv WHERE k=?", (k,))
    if not r:
        return default
    try:
        return json.loads(r["v"])
    except ValueError:
        return default


def put(k: str, v) -> None:
    ex("INSERT INTO kv(k, v) VALUES(?, ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (k, json.dumps(v, ensure_ascii=False)))


# ---------------- nhật ký ----------------

def log(msg: str, level: str = "info", profile_id: str = "") -> None:
    global _log_rows
    with _lock:
        conn().execute("INSERT INTO logs(at, level, profile_id, msg) VALUES(?,?,?,?)", (time.time(), level, profile_id, msg))
        _log_rows += 1
        if _log_rows % 500 == 0:           # giữ 20.000 dòng mới nhất
            conn().execute("DELETE FROM logs WHERE id < (SELECT MAX(id) - 20000 FROM logs)")
            _log_rows += 1
