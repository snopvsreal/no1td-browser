"""Đồng bộ thao tác (synchronizer kiểu PolyLogin): chuột / phím / cuộn ở cửa sổ CHÍNH được phát lại ở các cửa sổ
theo. Bắt thao tác bằng hook cấp hệ điều hành (WH_MOUSE_LL / WH_KEYBOARD_LL) — không chèn script vào trang; phát lại
bằng CDP Input.* vào tab đang hiện của mỗi cửa sổ theo. Chỉ nhân Chromium (Firefox không có CDP)."""
from __future__ import annotations

import ctypes
import queue
import random
import threading
import time
from ctypes import wintypes

from . import db, profiles, winarrange
from .cdp import Cdp, CdpError

u32 = ctypes.windll.user32
k32 = ctypes.windll.kernel32
LRESULT = ctypes.c_ssize_t
HOOKPROC = ctypes.WINFUNCTYPE(LRESULT, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM)
u32.CallNextHookEx.argtypes = [wintypes.HHOOK, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM]
u32.CallNextHookEx.restype = LRESULT
u32.SetWindowsHookExW.argtypes = [ctypes.c_int, HOOKPROC, wintypes.HINSTANCE, wintypes.DWORD]
u32.SetWindowsHookExW.restype = wintypes.HHOOK
u32.UnhookWindowsHookEx.argtypes = [wintypes.HHOOK]
k32.GetModuleHandleW.restype = wintypes.HMODULE
WH_KEYBOARD_LL, WH_MOUSE_LL = 13, 14
WM = {0x200: "move", 0x201: "ldown", 0x202: "lup", 0x204: "rdown", 0x205: "rup", 0x20A: "wheel"}
VK_PACKET = 0xE7


class KBD(ctypes.Structure):
    _fields_ = [("vk", wintypes.DWORD), ("scan", wintypes.DWORD), ("flags", wintypes.DWORD), ("time", wintypes.DWORD),
                ("extra", ctypes.c_size_t)]


class MSLL(ctypes.Structure):
    _fields_ = [("pt", wintypes.POINT), ("data", wintypes.DWORD), ("flags", wintypes.DWORD), ("time", wintypes.DWORD),
                ("extra", ctypes.c_size_t)]


class Follower:
    """1 cửa sổ theo: giữ 1 kết nối CDP, nhắm tab đang hiện (làm mới 1,5 s / lần)."""

    def __init__(self, pid: str):
        self.pid = pid
        ep = profiles.endpoint(pid)
        if not ep:
            raise RuntimeError("hồ sơ không chạy nhân no1tdChromium")
        self.c = Cdp(ep)
        self.sess = None
        self.target = None
        self.vw, self.vh = 1280, 720
        self.at = 0.0

    def refresh(self, force: bool = False) -> None:
        if not force and time.time() - self.at < 1.5 and self.sess:
            return
        self.at = time.time()
        pages = [p for p in self.c.pages() if not p["url"].startswith("devtools://")]
        if not pages:
            return
        t = pages[0]["targetId"]          # Chromium xếp tab dùng gần nhất lên đầu
        if t != self.target:
            self.sess = self.c.attach(t)
            self.target = t
            try:        # cửa sổ bị che kín thì Chromium coi trang là ẩn, bỏ chuột / phím; hết kết nối thì tự trở lại
                self.c.send("Emulation.setFocusEmulationEnabled", {"enabled": True}, self.sess)
            except CdpError:
                pass
        m = self.c.send("Page.getLayoutMetrics", session=self.sess)
        v = m.get("cssLayoutViewport") or {}
        self.vw, self.vh = v.get("clientWidth") or self.vw, v.get("clientHeight") or self.vh

    def fire(self, method: str, params: dict) -> None:
        if self.sess:
            self.c.fire(method, params, self.sess)


_st = {"on": False, "master": "", "followers": [], "opts": {}, "err": ""}
_q: queue.Queue = queue.Queue(maxsize=2000)
_thread_id = 0
_hooks: list = []


