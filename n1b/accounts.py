"""Kho tài khoản: tên đăng nhập, mật khẩu, khoá 2FA của từng trang, gắn với hồ sơ. Mật khẩu + khoá 2FA khoá bằng DPAPI.
KHÔNG đưa ra REST API / MCP. Mật khẩu và mã chỉ được nhập vào đúng trang của tài khoản (match)."""
from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import re
import struct
import time
from urllib.parse import parse_qs, unquote, urlsplit

from . import db, profiles
from .secretbox import SecretError, seal, unseal


class AccountError(RuntimeError):
    pass


# ---------- mã 2FA (RFC 6238) ----------

def parse_totp(v: str) -> dict:
    """Khoá base32 hoặc link otpauth://totp/… -> {s, alg, digits, period}. Rỗng -> {}."""
    v = (v or "").strip()
    if not v:
        return {}
    d = {"alg": "SHA1", "digits": 6, "period": 30}
    if v.lower().startswith("otpauth:"):
        u = urlsplit(v)
        q = {k.lower(): x[0] for k, x in parse_qs(u.query).items()}
        if u.netloc.lower() != "totp":
            raise AccountError("Chỉ hỗ trợ mã 2FA theo thời gian (TOTP)")
        v = q.get("secret", "")
        d["alg"] = q.get("algorithm", "SHA1").upper().replace("-", "")
        try:
            d["digits"], d["period"] = int(q.get("digits", 6)), int(q.get("period", 30))
        except ValueError:
            raise AccountError("Link 2FA sai số chữ số hoặc chu kỳ") from None
        if d["alg"] not in ("SHA1", "SHA256", "SHA512") or d["digits"] not in (6, 7, 8) or not 10 <= d["period"] <= 300:
            raise AccountError("Link 2FA dùng kiểu mã chưa hỗ trợ")
    s = re.sub(r"[\s-]", "", v).upper().rstrip("=")
    try:
        if not s:
            raise ValueError
        base64.b32decode(s + "=" * (-len(s) % 8))
    except (ValueError, binascii.Error):
        raise AccountError("Khoá 2FA phải là chữ A–Z và số 2–7 (khoá thiết lập, không phải mã 6 số)") from None
    return {"s": s, **d}


