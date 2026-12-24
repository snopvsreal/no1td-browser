"""Máy chạy 1 quy trình trên 1 hồ sơ. Mỗi hồ sơ đi 1 luồng tuần tự (chỉ có 1 người dùng ngồi trước trình duyệt):
cổng ra nối nhiều dây thì chạy hết nhánh trên rồi tới nhánh dưới, như n8n. Lặp: nhánh "Mỗi lượt" đi hết hoặc nối về khối Lặp
là sang lượt kế."""
from __future__ import annotations

import csv
import io
import json
import random
import re
import threading
import time
from pathlib import Path

from .. import accounts, db, paths, profiles
from . import expr
from .expr import ExprError, number, text
from .nodes import NODES, outs, weights

FILES = paths.DATA / "files"                # kết quả ghi ra, ảnh chụp, file tải về
MAX_STEPS = 20_000                          # tổng số khối 1 lần chạy
MAX_REC = 3_000                             # số khối ghi lại để xem
CUT = 40_000                                # dữ liệu 1 khối giữ để xem (ký tự)
_file_lock = threading.Lock()


class Stopped(Exception):
    """Người dùng bấm Dừng."""


class Finish(Exception):
    def __init__(self, msg: str = "", error: bool = False):
        super().__init__(msg)
        self.msg, self.error = msg, error


class _Break(Exception):
    pass


class _Continue(Exception):
    pass


class _BackTo(Exception):
    """Dây nối về 1 vòng lặp ở ngoài vòng đang chạy."""
    def __init__(self, node: str):
        self.node = node


_SAME = object()                            # khối thao tác không sinh dữ liệu: giữ $json của khối trước


def safe_name(v: str, d: str = "ket-qua") -> str:
    v = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "_", text(v)).strip(" .")[:120]
    return v or d


def _sel(s: str) -> str:
    """waiting for locator("#a").first -> #a"""
    x = re.findall(r"""locator\((["'])(.+?)\1\)""", s)
    return " trong ".join(v.replace('\\"', '"') for _, v in reversed(x))[:160] if x else s.replace("waiting for ", "")[:160]


def brief(e: Exception) -> str:
    s = str(e).strip() or type(e).__name__
    m = re.search(r"Timeout (\d+)ms exceeded", s)
    if m:
        w = re.search(r"waiting for (?:locator|get_by|frame)[^\n]*", s)
        return f"Chờ quá {int(m.group(1)) // 1000} giây" + (": không thấy " + _sel(w.group(0)) if w else "")
    return re.sub(r"^(Page|Locator|Frame|BrowserContext|Keyboard|Mouse)\.\w+: ", "", s.splitlines()[0])[:300]


