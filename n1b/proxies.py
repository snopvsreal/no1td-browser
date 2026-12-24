"""Kho proxy: proxy thường (http / https / socks4 / socks5), proxy xoay (api Proxy.vn / TMProxy / link tuỳ chỉnh,
cổng cố định + link đổi IP, cổng tự xoay). Nhập hàng loạt kiểu PolyLogin: mỗi dòng 1 proxy, có thể kèm [link đổi IP]
và {ghi chú}. Kiểm tra = IP ra ngoài + nước + độ trễ."""
from __future__ import annotations

import json
import re
import threading
import time
from urllib.parse import quote, urlsplit

from . import db
from . import proxy_rotate as pr

SCHEMES = ("http", "https", "socks4", "socks5")
_rot_lock = threading.Lock()
CUR_TTL = 60


class ProxyError(RuntimeError):
    pass


class ProxyDown(ProxyError):
    """Không nối được tới cổng proxy (khác với nhà cung cấp bắt chờ, proxy đã xoá…)."""


def _row(r: dict | None) -> dict | None:
    if r:
        try:
            r["rot_d"] = json.loads(r.get("rot") or "{}")
        except ValueError:
            r["rot_d"] = {}
    return r


def get(pid: str) -> dict | None:
    return _row(db.one("SELECT * FROM proxies WHERE id=?", (pid,)))


def name(x: dict) -> str:
    return x.get("label") or (host_port(x["url"]) if x.get("url") else "Proxy xoay")


def choices() -> list[dict]:
    """Kho proxy để chọn: chạy được trước, ít hồ sơ dùng trước, lỗi xuống cuối."""
    return sorted(listing(), key=lambda x: (x["status"] == "bad", x["status"] != "ok", x["used_by"]))


def listing(q: str = "", kind: str = "", status: str = "") -> list[dict]:
    sql, args = "SELECT * FROM proxies WHERE 1=1", []
    if kind in ("static", "api", "link", "auto"):
        sql += " AND kind=?"
        args.append(kind)
    elif kind == "rot":
        sql += " AND kind<>'static'"
    if status == "ok":
        sql += " AND status='ok'"
    elif status == "bad":
        sql += " AND status='bad'"
    elif status == "new":
        sql += " AND (status='' OR status IS NULL)"
    if q:
        sql += " AND " + db.like("label", "url", "ip", "note", "country")
        args += [db.fold(q)] * 5
    sql += " ORDER BY seq DESC, created DESC"
    rows = [_row(r) for r in db.q(sql, args)]
    use = usage()
    for r in rows:
        r["used_by"] = use.get(r["id"], 0)
    return rows


def usage() -> dict[str, int]:
    return {r["proxy_id"]: r["n"] for r in db.q(
        "SELECT proxy_id, COUNT(*) n FROM profiles WHERE deleted_at IS NULL AND proxy_id != '' GROUP BY proxy_id")}


def mask(url: str) -> str:
    """Che mật khẩu khi hiện ra."""
    try:
        u = urlsplit(url)
        if u.password:
            return url.replace(":" + u.password + "@", ":••••@", 1)
    except ValueError:
        pass
    return url


def host_port(url: str) -> str:
    try:
        u = urlsplit(url)
        return f"{u.hostname}:{u.port}"
    except ValueError:
        return url


