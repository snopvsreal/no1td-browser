"""Hồ sơ Chromium mở ngay trong cửa sổ app, khung bên phải (người dùng 2026-12-23: "mở theo kiểu của app"). Lõi lấy từ
app/browser_view.py, bỏ phần chiếu ảnh: ở đây trình duyệt luôn là CỬA SỔ THẬT ghim vào khung (native_pane.py).

Mỗi tab của khung = 1 WebSocket (serve) = 1 trang CDP. Các tab cùng hồ sơ nằm chung cửa sổ của trình duyệt.
- Mở: serve gọi profiles.open_(app=True) -> cửa sổ ngoài màn hình -> ghim. Hồ sơ đang có cửa sổ riêng -> nhận luôn cửa sổ đó.
- Đóng tab cuối (trang gửi "bye") -> đóng hồ sơ, trừ khi có việc tự động đang chạy trên nó -> trả ra cửa sổ riêng.
- Tách ra: detach() trả cửa sổ về màn hình, trình duyệt chạy tiếp, không tải lại trang.
- Giao diện mất kết nối mà không báo (tải lại, lỗi): 15 giây không nối lại thì trả cửa sổ về, không để trình duyệt vô hình.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import threading
import time
import urllib.parse
import urllib.request

from . import db, native_pane, native_ui, page_find, page_menu, profiles, proxies

GRACE = 15                                      # giây chờ giao diện nối lại
HOME = "chrome://no1td/"                        # trang chủ có sẵn trong nhân no1tdChromium
BLANK = ("", "about:blank", "chrome://newtab/", "chrome://new-tab-page/")
_tabs: dict[str, dict] = {}                     # hồ sơ -> {khoá tab: {"say", "bye"}}
_out: dict[str, float] = {}                     # hồ sơ đang được tách ra -> lúc bắt đầu
_made: set[str] = set()                         # trang do chính khung mở (trang khác là của việc tự động / trình duyệt)
_want: list[str] = []                           # hồ sơ app khác nhờ đưa lên, chờ giao diện tới lấy
window: dict = {}                               # desktop.py đặt: show() hiện cửa sổ app, state() = shown | hidden
_vlock = threading.Lock()
_launch = threading.Semaphore(2)                # mở hàng loạt: 2 trình duyệt một lúc


def available() -> bool:
    return native_pane.available()


def wanted(p: dict | None) -> bool:
    """Bấm Mở hồ sơ này thì mở trong app? Chrome gốc: luôn cửa sổ riêng, app không đụng vào."""
    return bool(p and p["engine"] in ("chromium", "firefox") and available() and db.get("open_in", "app") == "app")


def trigger(rows: list[dict], act: str = "open") -> dict:
    """Tin cho giao diện (HX-Trigger): mở / đưa các hồ sơ này vào khung."""
    return {"n1b-bv": [{"id": p["id"], "name": p["name"]} for p in rows]}


def has(pid: str) -> bool:
    with _vlock:
        return bool(_tabs.get(pid))


def ids() -> list[str]:
    with _vlock:
        return [k for k, v in _tabs.items() if v]


def tell(pid: str, **m) -> bool:
    """Gửi tin cho mọi tab của hồ sơ. False = không có tab nào."""
    with _vlock:
        t = list(_tabs.get(pid, {}).values())
    for x in t:
        try:
            x["say"](**m)
        except RuntimeError:                    # khung vừa đóng
            pass
    return bool(t)


def show(pid: str) -> None:
    """App khác nhờ đưa hồ sơ lên cho người dùng xem: hiện cửa sổ app, mở tab của nó."""
    p = profiles.get(pid)
    if not p or p["deleted_at"]:
        raise profiles.ProfileError("Không có hồ sơ này")
    if p["engine"] not in ("chromium", "firefox"):
        raise profiles.ProfileError("Hồ sơ này chỉ mở được ở cửa sổ riêng")
    if getattr(profiles.session(pid), "headless", False):
        raise profiles.ProfileBusy("Hồ sơ đang chạy ẩn (headless), không đưa lên màn hình được")
    if not available() or "show" not in window:
        raise profiles.ProfileError("no1tdBrowser đang chạy không có cửa sổ")
    with _vlock:
        if pid not in _want:
            _want.append(pid)
    window["show"]()


def take_want() -> list[dict]:
    with _vlock:
        pids = list(_want)
        _want.clear()
    return [{"id": p["id"], "name": p["name"]} for p in map(profiles.get, pids) if p]


def raise_(pid: str) -> bool:
    """Đưa tab của hồ sơ lên trước. False = hồ sơ không nằm trong app."""
    with _vlock:
        t = list(_tabs.get(pid, {}).values())
    if t:
        t[-1]["say"](t="raise")
    return bool(t)


def detach(pids: list[str], wait: float = 6) -> int:
    """Trả cửa sổ ra màn hình (nút Tách ra; đồng bộ thao tác, xếp lưới cần cửa sổ riêng). Trình duyệt không khởi động lại."""
    todo = []
    for pid in pids:
        with _vlock:
            t = list(_tabs.get(pid, {}).values())
            if not t:
                continue
            _out[pid] = time.time()
        es = [e for k, e in tuple(_wins.items()) if k[0] == pid]
        for e in es:
            e["pane"].close(free=True)
        for x in t:
            x["say"](t="detached")
        todo.append((pid, es))
    for pid, es in todo:
        for e in es:
            e["pane"].done.wait(wait)
        end = time.time() + wait
        while has(pid) and time.time() < end:
            time.sleep(0.05)
        _out.pop(pid, None)
    return len(todo)


def settle(pid: str, sec: float = 8) -> None:
    """Đang tách ra dở thì chờ xong rồi mới đưa vào lại."""
    end = time.time() + sec
    while pid in _out and time.time() < end:
        time.sleep(0.05)


def headless_why(pid: str) -> str:
    from . import leases
    x = leases.get(pid)
    return f"{x['app']} đang dùng ẩn hồ sơ này, đợi xong rồi mở lại" if x else "Hồ sơ đang chạy ẩn cho API. Đóng hồ sơ rồi mở lại"


def _ensure(pid: str) -> str:
    """Địa chỉ CDP (browser) của hồ sơ; chưa chạy thì mở. Gọi ở luồng phụ."""
    p = profiles.get(pid)
    if not p or p["engine"] != "chromium":
        raise profiles.ProfileError("Hồ sơ này chỉ mở được ở cửa sổ riêng")
    with _launch:
        if not profiles.is_running(pid):
            with native_ui.launching():
                profiles.open_(pid, app=True)
        elif getattr(profiles.session(pid), "headless", False):
            raise profiles.ProfileError(headless_why(pid))
        else:                                   # đang mở dở ở nơi khác
            for _ in range(100):
                if profiles.endpoint(pid):
                    break
                time.sleep(0.1)
    ep = profiles.endpoint(pid)
    if not ep:
        raise profiles.ProfileError("Không nối được với trình duyệt của hồ sơ này")
    from .cdp import browser_ws
    return browser_ws(ep)


def why(pid: str, e: Exception) -> dict:
    """Tin báo không mở được. Hỏng vì proxy thì nói proxy nào, để ô lỗi có nút Đổi proxy."""
    c = e.__cause__
    if not isinstance(c, proxies.ProxyError):
        return {"t": "error", "msg": str(e)}
    x = proxies.get((profiles.get(pid) or {}).get("proxy_id") or "")
    return {"t": "error", "px": x["id"] if x else "",
            "msg": f"Proxy {proxies.name(x)} không kết nối được" if x and isinstance(c, proxies.ProxyDown) else str(e)}


def _busy(pid: str) -> bool:
    """Có quy trình / ghi thao tác đang chạy trên hồ sơ, hoặc app khác đang mượn."""
    from .flow import recorder
    from . import leases, rpa
    try:
        return bool(recorder.get(pid)) or rpa.using(pid) or leases.held(pid)
    except Exception:       # noqa: BLE001
        return False


def _last_gone(pid: str, bye: bool) -> None:
    """Tab cuối của hồ sơ vừa đóng."""
    was, live = profiles.session(pid), profiles.is_running(pid)

    def run():
        end = time.time() + (0.6 if bye else GRACE)
        while time.time() < end:
            time.sleep(0.1)
            if has(pid):
                return
        if pid in _out or not live or not profiles.is_running(pid):
            return
        if profiles.session(pid) is not was:        # đóng rồi mở lại ngay: đây là lần mở mới, không phải của mình
            return
        hid = window.get("state", lambda: "")() == "hidden"
        if hid and _busy(pid):                      # cửa sổ app vừa ẩn để chạy ngầm: trình duyệt cũng ở nguyên ngoài màn hình
            return
        if (bye or hid) and not _busy(pid):
            try:
                profiles.close(pid)
            except profiles.ProfileBusy:
                return
            for k, e in tuple(_wins.items()):
                if k[0] == pid:
                    e["pane"].close()
                    _wins.pop(k, None)
        else:
            _surface(pid)
    threading.Thread(target=run, daemon=True, name="appview-last").start()


_lost: set[str] = set()                         # app lần trước tắt ngang, cửa sổ của các hồ sơ này còn sống mà mất viền
_checked = threading.Event()


def restore() -> list[dict]:
    """Hồ sơ còn nằm trong app (giao diện vừa tải lại, hoặc app lần trước tắt ngang) -> trang mở lại tab."""
    if not available():
        return []
    _checked.wait(8)
    pids = {k[0] for k, e in tuple(_wins.items()) if not e["pane"].gone} | set(ids()) | _lost
    _lost.clear()
    return [{"id": p, "name": (profiles.get(p) or {}).get("name", "")} for p in pids if profiles.is_running(p)]


def recover() -> None:
    """App lần trước tắt ngang lúc trình duyệt đang nằm trong khung: cửa sổ sống tiếp nhưng không còn viền, có khi đang ẩn
    -> người dùng không kéo, không đóng được. Nhận lại vào khung."""
    def run():
        try:
            pids = {p for p in profiles.running_ids() if (profiles.get(p) or {}).get("engine") == "chromium" and not profiles.session(p)}
            if not pids or not available():
                return
            from . import winarrange
            pm, u = winarrange._proc_map(), native_pane._api()[0]
            for h in native_pane.chrome_windows():
                p = pm.get(native_ui._pid(h))
                if p in pids and not u.GetWindow(h, 4) and u.GetWindowTextLengthW(h) \
                        and not u.GetWindowLongPtrW(h, native_pane.GWL_STYLE) & native_pane.WS_THICKFRAME:
                    _lost.add(p)
        except Exception as e:      # noqa: BLE001
            print("appview.recover:", e, flush=True)
        finally:
            _checked.set()
    threading.Thread(target=run, daemon=True, name="appview-recover").start()


def _surface(pid: str) -> None:
    """Không còn tab nào trong app mà trình duyệt còn chạy -> đưa cửa sổ ra màn hình."""
    for k, e in tuple(_wins.items()):
        if k[0] == pid:
            e["pane"].close(free=True)
            _wins.pop(k, None)


def _http(ws_url: str, path: str, method: str = "GET"):
    port = urllib.parse.urlparse(ws_url).port
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", method=method)
    with urllib.request.urlopen(req, timeout=5) as r:
        return json.loads(r.read() or b"null")


def _norm_url(u: str) -> str:
    u = (u or "").strip()
    if not u:
        return ""
    if "://" in u or u.startswith(("about:", "chrome:", "data:")):
        return u
    if re.match(r"(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(/|\?|$)", u, re.I):
        return "http://" + u            # máy trong nhà / máy này: không có https
    if " " in u or "." not in u:
        return "https://www.google.com/search?q=" + urllib.parse.quote(u)
    return "https://" + u


class _CDP:
    def __init__(self, conn):
        self.conn, self.n, self.wait = conn, 0, {}

    async def send(self, method: str, params: dict | None = None, sid: str | None = None, reply: bool = False):
        self.n += 1
        msg = {"id": self.n, "method": method, "params": params or {}}
        if sid:
            msg["sessionId"] = sid
        fut, n = None, self.n
        if reply:
            fut = asyncio.get_running_loop().create_future()
            self.wait[n] = fut
        try:
            await self.conn.send(json.dumps(msg))
            if fut:
                return await asyncio.wait_for(fut, 15)
        finally:
            self.wait.pop(n, None)


_find: dict = {}
_wins: dict = {}        # (hồ sơ, mã cửa sổ CDP) -> {"pane": Pane, "refs": số tab của khung đang dùng}
_taken: dict = {}       # hồ sơ -> {mã trang CDP: tab của khung đang giữ}


def _find_lock() -> asyncio.Lock:
    """Nhận cửa sổ bằng cách dời nó -> mỗi lúc 1 khung (2 cửa sổ cùng dời thì không biết cái nào). 1 khoá / vòng lặp asyncio."""
    return _find.setdefault(id(asyncio.get_running_loop()), asyncio.Lock())


def _make_lock() -> asyncio.Lock:
    """Mở trang mới / nhận trang nhân vừa mở: mỗi lúc 1 việc (tin "có trang mới" tới trước câu trả lời của lệnh mở)."""
    return _find.setdefault(("mk", id(asyncio.get_running_loop())), asyncio.Lock())


def _rect_of(m: dict) -> dict:
    """Tin 'rect' của trang (điểm ảnh thật, gốc = góc ô WebView2) -> số nguyên, chặn số vô lý."""
    def n(v):
        return max(-20000, min(20000, round(float(v or 0))))
    return {"x": n(m.get("x")), "y": n(m.get("y")), "w": n(m.get("w")), "h": n(m.get("h")), "show": bool(m.get("show")),
            "holes": [tuple(n(v) for v in h[:4]) for h in (m.get("holes") or [])[:24] if isinstance(h, list) and len(h) >= 4]}


_dls: dict = {}         # hồ sơ -> {mã: file tải xuống trong lần mở này}


def _download(pid: str, meth: str, p: dict) -> dict:
    """Tin tải xuống của nhân -> dòng trong danh sách của khung."""
    all_ = _dls.setdefault(pid, {})
    d = all_.setdefault(p.get("guid"), {"id": p.get("guid"), "name": "", "got": 0, "total": 0, "state": "inProgress", "path": ""})
    if meth == "Browser.downloadWillBegin":
        d["name"] = p.get("suggestedFilename") or "file"
    else:
        d.update(got=p.get("receivedBytes") or 0, total=p.get("totalBytes") or 0, state=p.get("state") or "inProgress")
        if p.get("filePath"):
            d["path"], d["name"] = p["filePath"], os.path.basename(p["filePath"])
    for k in list(all_)[:-30]:
        all_.pop(k)
    return d


def _download_open(pid: str, guid: str, folder: bool) -> str:
    """Mở file / thư mục chứa file vừa tải. Chỉ nhận mã có trong danh sách, không nhận đường dẫn từ trang."""
    path = (_dls.get(pid, {}).get(guid) or {}).get("path") or ""
    if not path or not os.path.exists(path):
        return "File không còn ở chỗ đã tải"
    if folder:
        subprocess.Popen(f'explorer /select,"{path}"')
    else:
        os.startfile(path)      # noqa: S606 — người dùng bấm Mở; Windows vẫn hỏi với file .exe tải từ mạng
    return ""


async def serve(client, pid: str, first_url: str = "", target: str = "") -> None:
    """Phục vụ 1 tab của khung cho tới khi tab đóng. target: tab trình duyệt vừa tự mở mà khung nhận về."""
    import websockets

    async def say(**m):
        try:
            await client.send_text(json.dumps(m, ensure_ascii=False))
        except Exception:
            pass

    if (profiles.get(pid) or {}).get("engine") == "firefox":
        from . import fox_view
        await fox_view.serve(client, pid, say, first_url, target)
        return
    pane = st = None
    me = object()                                        # khoá của tab này trong Pane dùng chung
    loop = asyncio.get_running_loop()
    taken = _taken.setdefault(pid, {})                   # tab của trình duyệt -> tab khung nào đang giữ

    def push(**m):                                       # gọi được từ luồng khác
        loop.call_soon_threadsafe(lambda: asyncio.ensure_future(say(**m)))
    mine = {"say": push, "bye": False}
    with _vlock:
        first = not _tabs.get(pid)
        _tabs.setdefault(pid, {})[me] = mine
    try:
        if pid in _out:
            await asyncio.sleep(1)
        await say(t="status", msg="Đang mở…")
        await notices_now(pid, say)
        try:
            bws = await asyncio.to_thread(_ensure, pid)
        except Exception as e:      # noqa: BLE001 — lỗi proxy, chưa tải nhân…: lý do hiện ngay trên tab
            mine["bye"] = True
            await say(**why(pid, e))
            await _wait_bye(client)
            return
        async with websockets.connect(bws, max_size=None, ping_interval=None) as conn:
            cdp = _CDP(conn)
            st = {"sid": None, "tid": None, "stack": [], "url": "", "title": "", "win": None, "want": None, "held": {}}

            finder, find_lock = page_find.Finder(cdp), asyncio.Lock()

            async def attach(tid: str):
                old = st["sid"]
                if old:                                  # thôi chiếu + rời trang cũ (không tích phiên CDP)
                    try:
                        await cdp.send("Target.detachFromTarget", {"sessionId": old})
                    except Exception:
                        pass
                    st["sid"] = None
                r = await cdp.send("Target.attachToTarget", {"targetId": tid, "flatten": True}, reply=True)
                sid = r["sessionId"]
                st.update(sid=sid, tid=tid)
                await say(t="loading", on=False)            # trang trước có thể đang tải dở
                ok = await pin()
                await cdp.send("Page.enable", sid=sid)
                if ok and (st["want"] or {}).get("show"):    # tab mở nền: không giành chỗ tab đang xem
                    await cdp.send("Target.activateTarget", {"targetId": tid})
                await state()

            async def pin() -> bool:
                """Ghim cửa sổ chứa trang đang xem vào khung. False = không nhận ra cửa sổ -> để nó ở ngoài."""
                nonlocal pane
                try:
                    w = await cdp.send("Browser.getWindowForTarget", {"targetId": st["tid"]}, reply=True)
                    if pane and st["win"] == w["windowId"]:
                        return True
                    wid, hwnd = (pid, w["windowId"]), 0
                    # mã cửa sổ của CDP không phải HWND: dời cửa sổ 1 chút qua CDP rồi xem cửa sổ nào vừa dời
                    async with _find_lock():
                        e = _wins.get(wid)                  # tab khác của khung đã ghim cửa sổ này -> dùng chung
                        if e and e["pane"].gone:
                            e = _wins.pop(wid) and None
                        if not e:
                            before = await asyncio.to_thread(native_pane.chrome_windows)
                            left = native_pane.OFFSCREEN + 40 + w["windowId"] % 200
                            if (w.get("bounds") or {}).get("left") == left:
                                left += 300
                            if (w.get("bounds") or {}).get("windowState", "normal") != "normal":      # đang phóng to: không dời được
                                await cdp.send("Browser.setWindowBounds", {"windowId": w["windowId"], "bounds": {"windowState": "normal"}}, reply=True)
                                await asyncio.sleep(0.25)
                            await cdp.send("Browser.setWindowBounds", {"windowId": w["windowId"],
                                           "bounds": {"left": left, "top": native_pane.OFFSCREEN}}, reply=True)
                            hwnd = await asyncio.to_thread(native_pane.find_moved, before)
                            if hwnd:
                                e = _wins[wid] = {"pane": native_pane.Pane(), "refs": 0}
                                e["pane"].bind(hwnd)
                        if e and st["held"].get(wid) is not e:
                            st["held"][wid] = e
                            e["refs"] += 1
                except Exception as e:      # noqa: BLE001
                    print("Ghim trình duyệt:", e, flush=True)
                    e = None
                if pane:
                    pane.place(me, None)
                if not e:
                    pane = None
                    await say(t="native", on=False)
                    return False
                pane, st["win"] = e["pane"], w["windowId"]
                pane.keys[me] = lambda k: push(t="key", k=k)
                pane.says[me] = lambda m: loop.call_soon_threadsafe(lambda: asyncio.ensure_future(on_menu(m) if m["t"] == "_menu" else say(**m)))
                pane.place(me, st["want"])
                await say(t="native", on=True)
                return True

            async def on_menu(m: dict):
                """Menu chuột phải gốc vừa mở (đang giấu) -> xem chỗ bấm là gì rồi báo khung vẽ menu app."""
                try:
                    v = await page_menu.hit(cdp, st["sid"], m["x"] / m["w"], m["y"] / m["hh"])
                except Exception:       # noqa: BLE001 — trang đang chuyển / trang của nhân
                    v = {"cross": True}
                if v.get("cross") or not pane:
                    native_ui.show(m["h"])
                    return
                st["at"] = v.pop("at", None)
                await asyncio.to_thread(native_pane.focus_host)     # app lên trước thì menu gốc tự đóng
                await say(t="ctx", x=m["x"], y=m["y"], **v)

            async def menu_do(act: str, url: str, sid: str):
                """Mục người dùng chọn trong menu chuột phải."""
                if act in page_menu.KEYS or act == "native":
                    pane.focus()
                    for _ in range(25):
                        await asyncio.sleep(0.02)
                        if native_pane._api()[0].GetForegroundWindow() == pane.hwnd:
                            break
                    if act != "native":
                        page_menu.press(pane.hwnd, act)
                        if act in ("zin", "zout", "z0"):        # bấm từ nút ba chấm: menu còn mở, con trỏ về app
                            await asyncio.sleep(0.2)
                            await zoom()
                            await asyncio.to_thread(native_pane.focus_host)
                    elif st.get("at"):
                        native_ui.native_menu_next()
                        at = {"x": st["at"][0], "y": st["at"][1], "button": "right", "clickCount": 1}
                        for k in ("mousePressed", "mouseReleased"):
                            await cdp.send("Input.dispatchMouseEvent", {"type": k, **at}, sid=sid)
                    return
                try:
                    data, mime = await page_menu.image(cdp, sid, url)
                    if act == "img-copy":
                        await asyncio.to_thread(page_menu.copy_image, data)
                        await say(t="toast", msg="Đã chép ảnh", ok=True)
                    elif act == "img-save":
                        path = await asyncio.to_thread(page_menu.save_image, data, mime, url)
                        guid = f"img{time.time_ns()}"
                        d = _dls.setdefault(pid, {})[guid] = {"id": guid, "name": os.path.basename(path), "got": len(data), "total": len(data),
                                                              "state": "completed", "path": path}
                        await say(t="dl", d=d)
                except Exception as e:      # noqa: BLE001
                    print("Menu ảnh:", e, flush=True)
                    await say(t="toast", msg="Không lấy được ảnh này")

            async def state():
                try:
                    h = await cdp.send("Page.getNavigationHistory", sid=st["sid"], reply=True)
                    i, ent = h["currentIndex"], h["entries"]
                    cur = ent[i] if 0 <= i < len(ent) else {}
                    st["url"], st["title"] = cur.get("url", ""), cur.get("title", "")
                    await say(t="state", url=st["url"], title=st["title"], back=i > 0, fwd=i < len(ent) - 1)
                    if pane:
                        (pane.nofind.add if page_find.leave_to_page(st["url"]) else pane.nofind.discard)(me)
                        native_pane._poke_keys()
                except Exception:
                    pass

            async def zoom():
                """Mức thu phóng thật của trang (nút ba chấm)."""
                try:
                    v = await cdp.send("Page.getLayoutMetrics", sid=st["sid"], reply=True)
                    await say(t="zoom", p=round(((v.get("cssVisualViewport") or v["visualViewport"]).get("zoom") or 1) * 100))
                except Exception:       # noqa: BLE001 — trang đang chuyển
                    pass

            async def wipe():
                """Xoá cookie + dữ liệu của đúng trang đang xem."""
                u = urllib.parse.urlparse(st["url"])
                if u.scheme not in ("http", "https"):
                    return
                try:
                    profiles._free(pid)
                except profiles.ProfileBusy as e:
                    await say(t="toast", msg=str(e))
                    return
                await cdp.send("Storage.clearDataForOrigin", {"origin": f"{u.scheme}://{u.netloc}", "storageTypes": "all"}, sid=st["sid"], reply=True)
                await cdp.send("Page.reload", {}, sid=st["sid"])
                await say(t="toast", msg=f"Đã xoá dữ liệu của {u.hostname}", ok=True)

            async def hist(step: int):
                h = await cdp.send("Page.getNavigationHistory", sid=st["sid"], reply=True)
                j = h["currentIndex"] + step
                if 0 <= j < len(h["entries"]):
                    await cdp.send("Page.navigateToHistoryEntry", {"entryId": h["entries"][j]["id"]}, sid=st["sid"])

            async def seen(sid: str) -> bool:
                r = await cdp.send("Runtime.evaluate", {"expression": "document.visibilityState"}, sid=sid, reply=True)
                return (r.get("result") or {}).get("value") == "visible"

            async def on_new(ti: dict):
                """Nhân vừa mở trang mới trong cửa sổ đang ghim: tab (link mở tab mới, Ctrl+bấm, Ctrl+Shift+T) -> tab mới của khung;
                cửa sổ phụ (đăng nhập Google…) -> xem ngay trong tab này, đóng thì về trang cũ như trước."""
                tid, opener = ti.get("targetId"), ti.get("openerId")
                if ti.get("type") != "page" or str(ti.get("url", "")).startswith("devtools:"):
                    return
                if not opener and not (st["want"] or {}).get("show"):
                    await asyncio.sleep(0.3)                # không rõ ai mở (quy trình, tiện ích): nhường tab đang xem nhận trước
                async with _make_lock():
                    if tid in taken or (opener and taken.get(opener) is not me):
                        return
                    taken[tid] = me
                try:
                    w = await cdp.send("Browser.getWindowForTarget", {"targetId": tid}, reply=True)
                    if w["windowId"] != st["win"] and (pid, w["windowId"]) not in _wins:
                        if not opener:
                            taken.pop(tid, None)
                            return
                        st["stack"].append(st["tid"])
                        await attach(tid)
                        return
                    await asyncio.sleep(0.1)
                    # Ctrl+bấm: nhân mở nền = trang cũ vẫn đang hiện, trang mới thì không
                    bg = bool((st["want"] or {}).get("show")) and await seen(st["sid"])
                    if bg:
                        r = await cdp.send("Target.attachToTarget", {"targetId": tid, "flatten": True}, reply=True)
                        bg = not await seen(r["sessionId"])
                        await cdp.send("Target.detachFromTarget", {"sessionId": r["sessionId"]})
                    await say(t="newtab", tid=tid, bg=bg)
                except Exception as e:      # noqa: BLE001 — trang vừa mở đã đóng
                    taken.pop(tid, None)
                    print("Tab mới:", e, flush=True)

            async def reader():
                async for raw in conn:
                    m = json.loads(raw)
                    if "id" in m:
                        f = cdp.wait.pop(m["id"], None)
                        if f and not f.done():
                            if "error" in m:
                                f.set_exception(RuntimeError(m["error"].get("message", "lỗi CDP")))
                            else:
                                f.set_result(m.get("result") or {})
                        continue
                    meth, p, sid = m.get("method"), m.get("params") or {}, m.get("sessionId")
                    if meth in ("Page.frameNavigated", "Page.navigatedWithinDocument", "Page.loadEventFired") and sid == st["sid"]:
                        if meth != "Page.frameNavigated" or not (p.get("frame") or {}).get("parentId"):
                            asyncio.create_task(state())     # KHÔNG await: câu trả lời do chính vòng đọc này nhận
                    elif meth == "Page.javascriptDialogOpening" and sid == st["sid"]:
                        await say(t="dialog", on=True, kind=p.get("type"), msg=p.get("message") or "", text=p.get("defaultPrompt") or "",
                                  host=urllib.parse.urlparse(p.get("url") or "").hostname or "")
                        if pane:
                            pane.masks.add(me)
                            pane.wake.set()
                            native_ui.dialog(pane.hwnd, True)
                    elif meth == "Page.javascriptDialogClosed" and sid == st["sid"]:
                        await say(t="dialog", on=False)
                        if pane:
                            pane.masks.discard(me)
                            pane.wake.set()
                            native_ui.dialog(pane.hwnd, False)
                    elif meth in ("Browser.downloadWillBegin", "Browser.downloadProgress"):
                        await say(t="dl", d=_download(pid, meth, p))
                    elif meth == "Page.frameStartedLoading" and sid == st["sid"] and p.get("frameId") == st["tid"]:
                        # chỉ khung chính (mã khung chính = mã trang): khung quảng cáo / video nhúng treo thì thanh tải chạy mãi
                        await say(t="loading", on=True)
                    elif meth == "Page.frameStoppedLoading" and sid == st["sid"] and p.get("frameId") == st["tid"]:
                        await say(t="loading", on=False)
                        asyncio.create_task(state())
                    elif meth == "Target.targetCreated":
                        ti = p.get("targetInfo") or {}
                        if pane:
                            asyncio.create_task(on_new(ti))
                    elif meth == "Target.targetDestroyed" and p.get("targetId") == st["tid"]:
                        taken.pop(st["tid"], None)
                        prev = None
                        while st["stack"] and not prev:
                            prev = st["stack"].pop()
                        if prev:
                            asyncio.create_task(attach(prev))
                        else:
                            mine["bye"] = True
                            await say(t="closed")           # trang tự đóng (window.close) -> đóng tab của khung

            rtask = asyncio.create_task(reader())
            await cdp.send("Target.setDiscoverTargets", {"discover": True})
            # trang để xem: trang thường đầu tiên (không phải trang tiện ích / devtools); không có thì mở mới
            pages = [t for t in await asyncio.to_thread(_http, bws, "/json/list")
                     if t.get("type") == "page" and not str(t.get("url", "")).startswith(("devtools:", "chrome-extension:"))]
            free = [t["id"] for t in pages if t["id"] not in taken]
            more: list = []
            async with _make_lock():                       # on_new của tab khác chờ: không nhận nhầm trang khung đang tự mở
                if target and any(t["id"] == target for t in pages):
                    tid = target
                elif first and free:
                    tid, more = free[0], free[1:]
                else:
                    here = any(k[0] == pid and not e["pane"].gone for k, e in _wins.items())
                    own = {"background": True} if here else {"newWindow": True, "left": native_pane.OFFSCREEN, "top": native_pane.OFFSCREEN}
                    tid = (await cdp.send("Target.createTarget", {"url": "about:blank", **own}, reply=True))["targetId"]
                    _made.add(tid)
                taken[tid] = me
            await attach(tid)
            if not pane:
                try:                                        # đã dời ra ngoài màn hình để nhận cửa sổ -> đưa về
                    w = await cdp.send("Browser.getWindowForTarget", {"targetId": tid}, reply=True)
                    await cdp.send("Browser.setWindowBounds", {"windowId": w["windowId"], "bounds": {"left": 80, "top": 60}}, reply=True)
                except Exception:       # noqa: BLE001
                    pass
                await say(t="detached", msg="Không đưa được cửa sổ vào app, hồ sơ vẫn mở ở cửa sổ riêng")
                return
            for x in more:                                  # hồ sơ đang có sẵn nhiều tab
                if x not in taken:
                    await say(t="newtab", tid=x, bg=True)
            if pane:
                await cdp.send("Browser.setDownloadBehavior", {"behavior": "default", "eventsEnabled": True})
                for d in _dls.get(pid, {}).values():
                    await say(t="dl", d=d, old=True)

            async def start():
                to = _norm_url(first_url)
                if _busy(pid) and st["tid"] not in _made:   # trang của việc tự động, có khi nó sắp dùng: không đi đâu cả
                    return
                if not to and first and not target and st["url"] in BLANK:
                    from .fp import urls
                    us = [u for u in map(_norm_url, urls((profiles.get(pid) or {}).get("settings_d") or {})) if u]
                    to = us[0] if us else ""
                    for u in us[1:]:                        # mỗi trang khởi động 1 tab
                        async with _make_lock():            # on_new khỏi báo trang này thêm lần nữa
                            x = (await cdp.send("Target.createTarget", {"url": u, "background": True}, reply=True))["targetId"]
                            taken[x] = me
                        await say(t="newtab", tid=x, bg=True)
                if not to and not target and st["url"] in BLANK:
                    to = HOME
                if not to:
                    return
                # trang tải lúc cửa sổ chưa hiện đọc được cỡ cửa sổ 0x0 -> chờ cửa sổ vào khung rồi mới tải
                for _ in range(60):
                    if pane._shown and (st["want"] or {}).get("show"):
                        break
                    await asyncio.sleep(0.05)
                try:
                    await cdp.send("Page.navigate", {"url": to}, sid=st["sid"])
                except Exception:       # khung vừa đóng
                    pass
            await say(t="status", msg="")
            go_first = asyncio.create_task(start())
            go_first.add_done_callback(lambda t: t.cancelled() or (t.exception() and print("Trang khởi động:", repr(t.exception()), flush=True)))

            async def inputs():
                while True:
                    m = await client.receive_json()
                    t, sid = m.get("t"), st["sid"]
                    if t == "rect":
                        was, st["want"] = (st["want"] or {}).get("show"), _rect_of(m)
                        if pane:
                            if st["want"]["show"] and not was:      # vừa được xem: đưa đúng trang lên trước khi hiện cửa sổ
                                try:
                                    await cdp.send("Target.activateTarget", {"targetId": st["tid"]}, reply=True)
                                except Exception:
                                    pass
                            pane.place(me, st["want"])
                            native_pane._poke_keys()
                            if m.get("addr"):           # tab mới bằng Ctrl+T: gõ địa chỉ ngay
                                await asyncio.to_thread(native_pane.keep_focus_host)
                                await say(t="key", k="addr")
                        continue
                    if t == "focus":
                        if pane:
                            pane.focus()
                        continue
                    if t == "bye":
                        mine["bye"] = True
                        return
                    if t == "host":
                        if pane:                            # hộp hỏi chữ: con trỏ về ô của app
                            await asyncio.to_thread(native_pane.focus_host)
                        continue
                    if t == "ask":
                        native_ui.answer(int(m.get("id") or 0), int(m.get("i", -1)))
                        continue
                    if t == "find":
                        async def find(act=str(m.get("act") or ""), q=str(m.get("q") or ""), sid=sid):
                            async with find_lock:
                                r = await finder.do(sid, act, q)
                            if act != "close":
                                await say(t="find", q=q, **(r or {"n": 0, "i": 0}))
                        if sid:
                            asyncio.create_task(find()).add_done_callback(lambda t: t.cancelled() or t.exception())
                        continue
                    if t == "dl":
                        guid, act = str(m.get("id") or ""), m.get("act")
                        if act == "cancel":
                            await cdp.send("Browser.cancelDownload", {"guid": guid})
                        elif act in ("open", "folder"):
                            err = await asyncio.to_thread(_download_open, pid, guid, act == "folder")
                            if err:
                                await say(t="toast", msg=err)
                        continue
                    if not sid:
                        continue
                    if t in ("zoom", "wipe"):
                        asyncio.create_task(zoom() if t == "zoom" else wipe()).add_done_callback(lambda t: t.cancelled() or t.exception())
                        continue
                    if t == "ctx":
                        if pane:
                            asyncio.create_task(menu_do(str(m.get("act") or ""), str(m.get("url") or ""), sid)).add_done_callback(
                                lambda t: t.cancelled() or t.exception())
                        continue
                    if t == "dialog":
                        await cdp.send("Page.handleJavaScriptDialog", {"accept": bool(m.get("ok")), "promptText": str(m.get("text") or "")[:20000]}, sid=sid)
                        continue
                    if t == "go":
                        u = _norm_url(m.get("url", ""))
                        if u:
                            await cdp.send("Page.navigate", {"url": u}, sid=sid)
                    elif t == "back":
                        await hist(-1)
                    elif t == "fwd":
                        await hist(1)
                    elif t == "reload":
                        await cdp.send("Page.reload", {}, sid=sid)
                    elif t == "stop":
                        await cdp.send("Page.stopLoading", {}, sid=sid)

            itask = asyncio.create_task(inputs())
            done, _ = await asyncio.wait({rtask, itask}, return_when=asyncio.FIRST_COMPLETED)
            for tk in (rtask, itask):
                tk.cancel()
            if rtask in done:
                mine["bye"] = True
                await say(t="ended")                        # hồ sơ đã đóng (nút Đóng, trình duyệt tự tắt)
                return
            if mine["bye"] and pid not in _out:
                with _vlock:
                    others = len(_tabs.get(pid, {})) > 1
                if others:                                  # còn tab khác: đóng hẳn trang của tab này
                    for x in (st["tid"], *st["stack"]):
                        if _busy(pid) and x not in _made:   # trang của việc tự động: chỉ thôi xem
                            continue
                        _made.discard(x)
                        try:
                            await cdp.send("Target.closeTarget", {"targetId": x})   # vòng đọc đã dừng: không chờ trả lời
                        except Exception:
                            pass
    except Exception as e:      # noqa: BLE001 — khung đóng giữa chừng / CDP mất kết nối
        if type(e).__name__ not in ("WebSocketDisconnect", "CancelledError"):
            print("Khung trình duyệt:", type(e).__name__, e, flush=True)
            await say(t="error", msg="Mất kết nối với trình duyệt của hồ sơ này")
    finally:
        for t in [t for t, o in taken.items() if o is me]:
            taken.pop(t, None)
        for wid, e in (st["held"] if st else {}).items():
            e["pane"].place(me, None)
            e["pane"].keys.pop(me, None)
            e["pane"].says.pop(me, None)
            e["pane"].masks.discard(me)
            e["pane"].nofind.discard(me)
            e["refs"] -= 1
            if e["refs"] <= 0 and (pid in _out or e["pane"].gone or not profiles.is_running(pid) or has_other(pid, me)):
                e["pane"].close(free=pid in _out)           # tab cuối: giữ cửa sổ lại cho _last_gone quyết định
                if _wins.get(wid) is e:
                    _wins.pop(wid)
        with _vlock:
            _tabs.get(pid, {}).pop(me, None)
            last = not _tabs.get(pid)
            if last:
                _tabs.pop(pid, None)
        if last:
            _last_gone(pid, mine["bye"])


def has_other(pid: str, me) -> bool:
    with _vlock:
        return any(k is not me for k in _tabs.get(pid, {}))


async def notices_now(pid: str, say) -> None:
    """Tab vừa mở: hiện các dải thông báo đang có của hồ sơ."""
    from . import notices
    rows = notices.rows(pid)
    if rows:
        await say(t="notice", rows=rows)


async def _wait_bye(client) -> None:
    """Tab đang hiện lỗi: giữ tới khi người dùng đóng hoặc bấm Mở lại."""
    try:
        while (await client.receive_json()).get("t") != "bye":
            pass
    except Exception:       # noqa: BLE001
        pass
