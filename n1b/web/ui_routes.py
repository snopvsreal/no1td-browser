"""Phần giao diện quanh danh sách hồ sơ: khung chi tiết, sửa tại chỗ, thanh cửa sổ đang chạy, bảng lệnh, bộ lọc đã lưu."""
from __future__ import annotations

import re
from urllib.parse import parse_qsl, urlencode, urlsplit

from fastapi import Form, Request, UploadFile, WebSocket
from fastapi.responses import HTMLResponse, JSONResponse, Response

from .. import accounts, appview, db, engines, fp, leases, live, look, mirror, notices, paths, profiles, proxies, rpa

GROUP_COLORS = ["#0b7a70", "#2f6db5", "#b5651d", "#b23a48", "#6b4fa0", "#4d7c2a", "#a63d7e", "#5b6770"]
VIEW_KEYS = ("group", "q", "sort", "tag", "engine", "os", "px", "cc", "color", "tab")


def group_color(gid, color: str = "") -> str:
    return color if color in GROUP_COLORS else GROUP_COLORS[int(gid or 0) % len(GROUP_COLORS)]


def register(app, render, note, fail, tpl):

    @app.get("/partials/dock", response_class=HTMLResponse)
    def dock(request: Request):
        return tpl.TemplateResponse(request, "_dock.html", {"dock": running_rows(), "px_bad": bad_proxies()})

    @app.get("/partials/palette")
    def palette():
        run = profiles.running_ids()
        rows = db.q("SELECT p.id, p.name, p.tags, p.seq, p.color, p.mark, g.name gname, (SELECT GROUP_CONCAT(username, ', ') FROM accounts a WHERE a.profile_id=p.id) acc "
                    "FROM profiles p LEFT JOIN groups g ON g.id=p.group_id WHERE p.deleted_at IS NULL ORDER BY p.pinned DESC, p.last_run DESC NULLS LAST")
        return JSONResponse([{"id": r["id"], "name": r["name"], "sub": r["gname"] or "", "acc": r["acc"] or "", "run": r["id"] in run, "av": look.html(r)} for r in rows])

    # ---------- khung chi tiết ----------

    def pane_ctx(p: dict) -> dict:
        pid = p["id"]
        run = profiles.is_running(pid)
        info = eng_info(p)
        px = proxies.get(p["proxy_id"]) if p["proxy_id"] else None
        s = dict(fp.summary(p, info))
        keys = ["Hệ điều hành", "Card đồ hoạ", "Màn hình", "Thông tin máy"]
        conf = [(k, s[k]) for k in keys if s.get(k)]
        if p["engine"] != "chrome":
            conf[1:1] = [("Trình duyệt", f"{'Firefox' if p['engine'] == 'firefox' else 'Chrome'} {s['Phiên bản']}")]
            conf[3:3] = [("CPU, RAM", ", ".join(x for x in (s["CPU"], s["RAM"]) if x != "—") or "—")]
            noise = [n for n in fp.NOISE.values() if s.get(n) == "Nhiễu"]
            conf.append(("Nhiễu", ", ".join(noise) or "Theo mẫu máy"))
        return {"p": p, "running": run, "opening": pid in profiles._opening, "shot": run and live.can_shot(p),
            "tabs": live.tabs(pid) if run else [], "px": px, "match": fp.match(p, px) if p["engine"] != "chrome" else [],
            "groups": db.q("SELECT * FROM groups ORDER BY name"), "conf": conf,
            "logs": db.q("SELECT * FROM logs WHERE profile_id=? ORDER BY id DESC LIMIT 8", (pid,)), "all_tags": profiles.all_tags(), "accs": accounts.listing(pid=pid),
            "ptasks": rpa.of_profile(pid), "pruns": rpa.on_profile(pid)}

    app.state.pane_ctx = pane_ctx

    @app.get("/profiles/{pid}/pane", response_class=HTMLResponse)
    def pane(request: Request, pid: str, part: str = "full"):
        p = profiles.get(pid)
        if not p or p["deleted_at"]:
            return fail("Không có hồ sơ này", 404)
        part = part if part in ("bv", "side") else "full"
        return tpl.TemplateResponse(request, "_pinfo.html" if part == "side" else "_pane.html", {**pane_ctx(p), "part": part})

    # ---------- ảnh đại diện, màu ----------

    def look_dlg(request: Request, pid: str, changed: bool = True):
        res = tpl.TemplateResponse(request, "_look.html", {"p": profiles.get(pid)})
        if changed:
            res.headers["HX-Trigger"] = '{"n1b-look": 1, "n1b-live": 1}'
        return res

    @app.get("/profiles/{pid}/look", response_class=HTMLResponse)
    def look_get(request: Request, pid: str):
        return look_dlg(request, pid, False) if profiles.get(pid) else fail("Không có hồ sơ này", 404)

    @app.post("/profiles/{pid}/look", response_class=HTMLResponse)
    async def look_set(request: Request, pid: str):
        if not profiles.get(pid):
            return fail("Không có hồ sơ này", 404)
        form = await request.form()
        if form.get("reset"):
            look.set_color(pid, "")
            look.set_mark(pid, "")
        if "color" in form:
            look.set_color(pid, str(form["color"]))
        if "mark" in form:
            look.set_mark(pid, str(form["mark"]))
        elif "text" in form:
            look.set_mark(pid, "t:" + str(form["text"]))
        return look_dlg(request, pid)

    @app.post("/profiles/{pid}/avatar", response_class=HTMLResponse)
    async def avatar_set(request: Request, pid: str, file: UploadFile):
        if not profiles.get(pid):
            return fail("Không có hồ sơ này", 404)
        try:
            look.set_image(pid, await file.read(look.MAX_IMG + 1))
        except profiles.ProfileError as e:
            return fail(str(e))
        return look_dlg(request, pid)

    @app.get("/profiles/{pid}/avatar")
    def avatar(pid: str):
        img = look.image(pid)
        return Response(img, media_type=look.kind_of(img) or "application/octet-stream", headers={"Cache-Control": "private, max-age=31536000",
                        "X-Content-Type-Options": "nosniff"}) if img else Response(status_code=404)

    @app.post("/profiles/{pid}/field")
    def field(pid: str, field: str = Form(""), value: str = Form("")):
        if field not in ("name", "notes", "tags", "group_id"):
            return fail("Ô không hợp lệ")
        if field == "name" and not value.strip():
            return fail("Tên hồ sơ không được để trống")
        try:
            profiles.update(pid, **{field: value})
        except profiles.ProfileError as e:
            return fail(str(e), 404)
        return note("Đã lưu")

    @app.get("/profiles/{pid}/shot")
    def shot(pid: str):
        r = live.shot(pid) if profiles.valid_id(pid) else None
        return Response(r[0], media_type=r[1], headers={"Cache-Control": "no-store"}) if r else Response(status_code=204)

    @app.post("/profiles/{pid}/focus")
    def focus(pid: str):
        if not profiles.valid_id(pid) or not live.focus(pid):
            return fail("Không thấy cửa sổ của hồ sơ này")
        return Response(status_code=204)

    @app.post("/profiles/{pid}/tab")
    def tab(pid: str, tab: str = Form(""), act: str = Form("")):
        try:
            live.tab_act(pid, tab, act)
            if act == "activate":
                live.focus(pid)
        except RuntimeError as e:
            return fail(str(e))
        return Response(status_code=204, headers={"HX-Trigger": "n1b-pane"})

    # ---------- trình duyệt trong khung của app ----------

    @app.post("/profiles/{pid}/place")
    def place(pid: str, to: str = Form("")):
        p = profiles.get(pid) if profiles.valid_id(pid) else None
        if not p or not profiles.is_running(pid):
            return fail("Hồ sơ này đang đóng")
        if to == "window":
            appview.detach([pid])
            return note(f"{p['name']} đã ra cửa sổ riêng", extra={"n1b-live": 1})
        if p["engine"] == "chrome" or not appview.available():
            return fail("Hồ sơ này chỉ mở được ở cửa sổ riêng")
        if mirror.state().get("on") and pid in (mirror.state().get("master"), *mirror.state().get("followers", [])):
            return fail("Dừng đồng bộ thao tác rồi đưa vào app")
        appview.settle(pid)
        return note("", extra=appview.trigger([p]))

    @app.get("/appview")
    def appview_state():
        return JSONResponse(appview.restore())

    @app.post("/appview/want")
    def appview_want():
        return JSONResponse(appview.take_want())

    @app.post("/appview/{pid}/notice")
    async def appview_notice(request: Request, pid: str):
        d = await request.json()
        ok = notices.press(pid, str(d.get("id") or ""), str(d.get("button") or ""), d.get("rev"))
        return JSONResponse({"ok": ok})

    @app.get("/appview/list")
    def appview_list():
        """Danh sách hồ sơ cho cột trái + nhãn hồ sơ ở thanh địa chỉ (đang ra mạng từ đâu)."""
        run = set(profiles.running_ids())
        by = {x["profile"]: x["app"] for x in leases.all_()}
        return JSONResponse([{"id": x["id"], "by": by.get(x["id"], ""), "name": x["name"], "group": x["g"] or "", "run": x["id"] in run, "app": x["engine"] != "chrome", "eng": x["engine"],
                              "av": look.html(x), "fav": bool(x["pinned"]), "gc": group_color(x["gid"], x["gcol"]) if x["gid"] else "", **net(x, x["id"] in run)}
                             for x in db.q("SELECT p.id, p.name, p.engine, p.seq, p.color, p.mark, p.pinned, p.proxy_id, p.last_ip, p.last_country, g.name AS g, g.id AS gid, g.color AS gcol, "
                                           "x.id AS xid, x.label, x.url, x.status, x.ip, x.country, x.city FROM profiles p LEFT JOIN groups g ON g.id = p.group_id LEFT JOIN proxies x ON x.id = p.proxy_id "
                                           "WHERE COALESCE(p.deleted_at, 0) = 0 ORDER BY p.pinned DESC, p.seq")])

    @app.websocket("/appview/{pid}")
    async def appview_ws(ws: WebSocket, pid: str, url: str = "", target: str = ""):
        # middleware HTTP không chạy cho WebSocket -> tự kiểm Host, Origin, IP
        host, origin = ws.headers.get("host") or "", ws.headers.get("origin") or ""
        if (urlsplit("//" + host).hostname not in ("127.0.0.1", "localhost") or (ws.client and ws.client.host != "127.0.0.1")
                or urlsplit(origin).netloc.lower() != host.lower() or not profiles.valid_id(pid) or not appview.available()):
            await ws.close(code=1008)
            return
        await ws.accept()
        await appview.serve(ws, pid, url[:4000], target if re.fullmatch(r"[0-9A-Fa-f]{32}", target) else "")
        try:
            await ws.close()
        except Exception:       # noqa: BLE001 — trang đã đóng trước
            pass

    @app.post("/settings/open-in")
    def open_in(open_in: str = Form("app")):
        db.put("open_in", "window" if open_in == "window" else "app")
        return note("Đã lưu")

    # ---------- bộ lọc đã lưu ----------

    @app.post("/views/add")
    def view_add(name: str = Form(""), qs: str = Form("")):
        name = " ".join(name.split())[:40]
        if not name:
            return fail("Chưa nhập tên bộ lọc")
        d = {k: v for k, v in parse_qsl(qs) if k in VIEW_KEYS and v}
        if not d:
            return fail("Chưa lọc gì để lưu")
        rows = [v for v in db.get("views", []) if v["name"] != name]
        db.put("views", (rows + [{"id": db.new_id()[:8], "name": name, "qs": urlencode(d)}])[-12:])
        return note(f"Đã lưu bộ lọc {name}")

    @app.post("/views/{vid}/delete")
    def view_del(vid: str):
        db.put("views", [v for v in db.get("views", []) if v["id"] != vid])
        return note("Đã xoá bộ lọc")

    # ---------- nhóm, cài đặt giao diện ----------

    @app.post("/groups/{gid}/color")
    def g_color(gid: int, color: str = Form("")):
        if color not in GROUP_COLORS:
            return fail("Màu không hợp lệ")
        db.ex("UPDATE groups SET color=? WHERE id=?", (color, gid))
        return note("Đã đổi màu nhóm", extra={"n1b-live": 1})

    @app.post("/settings/previews")
    def previews(on: str = Form("")):
        db.put("previews", bool(on))
        live.forget(set())
        return note("Đã bật ảnh xem trước" if on else "Đã tắt ảnh xem trước")


