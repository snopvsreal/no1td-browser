"""Đổi nhân của hồ sơ đã tạo. Mỗi nhân lưu dữ liệu một kiểu nên không dùng chung thư mục: dữ liệu nhân cũ cất nguyên ở
kept/<id>/<nhân>/, đổi về thì lấy lại (cả dấu vân tay). Cookie được chép sang nhân mới.
Bất biến: kept/<id>/<nhân đang ghi trong CSDL> không bao giờ tồn tại. Thấy nó = lần đổi trước bị ngắt giữa chừng -> recover()."""
from __future__ import annotations

import json
import shutil
import sqlite3
import tempfile
import time
from pathlib import Path

from . import cookies, db, engines, fp, paths
from .engines import EngineError

# mở ngầm chỉ để đọc / ghi cookie: không tên miền nào phân giải được nên không trang nào được tải
_OFFLINE = '--host-resolver-rules="MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"'
_DOING = "switch.json"


def _move(src: Path, dst: Path) -> None:
    """Đổi chỗ thư mục; trình duyệt vừa đóng có thể còn giữ file vài giây."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    for k in range(20):
        try:
            src.rename(dst)
            return
        except PermissionError:
            if k == 19:
                raise EngineError("Windows còn giữ file của hồ sơ, đợi vài giây rồi thử lại") from None
            time.sleep(0.5)


def _silent(pid: str, engine: str):
    s = fp.merged({"tz": "real", "lang": "custom", "lang_value": "vi-VN", "geo": "block", "webrtc": "off", "args": _OFFLINE})
    return engines.get(engine).launch(pid, s, None, [], headless=True)


def _stop(sess) -> None:
    try:                                    # đóng êm để cookie được ghi xuống đĩa
        cookies._cdp(sess.endpoint, "Browser.close")
        end = time.time() + 10
        while sess.alive() and time.time() < end:
            time.sleep(0.2)
    except Exception:
        pass
    sess.stop()


def read_cookies(pid: str, engine: str) -> list[dict]:
    return [{**c, "hostOnly": not c["domain"].startswith(".")} for c in _read(pid, engine)]


def _read(pid: str, engine: str) -> list[dict]:
    d = paths.PROFILES / pid
    if engine == "firefox":
        return _firefox_cookies(d / "ud" / "cookies.sqlite")
    if not (d / "Default").is_dir():        # chưa mở lần nào
        return []
    want = _on_disk(d)                      # đếm trước, lúc chạy file bị khoá
    sess = _silent(pid, engine)
    try:
        rows, end = cookies.export_cdp(sess.endpoint), time.time() + 10
        while len(rows) < want and time.time() < end:       # lần mở thứ 2 của hồ sơ, nhân nạp cookie trễ ~1 giây
            time.sleep(0.5)
            rows = cookies.export_cdp(sess.endpoint)
        if want and not rows:
            raise EngineError("trình duyệt cũ chưa nạp được cookie, thử lại sau vài giây")
    finally:
        _stop(sess)
    return [x for x in (cookies._one(c) for c in rows if not c.get("partitionKey")) if x]


def _on_disk(d: Path) -> int:
    """Số cookie còn hạn trên đĩa (chỉ đếm, giá trị đã mã hoá). Không đọc được thì 0."""
    f = d / "Default" / "Network" / "Cookies"
    f = f if f.is_file() else d / "Default" / "Cookies"
    try:
        with tempfile.TemporaryDirectory(dir=paths.DATA) as t:
            shutil.copy2(f, Path(t) / "c")
            con = sqlite3.connect(Path(t) / "c")
            try:            # giờ Chromium = micro giây từ 1601
                return con.execute("SELECT COUNT(*) FROM cookies WHERE is_persistent=1 AND expires_utc > ?",
                                   (int((time.time() + 60 + 11644473600) * 1e6),)).fetchone()[0]
            finally:
                con.close()
    except (OSError, sqlite3.Error):
        return 0


def _firefox_cookies(f: Path) -> list[dict]:
    if not f.is_file():
        return []
    with tempfile.TemporaryDirectory(dir=paths.DATA) as t:      # đọc trên bản chép, kèm phần chưa gộp (-wal)
        for x in (f, f.with_name(f.name + "-wal")):
            if x.is_file():
                shutil.copy2(x, Path(t) / x.name)
        con = sqlite3.connect(Path(t) / f.name)
        try:
            rows = con.execute("SELECT name, value, host, path, expiry, isSecure, isHttpOnly, sameSite FROM moz_cookies "
                               "WHERE originAttributes=''").fetchall()
        finally:
            con.close()
    out = []
    for name, value, host, path, exp, sec, http, same in rows:
        exp = exp / 1000 if exp and exp > 1e11 else exp         # Firefox mới ghi mili giây
        c = cookies._one({"name": name, "value": value, "domain": host, "path": path, "expires": exp, "secure": sec,
                          "httpOnly": http, "sameSite": {0: "none", 1: "lax", 2: "strict"}.get(same, "") if sec or same else ""})
        if c and (not c.get("expires") or c["expires"] > time.time()):
            out.append(c)
    return out


def _new_dir(pid: str, engine: str, os_key: str) -> None:
    kept = paths.KEPT / pid / engine
    if kept.is_dir():
        _move(kept, paths.PROFILES / pid)
        return
    (paths.PROFILES / pid).mkdir(parents=True)
    if engine != "chrome":
        engines.get(engine).regenerate(pid, os_key)


def recover(pid: str, engine: str) -> None:
    """Lần đổi trước bị ngắt trước khi ghi CSDL: trả thư mục của nhân đang ghi trong CSDL về chỗ cũ."""
    kept, cur = paths.KEPT / pid / engine, paths.PROFILES / pid
    if not kept.is_dir():
        return
    if cur.is_dir():
        try:
            to = json.loads((paths.KEPT / pid / _DOING).read_text("utf-8"))["to"]
        except (OSError, ValueError, KeyError):
            to = ""
        if to in fp.ENGINES and to != engine and not (paths.KEPT / pid / to).exists():
            _move(cur, paths.KEPT / pid / to)
        else:
            _move(cur, paths.KEPT / pid / f"la-{int(time.time())}")
    _move(kept, cur)
    (paths.KEPT / pid / _DOING).unlink(missing_ok=True)


def recover_all() -> None:
    if not paths.KEPT.is_dir():
        return
    for d in paths.KEPT.iterdir():
        p = db.one("SELECT engine FROM profiles WHERE id=?", (d.name,)) if d.is_dir() else None
        if p:
            try:
                recover(d.name, p["engine"])
            except Exception as e:
                db.log(f"Không khôi phục được lần đổi trình duyệt dở dang: {e}", "error", d.name)


def switch(p: dict, engine: str, os_key: str) -> tuple[int, str]:
    """Hồ sơ phải đang đóng, đã giữ chỗ (profiles.switch_engine lo). Trả (số cookie chép sang, lời nhắc)."""
    pid, old = p["id"], p["engine"]
    recover(pid, old)
    warn = ""
    if engines.get(old).installed():
        items = read_cookies(pid, old)              # đọc lỗi thì dừng ở đây, chưa chuyển gì
    else:
        items, warn = [], f"chưa chép được cookie vì {fp.ENGINES[old]} không còn trên máy"
    cur, kept = paths.PROFILES / pid, paths.KEPT / pid
    kept.mkdir(parents=True, exist_ok=True)
    (kept / _DOING).write_text(json.dumps({"from": old, "to": engine}), "utf-8")
    back = (kept / engine).is_dir()
    try:
        if cur.is_dir():
            _move(cur, kept / old)
        else:
            (kept / old).mkdir()
        _new_dir(pid, engine, os_key)
        db.ex("UPDATE profiles SET engine=?, os=? WHERE id=?", (engine, os_key, pid))
    except Exception:
        if (kept / old).is_dir():
            if cur.is_dir():
                if back:
                    _move(cur, kept / engine)
                else:
                    shutil.rmtree(cur, ignore_errors=True)
            _move(kept / old, cur)
        (kept / _DOING).unlink(missing_ok=True)
        raise
    (kept / _DOING).unlink(missing_ok=True)
    if not items:
        return 0, warn
    if engine == "firefox":                         # Firefox không nhận cookie từ ngoài khi đang đóng: nạp ở lần mở kế
        (cur / "pending_cookies.json").write_text(json.dumps(items), "utf-8")
        return len(items), warn
    try:
        sess = _silent(pid, engine)
        try:
            n = cookies.import_cdp(sess.endpoint, items)
        finally:
            _stop(sess)
        return n, warn
    except Exception as e:
        return 0, f"chưa chép được cookie: {e}"
