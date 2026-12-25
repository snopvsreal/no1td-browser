"""Hồ sơ: tạo (đơn / hàng loạt), sửa, nhân bản, nhóm, thẻ, ghim, thùng rác 30 ngày, mở / đóng, nhập / xuất."""
from __future__ import annotations

import json
import re
import shutil
import threading
import time
from contextlib import contextmanager

from . import db, engines, extensions, fp, paths, proxies
from .engines import EngineError

TRASH_DAYS = 30
_sessions: dict[str, engines.Session] = {}
_opening: set[str] = set()
_closing: set[str] = set()                 # đang đóng / đang xoá cookie, đổi vân tay: chưa cho mượn
_why: dict[str, str] = {}                  # hồ sơ đang bị giữ chỗ vì việc khác: lý do
used: dict[str, dict] = {}                 # hồ sơ -> proxy lúc mở {px, url, bad} (đổi proxy khi đang chạy chỉ có tác dụng từ lần mở sau)
_lock = threading.Lock()


class ProfileError(RuntimeError):
    pass


class ProfileBusy(ProfileError):
    """App khác đang mượn hồ sơ (leases.py)."""


@contextmanager
def _hold(pid: str):
    """Kiểm rồi đánh dấu trong cùng 1 khoá: không ai mượn được hồ sơ khi việc này đang làm dở."""
    from . import leases
    with leases._lock:
        _free(pid)
        if pid in _closing:
            raise ProfileError("Hồ sơ này đang bận, thử lại sau vài giây")
        _closing.add(pid)
    try:
        yield
    finally:
        _closing.discard(pid)


def _free(*ids: str) -> None:
    """Không ai đang mượn các hồ sơ này, không thì ném ProfileBusy."""
    from . import leases
    for pid in ids:
        try:
            leases.check(pid)
        except ProfileBusy as e:
            raise ProfileBusy(f"{(get(pid) or {}).get('name', '')}: {e}" if len(ids) > 1 else str(e)) from None


def valid_id(pid) -> bool:
    return isinstance(pid, str) and bool(re.fullmatch(r"[0-9a-f]{32}", pid))


def _row(r: dict | None) -> dict | None:
    if not r:
        return None
    for k, d in (("tags", []), ("settings", {})):
        try:
            r[k + "_d" if k == "settings" else k + "_l"] = json.loads(r.get(k) or json.dumps(d))
        except ValueError:
            r[k + "_d" if k == "settings" else k + "_l"] = d
    s = r["settings_d"]
    if s.get("webrtc") and s["webrtc"] == fp.NO_WEBRTC.get(r.get("engine")):       # hồ sơ cũ: ghi đúng cái nhân đang làm thật
        s["webrtc"] = "replace"
    return r


def get(pid: str) -> dict | None:
    if not valid_id(pid):
        return None
    return _row(db.one("SELECT * FROM profiles WHERE id=?", (pid,)))


SORTS = {"default": "pinned DESC, seq DESC", "name": "name COLLATE NOCASE", "name_desc": "name COLLATE NOCASE DESC",
         "created": "created DESC", "created_old": "created", "last_run": "last_run DESC NULLS LAST",
         "status": "pinned DESC, seq DESC"}


