"""Nhìn vào hồ sơ đang chạy: ảnh trang đang mở, danh sách tab, đưa cửa sổ lên trước.
Ảnh chỉ nằm trong bộ nhớ, đóng hồ sơ là mất; tắt được ở Cài đặt (previews). Không chèn script vào trang."""
from __future__ import annotations

import json
import re
import threading
import time
import urllib.request
from urllib.parse import urlsplit

from . import db, profiles

SHOT_TTL = 10
_shots: dict[str, tuple[float, bytes]] = {}
_locks: dict[str, threading.Lock] = {}
_guard = threading.Lock()


def previews_on() -> bool:
    return bool(db.get("previews", True))


def _json(ep: str, path: str):
    with urllib.request.urlopen(ep.rstrip("/") + path, timeout=3) as r:
        return json.loads(r.read())


def _pages(ep: str) -> list[dict]:
    if not ep.startswith("http"):
        return []
    # bỏ trang ngầm của tiện ích và hộp nội bộ của trình duyệt: chúng cũng mang type "page"
    return [t for t in _json(ep, "/json/list") if t.get("type") == "page" and re.match(
        r"(https?|file|about|data|blob|view-source):|chrome://(newtab|new-tab-page|no1td|shardx|settings|extensions|downloads|history)", t.get("url") or "")]


def tabs(pid: str) -> list[dict]:
    ep = profiles.endpoint(pid)
    if not ep:
        return []
    try:
        rows = _pages(ep)
    except Exception:
        return []
    return [{"id": t["id"], "title": t.get("title") or t.get("url") or "Tab mới",
             "host": urlsplit(t.get("url") or "").hostname or "", "icon": ""} for t in rows[:30]]


def tab_act(pid: str, tab: str, act: str) -> None:
    if not re.fullmatch(r"[0-9A-Fa-f]{32}", tab) or act not in ("activate", "close"):
        raise RuntimeError("Tab không hợp lệ")
    ep = profiles.endpoint(pid)
    if not ep.startswith("http"):
        raise RuntimeError("Hồ sơ không còn chạy")
    try:
        urllib.request.urlopen(f"{ep.rstrip('/')}/json/{act}/{tab}", timeout=3).read()
    except Exception as e:
        raise RuntimeError("Tab này đã đóng") from e


def can_shot(p: dict) -> bool:
    return bool(previews_on() and p.get("engine") != "firefox" and profiles.endpoint(p["id"]))


def shot(pid: str) -> tuple[bytes, str] | None:
    """Ảnh tab đang xem (JPEG), nhớ 10 giây. Không chụp được thì trả ảnh cũ nếu còn."""
    if not previews_on():
        return None
    with _guard:
        lk = _locks.setdefault(pid, threading.Lock())
    with lk:
        old = _shots.get(pid)
        if old and time.time() - old[0] < SHOT_TTL:
            return old[1], "image/jpeg"
        ep = profiles.endpoint(pid)
        if not ep:
            _shots.pop(pid, None)
            return None
        try:
            import base64
            from .cdp import Cdp
            pg = _pages(ep)
            if not pg:
                return None
            c = Cdp(pg[0]["webSocketDebuggerUrl"])
            try:
                d = c.send("Page.captureScreenshot", {"format": "jpeg", "quality": 55, "optimizeForSpeed": True}, timeout=5)
            finally:
                c.close()
            img = base64.b64decode(d["data"])
            _shots[pid] = (time.time(), img)
            return img, "image/jpeg"
        except Exception:                       # cửa sổ thu nhỏ thì trình duyệt không vẽ -> giữ ảnh gần nhất
            return (old[1], "image/jpeg") if old else None


def forget(alive: set[str]) -> None:
    for k in [k for k in _shots if k not in alive]:
        _shots.pop(k, None)


def focus(pid: str) -> bool:
    from . import appview, winarrange
    if appview.raise_(pid):
        return True
    h = winarrange.main_window(pid)
    if h:
        winarrange.focus(h)
    return bool(h)