class Runner:
    def __init__(self, graph: dict, flow: dict, prof: dict, ctx, page, *, stop: threading.Event | None = None, trigger=None,
                 index: int = 0, total: int = 1, rid: int = 0, until: str = "", pins: bool = False, seed: dict | None = None,
                 depth: int = 0, rec: list | None = None, on_rec=None):
        self.g, self.flow, self.p, self.ctx, self.page = graph, flow, prof, ctx, page
        self.stop, self.until, self.pins, self.depth = stop or threading.Event(), until, pins, depth
        self.by = {n["id"]: n for n in graph["nodes"]}
        self.links: dict[tuple, list] = {}
        for e in graph["edges"]:
            self.links.setdefault((e["from"], e["out"]), []).append(e["to"])
        for v in self.links.values():
            v.sort(key=lambda i: (self.by[i]["y"], self.by[i]["x"]))
        self.vars: dict = {}
        self.secrets: list[str] = []
        self.typing = False                 # chỉ khối Gõ chữ mới đọc được mật khẩu / mã của $account
        self.typing_url = ""
        self.json, self.node_out = None, dict(seed or {})
        self.loops: list[dict] = []
        self.back: dict[str, int] = {}
        self.steps = 0
        self.rec = rec if rec is not None else []
        self.on_rec = on_rec
        self.dialog = ("dismiss", "")
        self.rid = rid
        self.run = {"index": index, "total": total, "id": rid}
        self.trigger = trigger if trigger is not None else {}
        if depth == 0:
            for pg in list(ctx.pages) if ctx else []:
                pg.on("dialog", self._dialog)
            if ctx:
                ctx.on("page", lambda pg: pg.on("dialog", self._dialog))

    # ---------- ngữ cảnh ----------

    def _dialog(self, d) -> None:
        self.vars["hop_thoai"] = d.message
        try:
            d.accept(self.dialog[1]) if self.dialog[0] == "accept" else d.dismiss()
        except Exception:
            pass

    def _secret(self, v: str) -> None:
        if v not in self.secrets:
            self.secrets.append(v)

    def scope(self) -> dict:
        lp = self.loops[-1] if self.loops else {}
        p = self.p
        pub = {"name": p["name"], "id": p["id"], "notes": p.get("notes") or "", "tags": p.get("tags_l") or [], "seq": p.get("seq"),
               "group": p.get("group_name") or "", "ip": p.get("last_ip") or ""}
        return {"json": self.json, "vars": self.vars, "node": self.node_out, "profile": pub, "item": lp.get("item"), "index": lp.get("index", 0),
                "run": self.run, "trigger": self.trigger, "now": time.time(), "legacy": {"name": pub["name"], "id": pub["id"], "notes": pub["notes"]},
                **accounts.scope(p["id"], self.typing_url or (self.page.url if self.page else ""), self.typing, self._secret)}

    def val(self, v):
        return expr.render(v, self.scope())

    def s(self, n: dict, k: str) -> str:
        return text(self.val(n["params"].get(k, "")))

    def num(self, n: dict, k: str, d: float = 0) -> float:
        v = self.val(n["params"].get(k, ""))
        x = number(v)
        if x is None:
            if v in (None, ""):
                return d
            raise ExprError(f"“{text(v)[:40]}” không phải số")
        return x

    def ms(self, n: dict, d: float = 30) -> int:
        return int(max(0.1, min(3600, self.num(n, "timeout", d))) * 1000)

    def loc(self, n: dict, k: str = "sel", all_: bool = False, see: bool = False):
        """see: ưu tiên phần tử đang nhìn thấy (trang hay để sẵn bản ẩn cho màn hình khác)."""
        sel = self.s(n, k).strip()
        if not sel:
            raise ExprError("Chưa chọn phần tử")
        root = self.page
        fr = self.s(n, "frame").strip() if "frame" in n["params"] else ""
        if fr:
            root = root.frame_locator(fr)
        x = root.locator(sel)
        return x if all_ else x.filter(visible=True).first if see else x.first

    def exists(self, sel: str) -> bool:
        return bool(sel) and self.page.locator(sel).count() > 0

    def check(self) -> None:
        if self.stop.is_set():
            raise Stopped()

    def sleep(self, sec: float) -> None:
        end = time.time() + sec
        while True:
            self.check()
            left = end - time.time()
            if left <= 0:
                return
            if self.page and not self.page.is_closed():
                self.page.wait_for_timeout(min(left, 0.5) * 1000)       # để Playwright xử lý sự kiện trong lúc chờ
            else:
                time.sleep(min(left, 0.5))

    # ---------- đi theo dây ----------

    def start(self) -> None:
        s = next(n for n in self.g["nodes"] if n["type"] == "start")
        self.chain(s["id"])

    def chain(self, cur: str) -> None:
        while cur:
            if self.loops and any(lp["node"] == cur for lp in self.loops):
                if self.loops[-1]["node"] == cur:
                    return                                  # về đầu vòng lặp đang chạy = xong lượt này
                raise _BackTo(cur)
            port = self.do(self.by[cur])
            nxt = self.links.get((cur, port), [])
            if not nxt:
                return
            keep = self.json
            for t in nxt[:-1]:
                self.chain(t)
                self.json = keep
            cur = nxt[-1]

    def do(self, n: dict) -> str:
        """Chạy 1 khối, trả cổng ra."""
        self.check()
        self.steps += 1
        if self.steps > MAX_STEPS:
            raise Finish(f"Chạy quá {MAX_STEPS} khối, có thể quy trình đang quay vòng", True)
        ports = [k for k, _ in outs(n) if k != "error"]
        if n.get("disabled"):
            return ports[0] if ports else ""
        r = {"id": n["id"], "name": n["name"], "type": n["type"], "at": time.time(), "in": self._show(self.json), "status": "running",
             "depth": self.depth, "loop": [lp["index"] for lp in self.loops]}
        if self.loops:
            r["item"] = self._show(self.loops[-1]["item"])
        self._put(r)
        t0, tries = time.time(), (n.get("retry") or {}).get("n", 0)
        k = 0
        while True:
            try:
                if self.pins and "pin" in n:
                    res, r["pinned"] = (n["pin"], None), True
                else:
                    res = getattr(self, "do_" + n["type"])(n)
                break
            except (Stopped, Finish, _Break, _Continue, _BackTo) as e:
                self._end(r, t0, "error" if isinstance(e, Finish) and e.error else "stop" if isinstance(e, Stopped) else "ok", str(e) if isinstance(e, Finish) else "")
                raise
            except Exception as e:
                self.check()
                if k < tries:
                    k += 1
                    r["tries"] = k
                    self.sleep(n["retry"]["wait"])
                    continue
                msg = brief(e)
                how = n.get("onError", "stop")
                self.json = {"error": msg, "node": n["name"]} if how != "stop" else self.json
                r["shot"] = self._shot(len(self.rec)) if how == "stop" else ""
                self._end(r, t0, "error", msg)
                if how == "branch":
                    return "error"
                if how == "continue":
                    return ports[0] if ports else ""
                raise Finish(f"{n['name']}: {msg}", True) from e
        val, port = res if isinstance(res, tuple) else (res, None)
        if val is not _SAME:
            self.json = val
        self.node_out[n["name"]] = self.json
        r["port"] = port or (ports[0] if ports else "")
        self._end(r, t0, "ok", "")
        if self.until == n["id"] and self.depth == 0:
            raise Finish("Dừng ở khối đã chọn")
        return r["port"]

    # ---------- ghi lại ----------

    def _mask(self, s: str) -> str:
        for x in self.secrets:
            s = s.replace(x, "••••").replace(json.dumps(x, ensure_ascii=False)[1:-1], "••••")
        return s

    def _show(self, v):
        s = self._mask(json.dumps(v, ensure_ascii=False, default=str))
        if len(s) <= CUT:
            return json.loads(s)
        if isinstance(v, list):
            out, n = [], 0
            for x in v:
                one = json.dumps(x, ensure_ascii=False, default=str)
                n += len(one)
                if n > CUT:
                    break
                out.append(json.loads(self._mask(one)))
            return out + [f"… còn {len(v) - len(out)} mục"]
        return s[:CUT] + " …"

    def _put(self, r: dict) -> None:
        if len(self.rec) < MAX_REC:
            self.rec.append(r)
        if self.on_rec:
            self.on_rec(r)

    def _end(self, r: dict, t0: float, status: str, msg: str) -> None:
        r.update(status=status, ms=round((time.time() - t0) * 1000), out=self._show(self.json))
        if msg:
            r["msg"] = self._mask(msg)
        r["rev"] = time.time()

    def _shot(self, k: int) -> str:
        try:
            d = paths.DATA / "runs"
            d.mkdir(exist_ok=True)
            f = d / f"{self.rid}-{k}.jpg"
            self.page.screenshot(path=str(f), type="jpeg", quality=60, timeout=5000)
            return f.name
        except Exception:
            return ""

    def save_var(self, n: dict, v):
        k = self.s(n, "name").strip() if "name" in n["params"] else ""
        if k:
            self.vars[k] = v
        return v

    def pairs(self, n: dict, k: str) -> dict:
        return {text(self.val(x["k"])).strip(): self.val(x["v"]) for x in n["params"].get(k) or [] if x["k"].strip()}

    # ---------- khối: bắt đầu, trình duyệt ----------

    def do_start(self, n):
        for x in n["params"]["vars"]:
            k = x["k"].strip()
            if not k:
                continue
            v = self.trigger[k] if isinstance(self.trigger, dict) and k in self.trigger else self.val(x["v"])
            self.vars[k] = v
            if x.get("secret") and len(text(v)) >= 3:
                self.secrets.append(text(v))
        return dict(self.trigger) if isinstance(self.trigger, dict) and self.trigger else dict(self.vars)

    @staticmethod
    def _url(u: str) -> str:
        u = u.strip()
        if not u:
            raise ExprError("Chưa có địa chỉ")
        if re.match(r"[a-z][a-z0-9+.-]*:", u, re.I) and not re.match(r"[\w.-]+:\d+", u):
            return u
        return ("http://" if re.match(r"(localhost|\d{1,3}(\.\d{1,3}){3})([:/?#]|$)", u, re.I) else "https://") + u

    def info(self) -> dict:
        try:
            return {"url": self.page.url, "title": self.page.title()}
        except Exception:
            return {"url": self.page.url, "title": ""}

    def do_goto(self, n):
        r = self.page.goto(self._url(self.s(n, "url")), wait_until=n["params"]["until"], timeout=self.ms(n, 60))
        return {**self.info(), "status": r.status if r else None}

    def do_new_tab(self, n):
        self.page = self.ctx.new_page()
        u = self.s(n, "url").strip()
        if u:
            self.page.goto(self._url(u), wait_until="domcontentloaded", timeout=60_000)
        return self.info()

    def do_switch_tab(self, n):
        by, v, end = n["params"]["by"], self.s(n, "value"), time.time() + self.ms(n) / 1000
        while True:
            pg = [x for x in self.ctx.pages if not x.is_closed()]
            hit = None
            if by == "last":
                hit = pg[-1] if pg else None
            elif by == "index":
                i = int(number(v, 1))
                hit = pg[i - 1] if 0 < i <= len(pg) else None
            else:
                hit = next((x for x in reversed(pg) if v.lower() in (x.url if by == "url" else x.title()).lower()), None)
            if hit:
                self.page = hit
                hit.bring_to_front()
                return self.info()
            if time.time() > end:
                raise ExprError(f"Không thấy tab {v}".strip())
            self.sleep(0.4)

    def do_close_tab(self, n):
        if n["params"]["which"] == "others":
            for x in list(self.ctx.pages):
                if x != self.page:
                    x.close()
            return _SAME
        self.page.close()
        self.page = self.ctx.pages[-1] if self.ctx.pages else self.ctx.new_page()
        return self.info()

    def do_back(self, n):
        # trang lấy lại từ bộ nhớ của trình duyệt thì Playwright không nhận được tin "đã tải" nên tự hỏi qua CDP
        c = self.ctx.new_cdp_session(self.page)
        try:
            h = c.send("Page.getNavigationHistory")
            i = h["currentIndex"] + (-1 if n["params"]["dir"] == "back" else 1)
            if not 0 <= i < len(h["entries"]):
                raise ExprError("Không còn trang nào để quay lại" if n["params"]["dir"] == "back" else "Không có trang sau")
            c.send("Page.navigateToHistoryEntry", {"entryId": h["entries"][i]["id"]})
            end = time.time() + 30
            while c.send("Page.getNavigationHistory")["currentIndex"] != i:
                if time.time() > end:
                    raise ExprError("Trang không quay lại được sau 30 giây")
                self.sleep(0.1)
            while time.time() < end:
                try:
                    if c.send("Runtime.evaluate", {"expression": "document.readyState", "returnByValue": True})["result"].get("value") != "loading":
                        break
                except Exception:               # trang đang đổi
                    pass
                self.sleep(0.1)
        finally:
            c.detach()
        return self.info()

    def do_reload(self, n):
        self.page.reload(wait_until="domcontentloaded")
        return self.info()

    def do_dialog(self, n):
        self.dialog = (n["params"]["act"], self.s(n, "text"))
        return _SAME

    def do_cookie(self, n):
        act, dom = n["params"]["act"], self.s(n, "domain").strip().lower()
        if act == "set":
            from ..cookies import parse
            v = self.val(n["params"]["cookies"])
            items = parse(v if isinstance(v, str) else json.dumps(v))
            self.ctx.add_cookies([{k: x for k, x in c.items() if k != "hostOnly"} for c in items])
            return {"count": len(items)}
        rows = [c for c in self.ctx.cookies() if dom in c["domain"].lower()]
        if act == "get":
            return rows
        for d in {c["domain"] for c in rows}:
            self.ctx.clear_cookies(domain=d)
        return {"count": len(rows)}

    # ---------- khối: thao tác ----------

    def _settle(self, act) -> None:
        """Làm act; nếu nó làm trang chuyển đi thì chờ trang mới hiện, khối sau không bấm nhầm vào trang cũ."""
        pg, req, done = self.page, [], []

        def on_req(r):
            try:
                if r.is_navigation_request() and r.frame == pg.main_frame:
                    req.append(r)
            except Exception:
                pass

        def on_nav(f):
            if f == pg.main_frame:
                done.append(1)
        pg.on("request", on_req)
        pg.on("framenavigated", on_nav)
        try:
            act()
            self.sleep(0.25)
            end = time.time() + 30
            while req and not done and not req[-1].failure and not pg.is_closed() and time.time() < end:
                self.sleep(0.1)
            if done and not pg.is_closed():
                pg.wait_for_load_state("domcontentloaded", timeout=30_000)
        finally:
            pg.remove_listener("request", on_req)
            pg.remove_listener("framenavigated", on_nav)

    def do_click(self, n):
        x, before = self.loc(n, see=True), len(self.ctx.pages)
        self._settle(lambda: x.click(button=n["params"]["button"], click_count=max(1, min(10, int(self.num(n, "count", 1)))), timeout=self.ms(n)))
        if n["params"]["newtab"]:
            end = time.time() + 5
            while len(self.ctx.pages) <= before and time.time() < end:
                self.sleep(0.2)
            if len(self.ctx.pages) > before:
                self.page = self.ctx.pages[-1]
                self.page.wait_for_load_state("domcontentloaded")
                return self.info()
        return _SAME

    def do_type(self, n):
        x, raw = self.loc(n, see=True), text(n["params"].get("text", ""))
        had = len(self.secrets)
        x.click(timeout=self.ms(n))
        try:
            if "$account" in raw:               # mật khẩu chỉ vào đúng trang: xét địa chỉ của khung chứa ô, ngay trước khi gõ
                f = x.element_handle(timeout=self.ms(n)).owner_frame()
                self.typing, self.typing_url = True, f.url if f else self.page.url
            v = self.s(n, "text")
        finally:
            self.typing, self.typing_url = False, ""
        if n["params"]["rand"] and "|" in v and len(self.secrets) == had:
            v = random.choice(v.split("|"))
        if n["params"]["clear"]:
            x.press("ControlOrMeta+A")
            x.press("Backspace")
        if n["params"]["speed"] == "fast":
            self.page.keyboard.insert_text(v)
        else:
            for ch in v:
                self.check()
                self.page.keyboard.type(ch)
                self.page.wait_for_timeout(random.randint(40, 140))
        if n["params"]["enter"]:
            self._settle(lambda: self.page.keyboard.press("Enter"))
        return _SAME

    def do_press(self, n):
        for _ in range(max(1, min(200, int(self.num(n, "times", 1))))):
            self.check()
            k = self.s(n, "key") or "Enter"
            self._settle(lambda: self.page.keyboard.press(k)) if k == "Enter" else self.page.keyboard.press(k)
        return _SAME

    def do_hover(self, n):
        self.loc(n, see=True).hover(timeout=self.ms(n))
        return _SAME

    def do_select(self, n):
        v, by = self.s(n, "value"), n["params"]["by"]
        self.loc(n, see=True).select_option(**{by: int(number(v, 1)) - 1 if by == "index" else v}, timeout=self.ms(n))
        return _SAME

    def do_check(self, n):
        self.loc(n).set_checked(n["params"]["on"] == "1", timeout=self.ms(n))
        return _SAME

    def do_scroll(self, n):
        to = n["params"]["to"]
        if to == "el":
            self.loc(n).scroll_into_view_if_needed(timeout=30_000)
        elif to == "top":
            self.page.keyboard.press("Control+Home")
        else:
            for _ in range(max(1, min(200, int(self.num(n, "times", 1))))):
                self.check()
                if to == "end":
                    self.page.keyboard.press("Control+End")
                else:
                    self.page.mouse.wheel(0, int(self.num(n, "px", 800)))
                self.page.wait_for_timeout(random.randint(300, 900))
        return _SAME

    def do_drag(self, n):
        self.loc(n, see=True).drag_to(self.loc(n, "to", see=True), timeout=self.ms(n))
        return _SAME

    def do_upload(self, n):
        v = self.val(n["params"]["files"])
        files = [Path(text(x).strip().strip('"')) for x in (v if isinstance(v, list) else text(v).splitlines()) if text(x).strip()]
        files = [f if f.is_absolute() else FILES / f for f in files]
        for f in files:
            if not f.is_file():
                raise ExprError(f"Không có file {f}")
        x = self.loc(n)
        x.wait_for(state="attached", timeout=self.ms(n))
        if x.evaluate("e => e.tagName === 'INPUT' && e.type === 'file'"):
            self._set_files(x, files)
        else:
            with self.page.expect_file_chooser(timeout=self.ms(n)) as fc:
                x.click()
            self._set_files(fc.value.element, files)
        return {"files": [f.name for f in files]}

    def _set_files(self, el, files) -> None:
        if sum(f.stat().st_size for f in files) < 40_000_000:
            return el.set_input_files([str(f) for f in files])
        # nối qua CDP thì Playwright không gửi được quá 50 MB: đưa đường dẫn cho trình duyệt tự đọc
        h = el.element_handle() if hasattr(el, "element_handle") else el
        mark = f"n1b{random.randrange(10**9)}"
        h.evaluate("(e, m) => e.setAttribute('data-' + m, '')", mark)
        c = self.ctx.new_cdp_session(self.page)
        try:
            root = c.send("DOM.getDocument", {"depth": 0})["root"]["nodeId"]
            nid = c.send("DOM.querySelector", {"nodeId": root, "selector": f"[data-{mark}]"})["nodeId"]
            if not nid:
                raise ExprError("File trên 40 MB chỉ tải lên được khi ô chọn file nằm ở trang chính")
            c.send("DOM.setFileInputFiles", {"nodeId": nid, "files": [str(f.resolve()) for f in files]})
        finally:
            h.evaluate("(e, m) => e.removeAttribute('data-' + m)", mark)
            c.detach()

    def do_download(self, n):
        FILES.mkdir(exist_ok=True)
        with self.page.expect_download(timeout=self.ms(n, 120)) as d:
            self.loc(n, see=True).click(timeout=30_000)
        name = safe_name(self.s(n, "name") or d.value.suggested_filename, "tai-ve")
        if "." not in name and "." in d.value.suggested_filename:
            name += Path(d.value.suggested_filename).suffix
        f = _free(FILES / name)
        d.value.save_as(str(f))
        return {"file": str(f), "name": f.name, "size": f.stat().st_size}

    # ---------- khối: chờ ----------

    def do_wait(self, n):
        a = self.num(n, "min", 1)
        b = self.num(n, "max", a)
        self.sleep(random.uniform(min(a, b), max(a, b)))
        return _SAME

    def do_wait_sel(self, n):
        self.loc(n, see=n["params"]["state"] == "visible").wait_for(state=n["params"]["state"], timeout=self.ms(n))
        return _SAME

    def do_wait_url(self, n):
        v = self.s(n, "url")
        self.page.wait_for_url(lambda u: v.lower() in u.lower(), timeout=self.ms(n), wait_until="domcontentloaded")
        return self.info()

    def do_wait_load(self, n):
        self.page.wait_for_load_state(n["params"]["until"], timeout=self.ms(n))
        return _SAME

    # ---------- khối: lấy dữ liệu ----------

    def do_get(self, n):
        w = n["params"]["what"]
        if w in ("count", "exists"):
            c = self.loc(n, all_=True).count()
            return self.save_var(n, c if w == "count" else c > 0)

        def one(x):
            if w == "attr":
                a = self.s(n, "attr") or "href"
                return x.evaluate("(e, a) => (a === 'href' || a === 'src') && e[a] ? String(e[a]) : e.getAttribute(a)", a)
            return x.input_value() if w == "value" else x.inner_html() if w == "html" else x.inner_text().strip()
        self.loc(n).wait_for(state="attached", timeout=self.ms(n))
        return self.save_var(n, [one(x) for x in self.loc(n, all_=True).all()] if n["params"]["many"] else one(self.loc(n)))

    def do_scrape(self, n):
        self.loc(n).wait_for(state="attached", timeout=self.ms(n))
        lim = int(self.num(n, "limit", 0))
        cols = [(text(self.val(f["k"])).strip() or f"cot_{i + 1}", text(self.val(f["sel"])).strip(), f["attr"].strip()) for i, f in enumerate(n["params"]["fields"])]
        rows = []
        for r in self.loc(n, all_=True).all()[:lim or None]:
            self.check()
            row = {}
            for k, sel, attr in cols:
                x = r.locator(sel).first if sel else r
                if sel and not x.count():
                    row[k] = None
                elif attr:
                    row[k] = x.evaluate("(e, a) => (a === 'href' || a === 'src') && e[a] ? String(e[a]) : e.getAttribute(a)", attr)
                else:
                    row[k] = x.inner_text().strip()
            rows.append(row)
        return self.save_var(n, rows)

    def do_page_info(self, n):
        return {**self.info(), "tabs": len(self.ctx.pages)}

    def do_screenshot(self, n):
        FILES.mkdir(exist_ok=True)
        f = _free(FILES / f"{safe_name(self.p['name'])}-{safe_name(self.s(n, 'name'), 'anh')}-{time.strftime('%Y%m%d-%H%M%S')}.png")
        a = n["params"]["area"]
        if a == "el":
            self.loc(n).screenshot(path=str(f), timeout=30_000)
        else:
            self.page.screenshot(path=str(f), full_page=a == "full", timeout=60_000)
        return {"file": str(f), "name": f.name}

    def do_eval(self, n):
        # mã là của trang web nên {{ }} phải thành chữ trước khi chạy
        return self.save_var(n, self.page.evaluate(self.s(n, "code")))

    # ---------- khối: rẽ nhánh, lặp ----------

    def do_if(self, n):
        ok = expr.test_all(n["params"]["conds"], n["params"]["mode"], self.scope(), self.exists)
        return _SAME, "true" if ok else "false"

    def do_switch(self, n):
        for i, c in enumerate(n["params"]["cases"]):
            if expr.test(c, self.scope(), self.exists):
                return _SAME, f"c{i}"
        return _SAME, "else"

    def do_random(self, n):
        w = weights(self.s(n, "weights"))
        return _SAME, f"r{random.choices(range(len(w)), w)[0]}"

    def do_repeat(self, n):
        left = self.back.get(n["id"], int(self.num(n, "times", 1)))
        self.back[n["id"]] = max(0, left - 1)
        return _SAME, "back" if left > 0 else "done"

    def do_break(self, n):
        if not self.loops:
            raise ExprError("Khối này phải nằm trong vòng lặp")
        raise _Break()

    def do_continue(self, n):
        if not self.loops:
            raise ExprError("Khối này phải nằm trong vòng lặp")
        raise _Continue()

    def _items(self, n):
        m, lim = n["params"]["mode"], max(1, int(self.num(n, "limit", 100)))
        if m == "times":
            t = int(self.num(n, "times", 1))
            if t > 10_000:
                raise ExprError("Lặp tối đa 10.000 lượt")
            yield from range(1, t + 1)
        elif m == "list":
            v = self.val(n["params"]["list"])
            if isinstance(v, str):
                v = [x.strip() for x in v.splitlines() if x.strip()]
            elif isinstance(v, dict):
                v = [{"key": k, "value": x} for k, x in v.items()]
            elif v is None:
                v = []
            elif not isinstance(v, list):
                v = [v]
            yield from v[:lim]
        elif m == "elements":
            sel = self.s(n, "sel").strip()
            for i in range(min(lim, self.loc(n, all_=True).count())):
                x = f"{sel} >> nth={i}"
                try:
                    tx = self.page.locator(x).inner_text(timeout=2000).strip()
                except Exception:
                    tx = ""
                yield {"sel": x, "text": tx}
        else:
            for i in range(lim):
                if not expr.test_all(n["params"]["conds"], n["params"]["cmode"], self.scope(), self.exists):
                    return
                yield i + 1

    def do_loop(self, n):
        if len(self.loops) >= 10:
            raise ExprError("Vòng lặp lồng quá 10 lớp")
        first, got, k = self.links.get((n["id"], "loop"), []), [], 0
        lp = {"node": n["id"], "item": None, "index": 0}
        base = self.json
        self.loops.append(lp)
        try:
            for it in self._items(n):
                self.check()
                lp.update(item=it, index=k)
                self.json = it
                k += 1
                try:
                    keep = self.json
                    for t in first:
                        self.json = keep
                        self.chain(t)
                except _Continue:
                    pass
                except _Break:
                    break
                if len(got) < 1000:
                    got.append(self.json)
        except _BackTo as e:
            if e.node != n["id"]:
                raise
        finally:
            self.loops.remove(lp)
            self.json = base
        return {"count": k, "items": got}, "done"

    def do_flow(self, n):
        from .. import rpa
        f = rpa.get(self.s(n, "flow"))
        if not f:
            raise ExprError("Không có quy trình này")
        if self.depth >= 5:
            raise ExprError("Quy trình gọi nhau quá 5 lớp")
        sub = Runner(f["graph"], f, self.p, self.ctx, self.page, stop=self.stop, trigger=self.json if isinstance(self.json, dict) else {"data": self.json},
                     index=self.run["index"], total=self.run["total"], rid=self.rid, depth=self.depth + 1, rec=self.rec, on_rec=self.on_rec)
        sub.vars, sub.secrets, sub.dialog, sub.steps = dict(self.vars), self.secrets, self.dialog, self.steps
        try:
            sub.start()
        except Finish as e:
            if e.error:
                raise ExprError(e.msg) from e
        finally:
            self.page, self.steps, self.dialog = sub.page, sub.steps, sub.dialog
        return sub.json

    def do_stop(self, n):
        raise Finish(self.s(n, "msg"), n["params"]["status"] == "error")

    # ---------- khối: xử lý, kết nối ----------

    def do_set(self, n):
        v = self.pairs(n, "vars")
        self.vars.update(v)
        return v

    def do_read_file(self, n):
        f = Path(self.s(n, "file").strip().strip('"'))
        rows = read_table(f if f.is_absolute() else FILES / f)
        p = n["params"]["pick"]
        if p == "all":
            return self.save_var(n, rows)
        if not rows:
            raise ExprError("File không có dòng nào")
        if p == "random":
            return self.save_var(n, random.choice(rows))
        if self.run["index"] >= len(rows):
            raise ExprError(f"File chỉ có {len(rows)} dòng, hồ sơ này là thứ {self.run['index'] + 1}")
        return self.save_var(n, rows[self.run["index"]])

    def do_write_file(self, n):
        f = FILES / safe_name(self.s(n, "file"), "ket-qua.csv")
        m = n["params"]["mode"]
        if m == "text":
            FILES.mkdir(exist_ok=True)
            with _file_lock, f.open("a", encoding="utf-8") as h:
                h.write(self.s(n, "text") + "\n")
            return {"file": str(f), "name": f.name, "rows": 1}
        rows = [self.pairs(n, "vars")] if m == "row" else self.val(n["params"]["list"])
        if isinstance(rows, dict):
            rows = [rows]
        if not isinstance(rows, list):
            raise ExprError("Cần một danh sách để ghi")
        rows = [r if isinstance(r, dict) else {"gia_tri": r} for r in rows]
        append_table(f, rows)
        return {"file": str(f), "name": f.name, "rows": len(rows)}

    def do_http(self, n):
        m, url, heads = n["params"]["method"], self._url(self.s(n, "url")), {k: text(v) for k, v in self.pairs(n, "headers").items()}
        body, bt = None, n["params"]["btype"]
        if m != "GET":
            v = self.val(n["params"]["body"])
            if bt == "json":
                if isinstance(v, str) and v.strip():
                    try:
                        v = json.loads(v)
                    except ValueError as e:
                        raise ExprError(f"Nội dung gửi không phải JSON đúng: {e}") from e
                body = json.dumps(v, ensure_ascii=False) if v not in (None, "") else ""
            elif bt == "form":
                from urllib.parse import urlencode
                body = urlencode({k: text(x) for k, x in v.items()}) if isinstance(v, dict) else text(v)
            else:
                body = text(v)
            if body and not any(k.lower() == "content-type" for k in heads):
                heads["Content-Type"] = {"json": "application/json", "form": "application/x-www-form-urlencoded"}.get(bt, "text/plain; charset=utf-8")
        if n["params"]["via"] == "page":
            st, tx = self.page.evaluate("""async ([u, o, t]) => { const r = await fetch(u, {...o, signal: AbortSignal.timeout(t)});
                return [r.status, (await r.text()).slice(0, 5e6)]; }""", [url, {"method": m, "headers": heads, **({"body": body} if body else {})}, self.ms(n)])
        else:
            import httpx
            with httpx.stream(m, url, headers=heads, content=body.encode() if body else None, timeout=self.ms(n) / 1000, follow_redirects=True) as r:
                buf = b""
                for c in r.iter_bytes():
                    self.check()
                    buf += c
                    if len(buf) > 5_000_000:
                        raise ExprError("Trả về quá 5 MB")
                st, tx = r.status_code, buf.decode(r.encoding or "utf-8", "replace")
        try:
            data = json.loads(tx)
        except ValueError:
            data = tx
        if st >= 400:
            raise ExprError(f"Máy chủ trả lỗi {st}: {text(data)[:200]}")
        self.save_var(n, data)
        return {"status": st, "data": data}

    def do_profile(self, n):
        act, v = n["params"]["act"], self.s(n, "value").strip()
        p = profiles.get(self.p["id"])
        if act in ("tag", "untag"):
            tags = [t for t in p["tags_l"] if t != v] + ([v] if act == "tag" and v else [])
            profiles.update(p["id"], tags=tags)
        elif act == "note":
            profiles.update(p["id"], notes=(p["notes"] + "\n" + v).strip())
        elif act == "setnote":
            profiles.update(p["id"], notes=v)
        else:
            g = db.one("SELECT id FROM groups WHERE name=?", (v,))
            if not g:
                raise ExprError(f"Không có nhóm {v}")
            profiles.update(p["id"], group_id=g["id"])
        self.p = profiles.get(p["id"])
        return _SAME

    def do_log(self, n):
        db.log(self._mask(f"{self.flow['name']}: {self.s(n, 'msg')}"), n["params"]["level"], self.p["id"])
        return _SAME