def listing(group: str = "", q: str = "", sort: str = "default", tab: str = "all", tag: str = "",
            engine: str = "", filters: list[dict] | None = None, trash: bool = False) -> list[dict]:
    sql = "SELECT p.*, g.name AS group_name, g.color AS group_color, x.ip AS proxy_ip, x.status AS proxy_status, x.ms AS proxy_ms, x.country AS proxy_cc, x.url AS proxy_url, " \
          "x.label AS proxy_label, x.kind AS proxy_kind, x.city AS proxy_city, x.scheme AS proxy_scheme FROM profiles p LEFT JOIN groups g ON g.id=p.group_id " \
          "LEFT JOIN proxies x ON x.id=p.proxy_id WHERE "
    sql += "p.deleted_at IS NOT NULL" if trash else "p.deleted_at IS NULL"
    args: list = []
    if group == "none":
        sql += " AND p.group_id IS NULL"
    elif group.isdecimal():
        sql += " AND p.group_id=?"
        args.append(int(group))
    if engine in fp.ENGINES:
        sql += " AND p.engine=?"
        args.append(engine)
    if tab == "pinned":
        sql += " AND p.pinned=1"
    if tag:
        sql += " AND p.tags LIKE ?"
        args.append(f'%"{tag}"%')
    if q:
        # gõ "8" là tìm hồ sơ số 8: số ngắn không khớp IP / cổng, mã hồ sơ chỉ khớp từ 6 ký tự (không thì ra gần hết danh sách)
        cols = ["p.name", "p.notes", "p.tags", "g.name", "x.label"] + ([] if q.isdecimal() and len(q) < 4 else ["x.url", "x.ip", "p.last_ip"])
        sql += " AND (" + db.like(*cols) + " OR p.seq = ? OR p.id LIKE ? OR p.id IN (SELECT profile_id FROM accounts WHERE instr(fold(username), ?) > 0))"
        args += [db.fold(q)] * len(cols) + [int(q) if q.isdecimal() and len(q) < 10 else -1,
                                    q.lower() + "%" if re.fullmatch(r"[0-9a-fA-F]{6,32}", q) else "-", db.fold(q)]
    for f in filters or []:                         # tìm nâng cao: {field, op: has|not|empty, value}
        col = {"name": "p.name", "notes": "p.notes", "tags": "p.tags", "proxy": "x.url", "group": "g.name",
               "id": "p.id"}.get(f.get("field"))
        if not col:
            continue
        if f.get("op") == "empty":
            sql += f" AND ({col} IS NULL OR {col}='' OR {col}='[]')"
        elif f.get("op") == "not":
            sql += f" AND ({col} IS NULL OR instr(fold({col}), ?) = 0)"
            args.append(db.fold(f.get("value", "")))
        else:
            sql += f" AND instr(fold({col}), ?) > 0"
            args.append(db.fold(f.get("value", "")))
    sql += " ORDER BY " + ("p.deleted_at DESC" if trash else "p." + SORTS.get(sort, SORTS["default"]).replace(", ", ", p."))
    rows = [_row(r) for r in db.q(sql, args)]
    run = running_ids()
    for r in rows:
        r["running"] = r["id"] in run
        r["opening"] = r["id"] in _opening
    if tab == "running":
        rows = [r for r in rows if r["running"] or r["opening"]]
    if sort == "status":
        rows.sort(key=lambda r: (not (r["running"] or r["opening"]),))
    return rows


def counts() -> dict:
    d = db.one("SELECT COUNT(*) n, SUM(pinned) p FROM profiles WHERE deleted_at IS NULL") or {}
    t = db.one("SELECT COUNT(*) n FROM profiles WHERE deleted_at IS NOT NULL") or {}
    return {"all": d.get("n") or 0, "pinned": d.get("p") or 0, "running": len(running_ids()), "trash": t.get("n") or 0}


def all_tags() -> list[str]:
    tags: set[str] = set()
    for r in db.q("SELECT tags FROM profiles WHERE deleted_at IS NULL AND tags != '[]'"):
        try:
            tags.update(json.loads(r["tags"]))
        except ValueError:
            pass
    return sorted(tags, key=str.lower)


def _tags(v) -> list[str]:
    if isinstance(v, str):
        v = re.split(r"[,\n]", v)
    out = []
    for t in v or []:
        t = " ".join(str(t).split())[:30]
        if t and t not in out:
            out.append(t)
    return out[:20]


def _group(v) -> int | None:
    try:
        g = int(v)
    except (TypeError, ValueError):
        return None
    return g if db.one("SELECT id FROM groups WHERE id=?", (g,)) else None


def _proxy_id(v, now: str = "") -> str:
    """Mã proxy lạ thì báo lỗi, không coi như không proxy (sẽ lộ IP của máy). now: proxy đang gắn, giữ được cả khi đã xoá khỏi kho."""
    v = str(v or "")
    if v and v != now and not proxies.get(v):
        raise ProfileError("Proxy đã chọn không còn trong kho")
    return v