def net(x: dict, run: bool) -> dict:
    """net: "" có proxy | none IP của máy | bad proxy lỗi; cc: mã nước đang ra; tip: chú thích khi rê chuột."""
    use, late = profiles.used.get(x["id"]) if run else None, ""
    if use and use["px"] != (x["proxy_id"] or ""):          # vừa gán proxy khác: trình duyệt vẫn chạy bằng proxy lúc mở
        late, o = ". Đổi proxy từ lần mở sau", proxies.get(use["px"]) or {}
        if use["px"] and not o:
            if use["bad"]:
                return {"net": "bad", "cc": "", "tip": f"Proxy này đã xoá khỏi kho: {use['bad']}" + late}
            return {"net": "", "cc": x["last_country"], "tip": "Proxy này đã xoá khỏi kho" + late}
        x = {**x, "xid": o.get("id"), **{k: o.get(k) for k in ("label", "url", "status", "ip", "country", "city")}}
    if not x["xid"] and x["proxy_id"] and (not use or use["px"]):
        if use and not use["bad"]:
            return {"net": "", "cc": x["last_country"], "tip": "Proxy này đã xoá khỏi kho, lần mở sau phải chọn proxy khác"}
        return {"net": "bad", "cc": "", "tip": "Proxy của hồ sơ này đã xoá khỏi kho"}
    if not x["xid"]:
        return {"net": "none", "cc": "", "tip": "Không proxy" + (f", IP của máy {x['last_ip']}" if x["last_ip"] else "") + late}
    name = proxies.name(x)
    away = bool(use and use["url"] and use["url"] != x["url"])      # proxy xoay đã sang địa chỉ khác, trình duyệt này vẫn ở địa chỉ lúc mở
    bad = use["bad"] if use and (away or use["bad"]) else "" if away else x["status"] == "bad" and (x["city"] or "Không kết nối được")
    if bad:
        return {"net": "bad", "cc": "", "tip": f"{name}: {bad}" + late}
    if away:
        return {"net": "", "cc": x["last_country"] or "", "tip": ", ".join(t for t in (name, x["last_ip"]) if t) + late}
    return {"net": "", "cc": x["country"] or x["last_country"] or "",
            "tip": ", ".join(t for t in (name, x["city"], x["ip"] or x["last_ip"]) if t) + late}


