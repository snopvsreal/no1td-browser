"""Ghi thao tác của người dùng trên trang thành khối quy trình.
Script nghe nằm trong thế giới riêng của CDP; không bật Runtime và không gắn hàm vào trang. Sự kiện về bằng cách chờ sẵn
1 Promise trong thế giới đó (Runtime.evaluate awaitPromise) nên cú bấm làm trang chuyển đi vẫn tới kịp.
Không bao giờ nhận giá trị ô mật khẩu / mã / thẻ: script chỉ báo loại ô."""
from __future__ import annotations

import json
import re
import threading
import time
from urllib.parse import urlsplit

from .. import accounts, live, profiles
from ..cdp import Cdp, CdpError
from .picker import _JS

WORLD, MAX = "n1b", 400

_SRC = r"""(() => { if (self.__n1b) return; const PICK = %s;
const q = []; let wake = null; self.__n1b = () => q.length ? Promise.resolve(q.splice(0)) : new Promise(r => { wake = r });
const put = o => { if (self === top) o.u = location.href; q.push(o); if (wake) { const w = wake; wake = null; w(q.splice(0)) } };
const at = e => { const p = e.composedPath && e.composedPath()[0]; return p && p.nodeType === 1 ? p : e.target };
const about = el => { const r = PICK.call(el); return r && r.picks.length ? { sel: r.picks[0].sel, picks: r.picks.slice(0, 5), label: (el.getAttribute('aria-label') || r.text || el.getAttribute('placeholder') || el.getAttribute('name') || el.title || '').trim().slice(0, 40) } : null };
const TXT = /^(text|email|tel|number|search|url|password|date|time|month|week|datetime-local|color|range|)$/;
const field = el => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && TXT.test(el.getAttribute('type') === null ? '' : el.type)) ? el : el.isContentEditable ? el.closest('[contenteditable=""],[contenteditable=true],[contenteditable=plaintext-only]') || el : null);
const pw = new WeakSet(), key = el => [el.name, el.id, el.autocomplete, el.placeholder, el.getAttribute('aria-label')].join(' ').toLowerCase();
const secret = el => { if (el.type === 'password') pw.add(el); const k = key(el);
  if (/one-time-code|otp|2fa|totp|approvals_code|mã xác/.test(k) || (/(^|[^a-z])code/.test(k) && !/post|zip|country|promo|coupon|discount/.test(k))) return 'code';
  if (/cc-|card.?num|cvv|cvc|số thẻ/.test(k)) return 'card';
  return pw.has(el) || /current-password|new-password/.test(k) ? 'password' : '' };
const value = el => el.isContentEditable ? el.innerText.replace(/\n$/, '') : el.value;
const timers = new Map(), sent = new WeakMap();
const type = (el, more) => { clearTimeout(timers.get(el)); timers.delete(el); if (!sent.has(el) && !more) return; sent.delete(el); const a = about(el); if (!a) return; const s = secret(el);
  put({ t: 'type', ...a, ...(s ? { secret: s } : { v: value(el).slice(0, 5000) }), ...(more || {}) }) };
const flush = () => [...timers.keys()].forEach(el => type(el));
const on = (n, f) => addEventListener(n, e => { if (e.isTrusted) { try { f(e) } catch (x) { } } }, { capture: true, passive: true });
on('focusin', e => { const f = field(at(e)); if (f) secret(f) });
on('input', e => { const f = field(at(e)); if (!f) return; secret(f); sent.set(f, 1); clearTimeout(timers.get(f)); timers.set(f, setTimeout(() => type(f), 350)) });
let enter = 0;
on('keydown', e => { if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.altKey || e.metaKey) return; const el = at(e), f = field(el);
  if (e.key === 'Enter' && f && !e.shiftKey) {
    enter = Date.now(); const many = f.tagName === 'TEXTAREA' || f.isContentEditable, was = many ? value(f) : '';
    if (!many) { type(f, { enter: 1 }); return }
    const a = about(f), s = secret(f); setTimeout(() => { const now = f.isConnected ? value(f) : ''; if (now.replace(/\s/g, '') !== was.replace(/\s/g, '') || !f.isConnected) { clearTimeout(timers.get(f)); timers.delete(f); a && put({ t: 'type', ...a, ...(s ? { secret: s } : { v: was.slice(0, 5000) }), enter: 1 }) } }, 150);
  } else if (e.key === 'Escape' || (f && /^Arrow(Up|Down)$/.test(e.key) && f.tagName === 'INPUT' && !/number|range|date|time/.test(f.type))) { flush(); put({ t: 'press', key: e.key }) } });
on('change', e => { const el = at(e); if (el.tagName === 'SELECT') { const o = el.selectedOptions[0], a = about(el); if (a && o) put({ t: 'select', ...a, v: o.label || o.text }) }
  else if (el.type === 'checkbox' || el.type === 'radio') { const a = about(el); a && put({ t: 'check', ...a, on: el.checked ? '1' : '0', label: ((el.labels && el.labels[0] && el.labels[0].innerText) || a.label).trim().slice(0, 40) }) }
  else if (el.type === 'file') { const a = about(el); a && el.files.length && put({ t: 'upload', ...a, files: [...el.files].map(f => f.name) }) }
  else { const f = field(el); if (f) type(f) } });
on('focusout', e => { const f = field(at(e)); if (f && timers.has(f)) type(f) });
on('click', e => { const el = at(e); if (e.button || el === document.body || el === document.documentElement) return; flush();
  if (!e.detail && Date.now() - enter < 400) return;
  if (el.closest('select,option') || (field(el) && !el.closest('button,a,[role=button]'))) return;
  if (/^(checkbox|radio|file)$/.test(el.type)) return;
  const lb = el.closest('label'); if (lb && lb.control && !el.closest('a,button')) return;
  const a = about(el); a && put({ t: 'click', ...a, n: e.detail }) });
on('contextmenu', e => { const a = about(at(e)); a && put({ t: 'click', ...a, right: 1 }) });
if (self === top) { let user = 0, y0 = scrollY, h; const u = () => { user = Date.now() }; on('wheel', u); on('touchmove', u); on('pointerdown', e => { if (e.clientX >= document.documentElement.clientWidth) u() });
  on('keydown', e => { if (/^(PageDown|PageUp|End|Home| )$/.test(e.key) && !field(at(e))) u() });
  on('scroll', () => { clearTimeout(h); h = setTimeout(() => { const d = Math.round(scrollY - y0), end = scrollY + innerHeight >= document.documentElement.scrollHeight - 4; y0 = scrollY; if (Math.abs(d) >= 200 && Date.now() - user < 2000) put({ t: 'scroll', px: d, end }) }, 450) }) }
})()""" % _JS

