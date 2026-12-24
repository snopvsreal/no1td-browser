"""Ảnh đại diện + màu của từng hồ sơ, để nhận ra nhanh trong danh sách, thanh địa chỉ và bảng hồ sơ.

profiles.color = 1 trong COLORS ("" = không màu); profiles.mark = "" (số hồ sơ) / "i:<biểu tượng>" / "t:<1-2 chữ hay 1 emoji>" /
"img:<lúc lưu>" (ảnh nằm ở bảng avatars, đã thu nhỏ sẵn trên giao diện nên không cần thư viện ảnh)."""
from __future__ import annotations

import time
import unicodedata
from html import escape

from . import db, profiles
from .look_icons import ICONS

COLORS = {"#0b7a70": "Mòng két", "#2563b8": "Xanh dương", "#127396": "Xanh biển", "#4d7c2a": "Xanh lá", "#8a6400": "Vàng sẫm",
          "#b4500f": "Cam", "#b23a48": "Đỏ", "#a63d7e": "Hồng", "#6b4fa0": "Tím", "#5b6770": "Xám"}
MAX_IMG = 200_000


def text_mark(v: str) -> str:
    """Tối đa 2 chữ, hoặc 1 emoji (emoji có thể gồm nhiều mã ghép lại)."""
    v = "".join(c for c in unicodedata.normalize("NFC", v or "") if c == "\u200d" or unicodedata.category(c)[0] not in "CZ")
    if not v:
        return ""
    if ord(v[0]) < 0x2000:
        return "".join(c for c in v if ord(c) < 0x2000)[:2]
    out = v[0]
    for a, c in zip(v, v[1:]):
        joined = c in "\u200d\ufe0f\u20e3" or a == "\u200d" or 0x1F3FB <= ord(c) <= 0x1F3FF
        flag = 0x1F1E6 <= ord(c) <= 0x1F1FF and len(out) == 1 and 0x1F1E6 <= ord(a) <= 0x1F1FF
        if not (joined or flag) or len(out) >= 12:
            break
        out += c
    return out


def kind_of(img: bytes) -> str:
    if img[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if img[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if img[:4] == b"RIFF" and img[8:12] == b"WEBP":
        return "image/webp"
    return ""


def set_color(pid: str, color: str) -> None:
    db.ex("UPDATE profiles SET color=? WHERE id=?", (color if color in COLORS else "", pid))


def set_mark(pid: str, mark: str) -> None:
    if mark.startswith("i:"):
        mark = mark if mark[2:] in ICONS else ""
    elif mark.startswith("t:"):
        t = text_mark(mark[2:])
        mark = "t:" + t if t else ""
    else:
        mark = ""
    db.ex("UPDATE profiles SET mark=? WHERE id=?", (mark, pid))
    db.ex("DELETE FROM avatars WHERE profile_id=?", (pid,))


def set_image(pid: str, img: bytes) -> None:
    if len(img) > MAX_IMG or not kind_of(img):
        raise profiles.ProfileError("Không dùng được ảnh này. Chọn ảnh PNG, JPG hoặc WebP")
    db.ex("INSERT OR REPLACE INTO avatars(profile_id, img) VALUES(?,?)", (pid, img))
    db.ex("UPDATE profiles SET mark=? WHERE id=?", (f"img:{int(time.time() * 1000)}", pid))


def image(pid: str) -> bytes | None:
    r = db.one("SELECT img FROM avatars WHERE profile_id=?", (pid,)) if profiles.valid_id(pid) else None
    return r["img"] if r else None


def copy(src: str, dst: str) -> None:
    db.ex("UPDATE profiles SET color=(SELECT color FROM profiles WHERE id=?), mark=(SELECT mark FROM profiles WHERE id=?) WHERE id=?", (src, src, dst))
    db.ex("INSERT OR REPLACE INTO avatars(profile_id, img) SELECT ?, img FROM avatars WHERE profile_id=?", (dst, src))


def svg(key: str) -> str:
    _, fill, d = ICONS[key]
    how = 'fill="currentColor"' if fill else 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"'
    return f'<svg viewBox="0 0 24 24" {how} aria-hidden="true"><path d="{d}"/></svg>'


def html(p: dict, size: int = 22) -> str:
    """Ô vuông nhận diện. Dùng chung cho mẫu trang và danh sách bên trái (JS chỉ chèn chuỗi này)."""
    mark, color, cls = p.get("mark") or "", p.get("color") or "", "pav"
    if mark.startswith("i:") and mark[2:] in ICONS:
        body = svg(mark[2:])
    elif mark.startswith("t:"):
        body = escape(mark[2:])
    elif mark.startswith("img:"):
        body, cls = f'<img src="/profiles/{escape(p["id"])}/avatar?v={escape(mark[4:])}" alt="" draggable="false">', "pav im"
    else:
        body = str(p.get("seq") or "")
        cls += f" l{len(body)}" if len(body) > 2 else ""
    style = f"--s:{size}px" + (f";--c:{color}" if color in COLORS else "")
    return f'<i class="{cls}{" c" if color in COLORS else ""}" style="{style}" aria-hidden="true">{body}</i>'
