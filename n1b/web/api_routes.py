"""REST API v1 (kiểu AdsPower / PolyLogin) + máy chủ MCP (JSON-RPC qua HTTP) cho AI agent.
Chỉ nghe 127.0.0.1; có API key thì phải gửi X-API-Key (middleware ở app.py kiểm cả /mcp)."""
from __future__ import annotations

import json
import time

from fastapi import Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, Response

from .. import __version__, appview, db, fp, leases, notices, profiles, proxies, rpa, updater
from ..engines import EngineError
from ..profiles import ProfileBusy, ProfileError


def _pub(p: dict) -> dict:
    return {"id": p["id"], "name": p["name"], "engine": p["engine"], "os": p["os"], "group": p.get("group_name"),
            "tags": p["tags_l"], "notes": p["notes"], "proxy_id": p["proxy_id"], "running": p.get("running", False),
            "last_run": p["last_run"], "created": p["created"]}


def _start(pid: str, headless: bool = False, robot: bool = True) -> dict:
    if robot:
        profiles._free(pid)                 # 1 việc tự động / hồ sơ một lúc
    s = profiles.open_(pid, headless=headless, robot=robot)
    ep = s.endpoint
    ws = ""
    if ep and s.engine != "firefox":
        try:
            from ..cdp import browser_ws
            ws = browser_ws(ep)
        except Exception:
            ws = ""
    return {"id": pid, "engine": s.engine, "http": ep if ep.startswith("http") else "", "ws": ws or ep}


def _create(d: dict) -> str:
    px = d.get("proxy_id") or ""
    if d.get("proxy"):
        try:
            px = proxies.one(str(d["proxy"]), str(d.get("proxy_type") or "http"))
        except proxies.ProxyError as e:
            raise ProfileError(str(e)) from e
    s = fp.clean({**fp.DEFAULTS, **(d.get("settings") or {})}, str(d.get("engine") or "chromium"))
    return profiles.create(str(d.get("name") or ""), str(d.get("engine") or "chromium"), str(d.get("os") or "windows"),
                           d.get("group_id"), d.get("tags") or [], str(d.get("notes") or ""), px, s,
                           cookies=json.dumps(d["cookies"]) if isinstance(d.get("cookies"), list) else str(d.get("cookies") or ""))