def create(name: str, engine: str = "chromium", os_key: str = "windows", group_id=None, tags=None, notes: str = "",
           proxy_id: str = "", settings: dict | None = None, template: str = "", cookies: str = "") -> str:
    engine = engine if engine in fp.ENGINES else "chromium"
    if os_key not in fp.OS_CHOICES or engine not in fp.OS_CHOICES[os_key][1]:
        os_key = "windows"
    mod = engines.get(engine)
    proxy_id = _proxy_id(proxy_id)
    if not mod.installed():
        raise ProfileError(f"Chưa tải {fp.ENGINES[engine]}. Tải ở Cài đặt › Trình duyệt" if engine != "chrome" else "Máy chưa có Google Chrome")
    try:
        pid = mod.create(os_key, template)
    except EngineError:
        raise
    except Exception as e:
        raise ProfileError(f"Không tạo được hồ sơ: {e}") from e
    seq = ((db.one("SELECT MAX(seq) m FROM profiles") or {}).get("m") or 0) + 1
    name = " ".join((name or "").split())[:80] or f"Hồ sơ {seq}"
    db.ex("INSERT INTO profiles(id, name, engine, os, group_id, tags, notes, proxy_id, settings, created, seq) "
          "VALUES(?,?,?,?,?,?,?,?,?,?,?)",
          (pid, name, engine, os_key, _group(group_id), json.dumps(_tags(tags), ensure_ascii=False),
           (notes or "")[:2000], proxy_id,
           json.dumps(fp.merged(settings), ensure_ascii=False), time.time(), seq))
    if cookies.strip():
        set_pending_cookies(pid, cookies)
    db.log(f"Tạo hồ sơ {name} ({fp.ENGINES[engine]}, {fp.OS_CHOICES[os_key][0]})", profile_id=pid)
    return pid


def create_bulk(count: int, base: str, engine: str, os_key: str, group_id=None, tags=None, settings=None,
                proxy_ids: list[str] | None = None, start: int = 1) -> list[str]:
    ids = []
    width = max(2, len(str(start + count - 1)))
    settings = {**(settings or {}), "noise_seed": "0"}      # mỗi hồ sơ một kiểu nhiễu, không chép hạt đang chọn cho cả loạt
    for i in range(count):
        px = proxy_ids[i % len(proxy_ids)] if proxy_ids else ""
        ids.append(create(f"{base} {str(start + i).zfill(width)}".strip(), engine, os_key, group_id, tags, "",
                          px, settings))
    return ids


def update(pid: str, **f) -> None:
    p = get(pid)
    if not p:
        raise ProfileError("Không có hồ sơ này")
    sets, args = [], []
    if "name" in f:
        sets.append("name=?")
        args.append(" ".join((f["name"] or "").split())[:80] or p["name"])
    if "group_id" in f:
        sets.append("group_id=?")
        args.append(_group(f["group_id"]))
    if "tags" in f:
        sets.append("tags=?")
        args.append(json.dumps(_tags(f["tags"]), ensure_ascii=False))
    if "notes" in f:
        sets.append("notes=?")
        args.append((f["notes"] or "")[:2000])
    if "proxy_id" in f:
        sets.append("proxy_id=?")
        args.append(_proxy_id(f["proxy_id"], p["proxy_id"]))
    if "settings" in f:
        sets.append("settings=?")
        args.append(json.dumps(fp.clean(f["settings"], p["engine"]), ensure_ascii=False))
    if "pinned" in f:
        sets.append("pinned=?")
        args.append(1 if f["pinned"] else 0)
    if "os" in f and f["os"] in fp.OS_CHOICES and p["engine"] in fp.OS_CHOICES[f["os"]][1] and f["os"] != p["os"]:
        sets.append("os=?")
        args.append(f["os"])
        regenerate(pid, os_key=f["os"])
    if sets:
        db.ex(f"UPDATE profiles SET {', '.join(sets)} WHERE id=?", (*args, pid))


