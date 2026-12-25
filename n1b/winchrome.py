"""Cửa sổ không thanh tiêu đề của Windows (như app Claude / VS Code): thanh trên cùng của giao diện web làm thanh
tiêu đề, 3 nút ─ ☐ ✕ vẽ bằng HTML (base.html, gọi `window.pywebview.api.win(...)`).

Cách làm (pywebview `frameless=True` = WinForms FormBorderStyle.None):
- Kéo cửa sổ: CSS `app-region: drag` + WebView2 `IsNonClientRegionSupportEnabled` -> Windows tự xử lý kéo,
  nhấp đúp phóng to, kéo lên mép trên màn hình để phóng to (như thanh tiêu đề thật).
- Thêm lại kiểu WS_THICKFRAME | WS_CAPTION… nhưng trả WM_NCCALCSIZE = 0 (không chừa chỗ cho khung) -> không thấy
  khung, vẫn có Aero Snap, Win+mũi tên, hiệu ứng thu nhỏ, bấm nút taskbar để thu nhỏ; phóng to không đè taskbar.
- Trang phủ HẾT cửa sổ (WM_NCCALCSIZE không chừa khung): chừa khung vô hình như Chromium thì Windows 10 vẽ 1 đường viền xám
  đậm 1px ở trái / phải / dưới, lề DWM không bỏ được; kiểu WS_EX_TOOLWINDOW hết viền nhưng mất nút trên taskbar.
- Đổi kích thước: trái / phải / dưới = `Grip`, vành trong suốt nằm NGOÀI cửa sổ (trang web của hồ sơ là cửa sổ riêng phủ tới
  sát mép nên mép trong không nhận chuột). Mép trên: `TOP_GRIP` px đầu trang trả HTTOP (WebView2 chuyển WM_NCHITTEST lên cửa
  sổ cha — đã đo), dày vừa đủ để không lấn nút ─ ☐ ✕.
  Ghim nửa màn hình (Win+mũi tên): Windows tự thấy cửa sổ không có khung nên đặt sát mép, không cần xử lý riêng.
Chỉ chạy trên Windows; lỗi gì cũng chỉ ghi log (cửa sổ vẫn dùng được, chỉ thiếu phần đổi kích thước / snap).
"""

import ctypes
from ctypes import wintypes

TOP_GRIP = 4        # px thật: dải mép trên kéo đổi kích thước
CORNER = 16         # px: đầu / cuối dải mép trên là góc chéo

WM_NCCALCSIZE, WM_NCHITTEST, WM_NCACTIVATE, WM_NCDESTROY = 0x83, 0x84, 0x86, 0x82
GWL_STYLE = -16
WS_CAPTION, WS_THICKFRAME, WS_SYSMENU = 0x00C00000, 0x00040000, 0x00080000
WS_MINIMIZEBOX, WS_MAXIMIZEBOX = 0x00020000, 0x00010000
SWP_FLAGS = 0x0020 | 0x0002 | 0x0001 | 0x0004 | 0x0010   # FRAMECHANGED | NOMOVE | NOSIZE | NOZORDER | NOACTIVATE
SWP_RESIZE = 0x0002 | 0x0004 | 0x0010                      # NOMOVE | NOZORDER | NOACTIVATE
WM_WINDOWPOSCHANGED, WM_FIXSIZE = 0x0047, 0x8000 + 0xD7    # WM_APP + …: tin riêng, đặt lại cỡ sau khi thu về
HTTOP, HTTOPLEFT, HTTOPRIGHT = 12, 13, 14
HTLEFT, HTRIGHT, HTBOTTOM, HTBOTTOMLEFT, HTBOTTOMRIGHT = 10, 11, 15, 16, 17
WM_SYSCOMMAND, SC_MINIMIZE, SC_RESTORE = 0x0112, 0xF020, 0xF120

LRESULT = ctypes.c_ssize_t
SUBCLASSPROC = ctypes.WINFUNCTYPE(LRESULT, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM,
                                  ctypes.c_size_t, ctypes.c_size_t)


