"""Phần giao diện quanh danh sách hồ sơ: khung chi tiết, sửa tại chỗ, thanh cửa sổ đang chạy, bảng lệnh, bộ lọc đã lưu."""
from __future__ import annotations

import re
from urllib.parse import parse_qsl, urlencode

from fastapi import Form, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response

from .. import db, engines, fp, live, paths, profiles, proxies

GROUP_COLORS = ["#0b7a70", "#2f6db5", "#b5651d", "#b23a48", "#6b4fa0", "#4d7c2a", "#a63d7e", "#5b6770"]
VIEW_KEYS = ("group", "q", "sort", "tag", "engine", "os", "px", "cc", "tab")


def group_color(gid, color: str = "") -> str:
    return color if color in GROUP_COLORS else GROUP_COLORS[int(gid or 0) % len(GROUP_COLORS)]


def register(app, render, note, fail, tpl):

    @app.get("/partials/dock", response_class=HTMLResponse)
    def dock(request: Request):
        return tpl.TemplateResponse(request, "_dock.html", {"dock": running_rows(), "px_bad": bad_proxies()})

    @app.get("/partials/palette")
    def palette():
        run = profiles.running_ids()
        rows = db.q("SELECT p.id, p.name, p.tags, g.name gname FROM profiles p LEFT JOIN groups g ON g.id=p.group_id "
                    "WHERE p.deleted_at IS NULL ORDER BY p.pinned DESC, p.last_run DESC NULLS LAST")
        return JSONResponse([{"id": r["id"], "name": r["name"], "sub": r["gname"] or "", "run": r["id"] in run} for r in rows])

    # ---------- khung chi tiết ----------

    @app.get("/profiles/{pid}/pane", response_class=HTMLResponse)
    def pane(request: Request, pid: str):
        p = profiles.get(pid)
        if not p or p["deleted_at"]:
            return fail("Không có hồ sơ này", 404)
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
        return tpl.TemplateResponse(request, "_pane.html", {
            "p": p, "running": run, "opening": pid in profiles._opening, "shot": run and live.can_shot(p),
            "tabs": live.tabs(pid) if run else [], "px": px, "match": fp.match(p, px) if p["engine"] != "chrome" else [],
            "groups": db.q("SELECT * FROM groups ORDER BY name"), "conf": conf,
            "logs": db.q("SELECT * FROM logs WHERE profile_id=? ORDER BY id DESC LIMIT 8", (pid,)), "all_tags": profiles.all_tags()})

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
    for r in rows:
        r["spec"] = fp.spec(r, eng_info(r))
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


def filters(rows: list[dict], os_key: str, px: str, cc: str) -> list[dict]:
    if os_key in fp.OS_CHOICES:
        rows = [r for r in rows if r["os"] == os_key]
    if px == "none":
        rows = [r for r in rows if not r["proxy_id"]]
    elif px == "has":
        rows = [r for r in rows if r["proxy_id"]]
    elif px == "bad":
        rows = [r for r in rows if r["proxy_status"] == "bad"]
    if re.fullmatch(r"[A-Z]{2}", cc or ""):
        rows = [r for r in rows if (r["proxy_cc"] if r["proxy_id"] else r["last_country"]) == cc]
    return rows
