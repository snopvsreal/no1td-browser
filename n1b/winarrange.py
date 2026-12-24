"""Tìm cửa sổ của từng hồ sơ + sắp xếp (lưới / xếp tầng / chồng) trên màn hình đã chọn. Win32 qua ctypes."""
from __future__ import annotations

import ctypes
import json
import math
import re
import subprocess
from ctypes import wintypes

u32 = ctypes.WinDLL("user32")          # bản riêng: ctypes.windll dùng chung kiểu tham số với winchrome.py
EnumWindowsProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
MonitorEnumProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HMONITOR, wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.LPARAM)
_PID_RE = re.compile(r"profiles[\\/]+([0-9a-f]{32})", re.I)
GWL_EXSTYLE, WS_EX_TOOLWINDOW = -20, 0x80
SW_RESTORE = 9


class MONITORINFO(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT), ("dwFlags", wintypes.DWORD)]


def screens() -> list[dict]:
    out = []

    def cb(hmon, hdc, rc, lp):
        mi = MONITORINFO()
        mi.cbSize = ctypes.sizeof(mi)
        u32.GetMonitorInfoW(hmon, ctypes.byref(mi))
        w = mi.rcWork
        out.append({"x": w.left, "y": w.top, "w": w.right - w.left, "h": w.bottom - w.top, "primary": bool(mi.dwFlags & 1)})
        return True
    u32.EnumDisplayMonitors(None, None, MonitorEnumProc(cb), 0)
    out.sort(key=lambda s: (not s["primary"], s["x"]))
    for i, s in enumerate(out):
        s["name"] = f"Màn hình {i + 1}" + (" (chính)" if s["primary"] else "") + f" · {s['w']}×{s['h']}"
    return out


def _proc_map() -> dict[int, str]:
    """pid tiến trình trình duyệt -> mã hồ sơ (đọc dòng lệnh: thư mục hồ sơ nằm trong đó)."""
    ps = ("Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' or Name='camoucat.exe' or Name='camoufox.exe'\" "
          "| Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress")
    try:
        r = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=20)
        rows = json.loads(r.stdout or "[]")
    except Exception:
        return {}
    if isinstance(rows, dict):
        rows = [rows]
    out = {}
    for x in rows:
        m = _PID_RE.search(x.get("CommandLine") or "")
        if m:
            out[int(x["ProcessId"])] = m.group(1).lower()
    return out


def windows_for(ids: list[str] | None = None) -> dict[str, list[int]]:
    pm = _proc_map()
    from . import native_pane
    want, inside = (set(ids) if ids else None), native_pane.hwnds()
    out: dict[str, list[int]] = {}

    def cb(hwnd, lp):
        if not u32.IsWindowVisible(hwnd) or u32.GetWindowTextLengthW(hwnd) == 0 or hwnd in inside:
            return True
        if u32.GetWindowLongW(hwnd, GWL_EXSTYLE) & WS_EX_TOOLWINDOW:
            return True
        pid = wintypes.DWORD()
        u32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        prof = pm.get(pid.value)
        if prof and (want is None or prof in want):
            out.setdefault(prof, []).append(hwnd)
        return True
    u32.EnumWindows(EnumWindowsProc(cb), 0)
    return out


def main_window(pid: str) -> int | None:
    w = windows_for([pid]).get(pid)
    return w[0] if w else None


def arrange(ids: list[str], layout: str = "grid", screen: int = 0, cols: int = 0, gap: int = 0,
            same_size: bool = True) -> int:
    scr = screens()
    s = scr[screen] if 0 <= screen < len(scr) else scr[0]
    wins = windows_for(ids)
    hwnds = [wins[i][0] for i in ids if i in wins] if ids else [v[0] for v in wins.values()]
    n = len(hwnds)
    if not n:
        raise RuntimeError("Không thấy cửa sổ hồ sơ nào đang mở")
    gap = max(0, min(gap, 40))
    if layout == "cascade":
        w, h = int(s["w"] * 0.6), int(s["h"] * 0.7)
        step = 32
        for k, hw in enumerate(hwnds):
            off = (k * step) % max(step, min(s["w"] - w, s["h"] - h))
            _place(hw, s["x"] + off, s["y"] + off, w, h)
    elif layout == "stack":
        for hw in hwnds:
            _place(hw, s["x"], s["y"], s["w"], s["h"])
    else:
        c = cols if cols > 0 else math.ceil(math.sqrt(n))
        r = math.ceil(n / c)
        cw, ch = (s["w"] - gap * (c + 1)) // c, (s["h"] - gap * (r + 1)) // r
        for k, hw in enumerate(hwnds):
            x = s["x"] + gap + (k % c) * (cw + gap)
            y = s["y"] + gap + (k // c) * (ch + gap)
            _place(hw, x, y, cw, ch)
    return n


def _place(hwnd: int, x: int, y: int, w: int, h: int) -> None:
    u32.ShowWindow(hwnd, SW_RESTORE)
    u32.MoveWindow(hwnd, x, y, max(w, 300), max(h, 240), True)


def focus(hwnd: int) -> None:
    u32.ShowWindow(hwnd, SW_RESTORE)
    u32.SetForegroundWindow(hwnd)
