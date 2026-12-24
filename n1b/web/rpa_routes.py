"""Trang Quy trình (RPA) + Nhiệm vụ."""
from __future__ import annotations

import json
import time
from datetime import datetime

from fastapi import Request
from fastapi.responses import HTMLResponse, RedirectResponse, Response

from .. import db, profiles, rpa


def register(app, render, note, fail, _ids):

    @app.get("/flows", response_class=HTMLResponse)
    def flows_page(request: Request):
        runs = db.q("SELECT r.*, f.name flow_name, p.name pname FROM runs r LEFT JOIN flows f ON f.id=r.flow_id "
                    "LEFT JOIN profiles p ON p.id=r.profile_id ORDER BY r.id DESC LIMIT 40")
        return render(request, "flows.html", "flows", title="Quy trình", rows=rpa.listing(), running=rpa.running(),
                      runs=runs, steps=rpa.STEPS)

    @app.get("/flows/new", response_class=HTMLResponse)
    def flow_new(request: Request):
        return flow_edit(request, "")

    @app.get("/flows/{fid}", response_class=HTMLResponse)
    def flow_edit(request: Request, fid: str = ""):
        f = rpa.get(fid) if fid else None
        if fid and not f:
            return RedirectResponse("/flows", 303)
        return render(request, "flow_edit.html", "flows", title=f["name"] if f else "Quy trình mới", f=f,
                      steps=rpa.STEPS, profs=[p for p in profiles.listing() if p["engine"] in ("chromium", "chrome")])

    @app.post("/flows/save")
    async def flow_save(request: Request):
        form = await request.form()
        try:
            steps = json.loads(str(form.get("steps", "[]")))
        except ValueError:
            return fail("Dữ liệu bước không hợp lệ")
        fid = rpa.save(str(form.get("id", "")) or None, str(form.get("name", "")), steps, str(form.get("notes", "")))
        return Response(headers={"HX-Trigger": json.dumps({"n1b-note": "Đã lưu quy trình", "n1b-flow": fid})})

    @app.post("/flows/{fid}/run")
    async def flow_run(request: Request, fid: str):
        form = await request.form()
        ids = _ids(str(form.get("ids", "")))
        if not ids:
            return fail("Chọn hồ sơ để chạy")
        try:
            rpa.run(fid, ids, int(str(form.get("parallel", "1")) or 1), bool(form.get("close_after")))
        except RuntimeError as e:
            return fail(str(e))
        return note(f"Đang chạy trên {len(ids)} hồ sơ")

    @app.post("/flows/{fid}/stop")
    def flow_stop(fid: str):
        rpa.stop(fid)
        return note("Đang dừng…")

    @app.post("/flows/{fid}/delete")
    def flow_delete(fid: str):
        rpa.delete(fid)
        return Response(headers={"HX-Redirect": "/flows"})

    @app.post("/flows/{fid}/clone")
    def flow_clone(fid: str):
        f = rpa.get(fid)
        if f:
            rpa.save(None, f["name"] + " (bản sao)", f["steps_l"], f["notes"])
        return Response(headers={"HX-Refresh": "true"})

    @app.get("/flows/{fid}/export")
    def flow_export(fid: str):
        f = rpa.get(fid)
        if not f:
            return fail("Không có quy trình này", 404)
        body = json.dumps({"name": f["name"], "steps": f["steps_l"], "notes": f["notes"], "app": "no1tdBrowser"},
                          ensure_ascii=False, indent=1)
        return Response(body, media_type="application/json",
                        headers={"Content-Disposition": f'attachment; filename="quy-trinh-{fid}.json"'})

    @app.post("/flows/import")
    async def flow_import(request: Request):
        form = await request.form()
        up = form.get("file")
        try:
            d = json.loads((await up.read()).decode("utf-8-sig"))
            rpa.save(None, d.get("name", "Quy trình nhập"), d.get("steps", []), d.get("notes", ""))
        except Exception as e:
            return fail(f"File không đúng: {e}")
        return Response(headers={"HX-Refresh": "true"})

    # ---------- nhiệm vụ ----------

    @app.get("/tasks", response_class=HTMLResponse)
    def tasks_page(request: Request, edit: str = ""):
        t = db.one("SELECT * FROM tasks WHERE id=?", (edit,)) if edit else None
        if t:
            t["profiles_l"] = json.loads(t["profiles"] or "[]")
        return render(request, "tasks.html", "tasks", title="Nhiệm vụ", rows=rpa.tasks(), flows=rpa.listing(),
                      profs=[p for p in profiles.listing() if p["engine"] in ("chromium", "chrome")], t=t, edit=edit,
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
        return Response(headers={"HX-Redirect": "/tasks", "HX-Trigger": json.dumps({"n1b-note": "Đã lưu nhiệm vụ"})})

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
            return Response(headers={"HX-Refresh": "true"})
        return fail("Thao tác không hợp lệ")
