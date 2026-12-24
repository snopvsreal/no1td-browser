"""Trang Tài khoản: kho tên đăng nhập, mật khẩu, mã 2FA. Mật khẩu không bao giờ gửi xuống trang: chép = máy chủ đặt clipboard."""
from __future__ import annotations

import json
import re

from fastapi import Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import HTMLResponse, JSONResponse, Response

from .. import accounts, appview, db, profiles, secretbox
from ..accounts import AccountError
from ..profiles import ProfileError


def register(app, render, note, fail, tpl):

    def ids_of(v) -> list[str]:
        return [x for x in re.split(r"[,\s]+", str(v or "")) if re.fullmatch(r"[0-9a-f]{16}", x)]

    @app.get("/accounts", response_class=HTMLResponse)
    def page(request: Request, q: str = "", loose: str = "", site: str = ""):
        rows = accounts.listing(q.strip(), loose=bool(loose))
        if site:
            rows = [r for r in rows if r["site"] == site]
        sites = db.q("SELECT site, COUNT(*) n FROM accounts GROUP BY site ORDER BY n DESC, site")
        cnt = {"all": sum(s["n"] for s in sites), "loose": len(accounts.listing(loose=True))}
        return render(request, "accounts.html", "accounts", title="Tài khoản", rows=rows, q=q, loose=loose, site=site, sites=sites, cnt=cnt,
                      groups=db.q("SELECT * FROM groups ORDER BY name"), live_url="/accounts" + (f"?{request.url.query}" if request.url.query else ""))

    @app.get("/accounts/form", response_class=HTMLResponse)
    def form(request: Request, id: str = "", profile: str = ""):
        a = accounts.get(id) if id else None
        return tpl.TemplateResponse(request, "_acc_form.html", {
            "a": a, "pid": a["profile_id"] if a else profile,
            "sites": [r["site"] for r in db.q("SELECT DISTINCT site FROM accounts ORDER BY site")],
            "profs": db.q("SELECT id, name FROM profiles WHERE deleted_at IS NULL ORDER BY pinned DESC, seq DESC")})

    @app.post("/accounts/save")
    async def save(request: Request):
        f = await request.form()
        aid = str(f.get("id") or "")
        old = accounts.get(aid) if aid else None
        if aid and not old:
            return fail("Không có tài khoản này", 404)
        pw, otp = str(f.get("password") or ""), str(f.get("otp") or "")
        try:                                # đang sửa mà để trống = giữ như cũ, có ô Xoá riêng
            await run_in_threadpool(accounts.save, aid or None, str(f.get("site") or ""), str(f.get("username") or ""),
                                    pw if pw or not old or f.get("pw_clear") else None, otp if otp or not old or f.get("otp_clear") else None,
                                    str(f.get("profile_id") or ""), str(f.get("notes") or ""))
        except (AccountError, secretbox.SecretError) as e:
            return fail(str(e))
        return note("Đã lưu tài khoản", extra={"n1b-pane": ""})

    @app.post("/accounts/import")
    async def bulk(request: Request):
        f = await request.form()
        try:
            n, m = await run_in_threadpool(accounts.add_bulk, str(f.get("site") or ""), str(f.get("text") or ""), bool(f.get("assign")), str(f.get("group") or ""))
        except (AccountError, secretbox.SecretError) as e:
            return fail(str(e))
        return note(f"Đã thêm {n} tài khoản" + (f", gắn {m} vào hồ sơ" if f.get("assign") else ""))

    @app.post("/accounts/delete")
    async def delete(request: Request):
        n = accounts.delete(ids_of((await request.form()).get("ids")))
        return note(f"Đã xoá {n} tài khoản", extra={"n1b-unsel": "", "n1b-pane": ""})

    @app.post("/accounts/codes")
    async def codes(request: Request):
        out = {}
        for i in ids_of((await request.form()).get("ids"))[:200]:
            try:
                c, left = accounts.code(i)
                out[i] = {"code": c, "left": left}
            except AccountError:
                out[i] = None
        return JSONResponse(out)

    @app.post("/accounts/{aid}/copy/{what}")
    def copy(aid: str, what: str):
        a = accounts.get(aid)
        if not a:
            return fail("Không có tài khoản này", 404)
        try:
            v = {"user": lambda: a["username"], "password": lambda: accounts.secret(aid)["password"], "code": lambda: accounts.code(aid)[0]}[what]()
            if not v:
                return fail("Tài khoản này chưa có mật khẩu")
            secretbox.copy(v)
        except KeyError:
            return fail("Thao tác không hợp lệ")
        except (AccountError, secretbox.SecretError) as e:
            return fail(str(e))
        return note({"user": "Đã chép tên đăng nhập", "password": "Đã chép mật khẩu, tự xoá sau 45 giây", "code": "Đã chép mã 2FA"}[what])

    @app.post("/accounts/{aid}/fill")
    def fill(aid: str):
        try:
            a = accounts.get(aid)
            p = profiles.get(a["profile_id"]) if a and a["profile_id"] else None
            if p and p["engine"] != "chromium" and not profiles.endpoint(p["id"]):
                return fail("Điền tự động chỉ dùng được với hồ sơ no1tdChromium. Dùng nút chép với hồ sơ này")
            if p and not profiles.is_running(p["id"]):
                if appview.wanted(p):           # mở trong app: tab mở xong thì giao diện gọi lại đường này
                    x = appview.trigger([p])
                    x["n1b-bv"][0]["then"] = f"/accounts/{aid}/fill"
                    return note("", extra=x)
                profiles.open_(p["id"])
            return note(accounts.fill(aid))
        except (AccountError, ProfileError) as e:
            return fail(str(e))
        except Exception as e:
            return fail(f"Không điền được: {type(e).__name__}")
