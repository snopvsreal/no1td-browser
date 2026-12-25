"""Chọn phần tử bằng cách bấm vào trang: dùng chế độ soi của DevTools (Overlay.setInspectMode), không chèn gì vào trang.
Bộ chọn tính trong thế giới riêng của CDP nên trang web không thấy."""
from __future__ import annotations

import json
import threading
import time
import urllib.request

from .. import live, profiles
from ..cdp import Cdp

_now: dict[str, threading.Event] = {}

_JS = r"""function () {
  let e = this.nodeType === 1 ? this : this.parentElement; if (!e) return null;
  const D = e.ownerDocument, q = s => { try { return D.querySelectorAll(s).length } catch (x) { return 0 } };
  const up = e.closest('a,button,[role=button],[role=link],[role=menuitem],[role=tab],input,textarea,select,label,summary'); if (up && up.textContent.length < 200) e = up;
  const tag = e.tagName.toLowerCase(), Q = s => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  const odd = s => !s || /\d{4,}|[0-9a-f]{8,}|^:|^(css|sc|jsx|ember|react|radix|mui)-|__[A-Za-z0-9]{5,}$/i.test(s);
  const out = [], add = (sel, n) => { if (sel && n && !out.some(x => x.sel === sel)) out.push({ sel, n }) };
  const attr = (el, t) => { const r = [];
    if (el.id && !odd(el.id)) r.push('#' + CSS.escape(el.id));
    for (const a of ['data-testid', 'data-test', 'data-e2e', 'name', 'aria-label', 'placeholder', 'title', 'alt']) { const v = el.getAttribute(a); if (v && v.length < 80 && !(a.startsWith('data') ? false : /\d{5,}/.test(v))) r.push(t + '[' + a + '=' + Q(v) + ']'); }
    return r; };
  const mine = attr(e, tag); mine.forEach(s => { if (q(s) === 1) add(s, 1) });
  const tx = (e.innerText || '').trim().replace(/\s+/g, ' ');
  if (tx && tx.length <= 60 && /^(a|button|label|summary|span|div|li|h\d|p|td)$/.test(tag)) {
    const n = [...D.querySelectorAll(tag)].filter(x => (x.innerText || '').trim().replace(/\s+/g, ' ').toLowerCase().includes(tx.toLowerCase())).length;
    add(tag + ':has-text(' + Q(tx) + ')', n); }
  const cls = el => [...el.classList].filter(c => !odd(c) && !/^(active|hover|focus|selected|open|show|on)$/i.test(c)).slice(0, 2).map(c => '.' + CSS.escape(c)).join('');
  let p = e.parentElement, path = null;
  for (let el = e, parts = []; el && el !== D.documentElement; el = el.parentElement) {
    const t = el.tagName.toLowerCase(), a = attr(el, t).find(s => q(s) === 1);
    if (a) { path = [a, ...parts].join(' > '); break }
    let s = t + cls(el); const sib = el.parentElement ? [...el.parentElement.children].filter(x => x.tagName === el.tagName) : [];
    if (sib.length > 1 && sib.filter(x => x.matches(s)).length > 1) s = t + ':nth-of-type(' + (sib.indexOf(el) + 1) + ')';
    parts.unshift(s); const j = parts.join(' > '); if (q(j) === 1) { path = j; break }
  }
  add(path, 1);
  const c = cls(e); if (c) add(tag + c, q(tag + c));
  for (let el = e.parentElement, k = 0; el && k < 6; el = el.parentElement, k++) { const s = cls(el) && el.tagName.toLowerCase() + cls(el), n = s && q(s); if (n > 2) { add(s, n); break } }
  mine.forEach(s => add(s, q(s)));
  let frame = ''; try { const f = D.defaultView !== D.defaultView.top && D.defaultView.frameElement; if (f) frame = f.id ? '#' + CSS.escape(f.id) : f.name ? 'iframe[name=' + Q(f.name) + ']' : 'iframe[src*=' + Q((f.getAttribute('src') || '').split('?')[0]) + ']' } catch (x) {}
  return { tag, text: tx.slice(0, 80), frame, picks: out.slice(0, 8) };
}"""


def stop() -> None:
    for e in list(_now.values()):
        e.set()


def pick(pid: str, target: str = "", wait: float = 90) -> dict:
    """Chờ người dùng bấm vào 1 phần tử trên trang của hồ sơ. {} = đã huỷ."""
    ep = profiles.endpoint(pid)
    if not ep:
        raise RuntimeError("Mở hồ sơ trước")
    stop()
    done, got = threading.Event(), {}
    _now[pid] = done                            # ghi tên trước rồi mới kiểm: app khác xin mượn cùng lúc thì thấy
    try:
        profiles._free(pid)
    except profiles.ProfileBusy:
        _now.pop(pid, None)
        raise
    c = Cdp(ep)
    try:
        pages = [p for p in c.pages() if not p["url"].startswith("devtools://")]
        if not pages:
            raise RuntimeError("Hồ sơ không có tab nào")
        t = next((p["targetId"] for p in pages if p["targetId"] == target), pages[0]["targetId"])
        c.send("Target.activateTarget", {"targetId": t})
        s = c.attach(t)

        def on(m):
            if m.get("method") == "Overlay.inspectNodeRequested" and m.get("sessionId") == s:
                got["id"] = m["params"]["backendNodeId"]
                done.set()
            elif m.get("method") in ("Overlay.inspectModeCanceled", "Target.detachedFromTarget"):
                done.set()
        c.handlers.append(on)
        for x in ("DOM.enable", "Page.enable", "Overlay.enable"):
            c.send(x, {}, s)
        c.send("Overlay.setInspectMode", {"mode": "searchForNode", "highlightConfig": {
            "showInfo": True, "contentColor": {"r": 11, "g": 122, "b": 112, "a": .28}, "borderColor": {"r": 11, "g": 122, "b": 112, "a": 1}}}, s)
        live.focus(pid)
        end = time.time() + wait
        while not done.wait(0.3):
            if time.time() > end or not c.alive:
                break
        try:
            c.send("Overlay.setInspectMode", {"mode": "none", "highlightConfig": {}}, s, timeout=3)
        except Exception:
            pass
        if "id" not in got:
            return {}
        obj = c.send("DOM.resolveNode", {"backendNodeId": got["id"]}, s)["object"]["objectId"]
        fr = c.send("DOM.describeNode", {"backendNodeId": got["id"]}, s)["node"].get("frameId") or \
            c.send("Page.getFrameTree", {}, s)["frameTree"]["frame"]["id"]
        try:                                # tính trong thế giới riêng, trang không chạm được
            w = c.send("Page.createIsolatedWorld", {"frameId": fr}, s)["executionContextId"]
            obj = c.send("DOM.resolveNode", {"backendNodeId": got["id"], "executionContextId": w}, s)["object"]["objectId"]
        except Exception:
            pass
        r = c.send("Runtime.callFunctionOn", {"objectId": obj, "functionDeclaration": _JS, "returnByValue": True}, s)
        return r["result"].get("value") or {}
    finally:
        _now.pop(pid, None)
        c.close()


def active_target(pid: str) -> str:
    try:
        ep = profiles.endpoint(pid)
        with urllib.request.urlopen(ep + "/json/list", timeout=3) as r:
            return next((t["id"] for t in json.loads(r.read()) if t.get("type") == "page"), "")
    except Exception:
        return ""
