"""Máy chủ giao diện + REST API (127.0.0.1). Giao diện = Jinja + HTMX như dytool."""
from __future__ import annotations

import hmac
import json
import os
import re
import threading
import time
from datetime import datetime
from itertools import groupby
from pathlib import Path
from urllib.parse import urlencode

from fastapi import Depends, FastAPI, Form, Request, UploadFile
from markupsafe import Markup
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from starlette.exceptions import HTTPException

from .. import look, __version__, appview, db, engines, extensions, fp, live, paths, profiles, proxies, updater
from .. import proxy_rotate as pr
from ..cookies import CookieError
from ..engines import EngineError
from ..profiles import ProfileError
from . import px_routes, ui_routes

HERE = Path(__file__).parent
PORT = int(os.environ.get("N1B_PORT") or 51325)
tpl = Jinja2Templates(directory=str(HERE / "templates"))
CSS_V = str(int(max((HERE / "static" / f).stat().st_mtime for f in ("app.css", "app.js", "flow.css", "flow.js", "appview.css", "appview.js"))))
PAGE = 100                  # hồ sơ / trang


def fmt_ago(ts) -> str:
    if not ts:
        return "—"
    d = time.time() - float(ts)
    if d < 60:
        return "vừa xong"
    if d < 3600:
        return f"{int(d // 60)} phút trước"
    if d < 86400:
        return f"{int(d // 3600)} giờ trước"
    if d < 86400 * 7:
        return f"{int(d // 86400)} ngày trước"
    return datetime.fromtimestamp(float(ts)).strftime("%d/%m/%Y")


def fmt_time(ts, f: str = "%d/%m/%Y %H:%M") -> str:
    return datetime.fromtimestamp(float(ts)).strftime(f) if ts else "—"


tpl.env.globals.update(fmt_ago=fmt_ago, fmt_time=fmt_time, host_port=proxies.host_port, mask=proxies.mask,
                       engines=fp.ENGINES, oses=fp.OS_CHOICES, gcolor=ui_routes.group_color, gcolors=ui_routes.GROUP_COLORS, look=look, pav=lambda p, s=22: Markup(look.html(p, s)))
tpl.env.filters["groupby_day"] = lambda rows: [(d, list(g)) for d, g in groupby(rows, key=lambda r: fmt_time(r["at"], "%d/%m/%Y"))]


class ApiError(Exception):
    def __init__(self, msg: str, code: str = "ERROR", status: int = 400):
        self.msg, self.code, self.status = msg, code, status


_install_state: dict[str, str] = {}         # nhân đang tải / lỗi
SET_TABS = [("chung", "Giao diện", "sun"), ("engine", "Trình duyệt", "eng-chromium"), ("backup", "Sao lưu", "download"), ("api", "API và MCP", "api"),
            ("keys", "Phím tắt", "kbd"), ("about", "Thông tin", "info")]


def _ctx(request: Request, active: str, **kw) -> dict:
    c = profiles.counts()
    n = lambda t: db.one(f"SELECT COUNT(*) n FROM {t}")["n"]
    nav = [("profiles", "profiles", "Hồ sơ", "/", c["all"], [("groups", "groups", "Nhóm", "/groups", 0), ("finger", "finger", "Mẫu máy", "/fingerprints", 0),
                                                              ("trash", "trash", "Thùng rác", "/trash", c["trash"])]),
           ("proxies", "proxy", "Proxy", "/proxies", n("proxies"), []),
           ("accounts", "key", "Tài khoản", "/accounts", n("accounts"), []),
           ("ext", "ext", "Tiện ích", "/extensions", 0, []),
           ("auto", "flow", "Tự động", "/flows", 0, [("flows", "flow", "Quy trình", "/flows", 0), ("tasks", "task", "Nhiệm vụ", "/tasks", 0),
                                                     ("sync", "mirror", "Đồng bộ thao tác", "/sync", c["running"] or 0)]),
           ("settings", "gear", "Cài đặt", "/settings?tab=about" if updater.available() else "/settings", 1 if updater.available() else 0, [(f"set-{k}", ic, v, f"/settings?tab={k}", 0) for k, v, ic in SET_TABS[:-1]]
            + [("logs", "log", "Nhật ký", "/logs", 0), ("set-about", "info", "Thông tin", "/settings?tab=about", 1 if updater.available() else 0)])]
    if kw.get("main_b") and appview.available():      # trang của 1 hồ sơ: dòng của nó ở danh sách sáng lên, không phải mục Hồ sơ
        active = ""
    if active == "settings":
        active = "set-" + str(kw.get("tab") or "chung")
    api = db.get("api", {"enabled": True})
    return {"request": request, "active": active, "nav": nav, "up_note": updater.pop_note(),
            "rev": db.rev(), "version": __version__, "css_v": CSS_V, "api_on": api.get("enabled", True),
            "api_url": f"127.0.0.1:{PORT}", "dock": ui_routes.running_rows(), "px_bad": ui_routes.bad_proxies(), "previews": live.previews_on(),
            "in_app": appview.available(), "open_in": db.get("open_in", "app"), **kw}


def render(request: Request, name: str, active: str, code: int = 200, **kw):
    return tpl.TemplateResponse(request, name, _ctx(request, active, **kw), status_code=code)


def note(msg: str, status: int = 200, err: bool = False, extra: dict | None = None) -> Response:
    trig = {"n1b-err" if err else "n1b-note": msg}
    trig.update(extra or {})
    return Response(status_code=status, headers={"HX-Trigger": json.dumps(trig)})


def fail(msg: str, status: int = 400) -> PlainTextResponse:
    return PlainTextResponse(msg, status)


async def read_form(request: Request):
    """Đọc form trước, rồi hàm xử lý (def thường) chạy ở luồng phụ: việc lâu không làm cả app đứng."""
    return await request.form()


def go(path: str = "", msg: str = "", extra: dict | None = None) -> Response:
    """Sang trang khác, hoặc vẽ lại trang đang xem (path trống). Không nạp lại cả app: các trình duyệt đang mở không bị dựng lại."""
    return note(msg, extra={"n1b-go": path, **(extra or {})})


def _window_nav(request: Request) -> bool:
    """Cửa sổ app đi thẳng tới địa chỉ này (không phải htmx, API): trả chữ trần là mất cả cột trái lẫn nút đóng cửa sổ."""
    return (request.method == "GET" and request.headers.get("sec-fetch-mode") == "navigate" and "hx-request" not in request.headers
            and not request.url.path.startswith(("/api/", "/static/")))


def _ids(v: str) -> list[str]:
    return [x for x in re.split(r"[,\s]+", v or "") if profiles.valid_id(x)]


def _bg(fn, *a) -> None:
    def run():
        try:
            fn(*a)
        except Exception as e:      # lỗi ghi nhật ký, giao diện thấy qua Nhật ký / trạng thái
            db.log(str(e), "error")
    threading.Thread(target=run, daemon=True).start()