class NCCALCSIZE_PARAMS(ctypes.Structure):
    _fields_ = [("rgrc", wintypes.RECT * 3), ("lppos", ctypes.c_void_p)]


class MARGINS(ctypes.Structure):
    _fields_ = [("left", ctypes.c_int), ("right", ctypes.c_int), ("top", ctypes.c_int), ("bottom", ctypes.c_int)]


class MONITORINFO(ctypes.Structure):
    _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT),
                ("dwFlags", wintypes.DWORD)]


listeners: list = []      # gọi (không tham số) mỗi khi cửa sổ dời / đổi cỡ / ẩn / hiện — native_pane.py
_keep = []          # giữ callback sống (bị thu gom rác thì Windows gọi vào vùng nhớ đã giải phóng -> sập)


def _api():
    u, c = ctypes.windll.user32, ctypes.windll.comctl32
    c.SetWindowSubclass.argtypes = [wintypes.HWND, SUBCLASSPROC, ctypes.c_size_t, ctypes.c_size_t]
    c.DefSubclassProc.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    c.DefSubclassProc.restype = LRESULT
    u.GetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int]
    u.GetWindowLongPtrW.restype = ctypes.c_ssize_t
    u.SetWindowLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_ssize_t]
    u.SetWindowLongPtrW.restype = ctypes.c_ssize_t
    u.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                               wintypes.UINT]
    u.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
    u.MonitorFromWindow.restype = wintypes.HANDLE
    u.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(MONITORINFO)]
    u.IsZoomed.argtypes = [wintypes.HWND]
    u.IsIconic.argtypes = [wintypes.HWND]
    u.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    u.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
    return u, c


class WNDCLASS(ctypes.Structure):
    _fields_ = [("style", wintypes.UINT), ("proc", ctypes.c_void_p), ("x1", ctypes.c_int), ("x2", ctypes.c_int),
                ("inst", wintypes.HINSTANCE), ("icon", wintypes.HANDLE), ("cursor", wintypes.HANDLE), ("brush", wintypes.HANDLE),
                ("menu", wintypes.LPCWSTR), ("name", wintypes.LPCWSTR)]


