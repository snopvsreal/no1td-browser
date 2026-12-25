"""App khác (dytool…) mượn hồ sơ để làm việc tự động: 1 hồ sơ 1 việc một lúc, đang mượn thì không ai đóng / xoá / đổi được.

acquire giữ chỗ rồi mới mở trình duyệt; app mượn gọi renew đều đặn; release trả lại. App mượn tắt ngang: tiến trình của nó chết là thu hồi ngay."""
from __future__ import annotations

import sys
import threading
import time
import uuid

from . import db, profiles
from .profiles import ProfileBusy, ProfileError

TTL, TTL_MIN, TTL_MAX = 90, 15, 600
GRACE = 300                                 # hết hạn mà tiến trình mượn còn sống (máy đang nghẽn): chờ thêm
VIEWS = ("hidden", "headless", "window")    # hidden: cửa sổ thật ở ngoài màn hình, đưa vào khung của app lúc nào cũng được

_L: dict[str, dict] = {}                    # hồ sơ -> lần mượn
_done: dict[str, float] = {}                # mã lần mượn đã trả: gọi release lặp lại vẫn là xong
_lock = threading.RLock()
_frozen = ""                                # đang áp bản cập nhật / đang thoát: không cho mượn mới


class LeaseGone(ProfileError):
    pass


def _k32():
    import ctypes
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.OpenProcess.restype = ctypes.c_void_p
    k.WaitForSingleObject.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
    k.CloseHandle.argtypes = [ctypes.c_void_p]
    return k


def _proc(pid: int):
    """Giữ tay nắm tiến trình chứ không giữ số: số tiến trình được Windows dùng lại."""
    if sys.platform != "win32" or pid <= 0:
        return None
    return _k32().OpenProcess(0x00100000, False, pid) or None


def _dead(h) -> bool:
    return bool(h) and _k32().WaitForSingleObject(h, 0) == 0


def _drop(pid: str, x: dict) -> None:
    """Gỡ khỏi sổ (gọi khi đang giữ khoá)."""
    if _L.get(pid) is x:
        _L.pop(pid)
    _done[x["id"]] = time.time()
    for k in list(_done)[:-500]:
        _done.pop(k, None)
    h, x["proc"] = x["proc"], None
    if h:
        _k32().CloseHandle(h)
    from . import notices
    threading.Thread(target=notices.drop_lease, args=(pid, x["id"]), daemon=True).start()


def get(pid: str) -> dict | None:
    with _lock:
        x = _L.get(pid)
        return public(x) if x else None


def public(x: dict) -> dict:
    return {k: x[k] for k in ("app", "why", "since", "view", "opened")} | {"profile": x["pid"], "expires": x["exp"]}


def held(pid: str) -> bool:
    return pid in _L


def all_() -> list[dict]:
    with _lock:
        return [public(x) for x in _L.values()]


def _text(x: dict) -> str:
    return f"{x['app']} đang dùng hồ sơ này" + (f" ({x['why']})" if x["why"] else "")


def check(pid: str) -> None:
    """Gọi trước mọi việc làm đứt phiên của hồ sơ."""
    x = _L.get(pid)
    if x:
        raise ProfileBusy(_text(x))


def summary() -> str:
    xs = all_()
    if not xs:
        return ""
    return f"{xs[0]['app']} đang dùng " + ((profiles.get(xs[0]["profile"]) or {}).get("name", "1 hồ sơ") if len(xs) == 1 else f"{len(xs)} hồ sơ")


def freeze(why: str) -> bool:
    """Chặn mượn mới. False = đang có hồ sơ được mượn."""
    global _frozen
    with _lock:
        if why and _L:
            return False
        _frozen = why
        return True


def force_freeze(why: str) -> None:
    """Người dùng chọn thoát hẳn app: bỏ hết lần mượn, không nhận thêm."""
    global _frozen
    with _lock:
        _frozen = why
        for p, x in list(_L.items()):
            _drop(p, x)


def _in_use(pid: str) -> str:
    from . import backup, mirror, rpa
    from .flow import picker, recorder
    if rpa.using(pid):
        return "Quy trình tự động đang chạy trên hồ sơ này"
    if recorder.get(pid) or pid in picker._now:
        return "Hồ sơ này đang được ghi thao tác"
    if mirror.using(pid):
        return "Hồ sơ này đang bật đồng bộ thao tác"
    if backup.job.get("state") == "running":
        return "Đang sao lưu hoặc khôi phục dữ liệu"
    return ""


