"""File khoá bằng mật khẩu, đọc được ở vị trí bất kỳ. AES-256-GCM theo khúc 1 MiB, khoá scrypt.
  đầu   = N1BK | phiên bản | logN | r | p | muối 32 | nonce 8 | cỡ khúc 4
  khúc  = độ dài 4 | cờ 1 | chữ mã | thẻ 16       (nonce = nonce 8 + số thứ tự 4, dữ liệu kèm = đầu + thứ tự + độ dài + cờ)
  cuối  = 1 khúc rỗng cờ 1. Thiếu, dư, đảo hay sửa khúc nào cũng không mở được."""
from __future__ import annotations

import hashlib
import io
import os
import struct
from pathlib import Path

MAGIC, CHUNK, TAG, REC = b"N1BK", 1 << 20, 16, 5
_HEAD = struct.Struct(">4sBBBB32s8sI")


class SealError(RuntimeError):
    pass


def _aes(pw: str, head: bytes):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    _, _, n, r, p, salt, _, _ = _HEAD.unpack(head)
    return AESGCM(hashlib.scrypt(pw.encode(), salt=salt, n=1 << n, r=r, p=p, maxmem=256 << 20, dklen=32))


def _aad(head: bytes, i: int, n: int, flag: int) -> bytes:
    return head + struct.pack(">IIB", i, n, flag)


class Writer(io.RawIOBase):
    def __init__(self, path: Path, pw: str):
        self.head = _HEAD.pack(MAGIC, 1, 16, 8, 1, os.urandom(32), os.urandom(8), CHUNK)
        self.aes, self.buf, self.i = _aes(pw, self.head), bytearray(), 0
        self.f = open(path, "wb")
        self.f.write(self.head)

    def writable(self):
        return True

    def write(self, b) -> int:
        self.buf += b
        while len(self.buf) >= CHUNK:
            self._put(bytes(self.buf[:CHUNK]), 0)
            del self.buf[:CHUNK]
        return len(b)

    def _put(self, data: bytes, flag: int) -> None:
        if self.i >= 0xFFFFFFFE:
            raise SealError("Bản sao lưu quá lớn")
        ct = self.aes.encrypt(self.head[40:48] + struct.pack(">I", self.i), data, _aad(self.head, self.i, len(data), flag))
        self.f.write(struct.pack(">IB", len(data), flag) + ct)
        self.i += 1

    def finish(self) -> None:
        """Chỉ gọi khi đã ghi đủ; không gọi thì file không mở được."""
        if self.buf:
            self._put(bytes(self.buf), 0)
            self.buf.clear()
        self._put(b"", 1)
        self.f.flush()
        os.fsync(self.f.fileno())

    def close(self):
        if not self.closed:
            self.f.close()
        super().close()


class Reader(io.RawIOBase):
    def __init__(self, path: Path, pw: str):
        self.f = open(path, "rb")
        try:
            self.head = self.f.read(_HEAD.size)
            if len(self.head) != _HEAD.size or self.head[:4] != MAGIC:
                raise SealError("Đây không phải file sao lưu của no1tdBrowser")
            _, ver, n, r, p, _, _, chunk = _HEAD.unpack(self.head)
            if ver != 1:
                raise SealError("File sao lưu của bản app mới hơn, cập nhật app rồi thử lại")
            if (n, r, p, chunk) != (16, 8, 1, CHUNK):
                raise SealError("File sao lưu bị hỏng")
            body = os.fstat(self.f.fileno()).st_size - _HEAD.size - REC - TAG
            full, rest = divmod(body, CHUNK + REC + TAG)
            if body < 0 or (rest and rest <= REC + TAG):
                raise SealError("File sao lưu bị thiếu, có thể chưa chép xong")
            self.n = full + (1 if rest else 0)
            self.size = full * CHUNK + (rest - REC - TAG if rest else 0)
            self.aes, self.pos, self.at, self.cur = _aes(pw, self.head), 0, -1, b""
            if self.n:
                self._load(0, "Sai mật khẩu, hoặc file đã bị sửa")
            self._chunk(self.n, 1, "File sao lưu bị thiếu, có thể chưa chép xong" if self.n else "Sai mật khẩu, hoặc file đã bị sửa")
        except Exception:
            self.f.close()
            raise

    def _chunk(self, i: int, flag: int, err: str) -> bytes:
        from cryptography.exceptions import InvalidTag
        want = 0 if flag else min(CHUNK, self.size - i * CHUNK)
        self.f.seek(_HEAD.size + min(i * (CHUNK + REC + TAG), self.size + i * (REC + TAG)))
        h = self.f.read(REC)
        if h != struct.pack(">IB", want, flag):
            raise SealError(err)
        try:
            return self.aes.decrypt(self.head[40:48] + struct.pack(">I", i), self.f.read(want + TAG), _aad(self.head, i, want, flag))
        except InvalidTag:
            raise SealError(err) from None

    def _load(self, i: int, err: str = "File sao lưu bị hỏng") -> None:
        if i != self.at:
            self.cur, self.at = self._chunk(i, 0, err), i

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, off, whence=0):
        self.pos = max(0, off + (0 if whence == 0 else self.pos if whence == 1 else self.size))
        return self.pos

    def readinto(self, b) -> int:
        if self.pos >= self.size:
            return 0
        i, k = divmod(self.pos, CHUNK)
        self._load(i)
        part = self.cur[k:k + len(b)]
        b[:len(part)] = part
        self.pos += len(part)
        return len(part)

    def verify(self, tick=None) -> None:
        for i in range(self.n):
            self._load(i)
            if tick:
                tick(i + 1, self.n)

    def close(self):
        if not self.closed:
            self.f.close()
        super().close()