_info: dict[str, tuple] = {}


def eng_info(p: dict) -> dict:
    """Thông số mẫu máy, nhớ theo giờ sửa file (bảng vẽ lại liên tục khi có thay đổi)."""
    f = paths.PROFILES / p["id"] / ("fingerprint.json" if p["engine"] == "firefox" else "profile.json")
    try:
        key = (p["engine"], f.stat().st_mtime_ns)
    except OSError:
        key = (p["engine"], 0)
    hit = _info.get(p["id"])
    if not hit or hit[0] != key:
        hit = _info[p["id"]] = (key, engines.get(p["engine"]).info(p["id"]))
    return hit[1]


def with_spec(rows: list[dict]) -> list[dict]:
    inside = set(appview.ids())
    for r in rows:
        r["spec"], r["inside"] = fp.spec(r, eng_info(r)), r["id"] in inside
    return rows


def group_tabs(n: int = 6) -> list[dict]:
    return db.q("SELECT g.id, g.name, g.color, COUNT(p.id) n FROM groups g JOIN profiles p ON p.group_id=g.id AND p.deleted_at IS NULL "
                "GROUP BY g.id ORDER BY n DESC, g.name LIMIT ?", (n,))


def bad_proxies() -> int:
    return db.one("SELECT COUNT(DISTINCT x.id) n FROM proxies x JOIN profiles p ON p.proxy_id=x.id AND p.deleted_at IS NULL WHERE x.status='bad'")["n"]


def running_rows() -> list[dict]:
    run = profiles.running_ids()
    live.forget(run)
    if not run:
        return []
    marks = ",".join("?" * len(run))
    return db.q(f"SELECT id, name, os, engine FROM profiles WHERE id IN ({marks}) ORDER BY last_run", tuple(run))


def filters(rows: list[dict], os_key: str, px: str, cc: str, color: str = "") -> list[dict]:
    if color == "none" or "#" + color in look.COLORS:
        rows = [r for r in rows if (r["color"] or "") == ("" if color == "none" else "#" + color)]
    if os_key in fp.OS_CHOICES:
        rows = [r for r in rows if r["os"] == os_key]
    if px == "none":
        rows = [r for r in rows if not r["proxy_id"]]
    elif px == "has":
        rows = [r for r in rows if r["proxy_id"]]
    elif px == "bad":
        rows = [r for r in rows if r["proxy_status"] == "bad" or r["proxy_id"] and not r["proxy_url"]]
    if re.fullmatch(r"[A-Z]{2}", cc or ""):
        rows = [r for r in rows if (r["proxy_cc"] if r["proxy_id"] else r["last_country"]) == cc]
    return rows