def register(app, ApiError):
    def ok(data=None):
        return {"ok": True, "data": data}

    def bad(e: Exception, code: str = "ERROR"):
        return ApiError(str(e), "PROFILE_BUSY", 409) if isinstance(e, ProfileBusy) else ApiError(str(e), code)

    def need(pid: str) -> dict:
        p = profiles.get(pid)
        if not p or p["deleted_at"]:
            raise ApiError("Không có hồ sơ này", "NOT_FOUND", 404)
        return p

    @app.get("/api/v1/status")
    def a_status():
        return ok({"app": "no1tdBrowser", "version": __version__, "running": len(profiles.running_ids()), "api": 2,
                   "features": ["lease", "show", "notice"], "window": appview.window.get("state", lambda: "none")(),
                   "leases": len(leases.all_()), "updating": updater.job.get("state") == "apply"})

    @app.get("/api/v1/profiles")
    def a_list(q: str = "", group: str = "", tag: str = "", engine: str = "", running: int = 0, page: int = 1, size: int = 100):
        rows = profiles.listing(group, q, "default", "running" if running else "all", tag, engine)
        size = max(1, min(500, size))
        return ok({"total": len(rows), "items": [_pub(r) for r in rows[(page - 1) * size: page * size]]})

    @app.get("/api/v1/profiles/{pid}")
    def a_get(pid: str):
        return ok({**_pub(need(pid)), "running": profiles.is_running(pid), "settings": need(pid)["settings_d"]})

    @app.post("/api/v1/profiles")
    async def a_create(request: Request):
        d = await request.json()

        def make():
            if int(d.get("count") or 1) > 1:
                return {"ids": [_create({**d, "name": f"{d.get('name') or 'Hồ sơ'} {i + 1:02d}"}) for i in range(min(500, int(d["count"])))]}
            return {"id": _create(d)}
        try:
            return ok(await run_in_threadpool(make))
        except (ProfileError, EngineError) as e:
            raise ApiError(str(e))

    @app.put("/api/v1/profiles/{pid}")
    async def a_update(request: Request, pid: str):
        need(pid)
        d = await request.json()
        f = {k: d[k] for k in ("name", "group_id", "tags", "notes", "proxy_id", "pinned", "os") if k in d}
        if "settings" in d:
            f["settings"] = {**fp.merged(need(pid)["settings_d"]), **d["settings"]}
        try:
            await run_in_threadpool(profiles.update, pid, **f)
        except (ProfileError, EngineError) as e:
            raise bad(e)
        return ok()

    @app.delete("/api/v1/profiles/{pid}")
    def a_delete(pid: str, permanent: int = 0):
        need(pid)
        (profiles.purge if permanent else profiles.trash)([pid])
        return ok()

    @app.post("/api/v1/profiles/{pid}/start")
    def a_start(pid: str, headless: int = 0, robot: int = 1):
        need(pid)
        try:
            return ok(_start(pid, bool(headless), bool(robot)))
        except (ProfileError, EngineError) as e:
            raise bad(e, "START_FAILED")

    @app.post("/api/v1/profiles/{pid}/stop")
    def a_stop(pid: str):
        need(pid)
        profiles.close(pid)
        return ok()

    @app.post("/api/v1/profiles/stop-all")
    def a_stop_all():
        return ok({"skipped": profiles.close_all()})

    @app.post("/api/v1/profiles/{pid}/regenerate")
    def a_regen(pid: str):
        need(pid)
        try:
            profiles.regenerate(pid)
        except (ProfileError, EngineError) as e:
            raise bad(e)
        return ok()

    @app.post("/api/v1/profiles/{pid}/cookies")
    async def a_cookies_in(request: Request, pid: str):
        need(pid)
        body = (await request.body()).decode("utf-8-sig")
        try:
            n = profiles.set_pending_cookies(pid, body)
        except Exception as e:
            raise ApiError(str(e))
        return ok({"count": n})

    # ---------------- mượn hồ sơ ----------------

    async def js(request: Request) -> dict:
        try:
            d = json.loads(await request.body() or b"{}")
        except ValueError as e:
            raise ApiError("Dữ liệu gửi không phải JSON đúng", "BAD_REQUEST") from e
        if not isinstance(d, dict):
            raise ApiError("Dữ liệu gửi phải là một đối tượng JSON", "BAD_REQUEST")
        return d

    async def do(fn, *a, **k):
        try:
            return ok(await run_in_threadpool(fn, *a, **k))
        except leases.LeaseGone as e:
            raise ApiError(str(e), "LEASE_GONE", 410) from e
        except (ProfileError, EngineError) as e:
            raise bad(e) from e
        except (ValueError, TypeError) as e:
            raise ApiError("Tham số không đúng kiểu", "BAD_REQUEST") from e

    @app.post("/api/v1/profiles/{pid}/acquire")
    async def a_acquire(request: Request, pid: str):
        """{"app": "tên app", "why": "đang làm gì", "ttl": 90, "pid": tiến trình của app, "view": "hidden | headless | window", "key": "mã tự đặt"}.
        Trả mã lần mượn (lease) và địa chỉ CDP. Gọi renew đều đặn, xong thì release. Đang có người dùng: 409 PROFILE_BUSY."""
        need(pid)
        d = await js(request)
        return await do(lambda: leases.acquire(pid, d.get("app") or "", d.get("why") or "", int(d.get("ttl") or leases.TTL), int(d.get("pid") or 0),
                                               str(d.get("view") or "hidden"), str(d.get("key") or "")))

    @app.post("/api/v1/leases/{lid}/renew")
    async def a_renew(request: Request, lid: str):
        d = await js(request)
        return await do(lambda: leases.renew(lid, int(d.get("ttl") or 0), d.get("why")))

    @app.post("/api/v1/leases/{lid}/release")
    async def a_release(request: Request, lid: str):
        """keep_open: để trình duyệt mở cho người dùng xem tiếp."""
        d = await js(request)
        return await do(leases.release, lid, bool(d.get("keep_open")))

    @app.get("/api/v1/profiles/{pid}/usage")
    def a_usage(pid: str):
        need(pid)
        return ok({"running": profiles.is_running(pid), "viewed": appview.has(pid), "headless": bool(getattr(profiles.session(pid), "headless", False)),
                   "flow": rpa.using(pid), "lease": leases.get(pid)})

    @app.post("/api/v1/profiles/{pid}/show")
    async def a_show(pid: str):
        """Hiện cửa sổ app với tab của hồ sơ này."""
        need(pid)
        return await do(appview.show, pid)

    @app.post("/api/v1/profiles/{pid}/notice")
    async def a_notice(request: Request, pid: str):
        """Dải thông báo trên đầu tab: {"id": "main", "text", "detail", "app", "level": "info | warn | ok | err", "buttons": [{"id", "label"}], "ttl": 600, "lease"}.
        Cùng id thì thay, text rỗng thì gỡ. shown = false: hồ sơ không mở trong app nên người dùng chưa thấy."""
        need(pid)
        d = await js(request)
        return await do(notices.put, pid, d)

    @app.get("/api/v1/profiles/{pid}/notice")
    async def a_notice_get(pid: str, id: str = "main", wait: float = 0):
        """Nút người dùng vừa bấm (null = chưa bấm). wait: chờ tối đa bao nhiêu giây, không quá 25."""
        need(pid)
        return ok(await notices.wait(pid, id, wait))

    @app.get("/api/v1/flows")
    def a_flows():
        return {"ok": True, "data": [{"id": f["id"], "name": f["name"], "nodes": f["count"], "updated": f["updated"]} for f in rpa.listing()]}

    @app.post("/api/v1/flows/{fid}/run")
    async def a_flow_run(request: Request, fid: str):
        """{"profiles": [mã…], "data": {…}, "parallel": 1, "close_after": true} — data vào $trigger và ghi đè biến cùng tên."""
        try:
            d = await request.json()
            ids = [str(x) for x in d.get("profiles") or [] if profiles.get(str(x))]
            data, par = d.get("data") or {}, int(d.get("parallel") or 1)
        except (ValueError, TypeError, AttributeError) as e:
            raise ApiError("Dữ liệu gửi không phải JSON đúng", "BAD_REQUEST") from e
        if not ids or not isinstance(data, dict):
            raise ApiError("Cần profiles (mã hồ sơ) và data là một đối tượng", "BAD_REQUEST")
        try:
            rid = await run_in_threadpool(rpa.run, fid, ids, par, bool(d.get("close_after")), "", None, {"trigger": data})
        except RuntimeError as e:
            raise ApiError(str(e), "RUN_FAILED") from e
        return {"ok": True, "data": {"run": rid}}

    @app.get("/api/v1/runs/{rid}")
    def a_run(rid: int):
        r = rpa.record(rid)
        if not r:
            raise ApiError("Không có lần chạy này", "NOT_FOUND", 404)
        return {"ok": True, "data": {k: v for k, v in r.items() if k != "graph"}}

    @app.get("/api/v1/groups")
    def a_groups():
        return ok(db.q("SELECT id, name FROM groups ORDER BY name"))

    @app.get("/api/v1/proxies")
    def a_proxies():
        return ok([{k: r[k] for k in ("id", "label", "kind", "scheme", "status", "ip", "country", "ms", "used_by")}
                   | {"host": proxies.host_port(r["url"])} for r in proxies.listing()])

    @app.post("/api/v1/proxies")
    async def a_proxy_add(request: Request):
        d = await request.json()
        added, bad = proxies.add_bulk(str(d.get("text") or d.get("proxy") or ""), str(d.get("type") or "http"),
                                      "skip" if d.get("skip_duplicates", True) else "keep", str(d.get("label") or ""))
        return ok({"ids": added, "errors": bad})

    # ---------------- MCP ----------------
    TOOLS = [
        {"name": "list_profiles", "description": "Liệt kê hồ sơ trình duyệt antidetect (lọc theo từ khoá / nhóm / thẻ).",
         "inputSchema": {"type": "object", "properties": {"query": {"type": "string"}, "tag": {"type": "string"},
                                                          "running_only": {"type": "boolean"}}}},
        {"name": "create_profile", "description": "Tạo hồ sơ mới. engine: chromium | firefox | chrome (Chrome gốc, chỉ windows, không proxy); os: windows | macos | linux | android; proxy: host:port:user:pass.",
         "inputSchema": {"type": "object", "properties": {"name": {"type": "string"}, "engine": {"type": "string"},
                                                          "os": {"type": "string"}, "proxy": {"type": "string"},
                                                          "tags": {"type": "array", "items": {"type": "string"}}}}},
        {"name": "start_profile", "description": "Mở hồ sơ. Trả về địa chỉ CDP (ws) để điều khiển bằng Playwright / Puppeteer.",
         "inputSchema": {"type": "object", "properties": {"id": {"type": "string"}, "headless": {"type": "boolean"}}, "required": ["id"]}},
        {"name": "stop_profile", "description": "Đóng hồ sơ đang mở.",
         "inputSchema": {"type": "object", "properties": {"id": {"type": "string"}}, "required": ["id"]}},
        {"name": "list_proxies", "description": "Liệt kê proxy đã lưu và trạng thái kiểm tra.",
         "inputSchema": {"type": "object", "properties": {}}},
    ]

    def call(name: str, a: dict):
        if name == "list_profiles":
            rows = profiles.listing("", a.get("query", ""), "default", "running" if a.get("running_only") else "all", a.get("tag", ""))
            return [_pub(r) for r in rows[:200]]
        if name == "create_profile":
            return {"id": _create(a)}
        if name == "start_profile":
            need(a.get("id", ""))
            return _start(a["id"], bool(a.get("headless")))
        if name == "stop_profile":
            need(a.get("id", ""))
            profiles.close(a["id"])
            return {"stopped": True}
        if name == "list_proxies":
            return a_proxies()["data"]
        raise ApiError(f"Không có công cụ {name}", "NO_TOOL")

    @app.post("/mcp")
    async def mcp(request: Request):
        api = db.get("api", {"enabled": True})
        if not api.get("enabled", True):
            return JSONResponse({"error": "API đang tắt"}, 403)
        key = api.get("key") or ""
        import hmac
        if key and not hmac.compare_digest((request.headers.get("x-api-key") or "").encode(), key.encode()):
            return JSONResponse({"error": "Sai API key"}, 401)
        msg = await request.json()
        if isinstance(msg, list):
            out = [r for r in [await _one(m) for m in msg] if r]
            return JSONResponse(out) if out else Response(status_code=202)
        r = await _one(msg)
        return JSONResponse(r) if r else Response(status_code=202)

    async def _one(m: dict):
        mid, method, params = m.get("id"), m.get("method", ""), m.get("params") or {}
        if mid is None:
            return None
        try:
            if method == "initialize":
                res = {"protocolVersion": params.get("protocolVersion") or "2025-06-18",
                       "capabilities": {"tools": {}}, "serverInfo": {"name": "no1tdBrowser", "version": __version__}}
            elif method == "tools/list":
                res = {"tools": TOOLS}
            elif method == "tools/call":
                data = await run_in_threadpool(call, params.get("name", ""), params.get("arguments") or {})
                res = {"content": [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}]}
            elif method == "ping":
                res = {}
            else:
                return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": "Không hỗ trợ"}}
            return {"jsonrpc": "2.0", "id": mid, "result": res}
        except (ApiError, ProfileError, EngineError) as e:
            return {"jsonrpc": "2.0", "id": mid, "result": {"isError": True, "content": [{"type": "text", "text": getattr(e, "msg", str(e))}]}}