_now: dict[str, "Recorder"] = {}
_lock = threading.Lock()


def _web(u: str) -> bool:
    return u.startswith(("http://", "https://"))


class Recorder:
    def __init__(self, pid: str):
        ep = profiles.endpoint(pid)
        if not ep:
            raise RuntimeError("Mở hồ sơ trước")
        self.pid, self.steps, self.on, self.warn, self.seen = pid, [], True, [], 0
        self.lock = threading.RLock()
        self.c = Cdp(ep)
        self.sess: dict[str, dict] = {}         # phiên CDP -> {tab, frame gốc, cha, selector khung}
        self.hist: dict[str, tuple] = {}        # tab -> (vị trí, mã các mục lịch sử)
        self.url: dict[str, str] = {}
        self.cur = ""
        self.last_click = 0.0
        try:
            tabs = [t for t in self.c.pages() if not t["url"].startswith("devtools://")]
            if not tabs:
                raise RuntimeError("Hồ sơ không có tab nào")
            self.cur = tabs[0]["targetId"]
            if _web(tabs[0]["url"]):
                self.steps.append({"t": "goto", "v": tabs[0]["url"]})
            self.c.handlers.append(self._event)
            for t in tabs:
                self._tab(t["targetId"], t["url"])
            self.c.send("Target.setDiscoverTargets", {"discover": True, "filter": [{"type": "page"}]})
            self.c.send("Target.activateTarget", {"targetId": self.cur})
        except Exception:
            self.stop()
            raise
        live.focus(pid)

    # ---------- nối vào tab, khung ----------

    def _tab(self, target: str, url: str = "") -> None:
        with self.lock:
            if any(x["tab"] == target and not x["parent"] for x in self.sess.values()):
                return
            s = self.c.attach(target)
            self.sess[s] = {"tab": target, "parent": "", "sel": "", "deep": 0}
            self.url[target] = url
        self._arm(s)
        self._history(target, s, first=True)

    def _arm(self, s: str) -> None:
        c = self.c
        c.send("Page.enable", {}, s)
        c.send("DOM.enable", {}, s)
        c.send("Page.addScriptToEvaluateOnNewDocument", {"source": _SRC, "worldName": WORLD}, s)
        c.send("Target.setAutoAttach", {"autoAttach": True, "waitForDebuggerOnStart": True, "flatten": True, "filter": [{"type": "iframe"}]}, s)

        def walk(n):
            self._listen(s, n["frame"]["id"])
            for x in n.get("childFrames") or []:
                walk(x)
        walk(c.send("Page.getFrameTree", {}, s)["frameTree"])

    def _listen(self, s: str, frame: str) -> None:
        threading.Thread(target=self._loop, args=(s, frame), daemon=True, name="rec-frame").start()

    def _loop(self, s: str, frame: str) -> None:
        """Chờ sự kiện của 1 khung tới khi trang trong khung đó đổi (lúc đó Page.frameNavigated mở vòng mới)."""
        try:
            w = self.c.send("Page.createIsolatedWorld", {"frameId": frame, "worldName": WORLD}, s)["executionContextId"]
            self.c.send("Runtime.evaluate", {"contextId": w, "expression": _SRC}, s)
            while self.on and self.c.alive:
                try:
                    r = self.c.send("Runtime.evaluate", {"contextId": w, "expression": "self.__n1b()", "awaitPromise": True, "returnByValue": True}, s, timeout=3600)
                except CdpError:
                    return
                for e in (r.get("result") or {}).get("value") or []:
                    if isinstance(e, dict):
                        self._take(s, frame, e)
        except CdpError:
            pass
        except Exception as e:
            if self.on and self.c.alive:
                self.warn.append(str(e)[:120])

    def _event(self, m: dict) -> None:
        """Chạy trên luồng đọc CDP: không được gọi send() ở đây."""
        k, p, s = m.get("method"), m.get("params") or {}, m.get("sessionId") or ""
        go = lambda f, *a: threading.Thread(target=self._safe, args=(f, *a), daemon=True).start()
        if not self.on:
            return
        if k == "Page.frameNavigated" and s in self.sess:
            f = p["frame"]
            self._listen(s, f["id"])
            if not f.get("parentId") and not self.sess[s]["parent"]:
                self.url[self.sess[s]["tab"]] = f["url"]
                go(self._history, self.sess[s]["tab"], s)
        elif k == "Target.attachedToTarget" and s in self.sess and p["targetInfo"]["type"] == "iframe":
            with self.lock:
                self.sess[p["sessionId"]] = {"tab": self.sess[s]["tab"], "parent": s, "sel": "", "deep": self.sess[s]["deep"] + 1, "frame": p["targetInfo"]["targetId"]}
            go(self._child, p["sessionId"])
        elif k == "Target.targetCreated" and p["targetInfo"]["type"] == "page" and not p["targetInfo"]["url"].startswith("devtools://"):
            t = p["targetInfo"]
            if not any(x["tab"] == t["targetId"] for x in self.sess.values()):
                go(self._new_tab, t)
        elif k == "Target.targetDestroyed":
            self._closed(p["targetId"])

    def _safe(self, f, *a) -> None:
        try:
            f(*a)
        except Exception:                       # tab / khung vừa đóng
            pass

    def _child(self, s: str) -> None:
        try:
            self._arm(s)
        finally:
            self.c.fire("Runtime.runIfWaitingForDebugger", {}, s)

    # ---------- tab, lịch sử ----------

    def _new_tab(self, t: dict) -> None:
        tid, t0 = t["targetId"], time.time()
        time.sleep(0.5)                         # tab mở ra trước khi cú bấm kịp báo về
        with self.lock:
            known = (t.get("openerId") or _web(t.get("url") or "")) and t0 - self.last_click < 4 and self.steps and self.steps[-1]["t"] == "click"
            if known:                           # tab do cú bấm vừa rồi mở ra
                self.steps[-1]["newtab"] = "1"
                self.cur = tid
        self._tab(tid, t.get("url") or "")
        if not known and not t.get("openerId"):
            with self.lock:
                self._add({"t": "new_tab", "v": "", "tab": tid})
                self.cur = tid

    def _closed(self, tid: str) -> None:
        with self.lock:
            had = [k for k, x in self.sess.items() if x["tab"] == tid]
            for k in had:
                self.sess.pop(k, None)
            self.url.pop(tid, None)
            if had and tid == self.cur and self.url:
                self._add({"t": "close_tab"})
                self.cur = next(reversed(self.url))     # giống máy chạy: về tab cuối

    def _history(self, tab: str, s: str, first: bool = False) -> None:
        h = self.c.send("Page.getNavigationHistory", {}, s)
        i, rows = h["currentIndex"], h["entries"]
        ids, e = [x["id"] for x in rows], rows[h["currentIndex"]] if rows else None
        with self.lock:
            old = self.hist.get(tab)
            self.hist[tab] = (i, ids)
            if first or not e or not _web(e["url"]):
                if not (first and e and _web(e["url"]) and tab == self.cur and self.steps and self.steps[-1]["t"] == "new_tab"):
                    return
            if old and e["id"] in old[1] and i != old[0] and old[0] < len(ids) and ids[old[0]:old[0] + 1] == old[1][old[0]:old[0] + 1]:
                self._to(tab)
                self._add({"t": "back", "dir": "back" if i < old[0] else "forward"})
                return
            kind = e.get("transitionType", "")
            if kind == "reload":
                self._to(tab)
                self._add({"t": "reload"})
            elif kind in ("typed", "generated", "keyword", "keyword_generated", "auto_bookmark", "auto_toplevel"):
                if old and old[0] == i and old[1] == ids and self.steps and self.steps[-1].get("v") == e["url"]:
                    return
                self._to(tab)
                u, n = e["url"], self.steps[-1] if self.steps else {}
                if n.get("t") == "new_tab" and not n["v"]:
                    n["v"] = u
                    self.seen += 1
                elif n.get("t") == "goto":      # gõ nhầm rồi gõ lại
                    n["v"] = u
                    self.seen += 1
                else:
                    self._add({"t": "goto", "v": u})

    def _to(self, tab: str, url: str = "") -> None:
        """Người dùng đang thao tác ở tab khác tab của bước trước."""
        if tab == self.cur:
            return
        self.cur = tab
        u = urlsplit(url or self.url.get(tab, ""))
        self._add({"t": "switch_tab", "v": (u.netloc + u.path)[:200]} if u.netloc else {"t": "switch_tab", "v": "", "by": "last"})

    # ---------- nhận sự kiện ----------

    def _add(self, st: dict) -> None:
        if len(self.steps) >= MAX:
            self.on = False
            return
        st["at"] = time.time()
        self.steps.append(st)
        self.seen += 1

    def _frame_sel(self, s: str, frame: str) -> str | None:
        """Bộ chọn của khung chứa ô. '' = trang chính, None = khung lồng nhau (máy chạy chưa vào được)."""
        x = self.sess.get(s)
        if not x:
            return None
        if not x["parent"] and frame == x["tab"]:       # khung chính của tab mang đúng mã của tab
            return ""
        root = self.c.send("Page.getFrameTree", {}, s)["frameTree"]["frame"]
        if not x["parent"] and frame == root["id"]:
            return ""
        if x["deep"] > 1 or (x["parent"] and frame != root["id"]):
            return None
        ps = x["parent"] or s
        ptree = self.c.send("Page.getFrameTree", {}, ps)["frameTree"]
        if not x["parent"] and frame not in [f["frame"]["id"] for f in ptree.get("childFrames") or []]:
            return None
        n = self.c.send("DOM.getFrameOwner", {"frameId": frame}, ps)["backendNodeId"]
        w = self.c.send("Page.createIsolatedWorld", {"frameId": ptree["frame"]["id"], "worldName": WORLD}, ps)["executionContextId"]
        obj = self.c.send("DOM.resolveNode", {"backendNodeId": n, "executionContextId": w}, ps)["object"]["objectId"]
        r = self.c.send("Runtime.callFunctionOn", {"objectId": obj, "functionDeclaration": _JS, "returnByValue": True}, ps)["result"].get("value")
        return r["picks"][0]["sel"] if r and r["picks"] else None

    def _take(self, s: str, frame: str, e: dict) -> None:
        now = time.time()
        if e.get("t") not in ("type", "press", "select", "check", "upload", "click", "scroll"):
            return
        u = e.get("u") or ""
        e = {k: v for k, v in e.items() if k in ("t", "sel", "picks", "label", "v", "secret", "enter", "key", "on", "files", "n", "right", "px", "end")}
        if e["t"] == "click" and not e.get("right"):
            self.last_click = now
        fr = ""
        if e["t"] not in ("press", "scroll"):
            try:
                fr = self._frame_sel(s, frame)
            except CdpError:                    # cú bấm làm trang chuyển đi
                fr = "" if not (self.sess.get(s) or {}).get("parent") else None
            if fr is None:
                m = "Có thao tác trong khung lồng nhau chưa ghi được"
                if m not in self.warn:
                    self.warn.append(m)
                return
        with self.lock:
            x = self.sess.get(s)
            if not self.on or not x:
                return
            u = u or self.url.get(x["tab"], "")
            e["url"] = u.split("?")[0].split("#")[0]    # phần sau ? có thể mang mã đăng nhập
            self._to(x["tab"], u)
            e["frame"], n = fr, self.steps[-1] if self.steps else {}
            same = n.get("sel") == e.get("sel") and n.get("frame") == fr
            if e["t"] == "type":
                if e.get("secret"):
                    e["v"] = ""
                if n.get("t") == "type" and same:
                    if n.get("enter") and not e.get("enter") and (e.get("secret") or e["v"] in ("", n["v"])):
                        return                  # ô tự xoá sau khi gửi
                    if not n.get("enter"):
                        n.update(e, at=now)
                        self.seen += 1
                        return
            elif e["t"] == "click" and n.get("t") == "click" and same and e.get("n", 1) > 1:
                n["n"] = e["n"]
                self.seen += 1
                return
            elif e["t"] == "scroll" and n.get("t") == "scroll":
                n["px"], n["end"] = n["px"] + e["px"], e.get("end")
                if abs(n["px"]) < 200:
                    self.steps.pop()
                self.seen += 1
                return
            elif e["t"] in ("select", "check") and n.get("t") == e["t"] and same:
                n.update(e, at=now)
                self.seen += 1
                return
            elif e["t"] == "press" and n.get("t") == "press" and n["key"] == e["key"]:
                n["times"] = n.get("times", 1) + 1
                self.seen += 1
                return
            self._add(e)

    def drop(self, i: int) -> None:
        with self.lock:
            if 0 <= i < len(self.steps):
                self.steps.pop(i)

    def missing(self) -> str:
        """Trang có đăng nhập trong lúc ghi mà hồ sơ chưa lưu tài khoản."""
        rows, url = accounts.listing(pid=self.pid), ""
        for x in self.steps:
            if x["t"] in ("goto", "new_tab"):
                url = x["v"]
            if x.get("secret") in ("password", "code") and url and not any(accounts.match(a["site"], x.get("url") or url) for a in rows):
                return urlsplit(x.get("url") or url).hostname or ""
        return ""

    def stop(self) -> None:
        self.on = False
        self.c.close()

    # ---------- thành khối ----------

    def show(self) -> list[dict]:
        with self.lock:
            return [{"i": i, "type": KIND[x["t"]], "text": _say(x)} for i, x in enumerate(self.steps)]

    def nodes(self) -> list[dict]:
        accs = accounts.listing(pid=self.pid)
        with self.lock:
            return [_node(x, accs) for x in self.steps]


