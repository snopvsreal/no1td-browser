"""Tên no1tdChromium + trang chủ cho nhân Chromium vừa cài (cửa sổ, menu, thanh tác vụ, Task Manager).

Nhân gốc là ShardX (ProxyShard/ShardBrowser, MIT); bản tải về đã đặt sẵn tên no1tdBrowser và trang chủ cũ ở chrome://no1td.
Chỉ đổi CHỮ: `locales/*.pak`, thông tin phiên bản của `chrome.exe`, và trang HTML của chrome://no1td nằm nguyên văn trong
`chrome.dll` -> `home/home.html` (đệm dấu cách cho đúng độ dài cũ). Không nhận ra đúng chỗ thì giữ nguyên phần đó.
Luôn ghi file mới rồi thay (nhân có thể dùng chung file bằng liên kết cứng với bản khác). Nhân đang chạy thì file bị khoá:
bỏ qua, lần mở app sau làm tiếp. Nhân mới thay cả thư mục -> dấu MARK mất theo -> làm lại."""
from __future__ import annotations

import os
import struct
import sys
import threading
from pathlib import Path

OLD, NAME = ("ShardX", "no1tdBrowser"), "no1tdChromium"
MARK, MARK_TEXT = ".n1b-brand", f"{NAME} 1"         # tăng số khi đổi trang chủ / cách đặt tên
HOME_FILE = Path(__file__).resolve().parents[1] / "home" / "home.html"
HOME_MARK = b"<!--no1td-->"
_lock = threading.Lock()
_tried = False


def _replace(path: Path, data: bytes) -> None:
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def rename_pak(b: bytes) -> bytes | None:
    """Đổi các tên trong OLD -> NAME trong mọi chuỗi. Không có gì để đổi -> None. Định dạng lạ -> ValueError."""
    ver, enc, n, n_alias = struct.unpack_from("<IIHH", b, 0)
    if ver != 5 or enc & 0xFF != 1:            # 1 = chữ UTF-8
        raise ValueError(f"file .pak kiểu lạ (v{ver}, mã chữ {enc & 0xFF})")
    idx = [struct.unpack_from("<HI", b, 12 + 6 * i) for i in range(n + 1)]
    alias_at = 12 + 6 * (n + 1)
    body_at = alias_at + 4 * n_alias
    if idx[0][1] != body_at or idx[n][1] != len(b):
        raise ValueError("file .pak có bảng mục lục lạ")
    if not any(o.encode() in b for o in OLD):
        return None
    parts = [b[idx[i][1]:idx[i + 1][1]] for i in range(n)]
    for o in OLD:
        parts = [p.replace(o.encode(), NAME.encode()) for p in parts]
    out = bytearray(b[:12])
    at = body_at
    for (rid, _), p in zip(idx, parts):
        out += struct.pack("<HI", rid, at)
        at += len(p)
    out += struct.pack("<HI", idx[n][0], at)
    out += b[alias_at:body_at]
    return bytes(out) + b"".join(parts)


def _pad(x: bytes) -> bytes:
    return x + b"\0" * (-len(x) % 4)


def rename_version_info(b: bytes) -> bytes:
    """Đổi tên trong các chuỗi nằm trong OLD (FileDescription, ProductName, ProductShortName); còn lại giữ nguyên."""
    def node(at: int) -> tuple[bytes, int]:
        size, vlen, typ = struct.unpack_from("<HHH", b, at)
        end = at + size
        k = at + 6
        while b[k:k + 2] != b"\0\0":
            k += 2
        key = b[at + 6:k + 2]
        v = (k + 2 + 3) & ~3
        vsize = vlen * 2 if typ == 1 else vlen
        val = b[v:min(v + vsize, end)]
        if typ == 1 and val.decode("utf-16le").rstrip("\0") in OLD:
            val = (NAME + "\0").encode("utf-16le")
            vlen = len(val) // 2
        c = (v + vsize + 3) & ~3
        kids = []
        while c < end:
            kid, c = node(c)
            kids.append(kid)
        # đầu nút 6 byte + khoá, đệm 4 byte tính từ đầu nút (mọi nút bắt đầu ở bội số 4)
        out = _pad(b"\0" * 6 + key) if val or kids else b"\0" * 6 + key
        out += val
        for kid in kids:
            out = _pad(out) + kid
        return struct.pack("<HHH", len(out), vlen, typ) + out[6:], (end + 3) & ~3
    return node(0)[0]


