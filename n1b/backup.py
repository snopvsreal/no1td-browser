"""Sao lưu, chuyển máy: gói hồ sơ, tài khoản, proxy, quy trình vào 1 file .n1b khoá bằng mật khẩu (sealed.py).
Khoá cookie của Chromium (Local State) và kho tài khoản đang khoá theo máy (DPAPI): mở ra lúc gói, khoá lại theo máy mới lúc
khôi phục. Khôi phục = gộp thêm; hồ sơ bị thay thì bản cũ dời sang data/truoc-khoi-phuc/, không xoá."""
from __future__ import annotations

import base64
import errno
import io
import json
import os
import re
import shutil
import sqlite3
import tempfile
import threading
import time
import zipfile
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path, PurePosixPath

from . import __version__, accounts, db, engine_switch, paths, profiles
from .sealed import Reader, SealError, Writer
from .secretbox import SecretError, protect, seal, unprotect, unseal

EXT, MIN_PW, AUTO = ".n1b", 8, "no1tdBrowser-tu-dong-"
BEFORE, STAGE, JOURNAL = paths.DATA / "truoc-khoi-phuc", paths.DATA / "khoi-phuc", paths.DATA / "khoi-phuc.json"
BIG_FILE = 300 << 20
# trình duyệt tự tải / tự dựng lại
_SKIP_TOP = {x.lower() for x in (
    "ActorSafetyLists", "AmountExtractionHeuristicRegexes", "BrowserMetrics", "CaptchaProviders", "CertificateRevocation", "Crashpad",
    "CrashpadMetrics-active.pma", "Crowd Deny", "DevToolsActivePort", "FileTypePolicies", "GPUPersistentCache", "GraphiteDawnCache", "GrShaderCache",
    "MEIPreload", "OnDeviceHeadSuggestModel", "OptGuideOnDeviceModel", "OptGuidePredictionModels", "OptimizationGuideModelsManifest", "OptimizationHints",
    "OriginTrials", "PKIMetadata", "RecoveryImproved", "SSLErrorAssistant", "Safe Browsing", "SafetyTips", "ShaderCache", "Subresource Filter",
    "TrustTokenKeyCommitments", "WasmTtsEngine", "WidevineCdm", "ZxcvbnData", "component_crx_cache", "extensions_crx_cache", "hyphen-data",
    "segmentation_platform", "lockfile", "LOCK", "parent.lock")}
_SKIP_SUB = {"default/cache", "default/code cache", "default/gpucache", "default/dawngraphitecache", "default/dawnwebgpucache",
             "default/service worker/cachestorage", "default/service worker/scriptcache", "ud/cache2", "ud/startupcache", "ud/crashes",
             "ud/minidumps", "ud/datareporting", "ud/parent.lock", "ud/lock", "ud/saved-telemetry-pings"}
_CRITICAL = ("local state", "/cookies", "cookies.sqlite", "/preferences", "profile.json", "fingerprint.json")


class BackupError(RuntimeError):
    pass


class _Stop(Exception):
    pass


job: dict = {}                              # {kind, state: running|done|error, label, done, total, msg, warn, file}
_run_lock = threading.Lock()
_stop = threading.Event()


def _tick(done: int, total: int, label: str) -> None:
    if _stop.is_set():
        raise _Stop()
    job.update(done=done, total=total, label=label)


# ---------- gói ----------

@contextmanager
def _hold(pid: str):
    """Giữ chỗ: không ai mở được hồ sơ trong lúc chép. yield False = hồ sơ đang mở."""
    with profiles._lock:
        free = pid not in profiles._opening and not (pid in profiles._sessions and profiles._sessions[pid].alive())
        if free:
            profiles._opening.add(pid)
            profiles._why[pid] = "đang được sao lưu hoặc khôi phục, thử lại sau ít phút"
    if not free:
        yield False
        return
    try:
        p = profiles.get(pid)
        from . import engines
        yield not (p and engines.get(p["engine"]).running(pid))
    finally:
        with profiles._lock:
            profiles._opening.discard(pid)
            profiles._why.pop(pid, None)


def _walk(root: Path):
    for d, subs, files in os.walk(root):
        rel = Path(d).relative_to(root).as_posix().lower()
        rel = "" if rel == "." else rel + "/"
        subs[:] = [s for s in subs if not (not rel and s.lower() in _SKIP_TOP) and rel + s.lower() not in _SKIP_SUB]
        for f in files:
            if not (not rel and f.lower() in _SKIP_TOP) and rel + f.lower() not in _SKIP_SUB:
                yield Path(d) / f