def normalize(line: str, scheme: str = "http") -> str:
    """socks5://u:p@h:port · h:port · h:port:u:p · u:p@h:port · u:p:h:port -> scheme://[u:p@]host:port"""
    s = line.strip()
    if not s:
        raise ValueError("trống")
    if "://" not in s:
        parts = s.split(":")
        if "@" in s or len(parts) == 2:
            s = f"{scheme}://{s}"
        elif len(parts) == 4 and parts[1].isdecimal():
            s = f"{scheme}://{parts[2]}:{parts[3]}@{parts[0]}:{parts[1]}"
        elif len(parts) == 4 and parts[3].isdecimal():
            s = f"{scheme}://{parts[0]}:{parts[1]}@{parts[2]}:{parts[3]}"
        else:
            raise ValueError("không nhận ra dạng proxy")
    u = urlsplit(s)
    sch = (u.scheme or "").lower()
    if sch == "socks5h":
        sch = "socks5"
    if sch not in SCHEMES:
        raise ValueError(f"kiểu {sch} không hỗ trợ")
    try:
        port = u.port
    except ValueError as e:
        raise ValueError("cổng phải là số từ 1 tới 65535") from e
    if not u.hostname or not port:
        raise ValueError("thiếu máy chủ hoặc cổng")
    cred = ""
    if u.username or u.password:
        from urllib.parse import unquote
        cred = f"{quote(unquote(u.username or ''), safe='')}:{quote(unquote(u.password or ''), safe='')}@"
    return f"{sch}://{cred}{u.hostname}:{u.port}"


_LINE = re.compile(r"^(?P<p>[^\s\[{]+)\s*(?:\[(?P<link>[^\]]*)\])?\s*(?:\{(?P<note>[^}]*)\})?\s*$")


