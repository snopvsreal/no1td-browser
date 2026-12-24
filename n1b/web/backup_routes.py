"""Cài đặt › Sao lưu."""
from __future__ import annotations

import subprocess
from pathlib import Path

from fastapi import Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import HTMLResponse, PlainTextResponse, Response

from .. import backup
from ..backup import BackupError


def ctx() -> dict:
    return {"bk": {**backup.conf(), "pw": bool(backup.conf()["pw"])}, "job": dict(backup.job)}


def register(app, render, note, fail, tpl):

    def job(request: Request):
        return tpl.TemplateResponse(request, "_backup_job.html", {"job": dict(backup.job)})

    @app.get("/backup/job", response_class=HTMLResponse)
    def job_get(request: Request):
        return job(request)

    @app.post("/backup/start", response_class=HTMLResponse)
    async def start(request: Request):
        f = await request.form()
        if f.get("pw") != f.get("pw2"):
            return fail("Hai lần nhập mật khẩu chưa giống nhau")
        try:
            backup.start(str(f.get("folder") or ""), str(f.get("pw") or ""))
        except BackupError as e:
            return fail(str(e))
        return job(request)

    @app.post("/backup/stop")
    def stop():
        backup.stop()
        return Response(status_code=204)

    @app.post("/backup/auto")
    async def auto(request: Request):
        f, was = await request.form(), backup.conf()["on"]
        try:
            backup.set_auto(bool(f.get("on")), str(f.get("every") or "day"), int(str(f.get("keep") or 0)), str(f.get("folder") or ""), str(f.get("pw") or ""))
        except ValueError:
            return fail("Số bản giữ lại chưa đúng")
        except BackupError as e:
            return fail(str(e))
        return note("Đã lưu" if bool(f.get("on")) == was else "Đã bật tự sao lưu" if f.get("on") else "Đã tắt tự sao lưu")

    @app.post("/backup/auto/pw")
    async def auto_pw(request: Request):
        """Đặt / đổi mật khẩu của bản tự động; on = 1: vừa đặt xong là bật luôn."""
        f, c = await request.form(), backup.conf()
        if not f.get("pw"):
            return fail("Nhập mật khẩu")
        if f.get("pw") != f.get("pw2"):
            return fail("Hai lần nhập chưa giống nhau")
        try:
            backup.set_auto(c["on"] or bool(f.get("on")), c["every"], c["keep"], c["folder"], str(f.get("pw") or ""))
        except BackupError as e:
            return fail(str(e))
        return note("Đã đổi mật khẩu. Các bản cũ vẫn mở bằng mật khẩu trước" if c["pw"] else "Đã bật tự sao lưu" if f.get("on") else "Đã đặt mật khẩu", extra={"n1b-ba": 1})

    @app.post("/backup/inspect", response_class=HTMLResponse)
    async def inspect(request: Request):
        f = await request.form()
        try:
            m = await run_in_threadpool(backup.inspect, Path(str(f.get("path") or "").strip().strip('"')), str(f.get("pw") or ""))
        except BackupError as e:
            return fail(str(e))
        return tpl.TemplateResponse(request, "_backup_see.html", {"m": m})

    @app.post("/backup/restore", response_class=HTMLResponse)
    async def restore(request: Request):
        f = await request.form()
        try:
            backup.start_restore(str(f.get("path") or "").strip().strip('"'), str(f.get("pw") or ""), f.get("mode") == "replace")
        except BackupError as e:
            return fail(str(e))
        return job(request)

    @app.post("/backup/show")
    def show():
        f = backup.job.get("file")
        if f:
            subprocess.Popen(["explorer", "/select,", f])
        return Response(status_code=204)

    @app.post("/backup/pick")
    async def pick(request: Request):
        import webview
        f = await request.form()
        at = Path(str(f.get("at") or "").strip().strip('"') or ".")
        if not webview.windows:
            return fail("Mở app no1tdBrowser để chọn bằng hộp thoại, hoặc gõ đường dẫn vào ô")
        d = at if at.is_dir() else at.parent if at.parent.is_dir() else Path.home()

        def go():
            w = webview.windows[0]
            if f.get("kind") == "dir":
                return w.create_file_dialog(webview.FOLDER_DIALOG, directory=str(d))
            return w.create_file_dialog(webview.OPEN_DIALOG, directory=str(d), file_types=("File sao lưu (*.n1b)", "Mọi file (*.*)"))
        r = await run_in_threadpool(go)
        return PlainTextResponse((r if isinstance(r, str) else r[0]) if r else "")