def switch_engine(pid: str, engine: str, os_key: str = "") -> tuple[int, str]:
    """Đổi nhân của hồ sơ đã tạo: giữ tên, nhóm, proxy, ghi chú; chép cookie. Trả (số cookie, lời nhắc)."""
    from . import engine_switch
    p = get(pid)
    if not p or p["deleted_at"]:
        raise ProfileError("Không có hồ sơ này")
    if engine not in fp.ENGINES or engine == p["engine"]:
        raise ProfileError("Chọn trình duyệt khác với trình duyệt đang dùng")
    if not engines.get(engine).installed():
        raise ProfileError(f"Chưa tải {fp.ENGINES[engine]} — vào Cài đặt › Trình duyệt")
    os_key = os_key or p["os"]
    if os_key not in fp.OS_CHOICES or engine not in fp.OS_CHOICES[os_key][1]:
        os_key = "windows"
    _free(pid)
    if is_running(pid):
        raise ProfileError(f"{p['name']} đang mở — đóng trước khi đổi trình duyệt")
    with _lock:
        if pid in _opening or pid in _sessions:
            raise ProfileError(f"{p['name']} đang mở — đóng trước khi đổi trình duyệt")
        _opening.add(pid)                   # giữ chỗ: không ai mở được trong lúc đổi
    try:
        n, warn = engine_switch.switch(p, engine, os_key)
        if engine == "chrome":              # nhân này không dùng proxy, để lại thì không mở được
            db.ex("UPDATE profiles SET proxy_id='' WHERE id=?", (pid,))
    except (EngineError, OSError) as e:
        raise ProfileError(f"Không đổi được trình duyệt, hồ sơ giữ như cũ: {e}") from e
    finally:
        with _lock:
            _opening.discard(pid)
    db.log(f"Đổi {p['name']} từ {fp.ENGINES[p['engine']]} sang {fp.ENGINES[engine]}, chép {n} cookie"
           + (f" ({warn})" if warn else ""), "warn" if warn else "info", pid)
    return n, warn


def _print_file(p: dict):
    return paths.PROFILES / p["id"] / ("fingerprint.json" if p["engine"] == "firefox" else "profile.json")


def has_prev(p: dict) -> bool:
    f = _print_file(p)
    return p["engine"] != "chrome" and f.with_name("truoc_" + f.name).exists()


def _unused(p: dict):
    """File đánh dấu: dấu vân tay hiện tại mới tạo, hồ sơ chưa mở lần nào với nó."""
    return paths.PROFILES / p["id"] / "vantay_chua_mo"


def _print_os(raw: bytes, cur: str) -> str:
    nav = json.loads(raw).get("navigator") or {}
    t = f"{nav.get('platform', '')} {nav.get('user_agent') or nav.get('userAgent') or ''}"
    return next((k for k, w in (("android", "Android"), ("macos", "Mac"), ("windows", "Win"), ("linux", "Linux")) if w in t), cur)


def undo_regen(pid: str) -> None:
    """Về dấu vân tay trước. Cái đang dùng đã mở lần nào thì đổi chỗ (bấm lần nữa = quay lại), chưa mở thì bỏ luôn."""
    p = get(pid)
    if not p or not has_prev(p):
        raise ProfileError("Không có dấu vân tay trước đó")
    if is_running(pid):
        raise ProfileError(f"{p['name']} đang mở — đóng trước khi đổi dấu vân tay")
    f = _print_file(p)
    g = f.with_name("truoc_" + f.name)
    a, b = f.read_bytes(), g.read_bytes()
    f.write_bytes(b)
    if _unused(p).exists():
        g.unlink()
        _unused(p).unlink()
    else:
        g.write_bytes(a)
    db.ex("UPDATE profiles SET os=? WHERE id=?", (_print_os(b, p["os"]), pid))
    db.log(f"Trả lại dấu vân tay trước của {p['name']}", profile_id=pid)


def regenerate(pid: str, template: str = "", os_key: str = "") -> None:
    with _hold(pid):
        _regenerate(pid, template, os_key)


