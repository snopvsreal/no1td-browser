"""Gán proxy cho hồ sơ: hộp gán hàng loạt (xem trước từng cặp), nút Đổi proxy ở ô trình duyệt không mở được."""
from __future__ import annotations

from fastapi import Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import HTMLResponse, JSONResponse

from .. import appview, db, profiles, proxies


def plan(form, ids: list[str]) -> dict:
    """Ghép hồ sơ với proxy, CHƯA ghi gì. Mỗi proxy một hồ sơ; dùng chung chỉ khi người dùng tích.
    Dòng sai vẫn giữ chỗ của nó: sửa xong thì các cặp khác không đổi."""
    if form.get("src") == "store":
        lines = [{**x, "err": "", "dup": 0} for x in (proxies.get(str(v)) for v in form.getlist("pick")) if x]
    else:
        lines = [{**r, **(proxies.known(r["url"]) or {})} if not r["err"] else r
                 for r in proxies.parse(str(form.get("text", "")), str(form.get("scheme", "http")))]
    bad = [r for r in lines if r["err"] or r["dup"]]
    ps = [p for p in map(profiles.get, ids) if p and not p["deleted_at"]]
    need = [p for p in ps if p["engine"] != "chrome"]
    share, rows, k = bool(form.get("share")), [], 0
    for p in ps:
        r = {"p": p, "x": None, "name": "", "note": "", "kind": ""}
        rows.append(r)
        if p["engine"] == "chrome":
            r["note"] = "Chrome gốc không dùng proxy"
        elif lines and (k < len(lines) or share and not bad):
            x = lines[k % len(lines)]
            k += 1
            if x["err"] or x["dup"]:
                r.update(kind="bad", note=f"Dòng {x['line']}: {x['err'] or 'trùng dòng ' + str(x['dup'])}")
                continue
            r.update(x=x, name=proxies.name(x))
        elif lines:
            r["note"] = "Giữ proxy đang có" if p["proxy_id"] else "Vẫn không proxy"
    moved, who, first = {r["p"]["id"] for r in rows if r["x"]}, {}, {}
    mine = {p["id"] for p in ps}
    for q in db.q("SELECT id, name, proxy_id FROM profiles WHERE deleted_at IS NULL AND proxy_id != ''"):
        if q["id"] not in moved:                 # kể cả hồ sơ đang chọn mà giữ proxy cũ, nêu tên hồ sơ đó trước
            who.setdefault(q["proxy_id"], []).insert(0 if q["id"] in mine else 9999, q["name"])
    for r in rows:
        if x := r["x"]:
            key, other = x.get("id") or x["url"], who.get(x.get("id"), [])
            if key in first:
                r.update(kind="warn", note=f"chung với {first[key]}")
            elif other:
                r.update(kind="warn", note=f"chung với {other[0]}" + (f" và {len(other) - 1} hồ sơ nữa" if len(other) > 1 else ""))
            elif x.get("status") == "bad":
                r.update(kind="warn", note="lần kiểm tra trước bị lỗi")
            first.setdefault(key, r["p"]["name"])
    good = len(lines) - len(bad)
    late = [r for r in bad if lines.index(r) >= len(need)]       # dòng sai nằm ngoài số hồ sơ: vẫn phải thấy
    return {"rows": rows, "bad": bad, "late": late, "good": good, "need": len(need), "lines": lines, "share": share,
            "n": sum(bool(r["x"]) for r in rows), "extra": max(0, good - len(need))}


def assign(form, ids: list[str]) -> str:
    """Ghi theo đúng bản xem trước. Còn dòng sai thì không ghi gì. Trả câu báo."""
    p = plan(form, ids)
    if p["bad"]:
        b = p["bad"][0]
        raise proxies.ProxyError(f"Dòng {b['line']}: {b['err'] or 'trùng dòng ' + str(b['dup'])}. Chưa gán proxy nào")
    if not p["n"]:
        raise proxies.ProxyError("Chưa có proxy nào để gán" if p["need"] else "Chrome gốc không dùng proxy")
    got = dict(zip([x["url"] for x in p["lines"]], proxies.keep(p["lines"]))) if form.get("src") != "store" else {}
    run, live = profiles.running_ids(), 0
    for r in p["rows"]:
        if r["x"]:
            profiles.update(r["p"]["id"], proxy_id=r["x"].get("id") or got[r["x"]["url"]])
            live += r["p"]["id"] in run
    used = len({r["x"].get("id") or r["x"]["url"] for r in p["rows"] if r["x"]})
    left = p["need"] - p["n"]
    return (f"Đã gán {used} proxy cho {p['n']} hồ sơ" + (", có hồ sơ dùng chung" if used < p["n"] else "")
            + (f", {left} hồ sơ giữ như cũ" if left else "") + (f". {live} hồ sơ đang chạy đổi từ lần mở sau" if live else ""))


def register(app, fail, note, tpl, ids_of):

    @app.post("/profiles/dlg/proxy/plan", response_class=HTMLResponse)
    async def px_plan(request: Request):
        form = await request.form()
        return tpl.TemplateResponse(request, "_pxplan.html", {**plan(form, ids_of(str(form.get("ids", ""))))})

    @app.get("/profiles/{pid}/px", response_class=HTMLResponse)
    def px_pick(request: Request, pid: str):
        p = profiles.get(pid)
        return tpl.TemplateResponse(request, "_pxpick.html", {"p": p, "pxs": proxies.choices()}) if p else fail("Không có hồ sơ này", 404)

    @app.post("/profiles/{pid}/px")
    async def px_set(request: Request, pid: str):
        """Đổi proxy rồi mở lại ngay ở ô đó. Proxy mới không nối được thì chưa đổi gì."""
        p, form = profiles.get(pid), await request.form()
        if not p or p["deleted_at"]:
            return fail("Không có hồ sơ này", 404)

        def go() -> str:
            if form.get("src") == "store":
                x = proxies.get(str(form.get("pick", "")))
                if not x:
                    raise proxies.ProxyError("Chọn một proxy")
                proxies.reachable(proxies.resolve(x["id"]))
                return x["id"]
            text, scheme = str(form.get("text", "")), str(form.get("scheme", "http"))
            rows = proxies.parse(text, scheme)
            if len(rows) == 1 and not rows[0]["err"]:       # nối được đã rồi mới thêm vào kho; sai / nhiều dòng thì one() báo
                proxies.reachable(rows[0]["url"])
            return proxies.one(text, scheme)
        try:
            xid = await run_in_threadpool(go)
        except proxies.ProxyError as e:
            return fail(str(e))
        profiles.update(pid, proxy_id=xid)
        x = proxies.get(xid)
        if x["status"] == "bad":
            db.ex("UPDATE proxies SET status='' WHERE id=?", (xid,))
        db.log(f"Đổi proxy của {p['name']} sang {proxies.name(x)}", profile_id=pid)
        return note("", extra=appview.trigger([p]))

    @app.post("/proxies/{xid}/test")
    async def px_test(xid: str):
        x = proxies.get(xid)
        if not x:
            return JSONResponse({"ok": False, "msg": "Proxy này đã bị xoá"})
        r = await run_in_threadpool(proxies.check, xid)
        where = ", ".join(t for t in (r.get("city"), r.get("country")) if t)
        return JSONResponse({"ok": r["ok"], "msg": f"{proxies.name(x)} đã chạy lại: {where or r['ip']}, {r['ms']} ms" if r["ok"]
                             else f"{proxies.name(x)}: {r['error']}"})