def create_app() -> FastAPI:
    from .. import backup, engine_switch
    engine_switch.recover_all()
    backup.recover()
    app = FastAPI(title="no1tdBrowser", version=__version__, docs_url="/api/docs", openapi_url="/api/openapi.json")
    app.mount("/static", StaticFiles(directory=str(HERE / "static")), name="static")

    @app.middleware("http")
    async def guard(request: Request, call_next):
        host = (request.headers.get("host") or "").split(":")[0]
        if host not in ("127.0.0.1", "localhost"):
            return PlainTextResponse("Host không hợp lệ", 400)
        if request.method == "POST" and not request.url.path.startswith("/api/"):
            origin = request.headers.get("origin") or request.headers.get("referer") or ""
            if origin and not re.match(r"^https?://(127\.0\.0\.1|localhost)(:\d+)?(/|$)", origin):
                return PlainTextResponse("Yêu cầu từ trang lạ bị chặn", 403)
        if request.url.path.startswith("/api/v1"):
            api = db.get("api", {"enabled": True})
            if not api.get("enabled", True):
                return JSONResponse({"ok": False, "code": "API_DISABLED", "error": "API đang tắt"}, 403)
            key = api.get("key") or ""
            given = request.headers.get("x-api-key") or request.query_params.get("key") or ""
            origin = request.headers.get("origin") or ""
            if not key and request.method != "GET" and origin and not re.match(r"^https?://(127\.0\.0\.1|localhost)(:\d+)?$", origin):
                return JSONResponse({"ok": False, "code": "FORBIDDEN", "error": "Trang web lạ gọi API: đặt API key trong Cài đặt để cho phép"}, 403)
            if key and not hmac.compare_digest(given.encode(), key.encode()):
                return JSONResponse({"ok": False, "code": "UNAUTHORIZED", "error": "Sai API key"}, 401)
        res = await call_next(request)
        kind = res.headers.get("content-type") or ""
        if res.status_code >= 400 and _window_nav(request) and not kind.startswith("text/html"):
            body = b"".join([c async for c in res.body_iterator]).decode("utf-8", "replace")
            return render(request, "error.html", "", res.status_code, title="Không mở được", msg=body if kind.startswith("text/plain") else "Địa chỉ này không đúng")
        return res

    @app.exception_handler(HTTPException)
    async def http_err(request: Request, e: HTTPException):
        if request.url.path.startswith("/api/"):
            return JSONResponse({"detail": e.detail}, e.status_code)
        return fail("Không có trang này" if e.status_code == 404 else f"Lỗi {e.status_code}", e.status_code)

    @app.exception_handler(Exception)
    async def boom(request: Request, e: Exception):
        try:
            if _window_nav(request):
                return render(request, "error.html", "", 500, title="Không mở được", msg="App gặp lỗi khi mở trang này")
        except Exception:       # noqa: BLE001 — hỏng cả phần khung
            pass
        return fail("App gặp lỗi khi làm việc này", 500)

    @app.exception_handler(profiles.ProfileBusy)
    async def busy_err(request: Request, e: profiles.ProfileBusy):
        if request.url.path.startswith("/api/"):
            return JSONResponse({"ok": False, "code": "PROFILE_BUSY", "error": str(e)}, 409)
        return fail(str(e), 409)

    @app.post("/app/show")
    def app_show():
        """Bấm biểu tượng app lần 2, hoặc app đang chạy ngầm."""
        if "show" not in appview.window:
            return JSONResponse({"window": False})
        appview.window["show"]()
        return JSONResponse({"window": True})

    @app.exception_handler(ApiError)
    async def api_err(request: Request, e: ApiError):
        return JSONResponse({"ok": False, "code": e.code, "error": e.msg}, e.status)

    # ================= HỒ SƠ =================

    SORT_NAMES = [("default", "Mặc định"), ("name", "Tên A–Z"), ("name_desc", "Tên Z–A"), ("created", "Mới tạo"),
                  ("created_old", "Cũ nhất"), ("last_run", "Chạy gần nhất"), ("status", "Đang chạy trước")]

    @app.get("/", response_class=HTMLResponse)
    def home(request: Request, group: str = "", q: str = "", sort: str = "default", tab: str = "all", tag: str = "",
             engine: str = "", os: str = "", px: str = "", cc: str = "", color: str = "", view: str = "", p: int = 1):
        view = view or request.cookies.get("n1b-view", "")
        view = view if view in ("list", "grid") else "list"
        f = {"group": group, "q": q.strip(), "sort": sort if sort in profiles.SORTS else "default",
             "tab": tab if tab in ("all", "running", "pinned") else "all", "tag": tag, "engine": engine, "os": os,
             "px": px, "cc": cc, "color": color}
        rows = ui_routes.filters(profiles.listing(group, f["q"], f["sort"], f["tab"], tag, engine), os, px, cc, color)
        base = {k: v for k, v in f.items() if v and not (k == "sort" and v == "default") and not (k == "tab" and v == "all")}

        def url(**kw):
            d = {k: v for k, v in {**base, **kw}.items() if v and v != ("all" if k == "tab" else None)}
            return "/?" + urlencode(d) if d else "/"
        groups = db.q("SELECT * FROM groups ORDER BY name")
        gname = {str(g["id"]): g["name"] for g in groups} | {"none": "Chưa chia nhóm"}
        chips = [(k, t) for k, t in (
            ("group", gname.get(group, "")), ("engine", fp.ENGINES.get(engine, "")), ("os", fp.OS_CHOICES.get(os, ("",))[0]),
            ("tag", tag and f"Thẻ: {tag}"), ("px", {"none": "Không proxy", "has": "Có proxy", "bad": "Proxy lỗi"}.get(px, "")),
            ("cc", cc and f"IP: {cc}"),
            ("color", "Chưa đặt màu" if color == "none" else look.COLORS.get("#" + color, "") and "Màu: " + look.COLORS["#" + color])) if t]
        n, pages = len(rows), max(1, -(-len(rows) // PAGE))
        p = max(1, min(p, pages))
        ccs = sorted({r["c"] for r in db.q("SELECT country c FROM proxies UNION SELECT last_country c FROM profiles") if r["c"]})
        cur = urlencode({k: v for k, v in base.items() if k != "tab" or v != "all"})
        res = render(request, "profiles.html", "profiles", title="Hồ sơ", rows=ui_routes.with_spec(rows[(p - 1) * PAGE:p * PAGE]), gtabs=ui_routes.group_tabs(), total=n, f=f,
                     counts=profiles.counts(), groups=groups, tags=profiles.all_tags(), sorts=SORT_NAMES, url=url,
                     chips=chips, view=view, page=p, pages=pages, ccs=ccs, views=db.get("views", []), cur_qs=cur,
                     live_url=str(request.url.path) + ("?" + str(request.url.query) if request.url.query else ""))
        res.set_cookie("n1b-view", view, max_age=31536000, samesite="lax")
        return res

    @app.get("/partials/rev", response_class=PlainTextResponse)
    def rev():
        return f"{len(appview.ids())}-{db.rev()}-{','.join(sorted(profiles.running_ids()))}-{len(profiles._opening)}-{len(_errors)}"

    @app.post("/profiles/{pid}/open")
    def p_open(pid: str):
        p = profiles.get(pid)
        if not p:
            return fail("Không có hồ sơ này", 404)
        inside = start(p)
        return note("" if inside else f"Đang mở {p['name']}…", extra=inside)

    _errors: dict[str, str] = {}

    def start(p: dict) -> dict:
        """Mở ở nền. Trả tin cho giao diện nếu hồ sơ mở trong khung của app."""
        if appview.wanted(p) and not profiles.is_running(p["id"]):
            return appview.trigger([p])

        def run():
            try:
                profiles.open_(p["id"])
            except ProfileError as e:
                _errors[p["name"]] = str(e)       # lý do đã ghi nhật ký trong profiles.open_
        _errors.pop(p["name"], None)
        threading.Thread(target=run, daemon=True).start()
        return {}

    @app.get("/partials/errors")
    def errors():
        out = dict(_errors)
        _errors.clear()
        return JSONResponse(out)

    @app.post("/profiles/{pid}/close")
    def p_close(pid: str):
        p = profiles.get(pid)
        if not p:
            return fail("Không có hồ sơ này", 404)
        profiles.close(pid)
        return note(f"Đã đóng {p['name']}")

    @app.post("/profiles/{pid}/clone")
    def p_clone(pid: str):
        try:
            profiles.clone(pid)
        except (ProfileError, EngineError) as e:
            return fail(str(e))
        return note("Đã nhân bản")

    @app.post("/profiles/{pid}/pin")
    def p_pin(pid: str):
        p = profiles.get(pid)
        if p:
            profiles.update(pid, pinned=not p["pinned"])
        return note("Đã bỏ khỏi Yêu thích" if p and p["pinned"] else "Đã thêm vào Yêu thích")

    @app.post("/profiles/{pid}/regen")
    def p_regen(pid: str, undo: int = 0):
        try:
            (profiles.undo_regen if undo else profiles.regenerate)(pid)
        except (ProfileError, EngineError) as e:
            return fail(str(e))
        return note("Đã dùng lại dấu vân tay trước" if undo else "Đã tạo dấu vân tay mới", extra={"n1b-sum": pid})

    @app.post("/profiles/{pid}/shortcut")
    def p_shortcut(pid: str):
        from .. import shortcuts
        try:
            path = shortcuts.create(pid)
        except Exception as e:
            return fail(f"Không tạo được shortcut: {e}")
        return note(f"Đã tạo {Path(path).name} ngoài Desktop")

    @app.post("/profiles/bulk")
    def p_bulk(form=Depends(read_form)):
        ids = _ids(str(form.get("ids", "")))
        act = str(form.get("act", ""))
        if not ids:
            return fail("Chưa chọn hồ sơ nào")
        names = len(ids)
        if act == "open":
            here = [p for p in map(profiles.get, ids) if appview.wanted(p) and not profiles.is_running(p["id"])]
            ids = [i for i in ids if i not in {p["id"] for p in here}]
            if here and not ids:
                return note(f"Đang mở {names} hồ sơ…", extra=appview.trigger(here))
            def run_all():
                for pid in ids:
                    try:
                        profiles.open_(pid)
                    except ProfileError as e:
                        _errors[(profiles.get(pid) or {}).get("name", pid)] = str(e)
            threading.Thread(target=run_all, daemon=True).start()
            return note(f"Đang mở {names} hồ sơ…", extra=appview.trigger(here) if here else None)
        if act == "close":
            profiles._free(*ids)
            for pid in ids:
                profiles.close(pid)
            return note(f"Đã đóng {names} hồ sơ", extra={"n1b-unsel": 1})
        if act in ("pin", "unpin"):
            for pid in ids:
                profiles.update(pid, pinned=act == "pin")
            return note("Đã cập nhật")
        if act == "trash":
            n = profiles.trash(ids)
            return note(f"Đã chuyển {n} hồ sơ vào thùng rác", extra={"n1b-unsel": 1, "n1b-undo": ",".join(ids)})
        if act == "regen":
            bad = []
            for pid in ids:
                try:
                    profiles.regenerate(pid)
                except (ProfileError, EngineError) as e:
                    bad.append(str(e))
            return note(f"Dấu vân tay mới: {len(ids) - len(bad)} hồ sơ" + (f" · {len(bad)} lỗi: {bad[0]}" if bad else ""),
                        err=bool(bad))
        if act == "clone":
            for pid in ids:
                profiles.clone(pid)
            return note(f"Đã nhân bản {names} hồ sơ")
        if act in ("clear_cache", "clear_cookies"):
            bad = 0
            for pid in ids:
                try:
                    (profiles.clear_cache if act == "clear_cache" else profiles.clear_cookies)(pid)
                except ProfileError:
                    bad += 1
            return note("Đã xoá" + (f" · bỏ qua {bad} hồ sơ đang mở" if bad else ""))
        if act == "shortcut":
            from .. import shortcuts
            for pid in ids:
                shortcuts.create(pid)
            return note(f"Đã tạo {names} shortcut ngoài Desktop")
        if act == "proxy_none":
            for pid in ids:
                profiles.update(pid, proxy_id="")
            return note("Đã bỏ proxy")
        if act == "check_proxy":
            px = {profiles.get(pid)["proxy_id"] for pid in ids} - {""}
            proxies.check_many(list(px))
            return note(f"Đang kiểm tra {len(px)} proxy…")
        if act == "proxy":
            try:
                return note(px_routes.assign(form, ids), extra={"n1b-close-dlg": 1})
            except proxies.ProxyError as e:
                return fail(str(e))
        if act == "tags":
            add = [t for t in re.split(r"[,\n]", str(form.get("add", ""))) if t.strip()]
            rm = set(form.getlist("rm"))
            for pid in ids:
                p = profiles.get(pid)
                tags = [t for t in p["tags_l"] if t not in rm] + add
                profiles.update(pid, tags=tags)
            return note("Đã cập nhật thẻ", extra={"n1b-close-dlg": 1})
        if act == "group":
            for pid in ids:
                profiles.update(pid, group_id=form.get("group_id") or None)
            return note("Đã chuyển nhóm", extra={"n1b-close-dlg": 1})
        if act == "color":
            c = str(form.get("color", ""))
            for pid in ids:
                look.set_color(pid, c)
            return note(f"Đã đặt màu cho {names} hồ sơ" if c else f"Đã bỏ màu của {names} hồ sơ", extra={"n1b-look": 1})
        if act == "notes":
            mode = form.get("mode", "set")
            for pid in ids:
                p = profiles.get(pid)
                t = str(form.get("notes", ""))
                profiles.update(pid, notes=t if mode == "set" else (p["notes"] + ("\n" if p["notes"] else "") + t))
            return note("Đã cập nhật ghi chú", extra={"n1b-close-dlg": 1})
        if act == "rename":
            base = " ".join(str(form.get("base", "")).split())
            if not base:
                return fail("Chưa nhập tên")
            try:
                start = int(str(form.get("start", "1")))
            except ValueError:
                start = 1
            profiles.rename_bulk(ids, base, start)
            return note("Đã đổi tên", extra={"n1b-close-dlg": 1})
        if act == "webrtc":
            v = str(form.get("webrtc", ""))
            if v not in fp.WEBRTC:
                return fail("Chọn kiểu WebRTC")
            n = skip = 0
            for p in map(profiles.get, ids):
                if v not in engines.get(p["engine"]).CAPS["webrtc"]:
                    skip += 1                 # nhân không làm được kiểu này: giữ nguyên, không ghi số giả
                    continue
                profiles.update(p["id"], settings={**fp.merged(p["settings_d"]), "webrtc": v})
                n += 1
            if not n:
                return fail(f"Các hồ sơ này không có kiểu {fp.WEBRTC[v]}")
            return note(f"Đã đổi WebRTC của {n} hồ sơ" + (f", {skip} hồ sơ giữ như cũ vì trình duyệt không có kiểu này" if skip else ""), extra={"n1b-close-dlg": 1})
        if act == "exts":
            mode = form.get("mode", "all")
            chosen = None if mode == "all" else [str(x) for x in form.getlist("ext")]
            for pid in ids:
                p = profiles.get(pid)
                s = fp.merged(p["settings_d"])
                s["extensions"] = chosen
                db.ex("UPDATE profiles SET settings=? WHERE id=?", (json.dumps(s, ensure_ascii=False), pid))
            return note("Đã chọn tiện ích (áp dụng lần mở sau)", extra={"n1b-close-dlg": 1})
        return fail("Thao tác không hợp lệ")

    @app.get("/profiles/dlg/{kind}", response_class=HTMLResponse)
    def p_dlg(request: Request, kind: str, ids: str = ""):
        sel = _ids(ids)
        rows = [profiles.get(i) for i in sel]
        tags = sorted({t for r in rows if r for t in r["tags_l"]})
        can = {k for r in rows if r for k in engines.get(r["engine"]).CAPS["webrtc"]}
        return tpl.TemplateResponse(request, "_dlg.html", {"kind": kind, "ids": ",".join(sel), "n": len(sel),
                                    "tags": tags, "groups": db.q("SELECT * FROM groups ORDER BY name"),
                                    "pxs": proxies.choices(), "exts": extensions.listing(), "webrtc": {k: v for k, v in fp.WEBRTC.items() if k in can}})

    # ---------- tạo / sửa ----------

    WIN_FONTS = "Arial, Arial Black, Bahnschrift, Calibri, Calibri Light, Cambria, Cambria Math, Candara, Comic Sans MS, Consolas, Constantia, Corbel, Courier New, Ebrima, Franklin Gothic Medium, Gabriola, Gadugi, Georgia, HoloLens MDL2 Assets, Impact, Ink Free, Javanese Text, Leelawadee UI, Lucida Console, Lucida Sans Unicode, Malgun Gothic, Marlett, Microsoft Himalaya, Microsoft JhengHei, Microsoft New Tai Lue, Microsoft PhagsPa, Microsoft Sans Serif, Microsoft Tai Le, Microsoft YaHei, Microsoft Yi Baiti, MingLiU-ExtB, Mongolian Baiti, MS Gothic, MV Boli, Myanmar Text, Nirmala UI, Palatino Linotype, Segoe MDL2 Assets, Segoe Print, Segoe Script, Segoe UI, Segoe UI Emoji, Segoe UI Historic, Segoe UI Symbol, SimSun, Sitka, Sylfaen, Symbol, Tahoma, Times New Roman, Trebuchet MS, Verdana, Webdings, Wingdings, Yu Gothic"

    def _host() -> dict:
        import ctypes
        import os
        u = ctypes.windll.user32
        return {"cpu": os.cpu_count() or 0, "w": u.GetSystemMetrics(0), "h": u.GetSystemMetrics(1)}

    def _gpu_ctx(eng: str, os_key: str, sel: str = "") -> dict:
        mod = engines.get(eng)
        try:
            items = mod.gpus(os_key) if hasattr(mod, "gpus") and mod.installed() else []
        except Exception as e:      # noqa: BLE001 — chưa tải đủ thư viện mẫu
            print("Danh sách card:", e, flush=True)
            items = []
        return {"gpus": items, "gpu_sel": sel, "gpu_name": dict(items).get(sel, "")}

    def _presets() -> list[dict]:
        return db.get("setting_presets", [])

    def _form_ctx(p: dict | None, bulk: bool = False, tab: str = "chung") -> dict:
        import zoneinfo
        eng = p["engine"] if p else "chromium"
        s = fp.merged(p["settings_d"] if p else None)
        info = engines.get(eng).info(p["id"]) if p else {"version": engines.get(eng).version(), "noise_caps": engines.get(eng).CAPS["noise"]}
        mods = {k: engines.get(k) for k in fp.ENGINES}
        os_key = p["os"] if p else "windows"
        g = _gpu_ctx(eng, os_key, s["webgl_pick"])
        info = {**info, "gpu_pick": g["gpu_name"]}
        return {**g, "gpu_own": info.get("webgl", ""), "presets": _presets(), "has_prev": bool(p) and profiles.has_prev(p),
                "zones": sorted(zoneinfo.available_timezones()), "win_fonts": WIN_FONTS, "dpr_l": [(x, x.replace(".", ",")) for x in fp.DPR_CHOICES],
                "warns": fp.warnings(eng, os_key, s, {**_host(), "gpu": info.get("webgl")}), "p": p, "s": s, "bulk": bulk, "tab": tab, "groups": db.q("SELECT * FROM groups ORDER BY name"),
                "pxs": proxies.listing(), "exts": extensions.listing(), "fp": fp, "info": info,
                "sum": fp.summary({**(p or {"engine": eng, "os": "windows"}), "settings_d": s}, info),
                "installed": {k: m.installed() for k, m in mods.items()},
                "kept": [k for k in fp.ENGINES if p and (paths.KEPT / p["id"] / k).is_dir()],
                "caps": {k: m.CAPS for k, m in mods.items()}, "all_tags": profiles.all_tags()}

    @app.get("/profiles/new", response_class=HTMLResponse)
    def p_new(request: Request, bulk: int = 0, tab: str = "chung"):
        return render(request, "profile_edit.html", "profiles", title="Tạo hồ sơ hàng loạt" if bulk else "Tạo hồ sơ", main_b=1,
                      **_form_ctx(None, bool(bulk), tab))

    @app.get("/profiles/import", response_class=HTMLResponse)
    def p_import_page(request: Request):
        return render(request, "import.html", "profiles", title="Nhập hồ sơ", main_b=1)

    @app.get("/profiles/export.xlsx")
    def p_export(ids: str = ""):
        from .. import xlsx
        data = xlsx.export(_ids(ids) or None)
        return Response(data, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": f'attachment; filename="no1tdBrowser-ho-so-{time.strftime("%Y%m%d")}.xlsx"'})

    @app.post("/profiles/import")
    def p_import(file: UploadFile):
        from .. import xlsx
        data = file.file.read()
        try:
            n, bad = xlsx.import_rows(data, file.filename or "")
        except Exception as e:
            return fail(f"Không đọc được file: {e}")
        msg = f"Đã tạo {n} hồ sơ" + (f" · {len(bad)} dòng lỗi: {bad[0]}" if bad else "")
        return go("/", msg)

    @app.get("/profiles/xlsx-template")
    def p_xlsx_tpl():
        from .. import xlsx
        return Response(xlsx.template(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": 'attachment; filename="mau-nhap-ho-so.xlsx"'})

    @app.get("/profiles/{pid}", response_class=HTMLResponse)
    def p_edit(request: Request, pid: str, tab: str = "chung"):
        p = profiles.get(pid)
        if not p or p["deleted_at"]:
            return RedirectResponse("/", 303)
        return render(request, "profile_edit.html", "profiles", title=p["name"],
                      main_b=1, part="side", sel=pid, **{**app.state.pane_ctx(p), **_form_ctx(p, False, tab)})

    def _settings_from(form) -> dict:
        d = {k: form.get(k) for k in fp.DEFAULTS if k not in ("noise", "extensions", "bookmarks")}
        d["noise"] = form.getlist("noise")
        return d

    @app.get("/partials/gpus", response_class=HTMLResponse)
    def p_gpus(request: Request, engine: str = "chromium", os: str = "windows"):
        ok = engine in ("chromium", "firefox") and os in fp.OS_CHOICES
        return tpl.TemplateResponse(request, "_gpus.html", _gpu_ctx(engine, os) if ok else {"gpus": []})

    def _preset_list(request: Request, msg: str):
        return tpl.TemplateResponse(request, "_presets.html", {"presets": _presets()}, headers={"HX-Trigger": json.dumps({"n1b-note": msg})})

    @app.post("/profiles/presets")
    async def p_preset(request: Request):
        """Lưu các mục đang chọn trên form thành mẫu; trùng tên thì ghi đè."""
        form = await request.form()
        name = str(form.get("preset_name", "")).strip()[:40]
        if not name:
            return fail("Đặt tên cho mẫu trước")
        s = fp.clean(_settings_from(form), str(form.get("engine", "chromium")))
        s.pop("extensions", None), s.pop("bookmarks", None)
        s["noise_seed"] = "0"               # mỗi hồ sơ một kiểu nhiễu
        old = next((x for x in _presets() if x["name"].lower() == name.lower()), None)
        db.put("setting_presets", sorted([x for x in _presets() if x is not old and x["id"] != (old or {}).get("id")]
                                         + [{"id": old["id"] if old else db.new_id()[:12], "name": name, "settings": s}], key=lambda x: x["name"].lower()))
        return _preset_list(request, f"Đã {'cập nhật' if old else 'lưu'} mẫu {name}")

    @app.post("/profiles/presets/{sid}/delete")
    def p_preset_del(request: Request, sid: str):
        db.put("setting_presets", [x for x in _presets() if x["id"] != sid])
        return _preset_list(request, "Đã xoá mẫu")

    def _form_proxy(form) -> str:
        """Proxy chọn ở form tạo / sửa 1 hồ sơ. Dán sai thì ném ProxyError, chưa ghi gì."""
        mode, text = form.get("proxy_mode"), str(form.get("proxy_text", ""))
        if form.get("engine") == "chrome" or mode == "none":
            return ""
        if form.get("bulk") and mode == "new":
            if not str(form.get("bulk_proxies", "")).strip():
                raise proxies.ProxyError("Chưa dán proxy nào")
            return ""
        if mode == "new":
            return proxies.one(text, str(form.get("proxy_scheme", "http")))
        if mode == "saved" and not form.get("proxy_id"):
            raise proxies.ProxyError("Chưa chọn proxy. Không dùng proxy thì chọn Không proxy")
        return str(form.get("proxy_id", ""))

    @app.post("/profiles/new")
    def p_create(form=Depends(read_form)):
        eng = str(form.get("engine", "chromium"))
        os_key = str(form.get("os", "windows"))
        s = fp.clean(_settings_from(form), eng)
        if form.get("ext_mode") == "pick":
            s["extensions"] = [str(x) for x in form.getlist("ext")]
        new = ""
        try:
            px = _form_proxy(form)
            if form.get("bulk"):
                try:
                    n = max(1, min(500, int(str(form.get("count", "1")))))
                except ValueError:
                    return fail("Số lượng không hợp lệ")
                pxl = [px] if px else []
                if form.get("proxy_mode") == "new" and str(form.get("bulk_proxies", "")).strip():
                    rows, bad = proxies.read(str(form.get("bulk_proxies")), str(form.get("proxy_scheme", "http")))
                    if bad:
                        return fail(f"{bad[0]}. Chưa tạo hồ sơ nào")
                    if len(rows) < n and not form.get("share"):
                        return fail(f"{len(rows)} proxy cho {n} hồ sơ. Dán thêm {n - len(rows)} proxy, hoặc bật Dùng chung cho đủ. Chưa tạo hồ sơ nào")
                    pxl = proxies.keep(rows[:n])
                ids = profiles.create_bulk(n, str(form.get("name", "")) or "Hồ sơ", eng, os_key, form.get("group_id"),
                                           str(form.get("tags", "")), s, pxl)
                msg = f"Đã tạo {len(ids)} hồ sơ" + (f", {len(pxl)} proxy dùng chung lần lượt" if pxl and len(pxl) < len(ids) else "")
            else:
                new = profiles.create(str(form.get("name", "")), eng, os_key, form.get("group_id"), str(form.get("tags", "")),
                                str(form.get("notes", "")), px, s, cookies=str(form.get("cookies", "")))
                msg = "Đã tạo hồ sơ"
        except (ProfileError, EngineError, CookieError, proxies.ProxyError) as e:
            return fail(str(e))
        return go(f"/profiles/{new}" if new and appview.available() else "/", msg)

    @app.post("/profiles/{pid}")
    def p_save(pid: str, form=Depends(read_form)):
        p = profiles.get(pid)
        if not p:
            return fail("Không có hồ sơ này", 404)
        eng, moved = str(form.get("engine", p["engine"])), ""
        s = fp.clean(_settings_from(form), eng)
        s["extensions"] = [str(x) for x in form.getlist("ext")] if form.get("ext_mode") == "pick" else None
        s["bookmarks"] = p["settings_d"].get("bookmarks") or []
        try:
            px = _form_proxy(form)
            if eng != p["engine"]:
                n, warn = profiles.switch_engine(pid, eng, str(form.get("os", "")))
                p = profiles.get(pid)
                moved = f"Đã đổi sang {fp.ENGINES[eng]}, " + (warn or f"chép {n} cookie")
                if eng == "chrome":
                    px = ""
            profiles.update(pid, name=str(form.get("name", "")), group_id=form.get("group_id") or None,
                            tags=str(form.get("tags", "")), notes=str(form.get("notes", "")), proxy_id=px,
                            os=str(form.get("os", p["os"])))
            db.ex("UPDATE profiles SET settings=? WHERE id=?", (json.dumps(s, ensure_ascii=False), pid))
            if str(form.get("cookies", "")).strip():
                if profiles.is_running(pid) and p["engine"] == "chromium":
                    from ..cookies import import_cdp, parse
                    import_cdp(profiles.session(pid).endpoint, parse(str(form.get("cookies"))))
                else:
                    profiles.set_pending_cookies(pid, str(form.get("cookies")))
        except (ProfileError, EngineError, CookieError, proxies.ProxyError) as e:
            return fail(str(e))
        run = profiles.is_running(pid)
        msg = moved or "Đã lưu" + (", áp dụng từ lần mở sau" if run else "")
        if form.get("and_open") and not run:      # nút Lưu và mở
            return go("", msg, start(profiles.get(pid)))
        return go("" if appview.available() else "/", msg)

    @app.post("/partials/summary", response_class=HTMLResponse)
    async def p_summary(request: Request):
        """Cột Tổng quan đổi theo form đang sửa (chưa lưu)."""
        form = await request.form()
        eng = str(form.get("engine", "chromium"))
        s = fp.clean(_settings_from(form), eng)
        pid = str(form.get("pid", ""))
        cur = profiles.get(pid) if profiles.valid_id(pid) else None
        info = engines.get(eng).info(pid) if cur and cur["engine"] == eng else {"version": engines.get(eng).version(), "noise_caps": engines.get(eng).CAPS["noise"]}
        os_key = str(form.get("os", "windows"))
        if s["webgl_pick"] and eng != "chrome":
            info = {**info, "gpu_pick": _gpu_ctx(eng, os_key, s["webgl_pick"])["gpu_name"]}
        rows = fp.summary({"engine": eng, "os": os_key, "settings_d": s}, info)
        return tpl.TemplateResponse(request, "_summary.html", {"sum": rows, "warns": _bulk_warn(form) + fp.warnings(eng, os_key, s, {**_host(), "gpu": info.get("webgl")})})

    def _bulk_warn(form) -> list[str]:
        """Tạo hàng loạt: nói trước dòng proxy sai và chuyện nhiều hồ sơ chung một proxy."""
        n = str(form.get("count", ""))
        if not form.get("bulk") or form.get("engine") == "chrome" or not n.isdecimal() or int(n) < 2:
            return []
        if form.get("proxy_mode") == "saved" and form.get("proxy_id"):
            return [f"{n} hồ sơ dùng chung 1 proxy"]
        if form.get("proxy_mode") != "new":
            return []
        rows, bad = proxies.read(str(form.get("bulk_proxies", "")), str(form.get("proxy_scheme", "http")))
        if not rows or len(rows) >= int(n):
            return bad[:3]
        return bad[:3] + [f"{len(rows)} proxy cho {n} hồ sơ: " + ("dùng chung lần lượt" if form.get("share") else f"thiếu {int(n) - len(rows)} proxy")]

    @app.get("/profiles/{pid}/cookies.json")
    def p_cookies(request: Request, pid: str):
        p = profiles.get(pid)
        if not p or p["engine"] != "chromium":
            return fail("Chỉ xuất được cookie của hồ sơ no1tdChromium")
        ep = profiles.endpoint(pid)
        if not ep:
            return fail("Mở hồ sơ trước rồi mới xuất cookie")
        if request.headers.get("x-check"):              # giao diện hỏi trước (app.js, data-dl): được thì mới đi tới địa chỉ tải
            return Response(status_code=204)
        from ..cookies import export_cdp
        return Response(json.dumps(export_cdp(ep), ensure_ascii=False, indent=1),
                        media_type="application/json",
                        headers={"Content-Disposition": f'attachment; filename="cookies-{pid[:8]}.json"'})

    @app.get("/browser", response_class=HTMLResponse)
    def browser_page(request: Request):
        return render(request, "browser.html", "browser", title="Trình duyệt", n_all=profiles.counts()["all"])

    # ================= NHÓM =================

    @app.get("/groups", response_class=HTMLResponse)
    def groups_page(request: Request):
        rows = db.q("SELECT g.*, (SELECT COUNT(*) FROM profiles p WHERE p.group_id=g.id AND p.deleted_at IS NULL) n "
                    "FROM groups g ORDER BY g.name")
        none = db.one("SELECT COUNT(*) n FROM profiles WHERE group_id IS NULL AND deleted_at IS NULL")["n"] or 0
        return render(request, "groups.html", "groups", title="Nhóm", rows=rows, free=none)

    @app.post("/groups/add")
    def groups_add(name: str = Form("")):
        name = " ".join(name.split())[:60]
        if not name:
            return fail("Chưa nhập tên nhóm")
        if db.one("SELECT id FROM groups WHERE name=?", (name,)):
            return fail("Đã có nhóm tên này")
        db.ex("INSERT INTO groups(name, created) VALUES(?,?)", (name, time.time()))
        return go("", f"Đã thêm nhóm {name}")

    @app.post("/groups/{gid}/rename")
    def groups_rename(gid: int, name: str = Form("")):
        name = " ".join(name.split())[:60]
        if not name:
            return fail("Chưa nhập tên nhóm")
        try:
            db.ex("UPDATE groups SET name=? WHERE id=?", (name, gid))
        except Exception:
            return fail("Đã có nhóm tên này")
        return note("Đã đổi tên")

    @app.post("/groups/{gid}/delete")
    def groups_delete(gid: int):
        db.ex("UPDATE profiles SET group_id=NULL WHERE group_id=?", (gid,))
        db.ex("DELETE FROM groups WHERE id=?", (gid,))
        return go("", "Đã xoá nhóm")

    # ================= PROXY =================

    @app.get("/proxies", response_class=HTMLResponse)
    def proxies_page(request: Request, q: str = "", kind: str = "", status: str = ""):
        rows = proxies.listing(q.strip(), kind, status)
        allr = proxies.listing()
        cnt = {"all": len(allr), "static": sum(r["kind"] == "static" for r in allr),
               "rot": sum(r["kind"] != "static" for r in allr), "ok": sum(r["status"] == "ok" for r in allr),
               "bad": sum(r["status"] == "bad" for r in allr)}
        return render(request, "proxies.html", "proxies", title="Proxy", rows=rows, cnt=cnt,
                      f={"q": q, "kind": kind, "status": status}, kinds=pr.KINDS, providers=pr.PROVIDERS,
                      isp=pr.PROXYVN_ISP, live_url=str(request.url.path) + ("?" + str(request.url.query) if request.url.query else ""))

    @app.post("/proxies/add")
    def proxies_add(text: str = Form(""), scheme: str = Form("http"), mode: str = Form("skip"),
                    label: str = Form(""), check: str = Form("")):
        added, bad = proxies.add_bulk(text, scheme, mode, label)
        if check:
            proxies.check_many(added)
        msg = f"Đã thêm {len(added)} proxy" + (f", {len(bad)} dòng sai. {bad[0]}" if bad else "")
        return note(msg, err=bool(bad), extra={"n1b-close-dlg": 1, "n1b-reload": 1})

    @app.post("/proxies/rotating")
    def proxies_rot(kind: str = Form(""), provider: str = Form(""), key: str = Form(""), new_url: str = Form(""),
                    cur_url: str = Form(""), change_url: str = Form(""), fixed: str = Form(""),
                    scheme: str = Form("http"), isp: str = Form("random"), region: str = Form("0"), label: str = Form("")):
        try:
            proxies.add_rotating(kind, provider, key, new_url, cur_url, change_url, fixed, scheme, isp, region, label)
        except proxies.ProxyError as e:
            return fail(str(e))
        return note("Đã thêm proxy xoay", extra={"n1b-close-dlg": 1, "n1b-reload": 1})

    @app.post("/proxies/bulk")
    def proxies_bulk(form=Depends(read_form)):
        ids = [x for x in re.split(r"[,\s]+", str(form.get("ids", ""))) if re.fullmatch(r"[0-9a-f]{12}", x)]
        act = form.get("act")
        if act == "check_all":
            ids = [r["id"] for r in proxies.listing()]
            act = "check"
        if not ids:
            return fail("Chưa chọn proxy nào")
        if act == "check":
            proxies.check_many(ids)
            return note(f"Đang kiểm tra {len(ids)} proxy…")
        if act == "delete":
            n = proxies.delete(ids)
            return note(f"Đã xoá {n} proxy", extra={"n1b-unsel": 1})
        if act == "rotate":
            msgs = []
            for i in ids:
                try:
                    proxies.rotate(i)
                except proxies.ProxyError as e:
                    msgs.append(str(e))
            proxies.check_many(ids)
            return note("Đã đổi IP" if not msgs else msgs[0], err=bool(msgs))
        return fail("Thao tác không hợp lệ")

    @app.post("/proxies/{xid}/edit")
    def proxies_edit(xid: str, label: str = Form(""), note_: str = Form("", alias="note")):
        proxies.update(xid, label, note_)
        return note("Đã lưu")

    # ================= TIỆN ÍCH =================

    @app.get("/extensions", response_class=HTMLResponse)
    def ext_page(request: Request):
        return render(request, "extensions.html", "ext", title="Tiện ích", rows=extensions.listing())

    @app.post("/extensions/add")
    async def ext_add(request: Request):
        form = await request.form()
        try:
            up = form.get("file")
            if up is not None and getattr(up, "filename", ""):
                e = extensions.add_zip(await up.read())
            elif str(form.get("folder", "")).strip():
                e = extensions.add_folder(str(form.get("folder")).strip().strip('"'))
            else:
                e = extensions.add_store(str(form.get("src", "")))
        except extensions.ExtError as e:
            return fail(str(e))
        return go("", f"Đã thêm {e['name']}")

    @app.post("/extensions/{eid}/toggle")
    def ext_toggle(eid: str):
        r = db.one("SELECT enabled FROM extensions WHERE id=?", (eid,))
        if r:
            extensions.set_enabled(eid, not r["enabled"])
        return note("Đã bật" if r and not r["enabled"] else "Đã tắt")

    @app.post("/extensions/{eid}/update")
    def ext_update(eid: str):
        r = db.one("SELECT source FROM extensions WHERE id=?", (eid,))
        try:
            if r and r["source"] == "store":
                extensions.add_store(eid)
            elif r and str(r["source"]).startswith("folder:"):
                import shutil
                shutil.rmtree(paths.EXTENSIONS / eid, ignore_errors=True)
                shutil.copytree(r["source"][7:], paths.EXTENSIONS / eid)
                extensions._register(eid, r["source"])
        except Exception as e:
            return fail(f"Không cập nhật được: {e}")
        return go("", "Đã cập nhật tiện ích")

    @app.post("/extensions/{eid}/delete")
    def ext_delete(eid: str):
        try:
            extensions.remove(eid)
        except extensions.ExtError as e:
            return fail(str(e))
        return go("", "Đã xoá tiện ích")

    # ================= THÙNG RÁC =================

    @app.get("/trash", response_class=HTMLResponse)
    def trash_page(request: Request):
        profiles.purge_old()
        return render(request, "trash.html", "trash", title="Thùng rác", rows=profiles.listing(trash=True),
                      days=profiles.TRASH_DAYS, now=time.time())

    @app.post("/trash/{act}")
    def trash_act(act: str, form=Depends(read_form)):
        ids = _ids(str(form.get("ids", "")))
        if act == "empty":
            ids = [r["id"] for r in profiles.listing(trash=True)]
        if act == "restore":
            n = profiles.restore(ids)
            if form.get("quiet"):
                return note(f"Đã khôi phục {n} hồ sơ")
        elif act in ("purge", "empty"):
            n = profiles.purge(ids)
        else:
            return fail("Thao tác không hợp lệ")
        return go("", f"{'Đã khôi phục' if act == 'restore' else 'Đã xoá vĩnh viễn'} {n} hồ sơ")

    # ================= DẤU VÂN TAY (thư viện mẫu) =================

    @app.get("/fingerprints", response_class=HTMLResponse)
    def fp_page(request: Request, os: str = "windows"):
        os_key = os if os in fp.OS_CHOICES else "windows"
        from ..engines import chromium
        items = []
        if chromium.installed():
            try:
                items = chromium.templates(os_key)
            except Exception:
                items = []
        rows = [{"name": t, **chromium.template_info(t)} for t in items]
        return render(request, "fingerprints.html", "finger", title="Mẫu máy", rows=rows, os_key=os_key)

    @app.post("/fingerprints/use")
    def fp_use(template: str = Form(""), os_key: str = Form("windows"), name: str = Form("")):
        try:
            pid = profiles.create(name or template, "chromium", os_key, template=template)
        except (ProfileError, EngineError) as e:
            return fail(str(e))
        return go(f"/profiles/{pid}", "Đã tạo hồ sơ")

    # ================= NHẬT KÝ =================

    @app.get("/logs", response_class=HTMLResponse)
    def logs_page(request: Request, level: str = "", q: str = ""):
        sql = "SELECT l.*, p.name pname FROM logs l LEFT JOIN profiles p ON p.id=l.profile_id"
        args, w = [], []
        if level in ("error", "warn"):
            w.append("l.level IN ('error','warn')" if level == "warn" else "l.level='error'")
        if q.strip():
            w.append(db.like("l.msg", "p.name"))
            args += [db.fold(q.strip())] * 2
        if w:
            sql += " WHERE " + " AND ".join(w)
        sql += " ORDER BY l.id DESC LIMIT 500"
        return render(request, "logs.html", "logs", title="Nhật ký", rows=db.q(sql, args), level=level, q=q,
                      today=time.strftime("%d/%m/%Y"))

    # ================= CÀI ĐẶT =================


    @app.get("/settings", response_class=HTMLResponse)
    def settings_page(request: Request, tab: str = "chung"):
        from ..engines import chromium, firefox
        from . import backup_routes
        eng = [{"key": "chromium", "name": "no1tdChromium", "ok": chromium.installed(),
                "ver": chromium.version(), "state": _install_state.get("chromium")},
               {"key": "firefox", "name": "no1tdFox", "ok": firefox.installed(),
                "ver": firefox.version(), "state": _install_state.get("firefox")},
               {"key": "chrome", "name": "Chrome gốc (Google Chrome trên máy)", "ok": engines.get("chrome").installed(),
                "ver": engines.get("chrome").version(), "state": None}]
        return render(request, "settings.html", "settings", title="Cài đặt", tab=tab, eng=eng,
                      api=db.get("api", {"enabled": True, "key": ""}), port=PORT, data_dir=str(paths.DATA), **backup_routes.ctx(), **update_ctx())

    def update_ctx():
        return {"up": dict(updater.job), "up_on": updater.installed(), "up_open": len(profiles.running_ids()) if updater.available() else 0}

    @app.get("/update", response_class=HTMLResponse)
    def update_box(request: Request):
        return tpl.TemplateResponse(request, "_update.html", {"version": __version__, **update_ctx()})

    @app.post("/update/check", response_class=HTMLResponse)
    def update_check(request: Request):
        updater.check()
        return update_box(request)

    @app.post("/update/start", response_class=HTMLResponse)
    def update_start(request: Request):
        try:
            updater.start()
        except updater.UpdateError as e:
            return fail(str(e))
        return update_box(request)

    @app.post("/settings/engine/{key}/install")
    def engine_install(key: str):
        if key not in ("chromium", "firefox") or _install_state.get(key) == "running":
            return fail("Đang tải")
        if any((profiles.get(p) or {}).get("engine") == key for p in profiles.running_ids()):
            return fail(f"Đóng các hồ sơ {fp.ENGINES[key]} trước khi cập nhật")
        _install_state[key] = "running"

        def run():
            try:
                engines.get(key).install()
                _install_state[key] = "done"
                db.log(f"Đã tải nhân {fp.ENGINES[key]}")
            except Exception as e:
                _install_state[key] = f"Lỗi: {e}"
                db.log(f"Không tải được nhân {fp.ENGINES[key]}: {e}", "error")
        threading.Thread(target=run, daemon=True).start()
        return note("Đang tải nhân — có thể mất vài phút", extra={"n1b-reload": 1})

    @app.post("/settings/api")
    def settings_api(enabled: str = Form(""), key: str = Form(""), regen: str = Form("")):
        import secrets
        api = db.get("api", {"enabled": True, "key": ""})
        api["enabled"] = bool(enabled)
        if regen:
            api["key"] = secrets.token_urlsafe(24)
        elif key == "-":
            api["key"] = ""
        db.put("api", api)
        return go("", "Đã lưu")

    # ================= ĐỒNG BỘ THAO TÁC / SẮP XẾP CỬA SỔ =================

    @app.get("/sync", response_class=HTMLResponse)
    def sync_page(request: Request, ids: str = ""):
        from .. import winarrange, mirror
        run = profiles.running_ids()
        rows = [r for r in profiles.listing() if r["id"] in run]
        return render(request, "sync.html", "sync", title="Đồng bộ thao tác", rows=rows, pre=set(_ids(ids)),
                      screens=winarrange.screens(), state=mirror.state(),
                      live_url="/sync")

    @app.post("/sync/arrange")
    async def sync_arrange(request: Request):
        from .. import winarrange
        form = await request.form()
        ids = _ids(str(form.get("ids", ""))) or list(profiles.running_ids())
        try:
            await run_in_threadpool(appview.detach, ids)
            n = winarrange.arrange(ids, str(form.get("layout", "grid")), int(str(form.get("screen", "0")) or 0),
                                   int(str(form.get("cols", "0")) or 0), int(str(form.get("gap", "0")) or 0),
                                   bool(form.get("same_size")))
        except Exception as e:
            return fail(f"Không sắp xếp được: {e}")
        return note(f"Đã sắp xếp {n} cửa sổ")

    @app.post("/sync/start")
    async def sync_start(request: Request):
        from .. import mirror
        form = await request.form()
        ids = _ids(str(form.get("ids", "")))
        master = str(form.get("master", ""))
        try:
            await run_in_threadpool(mirror.start, master, [i for i in ids if i != master],
                         mouse=bool(form.get("mouse")), keys=bool(form.get("keys")), scroll=bool(form.get("scroll")))
        except Exception as e:
            return fail(str(e))
        return note("Đã bật đồng bộ thao tác", extra={"n1b-reload": 1})

    @app.post("/sync/stop")
    def sync_stop():
        from .. import mirror
        mirror.stop()
        return note("Đã dừng đồng bộ", extra={"n1b-reload": 1})

    @app.post("/sync/text")
    async def sync_text(request: Request):
        from .. import mirror
        form = await request.form()
        ids = _ids(str(form.get("ids", "")))
        try:
            n = mirror.send_text(ids, str(form.get("text", "")), str(form.get("mode", "same")),
                                 bool(form.get("human")), bool(form.get("clear")))
        except Exception as e:
            return fail(str(e))
        return note(f"Đã gõ vào {n} cửa sổ")

    @app.post("/sync/tabs")
    async def sync_tabs(request: Request):
        from .. import mirror
        form = await request.form()
        ids = _ids(str(form.get("ids", "")))
        try:
            n = mirror.tabs(ids, str(form.get("act", "")), str(form.get("url", "")))
        except Exception as e:
            return fail(str(e))
        return note(f"Đã áp cho {n} cửa sổ")

    # ================= QUY TRÌNH (RPA) + NHIỆM VỤ =================
    from . import rpa_routes
    rpa_routes.register(app, render, note, fail, _ids, tpl, go)

    ui_routes.register(app, render, note, fail, tpl)
    px_routes.register(app, fail, note, tpl, _ids)

    # ================= REST API v1 (kiểu PolyLogin / AdsPower) =================
    from . import backup_routes
    backup_routes.register(app, render, note, fail, tpl)
    from . import acc_routes
    acc_routes.register(app, render, note, fail, tpl)
    from . import api_routes
    api_routes.register(app, ApiError)

    return app
