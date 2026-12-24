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

from fastapi import FastAPI, Form, Request, UploadFile
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from .. import __version__, db, engines, extensions, fp, live, paths, profiles, proxies
from .. import proxy_rotate as pr
from ..cookies import CookieError
from ..engines import EngineError
from ..profiles import ProfileError
from . import ui_routes

HERE = Path(__file__).parent
PORT = int(os.environ.get("N1B_PORT") or 51325)
tpl = Jinja2Templates(directory=str(HERE / "templates"))
CSS_V = str(int(max((HERE / "static" / f).stat().st_mtime for f in ("app.css", "app.js"))))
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
                       engines=fp.ENGINES, oses=fp.OS_CHOICES, gcolor=ui_routes.group_color, gcolors=ui_routes.GROUP_COLORS)
tpl.env.filters["groupby_day"] = lambda rows: [(d, list(g)) for d, g in groupby(rows, key=lambda r: fmt_time(r["at"], "%d/%m/%Y"))]


class ApiError(Exception):
    def __init__(self, msg: str, code: str = "ERROR", status: int = 400):
        self.msg, self.code, self.status = msg, code, status


def _ctx(request: Request, active: str, **kw) -> dict:
    c = profiles.counts()
    nav_main = [("profiles", "profiles", "Hồ sơ", "/", c["all"]), ("groups", "groups", "Nhóm", "/groups", 0),
                ("proxies", "proxy", "Proxy", "/proxies", db.one("SELECT COUNT(*) n FROM proxies")["n"]),
                ("finger", "finger", "Dấu vân tay", "/fingerprints", 0),
                ("ext", "ext", "Tiện ích", "/extensions", 0),
                ("trash", "trash", "Thùng rác", "/trash", c["trash"])]
    nav_auto = [("sync", "mirror", "Đồng bộ thao tác", "/sync", c["running"] or 0),
                ("flows", "flow", "Quy trình", "/flows", 0), ("tasks", "task", "Nhiệm vụ", "/tasks", 0)]
    nav_sys = [("logs", "log", "Nhật ký", "/logs", 0), ("settings", "gear", "Cài đặt", "/settings", 0)]
    api = db.get("api", {"enabled": True})
    return {"request": request, "active": active, "nav_main": nav_main, "nav_auto": nav_auto, "nav_sys": nav_sys,
            "rev": db.rev(), "version": __version__, "css_v": CSS_V, "api_on": api.get("enabled", True),
            "api_url": f"127.0.0.1:{PORT}", "dock": ui_routes.running_rows(), "px_bad": ui_routes.bad_proxies(), "previews": live.previews_on(), **kw}


def render(request: Request, name: str, active: str, **kw):
    return tpl.TemplateResponse(request, name, _ctx(request, active, **kw))


def note(msg: str, status: int = 200, err: bool = False, extra: dict | None = None) -> Response:
    trig = {"n1b-err" if err else "n1b-note": msg}
    trig.update(extra or {})
    return Response(status_code=status, headers={"HX-Trigger": json.dumps(trig)})


