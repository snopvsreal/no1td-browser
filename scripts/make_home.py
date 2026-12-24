"""Dựng trang chủ (tab mới) chung cho 2 nhân: n1b/home/home.html — engines/brand.py ghi vào chrome.dll (địa chỉ chrome://no1td),
Firefox mở thẳng bằng file://. Không JavaScript, ≤ ROOM byte (chỗ của trang gốc trong chrome.dll).
  uv run --no-project --isolated --with fonttools --with brotli python scripts/make_home.py
Sửa xong: tăng số ở MARK_TEXT trong engines/brand.py để nhân đã cài được ghi lại."""
import base64
import io
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "n1b"))
from look_icons import ICONS            # noqa: E402

ROOM = 11263
# biểu tượng vẽ gọn (logo gốc của Instagram dài 2 KB, không đủ chỗ)
SHORT = {"instagram": "M7 0h10a7 7 0 0 1 7 7v10a7 7 0 0 1-7 7H7a7 7 0 0 1-7-7V7a7 7 0 0 1 7-7zm0 2.2A4.8 4.8 0 0 0 2.2 7v10A4.8 4.8 0 0 0 7 21.8h10a4.8 4.8 0 0 0 4.8-4.8V7A4.8 4.8 0 0 0 17 2.2zM12 5.8a6.2 6.2 0 1 1 0 12.4 6.2 6.2 0 0 1 0-12.4zm0 2.2a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM18.4 4.2a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8z"}
SITES = [("facebook", "Facebook", "https://www.facebook.com/", "#1877f2"), ("tiktok", "TikTok", "https://www.tiktok.com/", ""),
         ("youtube", "YouTube", "https://www.youtube.com/", "#f00"), ("instagram", "Instagram", "https://www.instagram.com/", "#e4405f"),
         ("gmail", "Gmail", "https://mail.google.com/", "#ea4335"), ("telegram", "Telegram", "https://web.telegram.org/", "#26a5e4"),
         ("shopee", "Shopee", "https://shopee.vn/", "#ee4d2d"), ("x", "X", "https://x.com/", "")]
CHECKS = [("Kiểm tra IP", "https://browserleaks.com/ip"), ("Kiểm tra vân tay", "https://www.browserscan.net/")]
NAME, DOT = "no1tdBrowser", "#3fbdad"


def path(k: str) -> str:
    d = SHORT.get(k) or ICONS[k][2]
    out = []                                    # tách từng số: "1.234.567" là 2 số, làm tròn rồi phải giữ được chỗ ngăn
    for c, n in re.findall(r"([A-Za-z])|(-?(?:\d*\.\d+|\d+))", d):
        if n and len(n.split(".")[-1]) > 2 and "." in n:
            n = (f"{float(n):.2f}".rstrip("0").rstrip(".") or "0").replace("-0.", "-.").removeprefix("0") or "0"
        if n and out and not out[-1].isalpha() and n[0] != "-" and not (n[0] == "." and "." in out[-1]):
            n = " " + n
        out.append(c or n)
    return "".join(out)


def font() -> str:
    """Be Vietnam Pro (OFL) chỉ giữ chữ có trên trang."""
    text = NAME + "".join(s[1] for s in SITES) + "".join(c[0] for c in CHECKS) + "Tìm trên Google"
    parts = []
    for sub in ("latin", "vietnamese", "latin-ext"):
        f = TTFont(ROOT / "n1b/web/static/fonts" / f"bevietnampro-500-{sub}.woff2")
        f.flavor = None
        o = subset.Options(layout_features=["kern", "mark", "ccmp"], hinting=False, notdef_outline=False)
        s = subset.Subsetter(o)
        s.populate(text=text)
        s.subset(f)
        if len(f.getGlyphOrder()) > 1:
            b = io.BytesIO()
            f.save(b)
            parts.append(b)
    for p in parts:
        p.seek(0)
    f = Merger().merge(parts)
    f["name"].names = []
    f.flavor = "woff2"
    b = io.BytesIO()
    f.save(b)
    return base64.b64encode(b.getvalue()).decode()