def state() -> dict:
    return {k: (list(v) if isinstance(v, list) else v) for k, v in _st.items()}


def using(pid: str) -> bool:
    return bool(_st.get("on")) and (_st.get("master") == pid or pid in (_st.get("followers") or []))


def _content_rect(hwnd: int):
    """Vùng trang (không gồm thanh tab / địa chỉ) của cửa sổ Chromium."""
    found = []

    def cb(h, lp):
        buf = ctypes.create_unicode_buffer(64)
        u32.GetClassNameW(h, buf, 64)
        if buf.value == "Chrome_RenderWidgetHostHWND" and u32.IsWindowVisible(h):
            r = wintypes.RECT()
            u32.GetWindowRect(h, ctypes.byref(r))
            if r.right - r.left > 50:
                found.append((r.left, r.top, r.right, r.bottom))
        return True
    u32.EnumChildWindows(hwnd, ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)(cb), 0)
    return max(found, key=lambda r: (r[2] - r[0]) * (r[3] - r[1])) if found else None


def _mods() -> int:
    m = 0
    if u32.GetAsyncKeyState(0x12) & 0x8000:
        m |= 1
    if u32.GetAsyncKeyState(0x11) & 0x8000:
        m |= 2
    if u32.GetAsyncKeyState(0x5B) & 0x8000 or u32.GetAsyncKeyState(0x5C) & 0x8000:
        m |= 4
    if u32.GetAsyncKeyState(0x10) & 0x8000:
        m |= 8
    return m


def _char(vk: int, scan: int) -> str:
    st = (ctypes.c_ubyte * 256)()
    if u32.GetAsyncKeyState(0x10) & 0x8000:
        st[0x10] = 0x80
    if u32.GetKeyState(0x14) & 1:
        st[0x14] = 1
    buf = ctypes.create_unicode_buffer(8)
    n = u32.ToUnicode(vk, scan, st, buf, 8, 4)
    return buf.value[:n] if n > 0 else ""


def start(master: str, followers: list[str], mouse: bool = True, keys: bool = True, scroll: bool = True) -> None:
    global _q
    stop()
    if not profiles.valid_id(master) or not followers:
        raise RuntimeError("Chọn 1 cửa sổ chính và ít nhất 1 cửa sổ theo")
    profiles._free(master, *followers)
    from . import appview
    appview.detach([master, *followers])        # đồng bộ nghe chuột / phím theo cửa sổ -> cần cửa sổ riêng
    hw = winarrange.main_window(master)
    if not hw:
        raise RuntimeError("Không thấy cửa sổ chính — hồ sơ đó có đang mở không?")
    fs, bad = [], []
    for pid in followers:
        try:
            f = Follower(pid)
            f.refresh(True)
            fs.append(f)
        except Exception as e:
            bad.append(f"{(profiles.get(pid) or {}).get('name', pid)}: {e}")
    if not fs:
        raise RuntimeError("Không nối được cửa sổ theo nào. " + "; ".join(bad[:2]))
    _q = queue.Queue(maxsize=2000)      # hàng mới: dấu dừng của lần trước còn nằm trong hàng cũ sẽ tắt luôn lần này
    _st.update(on=True, master=master, followers=[f.pid for f in fs], opts={"mouse": mouse, "keys": keys, "scroll": scroll},
               err="; ".join(bad))
    try:
        profiles._free(master, *followers)      # app khác vừa xin mượn lúc đang nối: nhường
    except profiles.ProfileBusy:
        stop()
        raise
    ready = threading.Event()
    threading.Thread(target=_hook_loop, args=(hw, ready), daemon=True, name="mirror-hook").start()
    threading.Thread(target=_replay, args=(fs, _q), daemon=True, name="mirror-replay").start()
    ready.wait(3)
    db.log(f"Bật đồng bộ thao tác: 1 chính, {len(fs)} theo")