def _local_key(root: Path) -> tuple[str, bool]:
    """(khoá cookie trần base64, có khoá gắn với app không)"""
    try:
        o = json.loads((root / "Local State").read_text("utf-8")).get("os_crypt") or {}
    except (OSError, ValueError):
        return "", False
    raw = base64.b64decode(o.get("encrypted_key") or "")
    return (base64.b64encode(unprotect(raw[5:])).decode() if raw[:5] == b"DPAPI" else ""), bool(o.get("app_bound_encrypted_key"))


def _add(z: zipfile.ZipFile, src: Path, name: str) -> int:
    st = src.stat()
    i = zipfile.ZipInfo(name, time.localtime(max(st.st_mtime, 315619200))[:6])
    i.compress_type, i._compresslevel = zipfile.ZIP_DEFLATED, 1
    with open(src, "rb") as a, z.open(i, "w", force_zip64=st.st_size > 1 << 31) as b:
        shutil.copyfileobj(a, b, 1 << 20)
    return st.st_size


def _tree(z: zipfile.ZipFile, root: Path, base: str, keys: dict, tick) -> tuple[list[str], bool]:
    """Chép 1 thư mục dữ liệu. Trả (file quan trọng không đọc được, có khoá gắn máy không)."""
    miss, bound = [], False
    for f in _walk(root):
        rel = f.relative_to(root).as_posix()
        tick(0)
        try:
            tick(_add(z, f, f"{base}/{rel}"))
        except (OSError, ValueError):
            if any(rel.lower().endswith(c) or "/" + rel.lower() == c for c in _CRITICAL):
                miss.append(rel)
    try:
        k, bound = _local_key(root)
        if k:
            keys[base] = k
    except SecretError:
        miss.append("Local State")
    return miss, bound


def _live_cookies(p: dict) -> list[dict]:
    """Cookie của hồ sơ đang mở."""
    if p["engine"] == "firefox":
        return engine_switch.read_cookies(p["id"], "firefox")
    ep = profiles.endpoint(p["id"])
    if not ep:
        raise BackupError("không đọc được cookie khi hồ sơ mở tay")
    from . import cookies
    return [x for x in (cookies._one(c) for c in cookies.export_cdp(ep) if not c.get("partitionKey")) if x]


def _db_copy() -> tuple[bytes, list[dict], list[str]]:
    """(CSDL không còn bí mật khoá theo máy, tài khoản đã mở khoá, lời nhắc)"""
    con, warn, accs = sqlite3.connect(":memory:"), [], []
    with db._lock:
        db.conn().backup(con)
    con.row_factory = sqlite3.Row
    live = {r[0] for r in con.execute("SELECT id FROM profiles WHERE deleted_at IS NULL")}
    for r in con.execute("SELECT * FROM accounts").fetchall():
        if r["profile_id"] and r["profile_id"] not in live:
            continue
        a = dict(r)
        try:
            a["password"], a["totp"] = unseal(r["password"]), unseal(r["totp"])
        except SecretError:
            a["password"] = a["totp"] = ""
            warn.append(f"Không mở được mật khẩu của {r['username']}")
        accs.append(a)
    con.executescript("DELETE FROM accounts; DELETE FROM profiles WHERE deleted_at IS NOT NULL; DELETE FROM logs; DELETE FROM runs; DELETE FROM kv; VACUUM;")
    data = con.serialize()
    con.close()
    return data, accs, warn


def _size(d: Path) -> int:
    n = 0
    for f in _walk(d):
        try:
            n += f.stat().st_size
        except OSError:
            pass
    return n