class Grip:
    """Vành trong suốt quanh trái / phải / dưới cửa sổ: kéo để đổi kích thước."""

    def __init__(self, owner: int):
        u = self.u = ctypes.WinDLL("user32")            # bản riêng: argtypes không lẫn với nơi khác
        g = self.g = ctypes.WinDLL("gdi32")
        H, I = wintypes.HWND, ctypes.c_int
        u.DefWindowProcW.argtypes, u.DefWindowProcW.restype = [H, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM], LRESULT
        u.PostMessageW.argtypes = [H, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        u.CreateWindowExW.argtypes = [wintypes.DWORD, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD, I, I, I, I, H,
                                      wintypes.HMENU, wintypes.HINSTANCE, ctypes.c_void_p]
        u.CreateWindowExW.restype = H
        u.SetWindowPos.argtypes = [H, H, I, I, I, I, wintypes.UINT]
        u.SetWindowRgn.argtypes = [H, wintypes.HANDLE, wintypes.BOOL]
        u.SetLayeredWindowAttributes.argtypes = [H, wintypes.DWORD, ctypes.c_ubyte, wintypes.DWORD]
        for f in ("GetWindowRect", "ShowWindow", "IsWindowVisible"):
            getattr(u, f).argtypes = {"GetWindowRect": [H, ctypes.POINTER(wintypes.RECT)], "ShowWindow": [H, I]}.get(f, [H])
        g.CreateRectRgn.restype = wintypes.HANDLE
        g.CombineRgn.argtypes = [wintypes.HANDLE, wintypes.HANDLE, wintypes.HANDLE, I]
        g.DeleteObject.argtypes = [wintypes.HANDLE]
        self.owner, self.size = owner, None
        self.f = u.GetSystemMetrics(32) + u.GetSystemMetrics(92)       # bề dày khung mặc định của Windows (8 px ở 100 %)
        proc = ctypes.WINFUNCTYPE(LRESULT, H, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)(self._proc)
        name = f"dyGrip{owner:x}"
        wc = WNDCLASS(proc=ctypes.cast(proc, ctypes.c_void_p).value, name=name)
        _keep.extend((proc, wc))
        u.RegisterClassW(ctypes.byref(wc))
        # LAYERED | TOOLWINDOW | NOACTIVATE, WS_POPUP; độ đục 1/255: mắt không thấy nhưng vẫn nhận chuột
        self.hwnd = u.CreateWindowExW(0x08080080, name, "", 0x80000000, 0, 0, 0, 0, owner, None, None, None)
        if not self.hwnd:
            raise OSError("Không tạo được vành đổi kích thước")
        u.SetLayeredWindowAttributes(self.hwnd, 0, 1, 2)

    def _hit(self, x: int, y: int) -> int:
        r = wintypes.RECT()
        self.u.GetWindowRect(self.owner, ctypes.byref(r))
        left, right, low = x < r.left + CORNER, x >= r.right - CORNER, y >= r.bottom - CORNER
        if low:
            return HTBOTTOMLEFT if left else HTBOTTOMRIGHT if right else HTBOTTOM
        if y < r.top + CORNER:
            return HTTOPLEFT if left else HTTOPRIGHT
        return HTLEFT if left else HTRIGHT

    def _proc(self, h, msg, wp, lp):
        try:
            if msg == WM_NCHITTEST:
                return self._hit(ctypes.c_short(lp & 0xFFFF).value, ctypes.c_short((lp >> 16) & 0xFFFF).value)
            if msg == 0x00A1:                           # WM_NCLBUTTONDOWN: cửa sổ chính tự đổi kích thước
                self.u.PostMessageW(self.owner, msg, wp, lp)
                return 0
            if msg == 0x0021:                           # WM_MOUSEACTIVATE -> MA_NOACTIVATE
                return 3
        except Exception as e:      # noqa: BLE001
            print("winchrome (vành):", e, flush=True)
        return self.u.DefWindowProcW(h, msg, wp, lp)

    def follow(self, show: bool) -> None:
        u, f = self.u, self.f
        if not show or not u.IsWindowVisible(self.owner):
            u.ShowWindow(self.hwnd, 0)
            return
        r = wintypes.RECT()
        u.GetWindowRect(self.owner, ctypes.byref(r))
        w, h = r.right - r.left, r.bottom - r.top
        if self.size != (w, h):
            self.size = (w, h)
            ring, hole = self.g.CreateRectRgn(0, 0, w + 2 * f, h + f), self.g.CreateRectRgn(f, 0, f + w, h)
            self.g.CombineRgn(ring, ring, hole, 4)      # RGN_DIFF
            self.g.DeleteObject(hole)
            u.SetWindowRgn(self.hwnd, ring, False)      # Windows giữ vùng này, không tự xoá
        u.SetWindowPos(self.hwnd, None, r.left - f, r.top, w + 2 * f, h + f, 0x0004 | 0x0010 | 0x0040)  # NOZORDER | NOACTIVATE | SHOW


def install(form) -> None:
    """Gọi trên luồng giao diện (form.Invoke) sau khi cửa sổ đã hiện."""
    u, c = _api()
    hwnd = int(form.Handle.ToInt64())
    # WinForms tưởng cửa sổ không khung (FormBorderStyle.None) -> thu về sau phóng to / thu nhỏ thì đặt cỡ cửa sổ =
    # cỡ vùng trong cũ, mỗi lần nhỏ đi đúng bề dày khung (đo: 16 × 8 px). Nhớ cỡ lúc bình thường, thu về xong đặt lại.
    st = {"size": None, "mode": "normal", "fix": False}
    grip = Grip(hwnd)

    def mode(h):
        return "max" if u.IsZoomed(h) else "min" if u.IsIconic(h) else "normal"

    def proc(h, msg, wp, lp, _id, _data):
        try:
            if msg == WM_WINDOWPOSCHANGED:
                res = c.DefSubclassProc(h, msg, wp, lp)
                for f in listeners:
                    f()
                m = mode(h)
                grip.follow(m == "normal")
                if m == "normal":
                    if st["mode"] != "normal" and st["size"]:
                        st["fix"] = True
                        u.PostMessageW(h, WM_FIXSIZE, 0, 0)
                    elif not st["fix"]:
                        r = wintypes.RECT()
                        u.GetWindowRect(h, ctypes.byref(r))
                        st["size"] = (r.right - r.left, r.bottom - r.top)
                st["mode"] = m
                return res
            if msg == WM_SYSCOMMAND and wp & 0xFFF0 in (SC_MINIMIZE, SC_RESTORE):      # bấm nút taskbar, Win+mũi tên
                from . import native_pane
                native_pane.before_minimize()
            if msg == WM_FIXSIZE:
                st["fix"] = False
                if mode(h) == "normal" and st["size"]:
                    u.SetWindowPos(h, None, 0, 0, st["size"][0], st["size"][1], SWP_RESIZE)
                return 0
            if msg == WM_NCCALCSIZE and wp:
                p = NCCALCSIZE_PARAMS.from_address(lp)
                if u.IsZoomed(h):    # phóng to: Windows đặt cửa sổ lố ra ngoài màn hình 1 khung -> co về vùng làm việc
                    mi = MONITORINFO(cbSize=ctypes.sizeof(MONITORINFO))
                    if u.GetMonitorInfoW(u.MonitorFromWindow(h, 2), ctypes.byref(mi)):
                        p.rgrc[0] = mi.rcWork
                return 0
            if msg == WM_NCACTIVATE:
                return c.DefSubclassProc(h, msg, wp, -1)     # -1: không vẽ lại khung khi đổi cửa sổ đang chọn
            if msg == WM_NCHITTEST and not u.IsZoomed(h):
                x, y = ctypes.c_short(lp & 0xFFFF).value, ctypes.c_short((lp >> 16) & 0xFFFF).value
                r = wintypes.RECT()
                u.GetWindowRect(h, ctypes.byref(r))
                if r.top <= y < r.top + TOP_GRIP:    # trái / phải / dưới: Grip
                    return HTTOPLEFT if x < r.left + CORNER else HTTOPRIGHT if x >= r.right - CORNER else HTTOP
        except Exception as e:      # ngoại lệ trong callback Windows làm sập tiến trình -> nuốt, để Windows xử lý
            print("winchrome:", e, flush=True)
        return c.DefSubclassProc(h, msg, wp, lp)

    cb = SUBCLASSPROC(proc)
    _keep.append(cb)
    style = u.GetWindowLongPtrW(hwnd, GWL_STYLE)
    u.SetWindowLongPtrW(hwnd, GWL_STYLE, style | WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX)
    if not c.SetWindowSubclass(hwnd, cb, 0xD7, 0):
        raise OSError("SetWindowSubclass lỗi")
    # Windows 10 vẽ 1 đường viền trắng 1px quanh cửa sổ có khung (WS_THICKFRAME) -> lề khung DWM = 0 thì hết
    # (đo: lề 1 hoặc -1 vẫn còn viền trắng)
    ctypes.windll.dwmapi.DwmExtendFrameIntoClientArea(wintypes.HWND(hwnd), ctypes.byref(MARGINS(0, 0, 0, 0)))
    u.SetWindowPos(hwnd, None, 0, 0, 0, 0, SWP_FLAGS)


def enable_drag_regions(form) -> bool:
    """Bật `app-region: drag` của WebView2. Đổi cài đặt này có hiệu lực từ lần tải trang kế -> trả True nếu cần tải lại."""
    cw = form.browser.webview.CoreWebView2
    if cw is None or cw.Settings.IsNonClientRegionSupportEnabled:
        return False
    cw.Settings.IsNonClientRegionSupportEnabled = True
    return True


def is_maximized(form) -> bool:
    return bool(ctypes.windll.user32.IsZoomed(wintypes.HWND(int(form.Handle.ToInt64()))))