def parse(text: str, scheme: str = "http") -> list[dict]:
    """Đọc từng dòng, CHƯA ghi gì: {line, url, link, note, err, dup}. err = dòng sai vì sao, dup = trùng với dòng số mấy."""
    scheme = scheme if scheme in SCHEMES else "http"
    out, seen = [], {}
    for i, raw in enumerate(text.splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        r = {"line": i, "url": "", "link": "", "note": "", "err": "", "dup": 0}
        out.append(r)
        m = _LINE.match(line)
        if not m:
            r["err"] = "không nhận ra dạng proxy"
            continue
        try:
            r["url"] = normalize(m.group("p"), scheme)
        except ValueError as e:
            r["err"] = str(e)
            continue
        r["link"], r["note"] = (m.group("link") or "").strip(), (m.group("note") or "").strip()[:200]
        if r["link"] and not re.match(r"^https?://\S+$", r["link"]):
            r["err"] = "link đổi IP phải là http(s)://…"
            continue
        first = seen.setdefault(r["url"], i)
        r["dup"] = 0 if first == i else first
    return out


def read(text: str, scheme: str = "http") -> tuple[list[dict], list[str]]:
    """Danh sách để GÁN cho hồ sơ: (dòng đúng, lời báo dòng sai). Dòng trùng cũng là sai, không thì 2 hồ sơ chung 1 proxy."""
    rows = parse(text, scheme)
    return ([r for r in rows if not r["err"] and not r["dup"]],
            [f"Dòng {r['line']}: {r['err'] or 'trùng dòng ' + str(r['dup'])}" for r in rows if r["err"] or r["dup"]])


def _insert(r: dict, label: str = "") -> str:
    pid = db.new_id()[:12]
    seq = ((db.one("SELECT MAX(seq) m FROM proxies") or {}).get("m") or 0) + 1
    db.ex("INSERT INTO proxies(id, label, kind, scheme, url, change_url, rot, note, created, seq) VALUES(?,?,?,?,?,?,?,?,?,?)",
          (pid, label.strip()[:60], "link" if r["link"] else "static", urlsplit(r["url"]).scheme, r["url"], r["link"],
           json.dumps({"kind": "link", "change_url": r["link"]} if r["link"] else {}), r["note"], time.time(), seq))
    return pid


def known(url: str) -> dict | None:
    """Proxy trong kho đúng địa chỉ + đúng tài khoản này."""
    return _row(db.one("SELECT * FROM proxies WHERE url=? AND kind IN ('static', 'link') ORDER BY seq LIMIT 1", (url,)))


def keep(rows: list[dict]) -> list[str]:
    """Các dòng read() đã nhận -> mã proxy theo đúng thứ tự; proxy có sẵn trong kho thì dùng lại, không thêm bản thứ hai."""
    out = []
    for r in rows:
        x = known(r["url"])
        if x and r["link"] and r["link"] != x["change_url"]:        # dán kèm link đổi IP mới: ghi vào proxy đang có
            db.ex("UPDATE proxies SET kind='link', change_url=?, rot=? WHERE id=?",
                  (r["link"], json.dumps({**x["rot_d"], "kind": "link", "change_url": r["link"]}), x["id"]))
        out.append(x["id"] if x else _insert(r))
    return out


def one(text: str, scheme: str = "http") -> str:
    """Proxy dán cho 1 hồ sơ -> mã trong kho. Sai hoặc dán nhiều proxy thì báo, chưa ghi gì."""
    rows = parse(text, scheme)
    bad = next((r for r in rows if r["err"]), None)
    if bad:
        raise ProxyError(f"Dòng {bad['line']}: {bad['err']}" if len(rows) > 1 else f"Proxy chưa đúng: {bad['err']}")
    if len(rows) != 1:
        raise ProxyError("Mỗi hồ sơ chỉ dùng 1 proxy, bạn đang dán " + str(len(rows)) if rows else "Chưa dán proxy nào")
    return keep(rows)[0]


def add_bulk(text: str, scheme: str = "http", mode: str = "skip", label: str = "") -> tuple[list[str], list[str]]:
    """Nhập vào kho. mode: skip = bỏ trùng, keep = giữ trùng. Trả (id đã thêm theo thứ tự, dòng lỗi)."""
    have = {r["url"] for r in db.q("SELECT url FROM proxies WHERE kind='static' OR kind='link'")}
    added, bad = [], []
    for r in parse(text, scheme):
        if r["err"]:
            bad.append(f"Dòng {r['line']}: {r['err']}")
        elif mode != "skip" or r["url"] not in have:
            have.add(r["url"])
            added.append(_insert(r, label))
    return added, bad


def add_rotating(kind: str, provider: str, key: str, new_url: str, cur_url: str, change_url: str, fixed: str,
                 scheme: str, isp: str, region: str, label: str) -> dict:
    if kind not in pr.KINDS:
        raise ProxyError("Chưa chọn kiểu proxy xoay")
    scheme = scheme if scheme in ("http", "socks5") else "http"
    rot: dict = {"kind": kind, "scheme": scheme}
    url = ""

    def link(s: str, what: str) -> str:
        s = s.strip()
        if not re.match(r"^https?://\S+$", s):
            raise ProxyError(f"{what} phải là link http(s)://…")
        return s[:1000]

    if kind == "api":
        provider = provider if provider in pr.PROVIDERS else "custom"
        rot["provider"] = provider
        if provider == "custom":
            rot["new_url"] = link(new_url, "Link lấy proxy mới")
            rot["cur_url"] = link(cur_url, "Link lấy proxy hiện tại") if cur_url.strip() else ""
        else:
            key = key.strip()
            if not re.fullmatch(r"[A-Za-z0-9_\-.]{6,200}", key):
                raise ProxyError("Key không hợp lệ")
            rot["key"] = key
            rot["isp"] = isp if isp in pr.PROXYVN_ISP else "random"
            rot["region"] = str(int(region)) if region.strip().isdecimal() else "0"
    else:
        try:
            url = normalize(fixed, scheme)
        except ValueError as e:
            raise ProxyError(f"Proxy cố định không hợp lệ: {e}") from e
        if kind == "link":
            rot["change_url"] = link(change_url, "Link đổi IP")
    lb = " ".join(label.split())[:60] or (pr.PROVIDERS.get(rot.get("provider"), "") if kind == "api" else "") \
        or pr.KINDS[kind]
    pid = db.new_id()[:12]
    seq = ((db.one("SELECT MAX(seq) m FROM proxies") or {}).get("m") or 0) + 1
    db.ex("INSERT INTO proxies(id, label, kind, scheme, url, change_url, rot, created, seq) VALUES(?,?,?,?,?,?,?,?,?)",
          (pid, lb, kind, scheme, url, rot.get("change_url", ""), json.dumps(rot), time.time(), seq))
    if kind == "api":
        try:
            resolve(pid)
        except ProxyError:
            pass
    return get(pid)


def _save_rot(pid: str, url: str | None = None, **upd) -> dict:
    p = get(pid) or {}
    rot = p.get("rot_d") or {}
    rot.update(upd)
    if url is None:
        db.ex("UPDATE proxies SET rot=? WHERE id=?", (json.dumps(rot), pid))
    else:
        db.ex("UPDATE proxies SET rot=?, url=? WHERE id=?", (json.dumps(rot), url, pid))
    return get(pid)


def _apply(pid: str, res: dict, how: str) -> dict:
    now = int(time.time())
    return _save_rot(pid, res["url"], alts=res["alts"], got_at=now,
                     exp_at=now + res["ttl"] - 20 if res.get("ttl") else None,
                     last={"at": now, "ok": True, "msg": (how + (f" — {res['msg']}" if res.get("msg") else ""))[:200]})


def resolve(pid: str, force: bool = False) -> str:
    """Proxy để dùng ngay: proxy thường = url; xoay kiểu api = xin / hỏi nhà cung cấp khi cần."""
    p = get(pid)
    if not p:
        raise ProxyError("Proxy gắn với hồ sơ đã bị xoá")
    rot = p["rot_d"]
    if p["kind"] == "api":
        with _rot_lock:
            p = get(pid) or p
            rot = p["rot_d"]
            now = time.time()
            expired = not p.get("url") or (rot.get("exp_at") and now > rot["exp_at"])
            try:
                if expired or force:
                    res = None if force else pr.fetch(rot, new=False)
                    if res is None:
                        p = _apply(pid, pr.fetch(rot, new=True), "Lấy proxy mới")
                    else:
                        p = _apply(pid, res, "Lấy proxy hiện tại")
                elif now - (rot.get("got_at") or 0) > CUR_TTL:
                    res = pr.fetch(rot, new=False)
                    if res is not None:
                        p = _apply(pid, res, "Lấy proxy hiện tại")
            except pr.RotateError as e:
                _save_rot(pid, last={"at": int(now), "ok": False, "msg": str(e)[:200]})
                if not p.get("url") or expired:
                    raise ProxyError(f"Proxy xoay '{p.get('label')}': {e}") from e
    return p["url"]


def rotate(pid: str) -> dict:
    p = get(pid)
    if not p:
        raise ProxyError("Không có proxy này")
    rot = p["rot_d"]
    now = int(time.time())
    if p["kind"] not in ("api", "link"):
        raise ProxyError("Proxy này không đổi IP được")
    if rot.get("wait_until", 0) > now:
        raise ProxyError(f"Nhà cung cấp bắt chờ {rot['wait_until'] - now} s nữa")
    with _rot_lock:
        try:
            if p["kind"] == "api":
                p = _apply(pid, pr.fetch(rot, new=True), "Đổi IP")
            else:
                msg = pr.change_ip(rot.get("change_url") or p.get("change_url"))
                p = _save_rot(pid, last={"at": now, "ok": True, "msg": f"Đổi IP — {msg}"[:200]})
        except pr.RotateError as e:
            _save_rot(pid, last={"at": now, "ok": False, "msg": str(e)[:200]},
                      **({"wait_until": now + e.wait} if e.wait else {}))
            raise ProxyError(str(e)) from e
    db.ex("UPDATE proxies SET status='', ip='', country='' WHERE id=?", (pid,))
    db.ex("UPDATE profiles SET last_ip='', last_country='' WHERE proxy_id=?", (pid,))       # IP cũ hết đúng
    return p


_ERRS = (
    (("407", "proxy authentication", "auth"), "Sai tên đăng nhập / mật khẩu proxy"),
    (("timed out", "timeout"), "Proxy không trả lời"),
    (("refused", "10061"), "Proxy từ chối kết nối"),
    (("getaddrinfo", "name or service not known", "11001"), "Sai địa chỉ máy chủ proxy"),
    (("reset", "10054", "remote end closed", "eof"), "Proxy ngắt kết nối"),
)


def error_vi(e) -> str:
    t = str(e) or type(e).__name__
    low = t.lower()
    for keys, vi in _ERRS:
        if any(k in low for k in keys):
            return vi
    return t[:160]


def probe(url: str | None) -> dict:
    """IP ra ngoài qua proxy (url None = mạng thật của máy)."""
    import httpx
    t = time.time()
    kw = {"proxy": url} if url else {}
    with httpx.Client(timeout=httpx.Timeout(15, connect=10), follow_redirects=True, **kw) as c:
        r = c.get("http://ip-api.com/json/?fields=status,query,country,countryCode,city,isp,timezone,lat,lon")
        d = r.json()
    if d.get("status") != "success":
        raise RuntimeError("không lấy được IP")
    return {"ip": d.get("query", ""), "country": d.get("country", ""), "cc": d.get("countryCode", ""),
            "city": d.get("city", ""), "isp": d.get("isp", ""), "timezone": d.get("timezone", ""),
            "lat": d.get("lat"), "lon": d.get("lon"), "ms": int((time.time() - t) * 1000)}


def check(pid: str, url: str = "") -> dict:
    """url: địa chỉ trình duyệt đang dùng thật (proxy xoay: khỏi xin địa chỉ mới của nhà cung cấp)."""
    p = get(pid)
    if not p:
        raise ProxyError("Không có proxy này")
    try:
        url = url or resolve(pid)
        if url.startswith("socks4"):
            raise RuntimeError("socks4: chỉ kiểm tra được khi mở hồ sơ")
        g = probe(url)
        # AND url: trong lúc thử, proxy xoay có thể đã sang địa chỉ khác, kết quả này không còn là của nó
        db.ex("UPDATE proxies SET status='ok', ip=?, country=?, city=?, ms=?, checked=? WHERE id=? AND url=?",
              (g["ip"], g["cc"], g["city"], g["ms"], time.time(), pid, url))
        return {"ok": True, **g}
    except Exception as e:
        msg = error_vi(e)
        mark_bad(pid, msg, url)
        return {"ok": False, "error": msg}


def mark_bad(pid: str, why: str, url: str = "") -> None:
    db.ex("UPDATE proxies SET status='bad', ip='', country='', city=?, ms=NULL, checked=? WHERE id=? AND (?='' OR url=?)",
          (why, time.time(), pid, url, url))


def back(pid: str, url: str) -> None:
    """Cổng proxy nối lại được: thử lại cho ra IP; socks4 app không thử được nên chỉ bỏ dấu lỗi."""
    if url.startswith("socks4"):
        db.ex("UPDATE proxies SET status='', city='' WHERE id=? AND url=?", (pid, url))
    else:
        check(pid, url)


def check_many(ids: list[str]) -> None:
    """Kiểm tra song song (8 luồng) ở nền."""
    from concurrent.futures import ThreadPoolExecutor

    def run():
        with ThreadPoolExecutor(8) as ex_:
            list(ex_.map(check, ids))
    threading.Thread(target=run, daemon=True, name="proxy-check").start()


def delete(ids: list[str]) -> int:
    """Hồ sơ đang dùng vẫn giữ mã proxy đã xoá: lần mở sau app dừng lại hỏi, không lặng lẽ ra mạng bằng IP của máy."""
    n = 0
    for pid in ids:
        n += db.ex("DELETE FROM proxies WHERE id=?", (pid,)) or 0
    return n


def update(pid: str, label: str, note: str) -> None:
    db.ex("UPDATE proxies SET label=?, note=? WHERE id=?", (" ".join(label.split())[:60], note.strip()[:200], pid))


def reachable(url: str) -> None:
    import socket
    u = urlsplit(url)
    try:
        with socket.create_connection((u.hostname, u.port), timeout=6):
            return
    except OSError as e:
        raise ProxyDown(f"Không kết nối được proxy {u.hostname}:{u.port}") from e