def fail(msg: str, status: int = 400) -> PlainTextResponse:
    return PlainTextResponse(msg, status)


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
            if key and not hmac.compare_digest(given.encode(), key.encode()):
                return JSONResponse({"ok": False, "code": "UNAUTHORIZED", "error": "Sai API key"}, 401)
        return await call_next(request)

    @app.exception_handler(ApiError)
    async def api_err(request: Request, e: ApiError):
        return JSONResponse({"ok": False, "code": e.code, "error": e.msg}, e.status)

    # ================= HỒ SƠ =================

    SORT_NAMES = [("default", "Mặc định"), ("name", "Tên A–Z"), ("name_desc", "Tên Z–A"), ("created", "Mới tạo"),
                  ("created_old", "Cũ nhất"), ("last_run", "Chạy gần nhất"), ("status", "Đang chạy trước")]

    @app.get("/", response_class=HTMLResponse)
    def home(request: Request, group: str = "", q: str = "", sort: str = "default", tab: str = "all", tag: str = "",
             engine: str = "", os: str = "", px: str = "", cc: str = "", view: str = "", p: int = 1):
        view = view or request.cookies.get("n1b-view", "")
        view = view if view in ("list", "grid") else "list"
        f = {"group": group, "q": q.strip(), "sort": sort if sort in profiles.SORTS else "default",
             "tab": tab if tab in ("all", "running", "pinned") else "all", "tag": tag, "engine": engine, "os": os,
             "px": px, "cc": cc}
        rows = ui_routes.filters(profiles.listing(group, f["q"], f["sort"], f["tab"], tag, engine), os, px, cc)
        base = {k: v for k, v in f.items() if v and not (k == "sort" and v == "default") and not (k == "tab" and v == "all")}

        def url(**kw):
            d = {k: v for k, v in {**base, **kw}.items() if v and v != ("all" if k == "tab" else None)}
            return "/?" + urlencode(d) if d else "/"
        groups = db.q("SELECT * FROM groups ORDER BY name")
        gname = {str(g["id"]): g["name"] for g in groups} | {"none": "Chưa chia nhóm"}
        chips = [(k, t) for k, t in (
            ("group", gname.get(group, "")), ("engine", fp.ENGINES.get(engine, "")), ("os", fp.OS_CHOICES.get(os, ("",))[0]),
            ("tag", tag and f"Thẻ: {tag}"), ("px", {"none": "Không proxy", "has": "Có proxy", "bad": "Proxy lỗi"}.get(px, "")),
            ("cc", cc and f"IP: {cc}")) if t]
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
        return f"{db.rev()}-{','.join(sorted(profiles.running_ids()))}-{len(profiles._opening)}-{len(_errors)}"

    @app.post("/profiles/{pid}/open")
    def p_open(pid: str):
        p = profiles.get(pid)
        if not p:
            return fail("Không có hồ sơ này", 404)

        def run():
            try:
                profiles.open_(pid)
            except ProfileError as e:
                _errors[p["name"]] = str(e)       # lý do đã ghi nhật ký trong profiles.open_
        _errors.pop(p["name"], None)
        threading.Thread(target=run, daemon=True).start()
        return note(f"Đang mở {p['name']}…")

    _errors: dict[str, str] = {}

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
        return note("Đã bỏ ghim" if p and p["pinned"] else "Đã ghim lên đầu")

    @app.post("/profiles/{pid}/regen")
    def p_regen(pid: str):
        try:
            profiles.regenerate(pid)
        except (ProfileError, EngineError) as e:
            return fail(str(e))
        return note("Đã tạo dấu vân tay mới", extra={"n1b-sum": pid})

    @app.post("/profiles/{pid}/shortcut")
    def p_shortcut(pid: str):
        from .. import shortcuts
        try:
            path = shortcuts.create(pid)
        except Exception as e:
            return fail(f"Không tạo được shortcut: {e}")
        return note(f"Đã tạo {Path(path).name} ngoài Desktop")

    @app.post("/profiles/bulk")
    async def p_bulk(request: Request):
        form = await request.form()
        ids = _ids(str(form.get("ids", "")))
        act = str(form.get("act", ""))
        if not ids:
            return fail("Chưa chọn hồ sơ nào")
        names = len(ids)
        if act == "open":
            def run_all():
                for pid in ids:
                    try:
                        profiles.open_(pid)
                    except ProfileError as e:
                        _errors[(profiles.get(pid) or {}).get("name", pid)] = str(e)
            threading.Thread(target=run_all, daemon=True).start()
            return note(f"Đang mở {names} hồ sơ…")
        if act == "close":
            for pid in ids:
                profiles.close(pid)
            return note(f"Đã đóng {names} hồ sơ")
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
        if act == "proxy":                    # dán proxy hoặc chọn từ kho, gán 1-1 theo thứ tự (lặp vòng)
            pick = [x for x in form.getlist("pick") if proxies.get(str(x))]
            text = str(form.get("text", ""))
            if text.strip():
                added, bad = proxies.add_bulk(text, str(form.get("scheme", "http")), "keep")
                pick += added
                if bad and not added:
                    return fail("Proxy sai: " + "; ".join(bad[:3]))
            if not pick:
                return fail("Chưa có proxy nào")
            for i, pid in enumerate(ids):
                profiles.update(pid, proxy_id=pick[i % len(pick)])
            return note(f"Đã gán proxy cho {names} hồ sơ", extra={"n1b-close-dlg": 1})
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
            for pid in ids:
                p = profiles.get(pid)
                s = fp.merged(p["settings_d"])
                s["webrtc"] = v
                profiles.update(pid, settings=s)
            return note("Đã đổi WebRTC", extra={"n1b-close-dlg": 1})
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
        return tpl.TemplateResponse(request, "_dlg.html", {"kind": kind, "ids": ",".join(sel), "n": len(sel),
                                    "tags": tags, "groups": db.q("SELECT * FROM groups ORDER BY name"),
                                    "pxs": proxies.listing(), "exts": extensions.listing(), "webrtc": fp.WEBRTC})

    # ---------- tạo / sửa ----------

    def _form_ctx(p: dict | None, bulk: bool = False, tab: str = "chung") -> dict:
        eng = p["engine"] if p else "chromium"
        s = fp.merged(p["settings_d"] if p else None)
        info = engines.get(eng).info(p["id"]) if p else {"version": engines.get(eng).version(), "noise_caps": engines.get(eng).CAPS["noise"]}
        mods = {k: engines.get(k) for k in fp.ENGINES}
        return {"p": p, "s": s, "bulk": bulk, "tab": tab, "groups": db.q("SELECT * FROM groups ORDER BY name"),
                "pxs": proxies.listing(), "exts": extensions.listing(), "fp": fp, "info": info,
                "sum": fp.summary({**(p or {"engine": eng, "os": "windows"}), "settings_d": s}, info),
                "installed": {k: m.installed() for k, m in mods.items()},
                "caps": {k: m.CAPS for k, m in mods.items()}, "all_tags": profiles.all_tags()}

    @app.get("/profiles/new", response_class=HTMLResponse)
    def p_new(request: Request, bulk: int = 0):
        return render(request, "profile_edit.html", "profiles", title="Tạo hồ sơ hàng loạt" if bulk else "Tạo hồ sơ",
                      **_form_ctx(None, bool(bulk)))

    @app.get("/profiles/import", response_class=HTMLResponse)
    def p_import_page(request: Request):
        return render(request, "import.html", "profiles", title="Nhập hồ sơ")

    @app.get("/profiles/export.xlsx")
    def p_export(ids: str = ""):
        from .. import xlsx
        data = xlsx.export(_ids(ids) or None)
        return Response(data, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": f'attachment; filename="no1tdBrowser-ho-so-{time.strftime("%Y%m%d")}.xlsx"'})

    @app.post("/profiles/import")
    async def p_import(file: UploadFile):
        from .. import xlsx
        data = await file.read()
        try:
            n, bad = xlsx.import_rows(data, file.filename or "")
        except Exception as e:
            return fail(f"Không đọc được file: {e}")
        msg = f"Đã tạo {n} hồ sơ" + (f" · {len(bad)} dòng lỗi: {bad[0]}" if bad else "")
        return Response(status_code=200, headers={"HX-Redirect": "/", "HX-Trigger": json.dumps({"n1b-note": msg})})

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
                      **_form_ctx(p, False, tab), running=profiles.is_running(pid))

    def _settings_from(form) -> dict:
        d = {k: form.get(k) for k in fp.DEFAULTS if k not in ("noise", "extensions", "bookmarks")}
        d["noise"] = form.getlist("noise")
        return d

    @app.post("/profiles/new")
    async def p_create(request: Request):
        form = await request.form()
        eng = str(form.get("engine", "chromium"))
        os_key = str(form.get("os", "windows"))
        s = fp.clean(_settings_from(form), eng)
        if form.get("ext_mode") == "pick":
            s["extensions"] = [str(x) for x in form.getlist("ext")]
        px = str(form.get("proxy_id", ""))
        if form.get("proxy_mode") == "none":
            px = ""
        elif form.get("proxy_mode") == "new" and str(form.get("proxy_text", "")).strip():
            added, bad = proxies.add_bulk(str(form.get("proxy_text")), str(form.get("proxy_scheme", "http")), "keep")
            if bad and not added:
                return fail("Proxy sai: " + bad[0])
            px = added[0] if added else ""
        try:
            if form.get("bulk"):
                try:
                    n = max(1, min(500, int(str(form.get("count", "1")))))
                except ValueError:
                    return fail("Số lượng không hợp lệ")
                pxl = []
                if str(form.get("bulk_proxies", "")).strip():
                    pxl, bad = proxies.add_bulk(str(form.get("bulk_proxies")), str(form.get("proxy_scheme", "http")), "keep")
                elif px:
                    pxl = [px]
                ids = profiles.create_bulk(n, str(form.get("name", "")) or "Hồ sơ", eng, os_key, form.get("group_id"),
                                           str(form.get("tags", "")), s, pxl)
                msg = f"Đã tạo {len(ids)} hồ sơ"
            else:
                profiles.create(str(form.get("name", "")), eng, os_key, form.get("group_id"), str(form.get("tags", "")),
                                str(form.get("notes", "")), px, s, cookies=str(form.get("cookies", "")))
                msg = "Đã tạo hồ sơ"
        except (ProfileError, EngineError, CookieError) as e:
            return fail(str(e))
        return Response(headers={"HX-Redirect": "/", "HX-Trigger": json.dumps({"n1b-note": msg})})

    @app.post("/profiles/{pid}")
    async def p_save(request: Request, pid: str):
        form = await request.form()
        p = profiles.get(pid)
        if not p:
            return fail("Không có hồ sơ này", 404)
        s = fp.clean(_settings_from(form), p["engine"])
        s["extensions"] = [str(x) for x in form.getlist("ext")] if form.get("ext_mode") == "pick" else None
        s["bookmarks"] = p["settings_d"].get("bookmarks") or []
        px = str(form.get("proxy_id", ""))
        if form.get("proxy_mode") == "none":
            px = ""
        elif form.get("proxy_mode") == "new" and str(form.get("proxy_text", "")).strip():
            added, bad = proxies.add_bulk(str(form.get("proxy_text")), str(form.get("proxy_scheme", "http")), "keep")
            if bad and not added:
                return fail("Proxy sai: " + bad[0])
            px = added[0] if added else ""
        try:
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
        except (ProfileError, EngineError, CookieError) as e:
            return fail(str(e))
        msg = "Đã lưu" + (" — áp dụng lần mở sau" if profiles.is_running(pid) else "")
        return Response(headers={"HX-Redirect": "/", "HX-Trigger": json.dumps({"n1b-note": msg})})

    @app.post("/partials/summary", response_class=HTMLResponse)
    async def p_summary(request: Request):
        """Cột Tổng quan đổi theo form đang sửa (chưa lưu)."""
        form = await request.form()
        eng = str(form.get("engine", "chromium"))
        s = fp.clean(_settings_from(form), eng)
        pid = str(form.get("pid", ""))
        info = engines.get(eng).info(pid) if profiles.valid_id(pid) else {"version": engines.get(eng).version(), "noise_caps": engines.get(eng).CAPS["noise"]}
        rows = fp.summary({"engine": eng, "os": str(form.get("os", "windows")), "settings_d": s}, info)
        return tpl.TemplateResponse(request, "_summary.html", {"sum": rows})

    @app.get("/profiles/{pid}/cookies.json")
    def p_cookies(pid: str):
        p = profiles.get(pid)
        sess = profiles.session(pid)
        if not p or not sess or p["engine"] != "chromium":
            return fail("Mở hồ sơ (no1tdBrowser) trước rồi mới xuất cookie")
        from ..cookies import export_cdp
        return Response(json.dumps(export_cdp(sess.endpoint), ensure_ascii=False, indent=1),
                        media_type="application/json",
                        headers={"Content-Disposition": f'attachment; filename="cookies-{pid[:8]}.json"'})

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
        return Response(headers={"HX-Refresh": "true"})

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
        return Response(headers={"HX-Refresh": "true"})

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
        msg = f"Đã thêm {len(added)} proxy" + (f" · {len(bad)} dòng lỗi: {bad[0]}" if bad else "")
        return note(msg, err=bool(bad) and not added, extra={"n1b-close-dlg": 1, "n1b-reload": 1})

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
    async def proxies_bulk(request: Request):
        form = await request.form()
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
        return Response(headers={"HX-Refresh": "true", "HX-Trigger": json.dumps({"n1b-note": f"Đã thêm {e['name']}"})})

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
        return Response(headers={"HX-Refresh": "true"})

    @app.post("/extensions/{eid}/delete")
    def ext_delete(eid: str):
        try:
            extensions.remove(eid)
        except extensions.ExtError as e:
            return fail(str(e))
        return Response(headers={"HX-Refresh": "true"})

    # ================= THÙNG RÁC =================

    @app.get("/trash", response_class=HTMLResponse)
    def trash_page(request: Request):
        profiles.purge_old()
        return render(request, "trash.html", "trash", title="Thùng rác", rows=profiles.listing(trash=True),
                      days=profiles.TRASH_DAYS, now=time.time())

    @app.post("/trash/{act}")
    async def trash_act(request: Request, act: str):
        form = await request.form()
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
        return Response(headers={"HX-Refresh": "true", "HX-Trigger": json.dumps(
            {"n1b-note": f"{'Đã khôi phục' if act == 'restore' else 'Đã xoá vĩnh viễn'} {n} hồ sơ"})})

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
        return render(request, "fingerprints.html", "finger", title="Dấu vân tay", rows=rows, os_key=os_key)

    @app.post("/fingerprints/use")
    def fp_use(template: str = Form(""), os_key: str = Form("windows"), name: str = Form("")):
        try:
            pid = profiles.create(name or template, "chromium", os_key, template=template)
        except (ProfileError, EngineError) as e:
            return fail(str(e))
        return Response(headers={"HX-Redirect": f"/profiles/{pid}"})

    # ================= NHẬT KÝ =================

    @app.get("/logs", response_class=HTMLResponse)
    def logs_page(request: Request, level: str = "", q: str = ""):
        sql = "SELECT l.*, p.name pname FROM logs l LEFT JOIN profiles p ON p.id=l.profile_id"
        args, w = [], []
        if level in ("error", "warn"):
            w.append("l.level IN ('error','warn')" if level == "warn" else "l.level='error'")
        if q.strip():
            w.append("(l.msg LIKE ? OR p.name LIKE ?)")
            args += [f"%{q.strip()}%"] * 2
        if w:
            sql += " WHERE " + " AND ".join(w)
        sql += " ORDER BY l.id DESC LIMIT 500"
        return render(request, "logs.html", "logs", title="Nhật ký", rows=db.q(sql, args), level=level, q=q,
                      today=time.strftime("%d/%m/%Y"))

    # ================= CÀI ĐẶT =================

    _install_state: dict = {}

    @app.get("/settings", response_class=HTMLResponse)
    def settings_page(request: Request, tab: str = "chung"):
        from ..engines import chromium, firefox
        eng = [{"key": "chromium", "name": "no1tdBrowser (Chromium)", "ok": chromium.installed(),
                "ver": chromium.version(), "state": _install_state.get("chromium")},
               {"key": "firefox", "name": "Firefox (Camoucat)", "ok": firefox.installed(),
                "ver": firefox.version(), "state": _install_state.get("firefox")},
               {"key": "chrome", "name": "Chrome gốc (Google Chrome trên máy)", "ok": engines.get("chrome").installed(),
                "ver": engines.get("chrome").version(), "state": None}]
        return render(request, "settings.html", "settings", title="Cài đặt", tab=tab, eng=eng,
                      api=db.get("api", {"enabled": True, "key": ""}), port=PORT, data_dir=str(paths.DATA))

    @app.post("/settings/engine/{key}/install")
    def engine_install(key: str):
        if key not in ("chromium", "firefox") or _install_state.get(key) == "running":
            return fail("Đang tải")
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
        return Response(headers={"HX-Refresh": "true"})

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
            mirror.start(master, [i for i in ids if i != master],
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
    rpa_routes.register(app, render, note, fail, _ids)

    ui_routes.register(app, render, note, fail, tpl)

    # ================= REST API v1 (kiểu PolyLogin / AdsPower) =================
    from . import api_routes
    api_routes.register(app, ApiError)

    return app