KIND = {"goto": "goto", "new_tab": "new_tab", "close_tab": "close_tab", "switch_tab": "switch_tab", "back": "back", "reload": "reload",
        "type": "type", "press": "press", "select": "select", "check": "check", "upload": "upload", "click": "click", "scroll": "scroll"}
_SECRET = {"password": "mật khẩu", "code": "mã 2FA", "card": "thông tin thẻ"}


def _say(x: dict) -> str:
    t, lb = x["t"], x.get("label") or x.get("sel") or ""
    if t == "type":
        return f"Gõ {_SECRET[x['secret']] if x.get('secret') in _SECRET else '“' + x['v'][:40] + '”'} vào {lb}" + (", Enter" if x.get("enter") else "")
    return {"goto": lambda: f"Mở {x['v']}", "new_tab": lambda: f"Tab mới {x['v']}".strip(), "close_tab": lambda: "Đóng tab",
            "switch_tab": lambda: f"Sang tab {x['v']}".strip(), "back": lambda: "Quay lại trang trước" if x["dir"] == "back" else "Tới trang sau",
            "reload": lambda: "Tải lại trang", "press": lambda: f"Nhấn {x['key']}" + (f" ×{x['times']}" if x.get("times", 1) > 1 else ""),
            "select": lambda: f"Chọn “{x['v']}” ở {lb}", "check": lambda: f"{'Tick' if x['on'] == '1' else 'Bỏ tick'} {lb}",
            "upload": lambda: f"Tải lên {', '.join(x['files'])}", "scroll": lambda: "Cuộn tới cuối trang" if x.get("end") else f"Cuộn {'xuống' if x['px'] > 0 else 'lên'} {abs(x['px'])} px",
            "click": lambda: ("Bấm chuột phải " if x.get("right") else "Bấm đúp " if x.get("n", 1) == 2 else "Bấm ") + lb}[t]()