def stop() -> None:
    global _thread_id
    if _thread_id:
        u32.PostThreadMessageW(_thread_id, 0x0012, 0, 0)    # WM_QUIT
        _thread_id = 0
    if _st["on"]:
        db.log("Dừng đồng bộ thao tác")
    _st.update(on=False, master="", followers=[])
    try:
        _q.put_nowait(None)
    except queue.Full:
        pass


def _hook_loop(master_hwnd: int, ready: threading.Event) -> None:
    global _thread_id
    _thread_id = k32.GetCurrentThreadId()
    opts = _st["opts"]
    last_move = [0.0]

    def is_master_front() -> bool:
        fg = u32.GetForegroundWindow()
        return fg and u32.GetAncestor(fg, 2) == master_hwnd

    def mouse_cb(n, wp, lp):
        if n == 0 and _st["on"] and is_master_front():
            ev = WM.get(wp)
            m = ctypes.cast(lp, ctypes.POINTER(MSLL)).contents
            if ev and (ev != "wheel" or opts.get("scroll")) and (ev == "wheel" or opts.get("mouse")):
                now = time.time()
                if ev != "move" or now - last_move[0] > 0.03:
                    last_move[0] = now
                    r = _content_rect(master_hwnd)
                    if r and r[0] <= m.pt.x < r[2] and r[1] <= m.pt.y < r[3]:
                        rx, ry = (m.pt.x - r[0]) / (r[2] - r[0]), (m.pt.y - r[1]) / (r[3] - r[1])
                        delta = ctypes.c_short(m.data >> 16).value if ev == "wheel" else 0
                        try:
                            _q.put_nowait(("m", ev, rx, ry, delta, _mods()))
                        except queue.Full:
                            pass
        return u32.CallNextHookEx(None, n, wp, lp)

    def key_cb(n, wp, lp):
        if n == 0 and _st["on"] and opts.get("keys") and is_master_front():
            k = ctypes.cast(lp, ctypes.POINTER(KBD)).contents
            down = wp in (0x100, 0x104)
            if not (k.flags & 0x10):          # bỏ phím do chương trình giả (trừ Unikey VK_PACKET bên dưới)
                pass
            if k.vk == VK_PACKET:
                if down:
                    _q.put_nowait(("t", chr(k.scan)))
            else:
                ch = _char(k.vk, k.scan) if down else ""
                try:
                    _q.put_nowait(("k", down, k.vk, ch, _mods()))
                except queue.Full:
                    pass
        return u32.CallNextHookEx(None, n, wp, lp)

    mp, kp = HOOKPROC(mouse_cb), HOOKPROC(key_cb)
    _hooks[:] = [mp, kp]
    hm = k32.GetModuleHandleW(None)
    h1 = u32.SetWindowsHookExW(WH_MOUSE_LL, mp, hm, 0)
    h2 = u32.SetWindowsHookExW(WH_KEYBOARD_LL, kp, hm, 0)
    ready.set()
    msg = wintypes.MSG()
    while u32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
        u32.TranslateMessage(ctypes.byref(msg))
        u32.DispatchMessageW(ctypes.byref(msg))
    for h in (h1, h2):
        if h:
            u32.UnhookWindowsHookEx(h)


_BTN = {"ldown": ("mousePressed", "left"), "lup": ("mouseReleased", "left"), "rdown": ("mousePressed", "right"),
        "rup": ("mouseReleased", "right")}


