"""Firefox (Camoucat) trong khung của app: cửa sổ thật ghim vào khung như nhân no1tdBrowser, thanh tab + thanh địa chỉ của
Firefox nằm ngoài vùng hiện, app dùng thanh của mình. Điều khiển qua Playwright ở đúng luồng của phiên (engines/firefox.py),
nên chỉ dùng được với hồ sơ do chính app đang mở.
"""
from __future__ import annotations

import asyncio
import ctypes
import re
import subprocess
import sys
import threading
import time
from ctypes import wintypes as W
from pathlib import Path

from . import native_pane as np, page_menu, profiles
from .engines.firefox import HOME
from .fp import urls

BAR = 85                                        # điểm ảnh ở 100 %: thanh tab + thanh địa chỉ của Firefox (cỡ chữ, mật độ khoá ở firefox.py)
_PID_RE = re.compile(r"profiles[\\/]+([0-9a-f]{32})", re.I)
_cmd: dict[int, tuple[int, str]] = {}           # tiến trình -> (lúc bắt đầu, hồ sơ); Windows dùng lại mã tiến trình


class _US(ctypes.Structure):
    _fields_ = [("n", W.USHORT), ("max", W.USHORT), ("buf", ctypes.c_void_p)]


def _profile_of(proc: int) -> str:
    """Hồ sơ mà tiến trình đang chạy (thư mục hồ sơ nằm trong dòng lệnh)."""
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.OpenProcess.restype, k.OpenProcess.argtypes = W.HANDLE, [W.DWORD, W.BOOL, W.DWORD]
    k.CloseHandle.argtypes = [W.HANDLE]
    k.GetProcessTimes.argtypes = [W.HANDLE] + [ctypes.POINTER(W.FILETIME)] * 4
    h = k.OpenProcess(0x1000, False, proc)      # PROCESS_QUERY_LIMITED_INFORMATION
    if not h:
        return ""
    try:
        t = [W.FILETIME() for _ in range(4)]
        k.GetProcessTimes(h, *[ctypes.byref(x) for x in t])
        born = (t[0].dwHighDateTime << 32) | t[0].dwLowDateTime
        if _cmd.get(proc, (0, ""))[0] == born:
            return _cmd[proc][1]
        nt = ctypes.WinDLL("ntdll").NtQueryInformationProcess
        nt.argtypes = [W.HANDLE, ctypes.c_int, ctypes.c_void_p, W.ULONG, ctypes.POINTER(W.ULONG)]
        buf, n = ctypes.create_string_buffer(70000), W.ULONG()
        if nt(h, 60, buf, len(buf), ctypes.byref(n)) != 0:
            return ""
        s = _US.from_buffer(buf)
        m = _PID_RE.search(ctypes.wstring_at(s.buf, s.n // 2) if s.buf else "")
        _cmd[proc] = (born, m.group(1).lower() if m else "")
        return _cmd[proc][1]
    finally:
        k.CloseHandle(h)


def find(pid: str) -> int:
    """Cửa sổ chính của hồ sơ (lớn nhất). 0 = chưa có."""
    u, _ = np._api()
    best = [0, 0]

    @ctypes.WINFUNCTYPE(W.BOOL, W.HWND, W.LPARAM)
    def each(h, _lp):
        b = ctypes.create_unicode_buffer(64)
        u.GetClassNameW(h, b, 64)
        if b.value != "MozillaWindowClass" or not u.IsWindowVisible(h) or u.GetWindow(h, 4):        # 4 = GW_OWNER: hộp con
            return True
        l, t, r, bt = np._rect(h)
        area = 90000 if u.IsIconic(h) else (r - l) * (bt - t)
        if area < 90000 or area <= best[1]:
            return True
        p = W.DWORD()
        ctypes.windll.user32.GetWindowThreadProcessId(W.HWND(h), ctypes.byref(p))
        if _profile_of(p.value) == pid:
            best[:] = [int(h), area]
        return True
    u.EnumWindows(each, 0)
    return best[0]


class Catcher:
    """Lúc Firefox khởi động nó hiện cửa sổ thật vài lần, mỗi lần 1 nút ở thanh tác vụ + giành chỗ đứng trước. fox_guard.py
    (tiến trình riêng) giấu từ lúc cửa sổ vừa tạo, giữ tới khi ghim xong (`close`)."""

    def __init__(self, pid: str):
        u32, u = ctypes.windll.user32, np._api()[0]
        self.pid, self._g = pid, None
        try:
            self._g = subprocess.Popen([sys.executable, "-S", "-E", str(Path(__file__).with_name("fox_guard.py")), pid, str(np._host["form"])],
                                       stdin=subprocess.PIPE, stdout=subprocess.PIPE, creationflags=0x08000000)      # CREATE_NO_WINDOW
            self._g.stdout.readline()
        except OSError as x:
            print("fox_guard:", x, flush=True)
        # app đang đứng trước thì giữ nguyên chỗ: Windows từ chối cửa sổ khác tự nhảy lên
        self._locked = u.GetForegroundWindow() == np._host["form"] and bool(u32.LockSetForegroundWindow(1))

    def get(self, sec: float) -> int:
        end = time.monotonic() + sec
        while True:
            h = find(self.pid)
            if h or time.monotonic() > end:
                return h
            time.sleep(0.05)

    def close(self) -> None:
        if self._g:
            for x in (self._g.stdin, self._g.stdout):
                x.close()
        if self._locked:
            ctypes.windll.user32.LockSetForegroundWindow(2)


class FoxPane(np.Pane):
    def __init__(self):
        self.settled = threading.Event()
        self._t0 = self._hold = 0.0
        super().__init__()

    def _solid(self) -> None:
        """Hết trong suốt (Catcher đặt) — chỉ khi cửa sổ sắp hiện đúng chỗ, hoặc trả lại cho người dùng."""
        u, _ = np._api()
        ex = u.GetWindowLongPtrW(self.hwnd, np.GWL_EXSTYLE)
        if ex & np.WS_EX_LAYERED:
            ctypes.windll.user32.SetLayeredWindowAttributes(W.HWND(self.hwnd), 0, ctypes.c_ubyte(255), 2)
            u.SetWindowLongPtrW(self.hwnd, np.GWL_EXSTYLE, ex & ~(np.WS_EX_LAYERED | np.WS_EX_NOACTIVATE))

    def _apply(self) -> None:
        """Vài giây đầu Firefox tự kéo cửa sổ về cỡ trong dấu vân tay mỗi lần bị dời (đo: ~4 giây) -> giấu cửa sổ, đặt thử tới
        khi nó chịu đứng yên rồi mới hiện."""
        if self.settled.is_set():
            super()._apply()
            return
        u, _ = np._api()
        h, now = self.hwnd, time.monotonic()
        if not u.IsWindow(h):
            self.hwnd, self.gone = 0, True
            return
        self._t0 = self._t0 or now
        if u.IsWindowVisible(h):
            u.ShowWindow(h, np.SW_HIDE)
        self._measure()
        l, t, r, b = np._rect(np._host["web"])      # cỡ thử, khác hẳn cỡ của nó; lúc hiện mới đặt đúng ô
        to = (np.OFFSCREEN, np.OFFSCREEN, np.OFFSCREEN + max(700, r - l - 300), np.OFFSCREEN + max(500, b - t - 40))
        if np._rect(h) != to:
            self._hold = now
            u.SetWindowPos(h, None, to[0], to[1], to[2] - to[0], to[3] - to[1], np.SWP_BASE)
        if now - self._hold > 0.35 or now - self._t0 > 9:
            self._solid()
            self.settled.set()
            super()._apply()
            return
        time.sleep(0.08)
        self.wake.set()

    def _watch(self, h: int) -> None:
        pass                                    # hộp xin quyền, menu: của chính Firefox

    def _measure(self) -> None:
        """Viền đổi cỡ của Windows + 2 thanh của Firefox nằm ngoài vùng hiện."""
        u, _ = np._api()
        c, o = W.RECT(), W.POINT(0, 0)
        ctypes.windll.user32.GetClientRect(W.HWND(self.hwnd), ctypes.byref(c))
        u.ClientToScreen(self.hwnd, ctypes.byref(o))
        l, t, r, b = np._rect(self.hwnd)
        L, R, B = o.x - l, r - o.x - c.right, b - o.y - c.bottom
        if c.right > 100 and 0 <= L < 40 and 0 <= R < 40 and 0 <= B < 40:
            self._inset = (L, o.y - t + round(BAR * u.GetDpiForWindow(self.hwnd) / 96), R, B)


def _open(pid: str, av) -> tuple[dict, object]:
    """Mở (nếu chưa chạy) rồi ghim cửa sổ. Gọi ở luồng phụ, mỗi lúc 1 lần / hồ sơ."""
    with _locks.setdefault(pid, threading.Lock()):
        key, c = (pid, "fox"), None
        e = av._wins.get(key)
        if e and not e["pane"].gone and profiles.is_running(pid):
            return e, profiles.session(pid)
        if getattr(profiles.session(pid), "headless", False):
            raise profiles.ProfileError(av.headless_why(pid))
        c = Catcher(pid)
        try:
            if not profiles.is_running(pid):
                with av._launch:
                    profiles.open_(pid, app=True)
            h = c.get(20)
            s = profiles.session(pid)
            if not h or not hasattr(s, "call"):
                raise profiles.ProfileError("Không thấy cửa sổ no1tdFox của hồ sơ này")
            e = av._wins[key] = {"pane": FoxPane(), "refs": 0}
            e["pane"].bind(h)
            for _ in range(60):                 # ghim xong mới thôi canh
                if e["pane"].hwnd:
                    break
                time.sleep(0.03)
        finally:
            c.close()
        return e, s


_locks: dict[str, threading.Lock] = {}


async def serve(client, pid: str, say, first_url: str = "", target: str = "") -> None:
    """1 tab của khung = 1 trang Firefox. Cùng kiểu tin với appview.serve nên phần giao diện dùng chung."""
    from . import appview as av
    me, loop = object(), asyncio.get_running_loop()
    taken = av._taken.setdefault(pid, {})

    def push(**m):
        loop.call_soon_threadsafe(lambda: asyncio.ensure_future(say(**m)))
    mine = {"say": push, "bye": False}
    st: dict = {"want": None, "tid": None, "e": None, "sess": None}
    with av._vlock:
        first = not av._tabs.get(pid)
        av._tabs.setdefault(pid, {})[me] = mine

    def heard(m: dict) -> None:
        """Tin từ phiên Firefox (luồng của nó)."""
        if m["t"] == "new":
            top = st["e"]["pane"].top()
            if (top or next(iter(st["sess"].subs), None)) is me:
                push(t="newtab", tid=m["tid"], bg=m["bg"])
        elif m.get("tid") == st["tid"]:
            if m["t"] == "closed":
                mine["bye"] = True
            push(**{k: v for k, v in m.items() if k != "tid"})
        elif m["t"] == "dl" and st["e"]["pane"].top() is me:
            push(t="dl", d=av._dls.setdefault(pid, {}).setdefault(m["d"]["id"], m["d"]))

    async def do(fn, *a):
        """Chạy fn(trang, *a) ở luồng của Firefox."""
        return await asyncio.wrap_future(st["sess"].call(fn, st["tid"], *a))

    async def inputs():
        s = st["sess"]
        while True:
            m = await client.receive_json()
            t, pane = m.get("t"), st["e"]["pane"]
            if t == "rect":
                was, st["want"] = (st["want"] or {}).get("show"), av._rect_of(m)
                if st["want"]["show"] and not was:
                    try:
                        await asyncio.wait_for(do(s.front), 4)
                    except Exception:       # noqa: BLE001 — trang đang bận
                        pass
                pane.place(me, st["want"])
                np._poke_keys()
                if m.get("addr"):
                    await asyncio.to_thread(np.keep_focus_host)
                    await say(t="key", k="addr")
            elif t == "focus":
                pane.focus()
            elif t == "host":
                await asyncio.to_thread(np.focus_host)
            elif t == "bye":
                mine["bye"] = True
                return
            elif t == "go":
                u = av._norm_url(m.get("url", ""))
                if u and not u.startswith("chrome:"):
                    st["typed"] = True
                    s.call(s.go, st["tid"], u)
            elif t in ("back", "fwd", "reload", "stop"):
                s.call(s.nav, st["tid"], t)
            elif t == "zoom":
                zoom()
            elif t == "wipe":
                asyncio.create_task(wipe())
            elif t == "ctx" and m.get("act") in page_menu.KEYS:
                asyncio.create_task(press(m["act"]))
            elif t == "dialog":
                s.call(s.answer, st["tid"], bool(m.get("ok")), str(m.get("text") or "")[:20000])
            elif t == "dl":
                guid, act = str(m.get("id") or ""), m.get("act")
                if act in ("open", "folder"):
                    err = await asyncio.to_thread(av._download_open, pid, guid, act == "folder")
                    if err:
                        await say(t="toast", msg=err)
                elif act == "cancel":
                    s.call(s.dl_cancel, None, guid)

    def zoom() -> None:
        w, s = st["want"], st["sess"]
        if w and w["show"]:
            dpi = np._api()[0].GetDpiForWindow(st["e"]["pane"].hwnd) / 96
            s.call(s.zoom, st["tid"], w["w"] / dpi)

    async def wipe():
        try:
            profiles._free(pid)
            h = await do(st["sess"].wipe)
            if h:
                await say(t="toast", msg=f"Đã xoá dữ liệu của {h}", ok=True)
        except profiles.ProfileBusy as x:
            await say(t="toast", msg=str(x))
        except Exception:       # noqa: BLE001
            await say(t="toast", msg="Không xoá được dữ liệu của trang này")

    async def press(act: str):
        pane = st["e"]["pane"]
        pane.focus()
        for _ in range(25):
            await asyncio.sleep(0.02)
            if np._api()[0].GetForegroundWindow() == pane.hwnd:
                break
        page_menu.press(pane.hwnd, act)
        if act in ("zin", "zout", "z0"):
            await asyncio.sleep(0.25)
            zoom()
            await asyncio.to_thread(np.focus_host)

    async def watch():
        while st["sess"].alive() and not st["e"]["pane"].gone:
            await asyncio.sleep(0.3)
        mine["bye"] = True
        await say(t="ended")
    try:
        if pid in av._out:
            await asyncio.sleep(1)
        await say(t="status", msg="Đang mở…")
        await av.notices_now(pid, say)
        try:
            e, sess = await asyncio.to_thread(_open, pid, av)
        except Exception as x:      # noqa: BLE001 — chưa tải Firefox, lỗi proxy…: lý do hiện trên tab
            mine["bye"] = True
            await say(**av.why(pid, x))
            await av._wait_bye(client)
            return
        st.update(e=e, sess=sess)
        e["refs"] += 1
        pane = e["pane"]
        async with av._make_lock():
            free = [k for k in list(sess.pages) if k not in taken]
            more: list = []
            if target and target in sess.pages:
                tid = target
            elif first and free:
                tid, more = free[0], free[1:]
            else:
                tid = await asyncio.wait_for(asyncio.wrap_future(sess.call(sess.new, None)), 15)
            st["tid"], taken[tid] = tid, me
        pane.keys[me] = lambda k: push(t="key", k=k)
        pane.says[me] = lambda m: push(**m)
        pane.nofind.add(me)                             # Ctrl+F: thanh tìm của Firefox nằm ở đáy trang, vẫn thấy
        pane.place(me, st["want"])
        sess.subs[me] = heard
        await say(t="native", on=True)
        sess.call(sess.tell, tid)
        for x in more:
            await say(t="newtab", tid=x, bg=True)
        for d in av._dls.get(pid, {}).values():
            await say(t="dl", d=d, old=True)
        url = av._norm_url(first_url)
        if not url and first and not target and sess.blank(tid):
            us = [u for u in map(av._norm_url, urls((profiles.get(pid) or {}).get("settings_d") or {})) if u]
            url = us[0] if us else ""
            for u in us[1:]:                            # mỗi trang khởi động 1 tab
                x = await asyncio.wait_for(asyncio.wrap_future(sess.call(sess.new, None)), 15)
                sess.call(sess.go, x, u)
                await say(t="newtab", tid=x, bg=True)
        if not url and not target and sess.blank(tid):
            url = HOME
        ts = [asyncio.create_task(inputs()), asyncio.create_task(watch())]

        async def ready():
            await asyncio.to_thread(pane.settled.wait, 12)
            await say(t="status", msg="")
        asyncio.create_task(ready())

        async def start():
            for _ in range(280):                        # trang đọc cỡ cửa sổ lúc tải -> chờ vào khung rồi mới tải
                if pane._shown and (st["want"] or {}).get("show"):
                    break
                await asyncio.sleep(0.05)
            if not st.get("typed"):                     # người dùng đã gõ địa chỉ trong lúc chờ
                sess.call(sess.go, tid, url)
        if url:
            asyncio.create_task(start())
        done, _ = await asyncio.wait(ts, return_when=asyncio.FIRST_COMPLETED)
        for t in ts:
            t.cancel()
        for t in done:
            t.exception()
        if mine["bye"] and pid not in av._out and av.has_other(pid, me):
            sess.call(sess.shut, tid)
    except Exception as x:      # noqa: BLE001 — khung đóng giữa chừng
        if type(x).__name__ not in ("WebSocketDisconnect", "CancelledError"):
            print("Khung Firefox:", type(x).__name__, x, flush=True)
            await say(t="error", msg="Mất kết nối với trình duyệt của hồ sơ này")
    finally:
        x = st["e"]
        if x:
            st["sess"].subs.pop(me, None)
            p = x["pane"]
            p.place(me, None)
            p.keys.pop(me, None)
            p.says.pop(me, None)
            p.nofind.discard(me)
            x["refs"] -= 1
            if x["refs"] <= 0 and (pid in av._out or p.gone or not profiles.is_running(pid)):
                p.close(free=pid in av._out)
                if av._wins.get((pid, "fox")) is x:
                    av._wins.pop((pid, "fox"))
        for t in [t for t, o in taken.items() if o is me]:
            taken.pop(t, None)
        with av._vlock:
            av._tabs.get(pid, {}).pop(me, None)
            last = not av._tabs.get(pid)
            if last:
                av._tabs.pop(pid, None)
        if last:
            av._last_gone(pid, mine["bye"])