CSS = """
@font-face{font-family:V;src:url(data:font/woff2;base64,%s)}
:root{color-scheme:light dark;--b:#f7f8f7;--p:#fff;--l:#d3dad6;--t:#16201c;--m:#5b6862;--a:#0f766e}
@media(prefers-color-scheme:dark){:root{--b:#131716;--p:#1e2422;--l:#39433e;--t:#ecf1ee;--m:#9aa7a1;--a:#3fb8a8}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;padding:24vh 24px 0;background:var(--b);color:var(--t);font:500 14px/20px V,"Segoe UI",sans-serif}
h1{display:flex;align-items:center;gap:14px;margin:0 0 32px;font-size:32px;line-height:40px;letter-spacing:-.02em;font-weight:500}
h1 svg{width:44px;height:44px}
form{position:relative;width:min(640px,100%%)}
form svg{position:absolute;left:18px;top:17px;width:20px;height:20px;color:var(--m);fill:none;stroke:currentColor;stroke-width:2;pointer-events:none}
input{width:100%%;height:54px;padding:0 20px 0 52px;border:1px solid var(--l);border-radius:0;outline:0;background:var(--p);color:inherit;font:16px "Segoe UI",sans-serif;box-shadow:0 2px 10px #0000000f}
input::placeholder{color:var(--m);opacity:1}
input:hover{border-color:var(--m)}
input:focus{border-color:var(--a);outline:1px solid var(--a)}
nav{display:flex;flex-wrap:wrap;justify-content:center;width:min(720px,100%%);margin-top:32px}
a{color:inherit;text-decoration:none}
nav a{display:grid;justify-items:center;gap:8px;width:88px;padding:10px 0}
i{display:grid;place-items:center;width:56px;height:56px;border:1px solid var(--l);background:var(--p)}
i svg{width:26px;height:26px;fill:currentColor}
nav a:hover i{border-color:var(--a)}
footer{display:flex;gap:32px;margin:auto 0 28px;padding-top:32px;color:var(--m)}
footer a:hover{color:var(--t);text-decoration:underline;text-underline-offset:4px}
a:focus-visible{outline:2px solid var(--a);outline-offset:2px}
@media(max-height:560px){body{padding-top:7vh}h1{margin-bottom:20px}nav{margin-top:16px}footer{padding-top:12px;margin-bottom:16px}}
@media(max-width:752px){nav{width:352px;margin-top:20px}}
"""


def build(w: str) -> bytes:
    css = (CSS % w).replace("\n", "")
    tiles = "".join(f'<a href="{u}"><i{f" style=color:{c}" if c else ""}><svg viewBox="0 0 24 24"><path d="{path(k)}"/></svg></i>{n}</a>' for k, n, u, c in SITES)
    mark = ('<svg viewBox="60 60 392 392" aria-hidden="true"><path fill="#14201d" d="M60 60h392v392H60z"/><path fill="#f2f3f1" fill-rule="evenodd" '
            f'd="M96 120h321v273H96zM122 179v188h269V179z"/><g fill="none" stroke="{DOT}"><circle cx="256.5" cy="286" r="12" fill="{DOT}" stroke="none"/>'
            '<path stroke-width="22" d="M225 274a34 34 0 1 1 0 24M191 262a69 69 0 1 1 20 77"/></g></svg>')
    html = ('<!doctype html><!--no1td--><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="referrer" content="no-referrer">'
            f'<title>Trang chủ</title><style>{css}</style></head><body><h1>{mark}{NAME}</h1><form action="https://www.google.com/search" role="search">'
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L21 21"/></svg>'
            '<input name="q" type="search" autocomplete="off" autofocus aria-label="Tìm trên Google" placeholder="Tìm trên Google"></form>'
            f'<nav aria-label="Trang hay vào">{tiles}</nav><footer>' + "".join(f'<a href="{u}">{n}</a>' for n, u in CHECKS) + "</footer></body></html>")
    return html.encode()


b = build(font())
print(len(b), "/", ROOM)
assert len(b) <= ROOM
(ROOT / "n1b/home/home.html").write_bytes(b)