def create(dst: Path, pw: str) -> dict:
    """Ghi 1 bản sao lưu. Trả manifest."""
    if len(pw) < MIN_PW:
        raise BackupError(f"Mật khẩu cần ít nhất {MIN_PW} ký tự")
    dst.parent.mkdir(parents=True, exist_ok=True)
    rows = db.q("SELECT id, name, engine FROM profiles WHERE deleted_at IS NULL ORDER BY seq")
    job.update(label="Đang tính dung lượng", done=0, total=0)
    sizes = {p["id"]: _size(paths.PROFILES / p["id"]) + _size(paths.KEPT / p["id"]) for p in rows}
    total = sum(sizes.values()) or 1
    free = shutil.disk_usage(dst.parent).free
    if free < total * 0.6 + (50 << 20):
        raise BackupError(f"Ổ đĩa chỉ còn {free / 1e9:.1f} GB, bản sao lưu cần khoảng {total / 1e9:.1f} GB")
    for f in dst.parent.glob("no1tdBrowser-*" + EXT + ".part"):       # lần trước bị tắt ngang
        f.unlink(missing_ok=True)
    part, state, keys, warn = dst.with_name(dst.name + ".part"), {"n": 0}, {}, []
    man = {"app": "no1tdBrowser", "version": __version__, "created": time.time(), "profiles": []}
    w = Writer(part, pw)
    try:
        with zipfile.ZipFile(w, "w") as z:
            for p in rows:
                pid = p["id"]

                def tick(n):
                    state["n"] += n
                    _tick(min(state["n"], total), total, p["name"])
                tick(0)
                e = {"id": pid, "name": p["name"], "engine": p["engine"], "state": "full"}
                with _hold(pid) as free_:
                    if free_:
                        miss, bound = _tree(z, paths.PROFILES / pid, f"profiles/{pid}", keys, tick)
                        kept = paths.KEPT / pid
                        for k in sorted(kept.iterdir()) if kept.is_dir() else []:
                            if k.is_dir():
                                m2, b2 = _tree(z, k, f"kept/{pid}/{k.name}", keys, tick)
                                miss, bound = miss + m2, bound or b2
                        if miss:
                            e["state"] = "partial"
                            warn.append(f"{p['name']}: không đọc được {', '.join(miss[:3])}")
                        if bound:
                            warn.append(f"{p['name']}: Chrome khoá cookie theo máy, sang máy khác cần đăng nhập lại")
                    else:                       # đang mở: file đang bị ghi, chỉ lấy dấu vân tay + cookie
                        e["state"] = "partial"
                        for f in (paths.PROFILES / pid).glob("*.json"):
                            if f.name != "pending_cookies.json":
                                _add(z, f, f"profiles/{pid}/{f.name}")
                        try:
                            z.writestr(f"profiles/{pid}/pending_cookies.json", json.dumps(_live_cookies(p)), zipfile.ZIP_DEFLATED)
                            warn.append(f"{p['name']} đang mở nên chỉ lưu được cài đặt và cookie")
                        except Exception as x:
                            warn.append(f"{p['name']} đang mở nên chỉ lưu được cài đặt ({x})")
                        state["n"] += sizes[pid]
                man["profiles"].append(e)
            _tick(total, total, "Tiện ích, quy trình, tài khoản")
            for base in ("extensions", "files"):
                root = paths.DATA / base
                for f in root.rglob("*") if root.is_dir() else []:
                    if f.is_file():
                        _tick(total, total, "Tiện ích, quy trình, tài khoản")
                        if f.stat().st_size > BIG_FILE:
                            warn.append(f"Bỏ qua {f.name} vì lớn hơn 300 MB")
                            continue
                        _add(z, f, f"{base}/{f.relative_to(root).as_posix()}")
            data, accs, w2 = _db_copy()
            warn += w2
            man["warn"], man["accounts"] = warn, len(accs)
            for name, v in (("app.db", data), ("accounts.json", json.dumps(accs)), ("keys.json", json.dumps(keys)), ("manifest.json", json.dumps(man, ensure_ascii=False))):
                z.writestr(name, v, zipfile.ZIP_DEFLATED)
        w.finish()
        w.close()
        with Reader(part, pw) as r:             # đọc lại từng khúc trước khi coi là xong
            r.verify(lambda i, n: _tick(i, n, "Đang kiểm tra lại"))
        os.replace(part, dst)
    finally:
        w.close()
        part.unlink(missing_ok=True)
    man["size"] = dst.stat().st_size
    return man


# ---------- mở xem ----------

@contextmanager
def _open(path: Path, pw: str):
    if not path.is_file():
        raise BackupError("Không thấy file này")
    try:
        with Reader(path, pw) as r, zipfile.ZipFile(io.BufferedReader(r, 1 << 20)) as z:
            yield z
    except SealError as e:
        raise BackupError(str(e)) from e
    except (zipfile.BadZipFile, KeyError, sqlite3.Error, ValueError) as e:
        raise BackupError("File sao lưu bị hỏng") from e