# ---------- file bảng ----------

def _free(f: Path) -> Path:
    k, g = 1, f
    while g.exists():
        k += 1
        g = f.with_name(f"{f.stem} ({k}){f.suffix}")
    return g


def read_table(f: Path) -> list:
    if not f.is_file():
        raise ExprError(f"Không có file {f}")
    if f.stat().st_size > 50_000_000:
        raise ExprError("File quá 50 MB")
    x = f.suffix.lower()
    if x in (".xlsx", ".xlsm"):
        from openpyxl import load_workbook
        wb = load_workbook(f, read_only=True, data_only=True)
        try:
            rows = [list(r) for r in wb.active.iter_rows(values_only=True)]
        finally:
            wb.close()
        rows = [r for r in rows if any(c not in (None, "") for c in r)]
        if not rows:
            return []
        head = [text(c).strip() or f"cot_{i + 1}" for i, c in enumerate(rows[0])]
        return [{h: (c if isinstance(c, (str, int, float, bool, type(None))) else str(c)) for h, c in zip(head, r)} for r in rows[1:]]
    raw = f.read_bytes()
    try:
        s = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        s = raw.decode("cp1258", "replace")
    if x == ".json":
        d = json.loads(s)
        return d if isinstance(d, list) else [d]
    if x == ".csv":
        try:
            dia = csv.Sniffer().sniff(s[:4000], ",;\t")
        except csv.Error:
            dia = csv.excel
        return [{(k or f"cot_{i + 1}"): v for i, (k, v) in enumerate(r.items()) if not isinstance(v, list)} for r in csv.DictReader(io.StringIO(s, newline=""), dialect=dia)]
    return [v.strip() for v in s.splitlines() if v.strip()]