def _regenerate(pid: str, template: str, os_key: str) -> None:
    p = get(pid)
    if not p:
        raise ProfileError("Không có hồ sơ này")
    if is_running(pid):
        raise ProfileError(f"{p['name']} đang mở — đóng trước khi đổi dấu vân tay")
    f = _print_file(p)
    old = f.read_bytes() if f.exists() else b""
    engines.get(p["engine"]).regenerate(pid, os_key or p["os"], template)
    if old and not (_unused(p).exists() and has_prev(p)):   # bấm Tạo mới nhiều lần: vẫn giữ cái tài khoản đã dùng thật
        f.with_name("truoc_" + f.name).write_bytes(old)
    if p["engine"] != "chrome":
        _unused(p).touch()
    db.log(f"Dấu vân tay mới cho {p['name']}", profile_id=pid)


def clone(pid: str, n: int = 1) -> list[str]:
    from . import look
    p = get(pid)
    if not p:
        raise ProfileError("Không có hồ sơ này")
    out = []
    for i in range(max(1, min(50, n))):
        new = db.new_id()
        engines.get(p["engine"]).clone_files(pid, new)
        seq = ((db.one("SELECT MAX(seq) m FROM profiles") or {}).get("m") or 0) + 1
        db.ex("INSERT INTO profiles(id, name, engine, os, group_id, tags, notes, proxy_id, settings, created, seq) "
              "VALUES(?,?,?,?,?,?,?,?,?,?,?)",
              (new, f"{p['name']} (bản sao{'' if n == 1 else ' ' + str(i + 1)})"[:80], p["engine"], p["os"],
               p["group_id"], p["tags"], p["notes"], p["proxy_id"],
               json.dumps({**(p["settings_d"] or {}), "noise_seed": "0"}, ensure_ascii=False), time.time(), seq))
        look.copy(pid, new)
        out.append(new)
    return out


def rename_bulk(ids: list[str], base: str, start: int = 1) -> None:
    width = max(2, len(str(start + len(ids) - 1)))
    for i, pid in enumerate(ids):
        update(pid, name=f"{base} {str(start + i).zfill(width)}".strip())


def trash(ids: list[str]) -> int:
    _free(*ids)
    n = 0
    for pid in ids:
        if is_running(pid):
            close(pid)
        n += db.ex("UPDATE profiles SET deleted_at=? WHERE id=? AND deleted_at IS NULL", (time.time(), pid)) or 0
    return n


def restore(ids: list[str]) -> int:
    return sum(db.ex("UPDATE profiles SET deleted_at=NULL WHERE id=?", (pid,)) or 0 for pid in ids)


def purge(ids: list[str]) -> int:
    _free(*ids)
    n = 0
    for pid in ids:
        if not valid_id(pid) or not db.one("SELECT 1 FROM profiles WHERE id=? AND deleted_at IS NOT NULL", (pid,)):
            continue                      # chỉ xoá hẳn hồ sơ đã ở thùng rác
        if is_running(pid):
            close(pid)
        shutil.rmtree(paths.PROFILES / pid, ignore_errors=True)
        shutil.rmtree(paths.KEPT / pid, ignore_errors=True)
        db.ex("UPDATE accounts SET profile_id='' WHERE profile_id=?", (pid,))      # mật khẩu, 2FA ở lại trang Tài khoản
        db.ex("DELETE FROM avatars WHERE profile_id=?", (pid,))
        n += db.ex("DELETE FROM profiles WHERE id=?", (pid,)) or 0
    return n


def purge_old() -> None:
    old = [r["id"] for r in db.q("SELECT id FROM profiles WHERE deleted_at < ?", (time.time() - TRASH_DAYS * 86400,))]
    if old:
        purge(old)


def clear_cache(pid: str) -> None:
    with _hold(pid):
        if is_running(pid):
            raise ProfileError("Đóng hồ sơ trước khi xoá bộ nhớ đệm")
        d = paths.PROFILES / pid
        for sub in ("Default/Cache", "Default/Code Cache", "Default/GPUCache", "Default/Service Worker/CacheStorage",
                    "GrShaderCache", "ShaderCache", "ud/cache2", "ud/startupCache"):
            shutil.rmtree(d / sub, ignore_errors=True)