def inspect(path: Path, pw: str) -> dict:
    with _open(path, pw) as z:
        m = json.loads(z.read("manifest.json"))
    have = {r["id"]: r for r in db.q("SELECT id, name, deleted_at FROM profiles")}
    for p in m["profiles"]:
        p["here"] = p["id"] in have
    m["size"] = path.stat().st_size
    m["dup"] = sum(p["here"] for p in m["profiles"])
    return m


# ---------- khôi phục ----------

def _safe(name: str) -> PurePosixPath:
    q = PurePosixPath(name)
    bad = not name or name.startswith("/") or "\\" in name or any(
        x in ("", ".", "..") or re.search(r'[<>:"|?*\x00-\x1f]', x) or x[-1] in " ." or re.fullmatch(r"(con|prn|aux|nul|com\d|lpt\d)(\..*)?", x, re.I) for x in name.split("/"))
    if bad:
        raise BackupError("File sao lưu có tên file không hợp lệ")
    return q


def _rekey(root: Path, key: str) -> None:
    f = root / "Local State"
    if not key or not f.is_file():
        return
    d = json.loads(f.read_text("utf-8"))
    d.setdefault("os_crypt", {})["encrypted_key"] = base64.b64encode(b"DPAPI" + protect(base64.b64decode(key))).decode()
    d["os_crypt"].pop("app_bound_encrypted_key", None)
    f.write_text(json.dumps(d, ensure_ascii=False), "utf-8")


def recover() -> None:
    """Lần khôi phục trước bị ngắt giữa lúc đổi thư mục: trả bản cũ về chỗ."""
    try:
        j = json.loads(JOURNAL.read_text("utf-8"))
    except (OSError, ValueError):
        shutil.rmtree(STAGE, ignore_errors=True)
        return
    old = Path(j["old"])
    if j.get("row"):
        _put("profiles", j["row"], True)
    for src, dst in ((old / "profiles" / j["id"], paths.PROFILES / j["id"]), (old / "kept" / j["id"], paths.KEPT / j["id"])):
        if src.is_dir():
            if dst.is_dir():
                shutil.rmtree(dst)
            src.rename(dst)
    JOURNAL.unlink(missing_ok=True)
    shutil.rmtree(STAGE, ignore_errors=True)
    db.log("Lần khôi phục trước bị ngắt giữa chừng, đã trả hồ sơ về như cũ", "warn", j["id"])


def _cols(table: str) -> list[str]:
    return [r["name"] for r in db.q(f"PRAGMA table_info({table})")]


def _put(table: str, row: dict, replace: bool = False) -> None:
    c = [k for k in _cols(table) if k in row]
    if replace:
        db.ex(f"UPDATE {table} SET {', '.join(k + '=?' for k in c if k != 'id')} WHERE id=?", [row[k] for k in c if k != "id"] + [row["id"]])
    else:
        db.ex(f"INSERT INTO {table}({', '.join(c)}) VALUES({', '.join('?' * len(c))})", [row[k] for k in c])