def _cell(v):
    """Ô bắt đầu bằng = + - @ bị Excel hiểu là công thức: dữ liệu lấy từ web thì chặn lại."""
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return v
    s = text(v)
    return "'" + s if s[:1] in ("=", "+", "-", "@") and not re.fullmatch(r"[+-]?[\d.,]+", s) else s


def append_table(f: Path, rows: list[dict]) -> None:
    if not rows:
        return
    FILES.mkdir(exist_ok=True)
    cols = list(dict.fromkeys(k for r in rows for k in r))
    with _file_lock:
        if f.suffix.lower() == ".xlsx":
            from openpyxl import Workbook, load_workbook
            wb = load_workbook(f) if f.is_file() else Workbook()
            ws = wb.active
            head = [text(c.value) for c in ws[1]] if f.is_file() and ws.max_row else []
            head = [h for h in head if h]
            for c in cols:
                if c not in head:
                    head.append(c)
                    ws.cell(1, len(head), c)
            for r in rows:
                at = ws.max_row + 1
                for i, h in enumerate(head):
                    if h in r:
                        c = ws.cell(at, i + 1, _cell(r[h]))
                        if isinstance(c.value, str):
                            c.data_type = "s"
            try:
                wb.save(f)
            except PermissionError:
                raise ExprError(f"{f.name} đang mở trong Excel, đóng lại rồi chạy tiếp") from None
            return
        old, head, again = [], cols, False
        if f.is_file() and f.stat().st_size:
            with f.open(encoding="utf-8-sig", newline="") as h:
                rd = csv.reader(h)
                head = next(rd, [])
                if [c for c in cols if c not in head]:              # có cột mới: viết lại cả file với đủ cột
                    old = [dict(zip(head, r)) for r in rd]
                    head, again = head + [c for c in cols if c not in head], True
        new = again or not f.is_file() or not f.stat().st_size
        to = f.with_name(f.name + ".moi") if again else f
        try:
            with to.open("w" if again else "a", encoding="utf-8-sig" if new else "utf-8", newline="") as h:
                w = csv.writer(h)
                if new:
                    w.writerow(head)
                for r in old:
                    w.writerow([r.get(c, "") for c in head])
                for r in rows:
                    w.writerow([_cell(r.get(c)) for c in head])
            if again:
                to.replace(f)
        except PermissionError:
            raise ExprError(f"{f.name} đang mở trong Excel, đóng lại rồi chạy tiếp") from None


assert all(hasattr(Runner, "do_" + t) for t in NODES if t != "sticky")