def totp(d: dict, at: float | None = None) -> tuple[str, int]:
    """(mã, số giây còn lại)"""
    at = time.time() if at is None else at
    key = base64.b32decode(d["s"] + "=" * (-len(d["s"]) % 8))
    h = hmac.new(key, struct.pack(">Q", int(at) // d["period"]), getattr(hashlib, d["alg"].lower())).digest()
    o = h[-1] & 15
    n = (struct.unpack(">I", h[o:o + 4])[0] & 0x7FFFFFFF) % 10 ** d["digits"]
    return str(n).zfill(d["digits"]), d["period"] - int(at) % d["period"]


# ---------- trang ----------

def clean_site(v: str) -> str:
    v = (v or "").strip().lower()
    if not v:
        raise AccountError("Chưa điền trang web")
    h = (urlsplit(v if "//" in v else "//" + v).hostname or "").removeprefix("www.").strip(".")
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?", h) or ("." not in h and h != "localhost"):
        raise AccountError(f"Trang web chưa đúng: {v[:60]} (ví dụ facebook.com)")
    return h


def match(site: str, url: str) -> bool:
    u = urlsplit(url or "")
    h = (u.hostname or "").lower()
    safe = u.scheme == "https" or h in ("localhost", "127.0.0.1")
    return bool(site) and safe and (h == site or h.endswith("." + site))


# ---------- lưu ----------

def _pub(r: dict) -> dict:
    r["has_pw"], r["has_otp"] = bool(r.pop("password")), bool(r.pop("totp"))
    return r


def listing(q: str = "", pid: str = "", loose: bool = False) -> list[dict]:
    """Không có mật khẩu trong kết quả."""
    sql, a = ("SELECT a.*, p.name pname, p.deleted_at pdel FROM accounts a LEFT JOIN profiles p ON p.id=a.profile_id WHERE 1=1", [])
    if pid:
        sql += " AND a.profile_id=?"
        a.append(pid)
    if loose:
        sql += " AND (a.profile_id='' OR p.id IS NULL)"
    if q:
        sql += " AND " + db.like("a.site", "a.username", "a.notes", "p.name")
        a += [db.fold(q)] * 4
    return [_pub(r) for r in db.q(sql + " ORDER BY a.site, p.seq DESC, a.username", a) if not r["pdel"]]


def get(aid: str) -> dict | None:
    r = db.one("SELECT * FROM accounts WHERE id=?", (str(aid),))
    return _pub(r) if r else None


def secret(aid: str) -> dict:
    """{password, otp}: chỉ gọi khi thật sự cần dùng."""
    r = db.one("SELECT password, totp FROM accounts WHERE id=?", (aid,))
    if not r:
        raise AccountError("Không có tài khoản này")
    try:
        return {"password": unseal(r["password"]), "otp": json.loads(unseal(r["totp"]) or "{}")}
    except (SecretError, ValueError) as e:
        raise AccountError(f"Không mở được mật khẩu: {e}") from e


def _pid(v) -> str:
    return v if profiles.valid_id(v) and profiles.get(v) else ""


def save(aid: str | None, site: str, username: str, password: str | None, otp: str | None, profile_id: str = "", notes: str = "") -> str:
    """password / otp = None: giữ nguyên."""
    site, username = clean_site(site), (username or "").strip()[:200]
    if not username:
        raise AccountError("Chưa điền tên đăng nhập")
    t = None if otp is None else parse_totp(otp)
    old = db.one("SELECT * FROM accounts WHERE id=?", (aid,)) if aid else None
    pw = old["password"] if password is None and old else seal(password or "")
    ts = old["totp"] if t is None and old else seal(json.dumps(t)) if t else ""
    now = time.time()
    if old:
        db.ex("UPDATE accounts SET site=?, username=?, password=?, totp=?, profile_id=?, notes=?, updated=? WHERE id=?",
              (site, username, pw, ts, _pid(profile_id), notes[:2000], now, aid))
        return aid
    aid = db.new_id()[:16]
    db.ex("INSERT INTO accounts(id, site, username, password, totp, profile_id, notes, created, updated) VALUES(?,?,?,?,?,?,?,?,?)",
          (aid, site, username, pw, ts, _pid(profile_id), notes[:2000], now, now))
    return aid


def delete(ids: list[str]) -> int:
    return sum(db.ex("DELETE FROM accounts WHERE id=?", (i,)) or 0 for i in ids)


def code(aid: str) -> tuple[str, int]:
    d = secret(aid)["otp"]
    if not d:
        raise AccountError("Tài khoản này chưa có khoá 2FA")
    return totp(d)


def parse_bulk(text: str) -> tuple[list[tuple[str, str, str]], list[str]]:
    """Mỗi dòng: tên|mật khẩu|khoá 2FA, hoặc cách nhau bằng Tab (dán từ Excel). Trả (các dòng đúng, lỗi từng dòng)."""
    rows, bad = [], []
    for i, ln in enumerate((text or "").splitlines(), 1):
        if not ln.strip():
            continue
        p = ln.split("\t") if "\t" in ln else ln.split("|")
        if len(p) < 2 or not p[0].strip() or not p[1]:
            bad.append(f"Dòng {i}: cần tên đăng nhập và mật khẩu")
            continue
        if len(p) > 3:
            bad.append(f"Dòng {i}: có {len(p)} phần, chỉ nhận 3. Mật khẩu có dấu | thì dán từ Excel")
            continue
        o = p[2].strip() if len(p) > 2 else ""
        try:
            parse_totp(o)
        except AccountError as e:
            bad.append(f"Dòng {i}: {e}")
            continue
        rows.append((p[0].strip(), p[1], o))
    return rows, bad


def add_bulk(site: str, text: str, assign: bool, group: str = "") -> tuple[int, int]:
    """assign: gắn lần lượt vào hồ sơ chưa có tài khoản ở trang này. Có dòng sai thì không thêm dòng nào."""
    site = clean_site(site)
    rows, bad = parse_bulk(text)
    if bad:
        raise AccountError("; ".join(bad[:4]) + (f" (và {len(bad) - 4} dòng nữa)" if len(bad) > 4 else ""))
    if not rows:
        raise AccountError("Chưa có dòng nào")
    free: list[str] = []
    if assign:
        used = {r["profile_id"] for r in db.q("SELECT profile_id FROM accounts WHERE site=?", (site,))}
        free = [p["id"] for p in profiles.listing(group, sort="created_old") if p["id"] not in used]
    for i, (u, pw, o) in enumerate(rows):
        save(None, site, u, pw, o, free[i] if i < len(free) else "")
    return len(rows), min(len(rows), len(free))


# ---------- dùng trong quy trình ----------

class Ref(dict):
    """$account: tên và trang đọc tự do; mật khẩu / mã chỉ đọc được trong khối gõ chữ, khi trang đang mở đúng là trang của
    tài khoản. Không nằm trong dict nên không lọt vào bản ghi / JSON."""

    def __init__(self, a: dict, url: str = "", typing: bool = False, used=None, preview: bool = False):
        super().__init__(username=a["username"], site=a["site"], notes=a["notes"])
        self._a, self._url, self._typing, self._used, self._pv = a, url, typing, used, preview

    def get(self, k, d=None):
        if k not in ("password", "code"):
            return super().get(k, d)
        from .flow.expr import ExprError
        if self._pv:
            return "••••••"
        if not self._typing:
            raise ExprError("Mật khẩu và mã 2FA chỉ dùng được trong khối Gõ chữ")
        if not match(self._a["site"], self._url):
            raise ExprError(f"Trang đang mở không phải {self._a['site']}, không nhập mật khẩu")
        try:
            if k == "password":
                v = secret(self._a["id"])["password"]
            else:
                v, left = code(self._a["id"])
                if left < 4:                    # sắp hết hạn: chờ mã mới
                    time.sleep(left + 0.3)
                    v = code(self._a["id"])[0]
        except AccountError as e:
            raise ExprError(str(e)) from e
        if not v:
            raise ExprError("Tài khoản này chưa có mật khẩu")
        if self._used:
            self._used(v)
        return v


def pick(pid: str, url: str = "") -> dict | None:
    """Tài khoản của hồ sơ hợp với trang đang mở; không có trang nào khớp thì lấy cái duy nhất."""
    rows = listing(pid=pid)
    hit = [a for a in rows if match(a["site"], url)]
    hit.sort(key=lambda a: -len(a["site"]))
    return hit[0] if hit else rows[0] if len(rows) == 1 else None


class _None(dict):
    def get(self, k, d=None):
        from .flow.expr import ExprError
        raise ExprError("Hồ sơ này chưa có tài khoản cho trang đang mở. Thêm ở trang Tài khoản")


class _Sites(dict):
    def get(self, k, d=None):
        from .flow.expr import ExprError
        try:
            s = clean_site(str(k))
        except AccountError as e:
            raise ExprError(str(e)) from e
        if s not in self:
            raise ExprError(f"Hồ sơ này chưa có tài khoản {s}")
        return self[s]


def scope(pid: str, url: str = "", typing: bool = False, used=None, preview: bool = False) -> dict:
    """$account = tài khoản hợp với trang đang mở; $accounts["facebook.com"] = theo trang."""
    if not pid:
        return {"account": _None(), "accounts": _Sites()}
    rows, by = listing(pid=pid), _Sites()
    a = pick(pid, url) or (rows[0] if preview and rows else None)
    for x in rows:
        by.setdefault(x["site"], Ref(x, url, typing, used, preview))
    return {"account": Ref(a, url, typing, used, preview) if a else _None(), "accounts": by}


# ---------- điền vào trang ----------

# tìm ô đang nhìn thấy: tên đăng nhập / mật khẩu / mã. Chỉ đọc, không sửa trang.
FIND = r"""(kind) => {
  const see = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 4 && r.height > 4 && s.visibility !== 'hidden' && s.opacity !== '0' && !e.disabled && !e.readOnly };
  const walk = r => { let o = [...r.querySelectorAll('input')]; r.querySelectorAll('*').forEach(e => { if (e.shadowRoot) o = o.concat(walk(e.shadowRoot)) }); return o };
  const all = walk(document).filter(see), key = e => [e.name, e.id, e.autocomplete, e.placeholder, e.getAttribute('aria-label')].join(' ').toLowerCase();
  const pw = all.filter(e => e.type === 'password' && !/new-password/.test(e.autocomplete)), txt = all.filter(e => /^(text|email|tel|number|)$/.test(e.type));
  const otp = all.find(e => e.autocomplete === 'one-time-code') || txt.concat(pw).find(e => /otp|2fa|totp|approvals_code|verification|security.?code|mã xác|(^|[^a-z])code/.test(key(e)));
  if (kind === 'code') return otp || null;
  if (kind === 'password') return pw.find(e => e !== otp) || null;
  const p = pw.find(e => e !== otp), named = txt.filter(e => e !== otp && /user|email|login|phone|tài khoản|đăng nhập|identifier|account/.test(key(e)) && !/search|tìm/.test(key(e)));
  if (p) { const before = txt.filter(e => e !== otp && (e.compareDocumentPosition(p) & 4) && (!p.form || !e.form || e.form === p.form)); return before.find(e => named.includes(e)) || before[before.length - 1] || null }
  return named[0] || null;
}"""


def fill(aid: str) -> str:
    """Điền vào tab đang xem của hồ sơ (qua CDP, thế giới riêng nên trang không thấy script)."""
    from .cdp import Cdp
    a = get(aid)
    if not a:
        raise AccountError("Không có tài khoản này")
    pid = a["profile_id"]
    ep = profiles.endpoint(pid) if pid else ""
    if not ep:
        raise AccountError("Mở hồ sơ gắn với tài khoản này trước" if pid else "Gắn tài khoản với một hồ sơ trước")
    c = Cdp(ep)
    try:
        tabs = [t for t in c.pages() if not t["url"].startswith("devtools://")]
        hit = next((t for t in tabs if match(a["site"], t["url"])), None)
        if not hit:
            c.send("Target.createTarget", {"url": f"https://{a['site']}"})
            return f"Đã mở {a['site']}. Tới trang đăng nhập rồi bấm Điền lần nữa"
        c.send("Target.activateTarget", {"targetId": hit["targetId"]})
        s = c.attach(hit["targetId"])
        fr = c.send("Page.getFrameTree", {}, s)["frameTree"]["frame"]
        if not match(a["site"], fr["url"]):
            raise AccountError("Trang vừa chuyển đi chỗ khác, thử lại")
        w = c.send("Page.createIsolatedWorld", {"frameId": fr["id"]}, s)["executionContextId"]
        sec, done = secret(aid), []
        for kind, label, v in (("username", "tên đăng nhập", a["username"]), ("password", "mật khẩu", sec["password"]),
                               ("code", "mã 2FA", totp(sec["otp"])[0] if sec["otp"] else "")):
            if not v:
                continue
            ok = c.send("Runtime.evaluate", {"contextId": w, "returnByValue": True, "expression":
                        f"(() => {{ const e = ({FIND})('{kind}'); if (!e) return false; e.focus(); e.select && e.select(); return e.getRootNode().activeElement === e }})()"}, s)
            if ok["result"].get("value"):
                c.send("Input.insertText", {"text": v}, s)
                done.append(label)
        if not done:
            raise AccountError("Không thấy ô đăng nhập trên trang đang mở")
        return "Đã điền " + ", ".join(done)
    finally:
        c.close()