def restore(path: Path, pw: str, replace: bool) -> dict:
    """replace: hồ sơ / quy trình / tài khoản trùng thì thay bằng bản trong file (bản cũ vẫn được cất lại)."""
    if JOURNAL.exists():
        recover()
    out = {"new": 0, "changed": 0, "kept": 0, "flows": 0, "accounts": 0, "warn": []}
    old = BEFORE / time.strftime("%Y%m%d-%H%M%S")
    with _open(path, pw) as z:
        man, keys, accs = (json.loads(z.read(n)) for n in ("manifest.json", "keys.json", "accounts.json"))
        src = sqlite3.connect(":memory:")
        src.deserialize(z.read("app.db"))
        src.row_factory = sqlite3.Row
        rows = lambda t: [dict(r) for r in src.execute(f"SELECT * FROM {t}")]
        avs = {}                          # ảnh đại diện (bản sao lưu cũ chưa có bảng này)
        if src.execute("SELECT 1 FROM sqlite_master WHERE name='avatars'").fetchone():
            avs = {a["profile_id"]: a["img"] for a in rows("avatars") if a["img"]}
        infos, files = [i for i in z.infolist() if not i.is_dir()], {}
        low = [i.filename.lower() for i in infos]
        if len(set(low)) != len(low):
            raise BackupError("File sao lưu có tên file trùng nhau")
        for i in infos:
            q = _safe(i.filename)
            if q.parts[0] in ("profiles", "kept") and len(q.parts) > 2 and profiles.valid_id(q.parts[1]):
                files.setdefault(q.parts[1], []).append(i)
        need = sum(i.file_size for i in infos)
        if shutil.disk_usage(paths.DATA).free < need + (200 << 20):
            raise BackupError(f"Ổ đĩa không đủ chỗ, cần khoảng {need / 1e9:.1f} GB")
        done, state = 0, {p["id"]: p["state"] for p in man["profiles"]}

        def unzip(i: zipfile.ZipInfo, dst: Path) -> None:
            nonlocal done
            dst.parent.mkdir(parents=True, exist_ok=True)
            with z.open(i) as a, open(dst, "wb") as b:
                shutil.copyfileobj(a, b, 1 << 20)
            done += i.file_size
            _tick(min(done, need), need or 1, job.get("label") or "")

        # nhóm theo tên, proxy + tiện ích theo mã: chỉ thêm thứ chưa có
        gmap = {}
        for g in rows("groups"):
            have = db.one("SELECT id FROM groups WHERE name=?", (g["name"],))
            gmap[g["id"]] = have["id"] if have else db.ex("INSERT INTO groups(name, color, created) VALUES(?,?,?)", (g["name"], g["color"], g["created"]))
        for t in ("proxies", "extensions"):
            for r in rows(t):
                if not db.one(f"SELECT 1 FROM {t} WHERE id=?", (r["id"],)):
                    if t == "extensions":
                        job["label"] = r["name"] or "Tiện ích"
                        for i in infos:
                            if i.filename.startswith(f"extensions/{r['id']}/"):
                                unzip(i, paths.DATA / Path(*_safe(i.filename).parts))
                    _put(t, r)
        for i in infos:
            if i.filename.startswith("files/") and not (paths.DATA / i.filename).exists():
                unzip(i, paths.DATA / Path(*_safe(i.filename).parts))

        seq = ((db.one("SELECT MAX(seq) m FROM profiles") or {}).get("m") or 0)
        for p in sorted(rows("profiles"), key=lambda r: r["seq"] or 0):
            pid, have = p["id"], db.one("SELECT seq, pinned FROM profiles WHERE id=?", (p["id"],))
            if not profiles.valid_id(pid):
                continue
            job["label"] = p["name"]
            _tick(min(done, need), need or 1, p["name"])
            if have and (not replace or state.get(pid) != "full"):
                out["kept"] += 1
                if replace:
                    out["warn"].append(f"{p['name']}: bản sao lưu chỉ có cookie nên giữ bản trên máy")
                continue
            with _hold(pid) as free:
                if not free:
                    out["warn"].append(f"{p['name']} đang mở nên không thay được")
                    out["kept"] += 1
                    continue
                st = STAGE / pid
                shutil.rmtree(st, ignore_errors=True)
                (st / "profiles").mkdir(parents=True)
                for i in files.get(pid, []):
                    q = _safe(i.filename)
                    unzip(i, st / q.parts[0] / Path(*q.parts[2:]))
                for base, k in keys.items():
                    q = PurePosixPath(base)
                    if q.parts[1] == pid:
                        _rekey(st / q.parts[0] / Path(*q.parts[2:]), k)
                if have:
                    JOURNAL.write_text(json.dumps({"id": pid, "old": str(old), "row": db.one("SELECT * FROM profiles WHERE id=?", (pid,))}), "utf-8")
                for a, b in (("profiles", paths.PROFILES), ("kept", paths.KEPT)):
                    b.mkdir(exist_ok=True)
                    if (b / pid).exists():
                        (old / a).mkdir(parents=True, exist_ok=True)
                        engine_switch._move(b / pid, old / a / pid)
                    if (st / a).is_dir():
                        engine_switch._move(st / a, b / pid)
                p["group_id"], p["deleted_at"] = gmap.get(p["group_id"]), None
                if have:
                    p["seq"] = have["seq"]
                    _put("profiles", p, True)
                    out["changed"] += 1
                else:
                    seq += 1
                    p["seq"] = seq
                    _put("profiles", p)
                    out["new"] += 1
                if pid in avs:
                    db.ex("INSERT OR REPLACE INTO avatars(profile_id, img) VALUES(?,?)", (pid, avs[pid]))
                JOURNAL.unlink(missing_ok=True)
                shutil.rmtree(st, ignore_errors=True)
        from . import rpa
        for f in rows("flows"):
            if not db.one("SELECT 1 FROM flows WHERE id=?", (f["id"],)):
                _put("flows", f)
                out["flows"] += 1
            elif replace and f.get("graph"):
                rpa.save(f["id"], f["name"], json.loads(f["graph"]), f["notes"])
                out["flows"] += 1
        off = 0
        for t in rows("tasks"):                 # tắt sẵn: máy cũ có thể vẫn đang chạy cùng nhiệm vụ
            if not db.one("SELECT 1 FROM tasks WHERE id=?", (t["id"],)):
                off += t["enabled"] or 0
                _put("tasks", {**t, "enabled": 0})
        if off:
            out["warn"].append(f"{off} nhiệm vụ hẹn giờ đang tắt, bật lại ở trang Nhiệm vụ")
        for a in accs:
            have = db.one("SELECT 1 FROM accounts WHERE id=?", (a["id"],))
            if have and not replace:
                continue
            _put("accounts", {**a, "password": seal(a["password"]), "totp": seal(a["totp"])}, bool(have))
            out["accounts"] += 1
        src.close()
    shutil.rmtree(STAGE, ignore_errors=True)
    if old.is_dir():
        out["old"] = str(old)
    return out


