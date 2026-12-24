"""Cookie: đọc JSON (EditThisCookie, Cookie-Editor, Playwright) hoặc Netscape cookies.txt; nạp / xuất qua CDP (hồ sơ
Chromium đang mở) hoặc Playwright (Firefox)."""
from __future__ import annotations

import json

_SAMESITE = {"no_restriction": "None", "none": "None", "lax": "Lax", "strict": "Strict", "unspecified": ""}


class CookieError(RuntimeError):
    pass


def _one(c: dict) -> dict | None:
    name, value = c.get("name"), c.get("value")
    domain = c.get("domain") or c.get("host")
    if not name or value is None or not domain:
        return None
    out = {"name": str(name), "value": str(value), "domain": str(domain), "path": c.get("path") or "/",
           "httpOnly": bool(c.get("httpOnly", False)), "secure": bool(c.get("secure", False))}
    exp = c.get("expires", c.get("expirationDate", c.get("expiry")))
    if isinstance(exp, (int, float)) and exp > 0 and not c.get("session"):
        out["expires"] = float(exp)
    ss = _SAMESITE.get(str(c.get("sameSite", "")).lower())
    if ss:
        out["sameSite"] = ss
        if ss == "None":
            out["secure"] = True
    return out


def parse(text: str) -> list[dict]:
    text = (text or "").strip()
    if not text:
        return []
    if text[0] in "[{":
        try:
            data = json.loads(text)
        except ValueError as e:
            raise CookieError(f"Cookie JSON sai cú pháp: {e}") from e
        if isinstance(data, dict):
            data = data.get("cookies") or []
        out = [x for x in (_one(c) for c in data if isinstance(c, dict)) if x]
    else:                                           # Netscape cookies.txt
        out = []
        for line in text.splitlines():
            if not line.strip() or (line.startswith("#") and not line.startswith("#HttpOnly_")):
                continue
            parts = line.split("\t")
            if len(parts) < 7:
                continue
            dom = parts[0]
            http_only = dom.startswith("#HttpOnly_")
            dom = dom.replace("#HttpOnly_", "")
            c = {"domain": dom, "path": parts[2], "secure": parts[3].upper() == "TRUE", "name": parts[5],
                 "value": parts[6], "httpOnly": http_only}
            try:
                if int(parts[4]) > 0:
                    c["expires"] = float(parts[4])
            except ValueError:
                pass
            out.append(c)
    if not out:
        raise CookieError("Không có cookie hợp lệ")
    return out


def _cdp(endpoint: str, method: str, params: dict | None = None) -> dict:
    import urllib.request
    from websockets.sync.client import connect
    base = endpoint.replace("ws://", "http://").split("/devtools")[0]
    if endpoint.startswith("http"):
        base = endpoint.rstrip("/")
    ver = json.loads(urllib.request.urlopen(base + "/json/version", timeout=5).read())
    with connect(ver["webSocketDebuggerUrl"], open_timeout=5, max_size=None) as c:
        c.send(json.dumps({"id": 1, "method": method, "params": params or {}}))
        while True:
            m = json.loads(c.recv(timeout=20))
            if m.get("id") == 1:
                if "error" in m:
                    raise CookieError(m["error"].get("message", "CDP lỗi"))
                return m.get("result") or {}


def import_cdp(endpoint: str, items: list[dict]) -> int:
    cookies = []
    for c in items:
        x = {k: c[k] for k in ("name", "value", "domain", "path", "secure", "httpOnly") if k in c}
        if "expires" in c:
            x["expires"] = c["expires"]
        if c.get("sameSite"):
            x["sameSite"] = c["sameSite"]
        if c.get("hostOnly"):           # ghi domain thì thành cookie của cả tên miền con, __Host-* bị từ chối
            x["url"] = f"http{'s' if x.get('secure') else ''}://{x.pop('domain')}{x.get('path') or '/'}"
        cookies.append(x)
    try:
        _cdp(endpoint, "Storage.setCookies", {"cookies": cookies})
        return len(cookies)
    except CookieError:                 # 1 cookie sai là trình duyệt từ chối cả loạt -> nạp từng cái
        n = 0
        for x in cookies:
            try:
                _cdp(endpoint, "Storage.setCookies", {"cookies": [x]})
                n += 1
            except CookieError:
                pass
        return n


def export_cdp(endpoint: str) -> list[dict]:
    return _cdp(endpoint, "Storage.getCookies").get("cookies", [])
