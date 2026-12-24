"""Canh cửa sổ lúc Firefox khởi động (tiến trình riêng, chỉ ctypes: cửa sổ hiện ~50 ms sau khi tạo, chạy chung với app thì trễ).
Cửa sổ của hồ sơ — và của lượt Firefox tạm mà camoucat bật để đo card đồ hoạ — vừa tạo là trong suốt, không nút ở thanh tác
vụ, nằm ngoài màn hình. App gọi: python fox_guard.py <mã hồ sơ> <cửa sổ app>; in "ok" khi đã canh; đóng stdin = thôi."""
import ctypes
import sys
import threading
from ctypes import wintypes as W

u, k, nt = ctypes.WinDLL("user32"), ctypes.WinDLL("kernel32"), ctypes.WinDLL("ntdll")
P = ctypes.c_void_p
PROC = ctypes.WINFUNCTYPE(None, W.HANDLE, W.DWORD, W.HWND, W.LONG, W.LONG, W.DWORD, W.DWORD)
k.OpenProcess.restype, k.OpenProcess.argtypes = W.HANDLE, [W.DWORD, W.BOOL, W.DWORD]
k.CloseHandle.argtypes = [W.HANDLE]
nt.NtQueryInformationProcess.argtypes = [W.HANDLE, ctypes.c_int, P, W.ULONG, ctypes.POINTER(W.ULONG)]
u.GetWindowLongPtrW.restype, u.GetWindowLongPtrW.argtypes = ctypes.c_ssize_t, [W.HWND, ctypes.c_int]
u.SetWindowLongPtrW.restype, u.SetWindowLongPtrW.argtypes = ctypes.c_ssize_t, [W.HWND, ctypes.c_int, ctypes.c_ssize_t]
u.GetClassNameW.argtypes = [W.HWND, W.LPWSTR, ctypes.c_int]
u.GetWindowThreadProcessId.argtypes = [W.HWND, ctypes.POINTER(W.DWORD)]
u.SetLayeredWindowAttributes.argtypes = [W.HWND, W.DWORD, ctypes.c_ubyte, W.DWORD]
u.SetWindowPos.argtypes = [W.HWND, W.HWND] + [ctypes.c_int] * 4 + [W.UINT]
u.SetWinEventHook.restype, u.SetWinEventHook.argtypes = W.HANDLE, [W.DWORD, W.DWORD, W.HMODULE, PROC] + [W.DWORD] * 3

HIDDEN = 0x80 | 0x80000 | 0x08000000            # TOOLWINDOW | LAYERED | NOACTIVATE
mine: dict = {}


def wanted(proc: int, pid: str) -> bool:
    if proc not in mine:
        mine[proc] = False
        h = k.OpenProcess(0x1000, False, proc)
        if h:
            buf, n = ctypes.create_string_buffer(66000), W.ULONG()
            if nt.NtQueryInformationProcess(h, 60, buf, len(buf), ctypes.byref(n)) == 0:        # 60 = dòng lệnh
                t = buf.raw[:n.value]
                t = t[:len(t) & ~1].decode("utf-16le", "ignore").lower()
                mine[proc] = pid in t or "playwright_firefoxdev_profile" in t
            k.CloseHandle(h)
    return mine[proc]


def main() -> None:
    pid, host = sys.argv[1].lower(), int(sys.argv[2])
    name, proc = ctypes.create_unicode_buffer(32), W.DWORD()

    @PROC
    def event(_h, e, h, obj, child, _t, _ms):
        if not h or obj or child or not u.GetClassNameW(h, name, 32) or not name.value.startswith("Mozilla"):
            return
        u.GetWindowThreadProcessId(h, ctypes.byref(proc))
        if not wanted(proc.value, pid) or u.GetWindowLongPtrW(h, -16) & 0x40000000 or (host and u.GetWindowLongPtrW(h, -8) == host):
            return                              # -16 = kiểu cửa sổ (cửa sổ con), -8 = chủ: đã ghim vào app
        ex = u.GetWindowLongPtrW(h, -20)
        if ex & HIDDEN != HIDDEN or ex & 0x40000:
            u.SetWindowLongPtrW(h, -20, (ex | HIDDEN) & ~0x40000)
        u.SetLayeredWindowAttributes(h, 0, 0, 2)
        if e == 0x8002:                         # vừa hiện -> ra ngoài màn hình (không đổi cỡ, thứ tự, không chờ trả lời)
            u.SetWindowPos(h, None, -30000, -30000, 0, 0, 0x1 | 0x4 | 0x10 | 0x4000)

    u.SetWinEventHook(0x8000, 0x8002, None, event, 0, 0, 0)
    me = k.GetCurrentThreadId()
    m = W.MSG()
    u.PeekMessageW(ctypes.byref(m), None, 0, 0, 0)
    threading.Thread(target=lambda: (sys.stdin.read(), u.PostThreadMessageW(me, 0x12, 0, 0)), daemon=True).start()
    print("ok", flush=True)
    while u.GetMessageW(ctypes.byref(m), None, 0, 0) > 0:
        u.DispatchMessageW(ctypes.byref(m))


main()