def _lit(v: str) -> str:
    """Chữ người dùng gõ có {{ thì giữ nguyên chữ, không thành biểu thức."""
    return v.replace("{{", "{{ '{' + '{' }}") if "{{" in v else v


def _node(x: dict, accs: list[dict]) -> dict:
    t, p, name = x["t"], {}, ""
    if x.get("sel"):
        p["sel"] = _lit(x["sel"])
        if x.get("frame"):
            p["frame"] = _lit(x["frame"])
    if t in ("goto", "new_tab"):
        p["url"] = _lit(x["v"])
    elif t == "switch_tab":
        p.update(by=x.get("by", "url"), value=_lit(x["v"]))
    elif t == "back":
        p["dir"] = x["dir"]
    elif t == "type":
        v = x["v"]
        if x.get("secret") in ("password", "code"):
            p["text"] = "{{ $account.%s }}" % x["secret"]
        elif x.get("secret"):
            p["text"] = ""
        elif v and any(a["username"].lower() == v.strip().lower() for a in accs):
            p["text"] = "{{ $account.username }}"
        else:
            p["text"] = _lit(v)
        p["enter"], p["clear"] = "1" if x.get("enter") else "", "1"
        name = "Gõ " + (x.get("label") or "chữ")
    elif t == "press":
        p.update(key=x["key"], times=str(x.get("times", 1)))
    elif t == "select":
        p.update(by="label", value=_lit(x["v"]))
    elif t == "check":
        p["on"] = x["on"]
    elif t == "upload":
        p["files"] = "\n".join(x["files"])
    elif t == "scroll":
        p.update({"to": "end"} if x.get("end") else {"to": "px", "px": str(x["px"]), "times": "1"})
    elif t == "click":
        p.update(button="right" if x.get("right") else "left", count=str(max(1, min(3, x.get("n") or 1))), newtab=x.get("newtab", ""))
        name = "Bấm " + (x.get("label") or "")
    name = re.sub(r"\s+", " ", name.replace('"', "'")).strip()[:32]
    return {"type": KIND[t], "params": p, "name": name}


# ---------- 1 hồ sơ 1 lần ghi ----------

def start(pid: str) -> Recorder:
    with _lock:
        profiles._free(pid)                     # trước khi dừng lần ghi đang chạy
        for r in list(_now.values()):
            r.stop()
        _now.clear()
        r = _now[pid] = Recorder(pid)
        try:
            profiles._free(pid)                 # app khác vừa xin mượn lúc đang nối: nhường
        except profiles.ProfileBusy:
            _now.pop(pid).stop()
            raise
        return r


def get(pid: str) -> Recorder | None:
    return _now.get(pid)


def finish(pid: str) -> Recorder | None:
    with _lock:
        r = _now.pop(pid, None)
    if r:
        time.sleep(0.45)                        # chữ vừa gõ xong còn chờ gộp
        r.stop()
    return r