def clear_cookies(pid: str) -> None:
    with _hold(pid):
        if is_running(pid):
            raise ProfileError("Đóng hồ sơ trước khi xoá cookie")
        kept = paths.KEPT / pid             # cả dữ liệu nhân cũ, không thì đổi về là cookie hiện lại
        for d in (paths.PROFILES / pid, *(kept.iterdir() if kept.is_dir() else ())):
            _drop_cookies(d)


def _drop_cookies(d) -> None:
    for f in ("Default/Cookies", "Default/Cookies-journal", "Default/Network/Cookies",
              "Default/Network/Cookies-journal", "ud/cookies.sqlite", "ud/cookies.sqlite-wal", "pending_cookies.json"):
        (d / f).unlink(missing_ok=True)


def size_mb(pid: str) -> float:
    total = 0
    for f in (paths.PROFILES / pid).rglob("*"):
        try:
            if f.is_file():
                total += f.stat().st_size
        except OSError:
            pass
    return round(total / 1048576, 1)


# ---------------- cookie nhập lúc mở lần đầu ----------------

def set_pending_cookies(pid: str, text: str) -> int:
    from .cookies import parse
    items = parse(text)
    (paths.PROFILES / pid).mkdir(parents=True, exist_ok=True)
    (paths.PROFILES / pid / "pending_cookies.json").write_text(json.dumps(items), "utf-8")
    return len(items)


# ---------------- mở / đóng ----------------

def running_ids() -> set[str]:
    with _lock:
        dead = [k for k, s in _sessions.items() if not s.alive()]
        for k in dead:
            _sessions.pop(k, None)
        ids = set(_sessions)
    for r in db.q("SELECT id, engine FROM profiles WHERE deleted_at IS NULL"):
        if r["id"] not in ids and engines.get(r["engine"]).running(r["id"]):
            ids.add(r["id"])
    return ids


def is_running(pid: str) -> bool:
    return pid in running_ids()


def session(pid: str) -> engines.Session | None:
    with _lock:
        return _sessions.get(pid)


def open_(pid: str, headless: bool = False, robot: bool = False, app: bool = False) -> engines.Session:
    """robot=True: Quy trình / API mở để điều khiển (chỉ nhân Chrome gốc phân biệt, xem engines/chrome_goc.py).
    app=True: cửa sổ mở ngoài màn hình để ghim vào khung của app (appview.py)."""
    p = get(pid)
    if not p or p["deleted_at"]:
        raise ProfileError("Không có hồ sơ này")
    with _lock:
        if pid in _sessions and _sessions[pid].alive():
            if robot and p["engine"] == "chrome" and not _sessions[pid].endpoint:
                raise ProfileError(f"{p['name']} đang mở tay — đóng lại để robot tự mở")
            return _sessions[pid]
        if pid in _opening:
            raise ProfileError(f"{p['name']} {_why.get(pid) or 'đang mở'}")
        _opening.add(pid)
    try:
        mod = engines.get(p["engine"])
        if not mod.installed():
            raise ProfileError(f"Chưa tải nhân {fp.ENGINES[p['engine']]} — vào Cài đặt › Nhân trình duyệt")
        url = None
        if p["proxy_id"]:
            url = proxies.resolve(p["proxy_id"])
            try:
                proxies.reachable(url)
            except proxies.ProxyDown:
                if (proxies.get(p["proxy_id"]) or {}).get("kind") != "api":
                    raise
                url = proxies.resolve(p["proxy_id"], force=True)
                proxies.reachable(url)
        exts = extensions.paths_for(p)
        kw = {"robot": robot} if p["engine"] == "chrome" else {"app": True} if app else {}
        s = mod.launch(pid, p["settings_d"], url, exts, headless=headless, **kw)
        s.headless = headless
        used[pid] = {"px": p["proxy_id"] or "", "url": url or "", "bad": ""}
        with _lock:
            _sessions[pid] = s
        _unused(p).unlink(missing_ok=True)
        db.ex("UPDATE profiles SET last_run=?, last_ip='', last_country='' WHERE id=?", (time.time(), pid))
        db.log(f"Mở {p['name']}", profile_id=pid)
        threading.Thread(target=_after_open, args=(pid, s, url, p["proxy_id"]), daemon=True).start()
        return s
    except (EngineError, proxies.ProxyError) as e:
        if isinstance(e, proxies.ProxyDown):
            proxies.mark_bad(p["proxy_id"], "Không kết nối được")
        db.log(f"Không mở được {p['name']}: {e}", "error", pid)
        raise ProfileError(str(e)) from e
    finally:
        with _lock:
            _opening.discard(pid)


