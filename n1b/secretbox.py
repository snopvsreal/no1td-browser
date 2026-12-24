"""Khoá bí mật theo tài khoản Windows (DPAPI) và đặt clipboard không lọt vào lịch sử Win+V."""
from __future__ import annotations

import base64
import ctypes as C
import threading
import time
from ctypes import wintypes as W

_c32, _k32, _u32 = C.WinDLL("crypt32", use_last_error=True), C.WinDLL("kernel32", use_last_error=True), C.WinDLL("user32", use_last_error=True)


class SecretError(RuntimeError):
    pass


class _Blob(C.Structure):
    _fields_ = [("n", W.DWORD), ("p", C.POINTER(C.c_char))]


_c32.CryptProtectData.argtypes = [C.POINTER(_Blob), W.LPCWSTR, C.POINTER(_Blob), C.c_void_p, C.c_void_p, W.DWORD, C.POINTER(_Blob)]
_c32.CryptUnprotectData.argtypes = [C.POINTER(_Blob), C.c_void_p, C.POINTER(_Blob), C.c_void_p, C.c_void_p, W.DWORD, C.POINTER(_Blob)]
_k32.LocalFree.argtypes = [C.c_void_p]


def _dpapi(fn, data: bytes) -> bytes:
    buf = C.create_string_buffer(data, len(data))
    out = _Blob()
    if not fn(C.byref(_Blob(len(data), C.cast(buf, C.POINTER(C.c_char)))), None, None, None, None, 1, C.byref(out)):
        raise SecretError("Windows không mở được dữ liệu đã khoá (khoá ở tài khoản Windows hoặc máy khác)")
    try:
        return C.string_at(out.p, out.n)
    finally:
        _k32.LocalFree(C.cast(out.p, C.c_void_p))


def protect(data: bytes) -> bytes:
    return _dpapi(_c32.CryptProtectData, data)


def unprotect(data: bytes) -> bytes:
    return _dpapi(_c32.CryptUnprotectData, data)


def seal(text: str) -> str:
    return base64.b64encode(protect(text.encode())).decode() if text else ""


def unseal(v: str) -> str:
    return unprotect(base64.b64decode(v)).decode() if v else ""


# ---------- clipboard ----------

_k32.GlobalAlloc.argtypes, _k32.GlobalAlloc.restype = [W.UINT, C.c_size_t], C.c_void_p
_k32.GlobalLock.argtypes, _k32.GlobalLock.restype = [C.c_void_p], C.c_void_p
_k32.GlobalUnlock.argtypes = [C.c_void_p]
_u32.OpenClipboard.argtypes = [W.HWND]
_u32.SetClipboardData.argtypes, _u32.SetClipboardData.restype = [W.UINT, C.c_void_p], C.c_void_p
_u32.RegisterClipboardFormatW.argtypes = [W.LPCWSTR]


def _open() -> None:
    for _ in range(20):
        if _u32.OpenClipboard(None):
            return
        time.sleep(0.05)
    raise SecretError("Clipboard đang bị app khác giữ, thử lại")


def _put(fmt: int, data: bytes) -> None:
    h = _k32.GlobalAlloc(2, len(data))
    C.memmove(_k32.GlobalLock(h), data, len(data))
    _k32.GlobalUnlock(h)
    _u32.SetClipboardData(fmt, h)


def copy(text: str, clear_after: float = 45) -> None:
    """Chép chữ bí mật: không vào lịch sử clipboard, không đồng bộ đám mây, tự xoá nếu sau đó chưa chép thứ khác."""
    _open()
    try:
        _u32.EmptyClipboard()
        _put(13, text.encode("utf-16-le") + b"\0\0")
        for f in ("ExcludeClipboardContentFromMonitorProcessing", "CanIncludeInClipboardHistory", "CanUploadToCloudClipboard"):
            _put(_u32.RegisterClipboardFormatW(f), b"\0\0\0\0")
    finally:
        _u32.CloseClipboard()
    seq = _u32.GetClipboardSequenceNumber()

    def wipe():
        try:
            _open()
        except SecretError:
            return
        try:                                # xem lại số thứ tự khi đang giữ clipboard, không xoá nhầm thứ vừa chép
            if _u32.GetClipboardSequenceNumber() == seq:
                _u32.EmptyClipboard()
        finally:
            _u32.CloseClipboard()
    t = threading.Timer(clear_after, wipe)
    t.daemon = True
    t.start()