# ---------- chạy nền ----------

def _bg(kind: str, fn) -> None:
    if not _run_lock.acquire(blocking=False):
        raise BackupError("Đang có một lần sao lưu hoặc khôi phục khác")
    _stop.clear()
    job.clear()
    job.update(kind=kind, state="running", label="Đang chuẩn bị", done=0, total=0, msg="", warn=[], at=time.time())

    def go():
        try:
            msg, warn = fn()
            job.update(state="done", msg=msg, warn=warn)
            db.log(msg, "warn" if warn else "info")
        except _Stop:
            job.update(state="error", msg="Đã dừng")
        except Exception as e:
            m = str(e) if isinstance(e, (BackupError, SealError, accounts.AccountError, SecretError)) else f"{type(e).__name__}: {e}"
            job.update(state="error", msg=m)
            db.log(("Sao lưu" if kind != "restore" else "Khôi phục") + f" không được: {m}", "error")
        finally:
            _run_lock.release()
    threading.Thread(target=go, daemon=True, name="backup").start()


def stop() -> None:
    _stop.set()


def _said(m: dict, dst: Path) -> str:
    size = f"{m['size'] / 1e9:.1f} GB" if m["size"] > 1e9 else f"{max(1, round(m['size'] / 1e6))} MB"
    return f"Đã sao lưu {len(m['profiles'])} hồ sơ, {m['accounts']} tài khoản ({size}) vào {dst}"


def start(folder: str, pw: str) -> None:
    d = _folder(folder)
    if len(pw) < MIN_PW:
        raise BackupError(f"Mật khẩu cần ít nhất {MIN_PW} ký tự")
    dst = d / f"no1tdBrowser-{time.strftime('%Y%m%d-%H%M%S')}{EXT}"

    def go():
        m = create(dst, pw)
        job["file"] = str(dst)
        c = conf()
        c["folder"] = str(d)
        db.put("backup", c)
        return _said(m, dst), m["warn"]
    _bg("backup", go)


def start_restore(path: str, pw: str, replace: bool) -> None:
    from . import leases
    if s := leases.summary():
        raise BackupError(f"{s}, đợi xong rồi khôi phục")
    def go():
        r = restore(Path(path), pw, replace)
        bits = [f"{r['new']} hồ sơ mới"] * bool(r["new"]) + [f"thay {r['changed']} hồ sơ"] * bool(r["changed"]) + [f"giữ nguyên {r['kept']} hồ sơ"] * bool(r["kept"]) + \
               [f"{r['flows']} quy trình"] * bool(r["flows"]) + [f"{r['accounts']} tài khoản"] * bool(r["accounts"])
        return "Đã khôi phục: " + (", ".join(bits) or "không có gì mới"), r["warn"] + ([f"Bản cũ của hồ sơ bị thay được giữ 30 ngày ở {r['old']}"] if r.get("old") else [])
    _bg("restore", go)


