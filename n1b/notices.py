"""Dải thông báo trên đầu tab trình duyệt do app khác gửi (vd dytool: bản dịch câu hỏi xác minh). Vẽ bằng giao diện của app,
nằm giữa thanh địa chỉ và trang; không chèn gì vào trang web. Người dùng bấm nút thì app gửi đọc lại qua wait()."""
from __future__ import annotations

import asyncio
import threading
import time

TTL, TTL_MAX = 600, 3600
LEVELS = ("info", "warn", "ok", "err")
_N: dict[str, dict[str, dict]] = {}         # hồ sơ -> {mã: dải}
_P: dict[tuple, dict] = {}                  # (hồ sơ, mã) -> nút vừa bấm, chờ app gửi đọc
_lock = threading.Lock()


def _line(s, n: int) -> str:
    return " ".join(str(s or "").split())[:n]


def _live(pid: str) -> list[dict]:
    now = time.time()
    d = _N.get(pid, {})
    for k in [k for k, x in d.items() if now > x["exp"]]:
        d.pop(k)
    return [{k: v for k, v in x.items() if k not in ("exp", "lease")} for x in d.values()]


def push(pid: str) -> bool:
    """Gửi lại cho mọi tab của hồ sơ. True = có tab đang mở để hiện."""
    from . import appview
    with _lock:
        rows = _live(pid)
    return appview.tell(pid, t="notice", rows=rows)


def put(pid: str, d: dict) -> dict:
    """{id, text, detail, app, level, buttons: [{id, label}], ttl, lease}. Cùng id = thay, text rỗng = gỡ.
    lease: mã lần mượn, trả hồ sơ thì dải tự gỡ."""
    nid, text = _line(d.get("id") or "main", 60), _line(d.get("text"), 300)
    with _lock:
        rows = _N.setdefault(pid, {})
        old = rows.get(nid)
        if not text:
            rows.pop(nid, None)
        else:
            btn = [{"id": _line(b.get("id"), 40), "label": _line(b.get("label"), 40)} for b in (d.get("buttons") or [])[:3]
                   if isinstance(b, dict) and _line(b.get("id"), 40) and _line(b.get("label"), 40)]
            n = {"id": nid, "text": text, "detail": str(d.get("detail") or "").strip()[:1000], "app": _line(d.get("app"), 40),
                 "level": d.get("level") if d.get("level") in LEVELS else "info", "buttons": btn, "lease": _line(d.get("lease"), 40)}
            if len(rows) >= 3 and nid not in rows:
                rows.pop(next(iter(rows)))
            n["exp"] = time.time() + max(10, min(TTL_MAX, int(d.get("ttl") or TTL)))
            rows[nid] = n
            same = old and all(old[k] == n[k] for k in ("text", "detail", "buttons", "lease"))
            n["rev"] = old["rev"] if same else time.time_ns() // 1000000
            if not same:
                _P.pop((pid, nid), None)            # nội dung mới: lần bấm cũ không tính nữa
    return {"id": nid, "shown": push(pid)}


def press(pid: str, nid: str, button: str, rev: int) -> bool:
    """Người dùng bấm nút của dải, hoặc dấu ✕ (button = close: dải ẩn đi)."""
    with _lock:
        x = _N.get(pid, {}).get(nid)
        if not x or time.time() > x["exp"] or rev != x["rev"] or button != "close" and button not in [b["id"] for b in x["buttons"]]:
            return False
        _P[(pid, nid)] = {"id": nid, "button": button, "rev": rev, "at": time.time()}
        if button == "close":
            _N[pid].pop(nid, None)
    if button == "close":
        push(pid)
    return True


async def wait(pid: str, nid: str = "main", sec: float = 0) -> dict | None:
    """Nút vừa bấm (đọc xong thì xoá). Chờ tối đa sec giây, không chiếm luồng của máy chủ."""
    end = time.time() + max(0, min(25, sec))
    while True:
        with _lock:
            x = _P.pop((pid, nid), None)
        if x or time.time() >= end:
            return x
        await asyncio.sleep(0.15)


def rows(pid: str) -> list[dict]:
    with _lock:
        return _live(pid)


def clear(pid: str) -> None:
    with _lock:
        _N.pop(pid, None)
        for k in [k for k in _P if k[0] == pid]:
            _P.pop(k)


def drop_lease(pid: str, lease: str) -> None:
    with _lock:
        gone = [k for k, x in _N.get(pid, {}).items() if x["lease"] == lease]
        for k in gone:
            _N[pid].pop(k)
            _P.pop((pid, k), None)
    if gone:
        push(pid)


def sweep() -> None:
    """Dải hết hạn: gỡ khỏi tab."""
    now = time.time()
    with _lock:
        old = [p for p, d in _N.items() if any(now > x["exp"] for x in d.values())]
        for k in [k for k in _P if now - _P[k]["at"] > 300]:
            _P.pop(k)
    for p in old:
        push(p)