def acquire(pid: str, app: str, why: str = "", ttl: int = TTL, proc: int = 0, view: str = "hidden", key: str = "") -> dict:
    """key: app mượn tự đặt cho mỗi lần xin. Gọi lại đúng key (lần trước mất phản hồi) thì nhận lại đúng lần mượn đó."""
    p = profiles.get(pid)
    if not p or p["deleted_at"]:
        raise ProfileError("Không có hồ sơ này")
    if p["engine"] != "chromium":
        raise ProfileError("Chỉ mượn được hồ sơ no1tdChromium")
    if view not in VIEWS:
        raise ProfileError("view phải là hidden, headless hoặc window")
    now, ttl = time.time(), max(TTL_MIN, min(TTL_MAX, int(ttl or TTL)))
    x = {"id": uuid.uuid4().hex, "pid": pid, "app": " ".join(str(app).split())[:40] or "App khác", "why": " ".join(str(why).split())[:120],
         "ttl": ttl, "since": now, "exp": now + 180, "view": view, "opened": False, "proc": None, "key": str(key)[:80], "res": None}
    while pid in profiles._closing and time.time() < now + 15:      # vừa được trả, đang đóng dở
        time.sleep(0.1)
    with _lock:
        if _frozen:
            raise ProfileBusy(_frozen)
        old = _L.get(pid)
        if old and key and old["key"] == str(key)[:80] and old["res"]:
            old["exp"] = now + old["ttl"]
            return {**old["res"], "expires": old["exp"]}
        check(pid)
        if pid in profiles._closing:
            raise ProfileBusy("Hồ sơ này đang đóng, thử lại sau vài giây")
        if proc:
            x["proc"] = _proc(int(proc))
            if not x["proc"]:
                raise ProfileError("Không thấy tiến trình của app mượn")
        _L[pid] = x                         # giữ chỗ trước, rồi mới xem ai đang dùng: 2 bên cùng xin thì không bên nào lọt
    try:
        busy = _in_use(pid)
        if busy:
            raise ProfileBusy(busy)
        if (profiles.get(pid) or {}).get("deleted_at"):
            raise ProfileError("Hồ sơ vừa bị chuyển vào thùng rác")
        was = profiles.is_running(pid)
        if not was:
            x["opened"] = True
            if view == "hidden":
                from . import native_ui
                with native_ui.launching():
                    s = profiles.open_(pid, app=True)
            else:
                s = profiles.open_(pid, headless=view == "headless", robot=True)
            s.for_lease = True                  # mở cho việc mượn: lần mượn cuối cùng trả thì đóng
        s = profiles.session(pid)
        x["session"] = s if getattr(s, "for_lease", False) else None
        ep = ""
        for _ in range(60):
            ep = profiles.endpoint(pid)
            if ep:
                break
            time.sleep(0.1)
        if not ep:
            raise ProfileError("Không nối được với trình duyệt của hồ sơ này")
        from .cdp import browser_ws
        ws = browser_ws(ep)
        from . import appview
        with _lock:
            if _L.get(pid) is not x:
                raise LeaseGone("Lần mượn đã bị thu hồi lúc đang mở")
            x["exp"] = time.time() + ttl
            x["res"] = {"lease": x["id"], "profile": pid, "engine": p["engine"], "http": ep, "ws": ws, "opened": x["opened"], "viewed": appview.has(pid),
                        "headless": bool(getattr(profiles.session(pid), "headless", False)), "ttl": ttl, "expires": x["exp"]}
    except BaseException:
        with _lock:
            _drop(pid, x)
        if x.get("session"):
            _finish(pid, x, False)
        raise
    db.log(f"{x['app']} mượn {p['name']}" + (f": {x['why']}" if x["why"] else ""), profile_id=pid)
    return x["res"]


def _find(lid: str) -> dict | None:
    return next((x for x in _L.values() if x["id"] == lid), None)


def renew(lid: str, ttl: int = 0, why: str | None = None) -> dict:
    with _lock:
        x = _find(lid)
        if not x:
            raise LeaseGone("Lần mượn này đã hết hạn hoặc đã trả")
        if ttl:
            x["ttl"] = max(TTL_MIN, min(TTL_MAX, int(ttl)))
        if why is not None:
            x["why"] = " ".join(str(why).split())[:120]
        x["exp"] = time.time() + x["ttl"]
        pid, exp = x["pid"], x["exp"]
    return {"expires": exp, "running": profiles.is_running(pid)}


def release(lid: str, keep_open: bool = False) -> dict:
    with _lock:
        x = _find(lid)
        if not x:
            if lid in _done:
                return {"released": True, "closed": False}
            raise LeaseGone("Không có lần mượn này")
        _drop(x["pid"], x)
    return {"released": True, "closed": _finish(x["pid"], x, keep_open)}


def _finish(pid: str, x: dict, keep_open: bool) -> bool:
    """Trả xong: đóng trình duyệt nếu chính lần mượn này mở ra và không còn ai cần tới."""
    from . import appview, rpa
    s = x.get("session")
    if not s or profiles.session(pid) is not s or not s.alive():
        return False
    if appview.has(pid) or rpa.using(pid):
        return False
    if keep_open:
        s.for_lease = False
        if x["view"] == "hidden":           # cửa sổ ở ngoài màn hình: không đưa vào app thì không ai thấy
            appview.show(pid)
        return False
    try:
        return profiles.close(pid, only=s)
    except ProfileBusy:                     # vừa có người mượn tiếp: lần mượn đó lo đóng
        return False


def sweep() -> None:
    now = time.time()
    with _lock:
        gone = [(p, x) for p, x in _L.items() if _dead(x["proc"]) or now > x["exp"] + (GRACE if x["proc"] else 0)]
        for p, x in gone:
            _drop(p, x)
    for p, x in gone:
        db.log(f"{x['app']} không trả {(profiles.get(p) or {}).get('name', 'hồ sơ')}, app tự thu hồi", "warn", p)
        _finish(p, x, False)


def watch() -> None:
    def loop():
        while True:
            time.sleep(3)
            try:
                sweep()
                from . import notices
                notices.sweep()
            except Exception as e:      # noqa: BLE001
                print("Mượn hồ sơ:", e, flush=True)
    threading.Thread(target=loop, daemon=True, name="leases").start()