def _folder(v: str) -> Path:
    v = (v or "").strip().strip('"')
    if not v:
        raise BackupError("Chọn thư mục để lưu")
    d = Path(v)
    if not d.is_absolute():
        raise BackupError("Thư mục phải có đường dẫn đầy đủ, ví dụ D:\\Sao luu")
    if paths.DATA in (d, *d.parents):
        raise BackupError("Chọn thư mục ngoài thư mục dữ liệu của app")
    try:
        d.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryFile(dir=d):          # có thư mục mà không ghi được thì tới giờ mới biết là quá muộn
            pass
    except OSError as e:
        why = {errno.ENOENT: "không có ổ đĩa hoặc đường dẫn này", errno.EACCES: "Windows không cho ghi", errno.EPERM: "Windows không cho ghi",
               errno.ENOSPC: "ổ đĩa đã đầy", errno.EROFS: "ổ đĩa chỉ cho đọc"}.get(e.errno, "đường dẫn chưa đúng")
        raise BackupError(f"Không ghi được vào {d}: {why}") from e
    return d


# ---------- tự động ----------

def conf() -> dict:
    return {"on": False, "every": "day", "keep": 7, "folder": str(Path.home() / "Documents" / "no1tdBrowser"), "pw": "", "last": 0, "tried": 0, "msg": "", "full": [], **(db.get("backup", {}) or {})}


def set_auto(on: bool, every: str, keep: int, folder: str, pw: str) -> None:
    c = conf()
    if pw and len(pw) < MIN_PW:
        raise BackupError(f"Mật khẩu cần ít nhất {MIN_PW} ký tự")
    if not 1 <= keep <= 60:
        raise BackupError("Giữ lại từ 1 đến 60 bản")
    if on:
        if not pw and not c["pw"]:
            raise BackupError("Đặt mật khẩu cho bản sao lưu tự động")
        c["folder"] = str(_folder(folder))
        c["tried"] = 0
    elif folder.strip().strip('"') != c["folder"]:       # đang tắt mà đổi thư mục: vẫn thử ghi, để lúc bật mới biết sai là muộn
        c["folder"] = str(_folder(folder))
    if pw:
        c["pw"] = seal(pw)
    c.update(on=on, every=every if every in ("day", "week") else "day", keep=keep)
    db.put("backup", c)


def _prune(d: Path, c: dict) -> None:
    """Giữ N bản tự động mới nhất, cộng bản đầy đủ gần nhất. Chỉ đụng file do lịch tự động tạo."""
    fs = sorted((f for f in d.glob(AUTO + "*" + EXT) if re.fullmatch(re.escape(AUTO) + r"\d{8}-\d{6}" + re.escape(EXT), f.name)), reverse=True)
    full = next((f for f in fs if f.name in c["full"]), None)
    for f in fs[c["keep"]:]:
        if f != full:
            f.unlink(missing_ok=True)
    c["full"] = [f.name for f in fs if f.name in c["full"] and f.exists()]


def due(c: dict, now: float) -> bool:
    gap = (7 if c["every"] == "week" else 1) * 86400
    return bool(c["on"] and c["pw"] and now - c["last"] >= gap and now - c["tried"] >= 3600)


def _auto() -> None:
    c = conf()
    c["tried"] = time.time()
    db.put("backup", c)

    def go():
        try:
            dst = _folder(c["folder"]) / f"{AUTO}{time.strftime('%Y%m%d-%H%M%S')}{EXT}"
            m = create(dst, unseal(c["pw"]))
        except Exception as e:
            db.put("backup", {**conf(), "msg": f"Lần {datetime.now():%d/%m %H:%M} không được: {e or 'đã dừng'}"})
            raise
        n = conf()
        n.update(last=time.time(), msg="")
        if all(p["state"] == "full" for p in m["profiles"]):
            n["full"] = [dst.name] + n["full"]
        _prune(dst.parent, n)
        db.put("backup", n)
        return _said(m, dst), m["warn"]
    _bg("auto", go)


def scheduler() -> None:
    def loop():
        time.sleep(120)                         # mở app xong đã
        while True:
            try:
                if due(conf(), time.time()) and not _run_lock.locked():
                    _auto()
            except Exception:
                pass
            for d in BEFORE.iterdir() if BEFORE.is_dir() else ():
                if re.fullmatch(r"\d{8}-\d{6}", d.name) and time.time() - d.stat().st_mtime > 30 * 86400:
                    shutil.rmtree(d, ignore_errors=True)
            time.sleep(60)
    threading.Thread(target=loop, daemon=True, name="backup-scheduler").start()