def _after_open(pid: str, s, url: str | None, px: str = "") -> None:
    """Sau khi mở: nạp cookie chờ sẵn (chỉ Chromium qua CDP), ghi IP ra ngoài (thanh địa chỉ hiện nước)."""
    pend = paths.PROFILES / pid / "pending_cookies.json"
    if pend.exists() and getattr(s, "endpoint", ""):
        try:
            from .cookies import import_cdp
            import_cdp(s.endpoint, json.loads(pend.read_text("utf-8")))
            pend.unlink(missing_ok=True)
        except Exception as e:
            db.log(f"Không nạp được cookie: {e}", "warn", pid)
    for _ in range(2):
        try:
            if url and url.startswith("socks4"):        # không thử được kiểu này từ app
                return
            g = proxies.check(px, url) if px else {"ok": True, **proxies.probe(None)}
            if session(pid) is not s:                    # đã đóng, có khi đã mở lại bằng proxy khác: IP này là của lần trước
                return
            if g["ok"]:
                db.ex("UPDATE profiles SET last_ip=?, last_country=? WHERE id=?", (g["ip"], g["cc"], pid))
                return
        except Exception:
            pass
        time.sleep(4)


# ---------------- proxy của hồ sơ đang chạy ----------------

_miss: dict[str, int] = {}                 # địa chỉ proxy -> số lần liền không nối được


def _look_proxies() -> None:
    """Theo địa chỉ mà trình duyệt đang dùng THẬT: proxy xoay có thể đã sang địa chỉ khác trong khi trình duyệt vẫn ở địa chỉ lúc mở."""
    now: dict[str, list] = {}                            # địa chỉ -> [(hồ sơ, mã proxy)]
    for p in running_ids():
        u = used.get(p) or {}
        px = u.get("px") if u else (get(p) or {}).get("proxy_id")      # chưa có trong used: hồ sơ mở từ lần chạy app trước
        url = u.get("url") or (proxies.get(px) or {}).get("url") if px else ""
        if url:
            now.setdefault(url, []).append((p, px))
    for k in [k for k in _miss if k not in now]:
        _miss.pop(k)
    for url, L in now.items():
        kho = [x for x in map(proxies.get, {px for _, px in L}) if x and x["url"] == url]
        try:
            proxies.reachable(url)
        except proxies.ProxyDown:
            _miss[url] = _miss.get(url, 0) + 1
            if _miss[url] == 2:                          # hụt 1 lần có thể chỉ do mạng chập chờn
                for p, px in L:
                    if p in used:
                        used[p]["bad"] = "Không kết nối được" if kho or not proxies.get(px) else "Proxy đã sang địa chỉ khác, đóng rồi mở lại hồ sơ"
                for x in kho:
                    proxies.mark_bad(x["id"], "Không kết nối được", url)
                    db.log(f"Proxy {proxies.name(x)} mất kết nối", "error")
        else:
            again = _miss.pop(url, 0) >= 2
            for p, _ in L:
                if p in used:
                    used[p]["bad"] = ""
            for x in kho:                                # đang mang dấu lỗi mà cổng vẫn nối được: thử lại, 5 phút một lần
                if again or x["status"] == "bad" and time.time() - (x["checked"] or 0) > 300:
                    proxies.back(x["id"], url)