def _rename_exe(path: Path) -> None:
    import ctypes
    import shutil
    from ctypes import wintypes as w
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    P = ctypes.c_void_p
    k.LoadLibraryExW.restype, k.LoadLibraryExW.argtypes = P, [w.LPCWSTR, P, w.DWORD]
    k.FindResourceExW.restype, k.FindResourceExW.argtypes = P, [P, P, P, w.WORD]
    k.SizeofResource.restype, k.SizeofResource.argtypes = w.DWORD, [P, P]
    k.LoadResource.restype, k.LoadResource.argtypes = P, [P, P]
    k.LockResource.restype, k.LockResource.argtypes = P, [P]
    k.FreeLibrary.argtypes = [P]
    k.BeginUpdateResourceW.restype, k.BeginUpdateResourceW.argtypes = P, [w.LPCWSTR, w.BOOL]
    k.UpdateResourceW.argtypes = [P, P, P, w.WORD, P, w.DWORD]
    k.EndUpdateResourceW.argtypes = [P, w.BOOL]
    rt_version, res_id, lang = 16, 1, 0x409
    h = k.LoadLibraryExW(str(path), None, 0x22)            # chỉ đọc dữ liệu, không chạy mã
    if not h:
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        r = k.FindResourceExW(h, rt_version, res_id, lang)
        if not r:
            raise ctypes.WinError(ctypes.get_last_error())
        old = ctypes.string_at(k.LockResource(k.LoadResource(h, r)), k.SizeofResource(h, r))
    finally:
        k.FreeLibrary(h)
    new = rename_version_info(old)
    if new == old:
        return
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    try:
        shutil.copy2(path, tmp)
        u = k.BeginUpdateResourceW(str(tmp), False)
        if not u:
            raise ctypes.WinError(ctypes.get_last_error())
        ok = k.UpdateResourceW(u, rt_version, res_id, lang, new, len(new))
        if not k.EndUpdateResourceW(u, not ok) or not ok:
            raise ctypes.WinError(ctypes.get_last_error())
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def find_start_page(b) -> tuple[int, int] | None:
    """(đầu, cuối) chỗ của trang HTML trong chrome.dll, kể cả dấu cách đệm; không có đúng 1 trang -> None."""
    hits = [(b.find(t), t) for t in (b"<title>ShardBrowser</title>", HOME_MARK)]
    hits = [(i, t) for i, t in hits if i >= 0]
    if len(hits) != 1 or b.find(hits[0][1], hits[0][0] + 1) >= 0:
        return None
    t = hits[0][0]
    start = max(b.rfind(h, max(0, t - 4000), t) for h in (b"<!doctype html", b"<!DOCTYPE html"))
    end = b.find(b"</html>", t, t + 60000)
    if start < 0 or end < 0 or b"\0" in b[start:end]:
        return None
    end += len(b"</html>")
    while b[end:end + 1] == b" ":
        end += 1
    return start, end


def _home(path: Path) -> None:
    import mmap
    import shutil
    page = HOME_FILE.read_bytes().strip()
    with path.open("rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as m:
        at = find_start_page(m)
        if not at or len(page) > at[1] - at[0]:
            print("Trang chủ: không thấy chỗ của trang cũ (hoặc trang mới dài quá) — giữ trang cũ", flush=True)
            return
        if m[at[0]:at[1]].rstrip() == page:
            return
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    try:
        shutil.copy2(path, tmp)
        with tmp.open("r+b") as f:
            f.seek(at[0])
            f.write(page.ljust(at[1] - at[0], b" "))
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def apply(tree: Path) -> bool:
    """Làm 1 lần cho nhân ở thư mục `tree`; True = vừa làm. Gọi trước khi mở nhân (nơi gọi thứ 2 chờ nơi đầu xong)."""
    global _tried
    with _lock:
        mark = tree / MARK
        if _tried or sys.platform != "win32" or not (tree / "chrome.exe").exists():
            return False
        if mark.exists() and mark.read_text("utf-8") == MARK_TEXT:
            return False
        _tried = True
        try:
            _home(tree / "chrome.dll")
            for p in sorted((tree / "locales").glob("*.pak")):
                new = rename_pak(p.read_bytes())
                if new is not None:
                    _replace(p, new)
            _rename_exe(tree / "chrome.exe")
            mark.write_text(MARK_TEXT, "utf-8")
            return True
        except (OSError, ValueError, struct.error) as e:
            print(f"Đặt tên nhân: để lần sau ({e})", flush=True)
            return False
