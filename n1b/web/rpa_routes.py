"""Trang Quy trình (sơ đồ khối) + Nhiệm vụ."""
from __future__ import annotations

import json
import os
import time
from datetime import datetime

from fastapi import Form, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response

from .. import accounts, db, paths, profiles, rpa
from ..flow import expr, graph as fg, nodes, picker, recorder
from ..flow.runner import FILES


def register(app, render, note, fail, _ids, tpl, go):

    def usable() -> list[dict]:
        return [p for p in profiles.listing() if p["engine"] in ("chromium", "chrome")]

    async def body(request: Request) -> dict:
        try:
            d = await request.json()
        except ValueError:
            d = None
        return d if isinstance(d, dict) else {}

    @app.get("/flows", response_class=HTMLResponse)
    def flows_page(request: Request):
        runs = db.q("SELECT r.*, f.name flow_name, p.name pname FROM runs r LEFT JOIN flows f ON f.id=r.flow_id "
                    "LEFT JOIN profiles p ON p.id=r.profile_id ORDER BY r.id DESC LIMIT 40")
        rows = rpa.listing()
        last = {r["flow_id"]: r for r in db.q("SELECT * FROM runs WHERE id IN (SELECT MAX(id) FROM runs GROUP BY flow_id)")}
        plan = {}
        for t in db.q("SELECT flow_id, MIN(next_run) n FROM tasks WHERE enabled=1 AND next_run IS NOT NULL GROUP BY flow_id"):
            plan[t["flow_id"]] = t["n"]
        return render(request, "flows.html", "flows", title="Quy trình", rows=rows, running=rpa.running(), runs=runs, last=last, plan=plan,
                      tpls={k: v[0] for k, v in fg.templates().items()})

    @app.get("/flows/new", response_class=HTMLResponse)
    def flow_new(request: Request, t: str = ""):
        return flow_edit(request, "", t=t)

    @app.get("/flows/{fid}", response_class=HTMLResponse)
    def flow_edit(request: Request, fid: str = "", run: str = "", t: str = ""):
        f = rpa.get(fid) if fid else None
        if fid and not f:
            return RedirectResponse("/flows", 303)
        tp = fg.templates().get(t)
        g = f["graph"] if f else tp[1] if tp else fg.empty()
        data = {"id": f["id"] if f else "", "name": f["name"] if f else tp[0] if tp else "Quy trình mới", "graph": g, "run": run,
                "defs": nodes.public(), "funcs": sorted(expr.FUNCS), "problems": fg.problems(g),
                "profiles": [{"id": p["id"], "name": p["name"], "running": p["running"]} for p in usable()],
                "flows": [{"id": x["id"], "name": x["name"]} for x in rpa.listing() if x["id"] != fid]}
        return render(request, "flow_edit.html", "flows", title=data["name"], fname=data["name"],
                      blob=json.dumps(data, ensure_ascii=False).replace("<", "\\u003c"))      # tojson của Jinja xếp lại thứ tự khoá

    @app.post("/flows/save")
    async def flow_save(request: Request):
        d = await body(request)
        g = fg.clean(d.get("graph"))
        fid = await run_in_threadpool(rpa.save, str(d.get("id") or "") or None, str(d.get("name") or ""), g)
        return {"id": fid, "problems": fg.problems(g)}

    @app.post("/flows/check")
    async def flow_check(request: Request):
        return fg.problems(fg.clean((await body(request)).get("graph")))

    @app.post("/flows/test")
    async def flow_test(request: Request):
        """Chạy thử sơ đồ đang soạn trên 1 hồ sơ."""
        d = await body(request)
        pid = str(d.get("profile") or "")
        if not profiles.valid_id(pid) or not profiles.get(pid):
            return fail("Chọn hồ sơ để chạy thử")
        trig = d.get("trigger") if isinstance(d.get("trigger"), dict) else None
        try:
            rid = await run_in_threadpool(rpa.run, str(d.get("id") or ""), [pid], 1, False, "", d.get("graph"),
                                          {"test": True, "until": str(d.get("until") or ""), "node": str(d.get("node") or ""), "trigger": trig})
        except RuntimeError as e:
            return fail(str(e))
        return {"run": int(rid) if rid else 0, "key": str(d.get("id") or "") or "nhap"}

    @app.get("/flows/runs/{rid}")
    def flow_run_get(rid: int, since: float = 0):
        r = rpa.record(rid, since)
        return JSONResponse(r) if r else fail("Lần chạy này không còn dữ liệu", 404)

    @app.get("/flows/{fid}/runs")
    def flow_runs(fid: str):
        rows = db.q("SELECT r.id, r.started, r.ended, r.status, r.msg, r.steps, r.test, p.name pname FROM runs r LEFT JOIN profiles p ON p.id=r.profile_id "
                    "WHERE r.flow_id=? ORDER BY r.id DESC LIMIT 100", (fid,))
        have = {f.stem for f in (paths.DATA / "runs").glob("*.json")} if (paths.DATA / "runs").is_dir() else set()
        return [{**r, "when": datetime.fromtimestamp(r["started"]).strftime("%d/%m %H:%M:%S"), "kept": str(r["id"]) in have or r["status"] == "running"} for r in rows]

    @app.get("/flows/{fid}/versions")
    def flow_vers(fid: str):
        return [{"id": v["id"], "name": v["name"], "when": datetime.fromtimestamp(v["at"]).strftime("%d/%m/%Y %H:%M")} for v in rpa.versions(fid)]

    @app.get("/flows/{fid}/versions/{vid}")
    def flow_ver(fid: str, vid: int):
        g = rpa.version(fid, vid)
        return JSONResponse(g) if g else fail("Không còn bản này", 404)

    @app.post("/flows/expr")
    async def flow_expr(request: Request):
        """Xem trước giá trị của 1 ô có {{ }} bằng dữ liệu lần chạy thử gần nhất."""
        d = await body(request)
        last = rpa._last.get(str(d.get("id") or "") or "nhap") or {}
        p = profiles.get(str(d.get("profile") or "")) if profiles.valid_id(str(d.get("profile") or "")) else None
        prof = {"name": p["name"] if p else "Hồ sơ", "id": p["id"] if p else "", "notes": (p or {}).get("notes") or "", "tags": (p or {}).get("tags_l") or []}
        out = d.get("out") if isinstance(d.get("out"), dict) else {}
        vs = d.get("vars") if isinstance(d.get("vars"), dict) else {}
        sc = {"json": d.get("json"), "vars": {**vs, **last.get("vars", {})}, "node": {**out, **last.get("out", {})}, "profile": prof,
              "item": d.get("item"), "index": 0, "run": {"index": 0, "total": 1, "id": 0}, "trigger": {}, "now": time.time(), "legacy": {k: prof[k] for k in ("name", "id", "notes")}, **accounts.scope(prof["id"], preview=True)}
        try:
            v = expr.text(expr.render(str(d.get("text") or ""), sc))
            for x in last.get("secrets", []):
                v = v.replace(x, "••••")
            return {"value": v[:2000]}
        except expr.ExprError as e:
            return {"error": str(e)}

    @app.post("/flows/pick")
    async def flow_pick(request: Request):
        d = await body(request)
        pid = str(d.get("profile") or "")
        p = profiles.get(pid) if profiles.valid_id(pid) else None
        if not p:
            return fail("Chọn hồ sơ trước")

        def go():
            if not profiles.is_running(pid):
                profiles.open_(pid, robot=True)
                time.sleep(1.5)
            return picker.pick(pid, rpa._tabs.get(pid, ""))
        try:
            return JSONResponse(await run_in_threadpool(go))
        except Exception as e:
            return fail(str(e))

    @app.post("/flows/pick/stop")
    def flow_pick_stop():
        picker.stop()
        return Response(status_code=204)

    @app.post("/flows/rec/start")
    async def rec_start(request: Request):
        d = await body(request)
        pid = str(d.get("profile") or "")
        p = profiles.get(pid) if profiles.valid_id(pid) else None
        if not p:
            return fail("Chọn hồ sơ để ghi")

        def go():
            picker.stop()
            if not profiles.is_running(pid):
                profiles.open_(pid, robot=True)
                time.sleep(1.5)
            recorder.start(pid)
        try:
            await run_in_threadpool(go)
        except Exception as e:
            return fail(str(e))
        db.log("Bắt đầu ghi thao tác", profile_id=pid)
        return {"ok": True}

    @app.get("/flows/rec/{pid}")
    def rec_get(pid: str):
        r = recorder.get(pid)
        if not r:
            return {"on": False, "steps": [], "warn": []}
        return {"on": r.on and r.c.alive, "steps": r.show(), "warn": r.warn[:3]}

    @app.post("/flows/rec/{pid}/drop")
    async def rec_drop(request: Request, pid: str):
        r, i = recorder.get(pid), (await body(request)).get("i")
        if r and isinstance(i, int):
            r.drop(i)
        return Response(status_code=204)

    @app.post("/flows/rec/{pid}/stop")
    async def rec_stop(request: Request, pid: str):
        """Dừng ghi, trả các khối. {"drop": true} = bỏ hết."""
        keep = not (await body(request)).get("drop")
        r = await run_in_threadpool(recorder.finish, pid)
        if not r or not keep:
            return {"nodes": [], "need": ""}
        return {"nodes": r.nodes(), "need": r.missing(), "warn": r.warn[:3]}

    @app.get("/flows/file/{kind}/{name}")
    def flow_file(kind: str, name: str):
        base = {"files": FILES, "runs": paths.DATA / "runs"}.get(kind)
        f = (base / name).resolve() if base else None
        if not f or f.parent != base.resolve() or not f.is_file() or f.suffix.lower() not in (".png", ".jpg"):
            return fail("Không có ảnh này", 404)
        return FileResponse(f)

    @app.post("/flows/folder")
    def flow_folder():
        FILES.mkdir(exist_ok=True)
        os.startfile(FILES)
        return Response(status_code=204)

    @app.post("/flows/{fid}/run")
    async def flow_run(request: Request, fid: str):
        form = await request.form()
        ids = _ids(str(form.get("ids", "")))
        if not ids:
            return fail("Chọn hồ sơ để chạy")
        try:
            par = int(str(form.get("parallel", "1")) or 1)
            await run_in_threadpool(rpa.run, fid, ids, par, bool(form.get("close_after")))
        except (RuntimeError, ValueError) as e:
            return fail(str(e))
        return note(f"Đang chạy trên {len(ids)} hồ sơ")

    @app.post("/flows/{fid}/stop")
    def flow_stop(fid: str):
        rpa.stop(fid)
        return note("Đang dừng…")

    @app.post("/flows/{fid}/delete")
    def flow_delete(fid: str):
        rpa.delete(fid)
        return go("/flows", "Đã xoá quy trình")

    @app.post("/flows/{fid}/clone")
    def flow_clone(fid: str):
        f = rpa.get(fid)
        if not f:
            return fail("Không có quy trình này", 404)
        return go("/flows/" + rpa.save(None, f["name"] + " (bản sao)", f["graph"], f["notes"]), "Đã nhân bản")

    @app.get("/flows/{fid}/export")
    def flow_export(fid: str):
        f = rpa.get(fid)
        if not f:
            return fail("Không có quy trình này", 404)
        out = json.dumps({"app": "no1tdBrowser", "kind": "flow", "name": f["name"], "notes": f["notes"], "graph": fg.public(f["graph"])}, ensure_ascii=False, indent=1)
        return Response(out, media_type="application/json", headers={"Content-Disposition": f'attachment; filename="quy-trinh-{fid}.json"'})

    @app.post("/flows/import")
    async def flow_import(request: Request):
        form = await request.form()
        up = form.get("file")
        try:
            d = json.loads((await up.read()).decode("utf-8-sig"))
            g = fg.clean(d["graph"]) if isinstance(d.get("graph"), dict) else fg.from_steps(rpa.clean_steps(d.get("steps")))
            if len(g["nodes"]) < 2:
                return fail("File không có khối nào")
            fid = rpa.save(None, str(d.get("name") or "Quy trình nhập"), g, str(d.get("notes") or ""))
        except Exception as e:
            return fail(f"File không đúng: {e}")
        r = fg.risky(g)
        msg = "Đã nhập quy trình" + (f". Có khối {', '.join(r)}: xem kỹ trước khi chạy file của người khác" if r else "")
        return go(f"/flows/{fid}", msg)

    # ---------- nhiệm vụ ----------

    # ---------- quy trình của 1 hồ sơ (mục Quy trình ở thông tin hồ sơ) ----------

    def able(pid: str) -> dict | None:
        p = profiles.get(pid)
        return p if p and not p["deleted_at"] and p["engine"] in ("chromium", "chrome") else None

    def run_on(pid: str, fid: str, close_after: bool):
        if rpa.using(pid):
            return fail("Hồ sơ này đang chạy một quy trình khác")
        try:
            rpa.run(fid, [pid], 1, close_after, opts={"key": f"{fid}:{pid}"})
        except RuntimeError as e:
            return fail(str(e))
        return note("Đang chạy quy trình", extra={"n1b-pane": 1})

    @app.get("/profiles/{pid}/flows", response_class=HTMLResponse)
    def pflow_form(request: Request, pid: str):
        p = able(pid)
        return tpl.TemplateResponse(request, "_pflow.html", {"p": p, "flows": rpa.listing()}) if p else fail("Hồ sơ này không chạy được quy trình", 404)

    @app.post("/profiles/{pid}/flows")
    async def pflow_add(request: Request, pid: str):
        p, form = able(pid), await request.form()
        flow, sch, every, at = rpa.get(str(form.get("flow_id", ""))), str(form.get("schedule", "now")), 0, None
        if not p:
            return fail("Hồ sơ này không chạy được quy trình", 404)
        if not flow:
            return fail("Chọn quy trình")
        if sch == "now":
            return await run_in_threadpool(run_on, pid, flow["id"], bool(form.get("close_after")))
        try:
            if sch == "once":
                at = datetime.strptime(str(form.get("at", "")), "%Y-%m-%dT%H:%M").timestamp()
                if at < time.time() - 60:
                    return fail("Giờ này đã qua, chọn giờ khác")
            elif sch == "daily":
                h = datetime.strptime(str(form.get("time", "")), "%H:%M")
                at = datetime.now().replace(hour=h.hour, minute=h.minute, second=0, microsecond=0).timestamp()
            elif sch == "every":
                every = int(str(form.get("every_min", "")))
                if not 1 <= every <= 10080:
                    raise ValueError
            else:
                return fail("Chọn lúc chạy")
        except ValueError:
            return fail("Nhập số phút từ 1 đến 10080" if sch == "every" else "Chọn giờ chạy")
        rpa.save_task(None, f"{flow['name']} · {p['name']}", flow["id"], [pid], sch, at, every, 1, bool(form.get("close_after")))
        return note("Đã lưu lịch", extra={"n1b-pane": 1})

    @app.post("/profiles/{pid}/flows/{act}")
    def pflow_act(pid: str, act: str, tid: str = Form(""), key: str = Form("")):
        if act == "stop":
            for x in rpa.on_profile(pid):
                if x["key"] == key:
                    rpa.stop(key)
                    return note("Đang dừng…", extra={"n1b-pane": 1})
            return fail("Quy trình này đã dừng")
        t = next((x for x in rpa.of_profile(pid) if x["id"] == tid), None)
        if not t or not able(pid):
            return fail("Không có nhiệm vụ này", 404)
        if act == "run":                      # chỉ chạy trên hồ sơ đang xem, kể cả khi nhiệm vụ có nhiều hồ sơ
            return run_on(pid, t["flow_id"], bool(t["close_after"]))
        if act == "toggle" and len(t["profiles_l"]) == 1:
            on = not t["enabled"]
            nxt = rpa._next(t["schedule"], t["at"], t["every_min"], t["last_run"]) if on else t["next_run"]
            db.ex("UPDATE tasks SET enabled=?, next_run=? WHERE id=?", (int(on), nxt, tid))
            return note("Đã bật" if on else "Đã tắt", extra={"n1b-pane": 1})
        if act == "remove":
            left = [i for i in t["profiles_l"] if i != pid]
            db.ex("UPDATE tasks SET profiles=? WHERE id=?", (json.dumps(left), tid)) if left else db.ex("DELETE FROM tasks WHERE id=?", (tid,))
            return note("Đã bỏ khỏi hồ sơ này", extra={"n1b-pane": 1})
        return fail("Thao tác không hợp lệ")

    @app.get("/tasks", response_class=HTMLResponse)
    def tasks_page(request: Request, edit: str = "", flow: str = ""):
        t = db.one("SELECT * FROM tasks WHERE id=?", (edit,)) if edit else None
        if t:
            t["profiles_l"] = json.loads(t["profiles"] or "[]")
            flow = t["flow_id"]
        return render(request, "tasks.html", "tasks", title="Nhiệm vụ", rows=rpa.tasks(), flows=rpa.listing(),
                      profs=usable(), t=t, edit=edit, flow=flow,
                      live_url="/tasks")

    @app.post("/tasks/save")
    async def task_save(request: Request):
        form = await request.form()
        if not rpa.get(str(form.get("flow_id", ""))):
            return fail("Chọn quy trình")
        at = None
        if form.get("at"):
            try:
                at = datetime.strptime(str(form.get("at")), "%Y-%m-%dT%H:%M").timestamp()
            except ValueError:
                return fail("Giờ không hợp lệ")
        try:
            every = int(str(form.get("every_min", "0")) or 0)
            par = int(str(form.get("parallel", "1")) or 1)
        except ValueError:
            return fail("Số không hợp lệ")
        ids = [i for i in form.getlist("pid") if profiles.valid_id(str(i))]
        if not ids:
            return fail("Chọn ít nhất 1 hồ sơ")
        if form.get("schedule") in ("once", "daily") and not at:
            return fail("Chọn giờ chạy")
        rpa.save_task(str(form.get("id", "")) or None, str(form.get("name", "")), str(form.get("flow_id")), ids,
                      str(form.get("schedule", "once")), at, every, par, bool(form.get("close_after")))
        return go("/tasks", "Đã lưu nhiệm vụ")

    @app.post("/tasks/{tid}/{act}")
    def task_act(tid: str, act: str):
        t = db.one("SELECT * FROM tasks WHERE id=?", (tid,))
        if not t:
            return fail("Không có nhiệm vụ này", 404)
        if act == "run":
            try:
                rpa.run_task(tid)
            except RuntimeError as e:
                return fail(str(e))
            return note("Đang chạy nhiệm vụ")
        if act == "stop":
            rpa.stop(tid)
            return note("Đang dừng…")
        if act == "toggle":
            db.ex("UPDATE tasks SET enabled=? WHERE id=?", (0 if t["enabled"] else 1, tid))
            return note("Đã tắt" if t["enabled"] else "Đã bật")
        if act == "delete":
            db.ex("DELETE FROM tasks WHERE id=?", (tid,))
            return go("", "Đã xoá nhiệm vụ")
        return fail("Thao tác không hợp lệ")