def _replay(fs: list[Follower], q: queue.Queue) -> None:
    pressed = "none"
    while _st["on"]:
        try:
            it = q.get(timeout=1)
        except queue.Empty:
            continue
        if it is None:
            break
        for f in list(fs):
            try:
                f.refresh()
                if it[0] == "m":
                    _, ev, rx, ry, delta, mods = it
                    x, y = rx * f.vw, ry * f.vh
                    if ev == "move":
                        f.fire("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x, "y": y, "button": pressed, "modifiers": mods})
                    elif ev == "wheel":
                        f.fire("Input.dispatchMouseEvent", {"type": "mouseWheel", "x": x, "y": y, "deltaX": 0, "deltaY": -delta, "modifiers": mods})
                    else:
                        t, b = _BTN[ev]
                        f.fire("Input.dispatchMouseEvent", {"type": t, "x": x, "y": y, "button": b, "clickCount": 1, "modifiers": mods})
                elif it[0] == "t":
                    f.fire("Input.insertText", {"text": it[1]})
                else:
                    _, down, vk, ch, mods = it
                    if down and ch and ch.isprintable() and not (mods & 2) and not (mods & 1):
                        f.fire("Input.dispatchKeyEvent", {"type": "keyDown", "windowsVirtualKeyCode": vk, "text": ch,
                                                          "unmodifiedText": ch, "modifiers": mods})
                    else:
                        f.fire("Input.dispatchKeyEvent", {"type": "rawKeyDown" if down else "keyUp",
                                                          "windowsVirtualKeyCode": vk, "modifiers": mods})
            except Exception:
                if not f.c.alive:
                    fs.remove(f)
        if it[0] == "m":
            if it[1] in ("ldown", "rdown"):
                pressed = "left" if it[1] == "ldown" else "right"
            elif it[1] in ("lup", "rup"):
                pressed = "none"
        if not fs:
            stop()
    for f in fs:
        f.c.close()


# ---------- gõ văn bản / quản lý tab hàng loạt (không cần cửa sổ chính) ----------

def _each(ids: list[str]):
    for pid in ids:
        ep = profiles.endpoint(pid)
        if not ep:
            continue
        try:
            c = Cdp(ep)
        except Exception:
            continue
        try:
            yield pid, c
        finally:
            c.close()


def send_text(ids: list[str], text: str, mode: str = "same", human: bool = False, clear: bool = False) -> int:
    profiles._free(*ids)
    lines = [x for x in text.splitlines() if x.strip()] if mode == "lines" else []
    n = 0
    for k, (pid, c) in enumerate(_each(ids)):
        f = Follower.__new__(Follower)
        f.c, f.sess, f.target, f.at, f.vw, f.vh = c, None, None, 0.0, 1280, 720
        f.refresh(True)
        t = lines[k % len(lines)] if lines else (random.choice(text.splitlines() or [text]) if mode == "random" else text)
        if clear:
            c.send("Input.dispatchKeyEvent", {"type": "rawKeyDown", "windowsVirtualKeyCode": 65, "modifiers": 2}, f.sess)
            c.send("Input.dispatchKeyEvent", {"type": "keyUp", "windowsVirtualKeyCode": 65, "modifiers": 2}, f.sess)
            c.send("Input.dispatchKeyEvent", {"type": "rawKeyDown", "windowsVirtualKeyCode": 8}, f.sess)
            c.send("Input.dispatchKeyEvent", {"type": "keyUp", "windowsVirtualKeyCode": 8}, f.sess)
        if human:
            for ch in t:
                c.send("Input.insertText", {"text": ch}, f.sess)
                time.sleep(random.uniform(0.04, 0.16))
        else:
            c.send("Input.insertText", {"text": t}, f.sess)
        n += 1
    return n


def tabs(ids: list[str], act: str, url: str = "") -> int:
    if act != "new":
        profiles._free(*ids)
    url = url.strip()
    if url and "://" not in url:
        url = "https://" + url
    n = 0
    for pid, c in _each(ids):
        pages = [p for p in c.pages() if not p["url"].startswith("devtools://")]
        if act == "new":
            c.send("Target.createTarget", {"url": url or "about:blank"})
        elif act == "goto" and pages:
            c.send("Page.navigate", {"url": url}, c.attach(pages[0]["targetId"]))
        elif act == "reload" and pages:
            c.send("Page.reload", {}, c.attach(pages[0]["targetId"]))
        elif act == "close_others" and pages:
            for p in pages[1:]:
                c.send("Target.closeTarget", {"targetId": p["targetId"]})
        elif act == "close" and len(pages) > 1:
            c.send("Target.closeTarget", {"targetId": pages[0]["targetId"]})
        else:
            continue
        n += 1
    return n
