"""CDP tối giản (websockets đồng bộ): dùng cho đồng bộ thao tác, quản lý tab, RPA, cookie.
Chỉ dùng lệnh Input.* / Target.* / Page.* — KHÔNG chèn script vào trang (trang đọc được)."""
from __future__ import annotations

import itertools
import json
import threading
import urllib.request

from websockets.sync.client import connect


class CdpError(RuntimeError):
    pass


def browser_ws(endpoint: str) -> str:
    """endpoint = http://127.0.0.1:port hoặc ws://… -> ws của trình duyệt."""
    if endpoint.startswith("ws"):
        return endpoint
    with urllib.request.urlopen(endpoint.rstrip("/") + "/json/version", timeout=5) as r:
        return json.loads(r.read())["webSocketDebuggerUrl"]


class Cdp:
    def __init__(self, endpoint: str):
        self.http = endpoint.rstrip("/") if endpoint.startswith("http") else ""
        self.ws = connect(browser_ws(endpoint), max_size=64 * 1024 * 1024, open_timeout=8)
        self._id = itertools.count(1)
        self._wait: dict[int, list] = {}
        self._lock = threading.Lock()
        self.handlers: list = []
        self.alive = True
        threading.Thread(target=self._read, daemon=True, name="cdp-read").start()

    def _read(self):
        try:
            for raw in self.ws:
                m = json.loads(raw)
                if "id" in m:
                    w = self._wait.pop(m["id"], None)
                    if w:
                        w[1] = m
                        w[0].set()
                else:
                    for h in list(self.handlers):
                        try:
                            h(m)
                        except Exception:
                            pass
        except Exception:
            pass
        self.alive = False
        for w in list(self._wait.values()):
            w[0].set()

    def send(self, method: str, params: dict | None = None, session: str | None = None, timeout: float = 15):
        i = next(self._id)
        ev = threading.Event()
        slot = [ev, None]
        self._wait[i] = slot
        msg = {"id": i, "method": method, "params": params or {}}
        if session:
            msg["sessionId"] = session
        with self._lock:
            self.ws.send(json.dumps(msg))
        if not ev.wait(timeout) or slot[1] is None:
            self._wait.pop(i, None)
            raise CdpError(f"{method}: không trả lời")
        if "error" in slot[1]:
            raise CdpError(f"{method}: {slot[1]['error'].get('message')}")
        return slot[1].get("result", {})

    def fire(self, method: str, params: dict | None = None, session: str | None = None):
        """Gửi không chờ trả lời (sự kiện chuột / phím)."""
        msg = {"id": next(self._id), "method": method, "params": params or {}}
        if session:
            msg["sessionId"] = session
        with self._lock:
            self.ws.send(json.dumps(msg))

    def pages(self) -> list[dict]:
        """Các tab, tab đang xem đứng đầu. Target.getTargets xếp theo lúc tạo (tab cũ nhất trước), chỉ /json/list
        mới xếp theo lần dùng gần nhất."""
        rows = [t for t in self.send("Target.getTargets")["targetInfos"] if t["type"] == "page"]
        if self.http and len(rows) > 1:
            try:
                with urllib.request.urlopen(self.http + "/json/list", timeout=3) as r:
                    at = {t["id"]: k for k, t in enumerate(json.loads(r.read()))}
                rows.sort(key=lambda t: at.get(t["targetId"], 999))
            except (OSError, ValueError):
                pass
        return rows

    def attach(self, target_id: str) -> str:
        return self.send("Target.attachToTarget", {"targetId": target_id, "flatten": True})["sessionId"]

    def close(self):
        self.alive = False
        try:
            self.ws.close()
        except Exception:
            pass