def watch_proxies() -> None:
    """Proxy chết giữa chừng thì màn trình duyệt phải báo. 30 giây một lần, chỉ nối thử tới cổng proxy, không gọi dịch vụ ngoài."""
    def loop():
        while True:
            time.sleep(8 if 1 in _miss.values() else 30)      # vừa hụt 1 lần: thử lại sớm
            try:
                _look_proxies()
            except Exception as e:      # noqa: BLE001
                print("Xem proxy:", e, flush=True)
    threading.Thread(target=loop, daemon=True, name="proxy-watch").start()


def close(pid: str, only=None) -> bool:
    """only: chỉ đóng đúng phiên này (đã đóng rồi mở lại thì thôi). True = đã đóng."""
    from . import leases, notices
    with leases._lock:
        _free(pid)
        if only is not None and session(pid) is not only:
            return False
        if mine := pid not in _closing:
            _closing.add(pid)
    if not mine:                            # nơi khác đang đóng: chờ nó xong
        for _ in range(200):
            if pid not in _closing:
                break
            time.sleep(0.1)
        return True
    try:
        _close(pid)
    finally:
        _closing.discard(pid)
        notices.clear(pid)
    return True


def _close(pid: str) -> None:
    with _lock:
        s = _sessions.pop(pid, None)
    p = get(pid)
    if s:
        s.stop()
    elif p and p["engine"] == "chrome":
        engines.get("chrome").dong(pid)
    else:
        from .engines import chromium
        if chromium.running(pid):
            _close_external(pid)
    if p:
        db.log(f"Đóng {p['name']}", profile_id=pid)


def _close_external(pid: str) -> None:
    """Hồ sơ Chromium mở từ lần chạy app trước: đóng qua cổng CDP trong DevToolsActivePort."""
    f = paths.PROFILES / pid / "DevToolsActivePort"
    try:
        port = int(f.read_text().splitlines()[0])
        import urllib.request
        ws = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{port}/json/version", timeout=3).read())
        from websockets.sync.client import connect
        with connect(ws["webSocketDebuggerUrl"], open_timeout=3, max_size=None) as c:
            c.send(json.dumps({"id": 1, "method": "Browser.close"}))
        for _ in range(50):
            if not engines.get("chromium").running(pid):
                return
            time.sleep(0.1)
    except Exception:
        pass
    _kill_external(pid)


def _kill_external(pid: str) -> None:
    """App bị tắt ngang lúc hồ sơ đang khởi động: trình duyệt còn đó mà không có cổng để gọi. Tắt đúng tiến trình của hồ sơ này."""
    import subprocess
    cmd = ("Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { $_.CommandLine -like '*" + pid + "*' -and $_.CommandLine -notlike '*--type=*' } "
           "| ForEach-Object { taskkill /PID $_.ProcessId /T /F }")
    try:
        subprocess.run(["powershell", "-NoProfile", "-Command", cmd], capture_output=True, timeout=20, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, subprocess.SubprocessError):
        pass


def close_all() -> list[str]:
    """Đóng hết, trừ hồ sơ app khác đang mượn. Trả các hồ sơ bỏ qua."""
    left = []
    for pid in list(running_ids()):
        try:
            close(pid)
        except ProfileBusy:
            left.append(pid)
    return left


def endpoint(pid: str) -> str:
    """Địa chỉ CDP của hồ sơ Chromium đang chạy (cả khi mở từ lần chạy app trước)."""
    s = session(pid)
    if s and s.endpoint and s.engine != "firefox":
        # SDK trả ws://127.0.0.1:port/devtools/browser/…; danh sách tab, ảnh trang cần địa chỉ http cùng cổng
        m = re.match(r"wss?://([^/]+)/", s.endpoint)
        return f"http://{m.group(1)}" if m else s.endpoint
    p = get(pid)
    if not p or p["engine"] not in ("chromium", "chrome") or not is_running(pid):
        return ""
    try:
        port = int((paths.PROFILES / pid / "DevToolsActivePort").read_text().splitlines()[0])
        return f"http://127.0.0.1:{port}"
    except (OSError, ValueError, IndexError):
        return ""
