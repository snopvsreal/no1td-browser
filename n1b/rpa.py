"""Quy trình tự động (sơ đồ khối, xem flow/) + Nhiệm vụ hẹn giờ. Chạy bằng Playwright nối CDP vào hồ sơ, mỗi hồ sơ 1 luồng."""
from __future__ import annotations

import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor

from . import db, paths, profiles
from .flow import graph as fg
from .flow.runner import Finish, Runner, Stopped, brief

KEEP_VERS, KEEP_RUNS = 30, 300

# loại bước của quy trình dạng danh sách (bản cũ): chỉ còn để đọc file nhập cũ
STEPS = {"goto": ("url",), "click": ("sel",), "type": ("sel", "text"), "press": ("key",), "wait": ("min", "max"), "wait_sel": ("sel", "timeout"),
         "scroll": ("px", "times"), "hover": ("sel",), "select": ("sel", "value"), "new_tab": ("url",), "close_tab": (), "reload": (),
         "screenshot": ("name",), "eval": ("code",), "if_sel": ("sel", "skip"), "repeat": ("steps", "times")}

_running: dict[str, dict] = {}           # khoá chạy -> trạng thái
_live: dict[int, dict] = {}              # lần chạy đang chạy / vừa xong -> các khối đã qua (màn soạn hỏi liên tục)
_tabs: dict[str, str] = {}               # hồ sơ -> tab dùng để chạy thử (giữ lại để chạy tiếp từng khối)
_last: dict[str, dict] = {}              # quy trình -> dữ liệu thật của lần chạy thử gần nhất (chỉ trong bộ nhớ)
_lock = threading.Lock()


def _load(r: dict) -> dict:
    try:
        r["graph"] = json.loads(r.get("graph") or "") or None
    except ValueError:
        r["graph"] = None
    if not r["graph"]:
        r["graph"] = fg.from_steps(clean_steps(json.loads(r.get("steps") or "[]")))
        db.ex("UPDATE flows SET graph=? WHERE id=?", (json.dumps(r["graph"], ensure_ascii=False), r["id"]))
    r["count"] = sum(n["type"] not in ("start", "sticky") for n in r["graph"]["nodes"])
    return r


def get(fid: str) -> dict | None:
    r = db.one("SELECT * FROM flows WHERE id=?", (fid,))
    return _load(r) if r else None


def listing() -> list[dict]:
    return [_load(r) for r in db.q("SELECT * FROM flows ORDER BY updated DESC")]


def clean_steps(raw) -> list[dict]:
    out = []
    for s in raw if isinstance(raw, list) else []:
        if isinstance(s, dict) and s.get("t") in STEPS:
            out.append({"t": s["t"], **{k: str(s.get(k, ""))[:4000] for k in STEPS[s["t"]]}})
    return out[:300]


def save(fid: str | None, name: str, graph, notes: str | None = None) -> str:
    name = " ".join(name.split())[:80] or "Quy trình"
    g = json.dumps(fg.clean(graph), ensure_ascii=False)
    now, old = time.time(), db.one("SELECT * FROM flows WHERE id=?", (fid,)) if fid else None
    if old:
        if old["graph"] and old["graph"] != g:
            last = db.one("SELECT at FROM flow_vers WHERE flow_id=? ORDER BY id DESC", (fid,))
            if not last or now - last["at"] > 60:           # sửa dồn dập trong 1 phút = 1 bản
                db.ex("INSERT INTO flow_vers(flow_id, at, name, graph) VALUES(?,?,?,?)", (fid, old["updated"], old["name"], old["graph"]))
                db.ex("DELETE FROM flow_vers WHERE flow_id=? AND id NOT IN (SELECT id FROM flow_vers WHERE flow_id=? ORDER BY id DESC LIMIT ?)",
                      (fid, fid, KEEP_VERS))
        db.ex("UPDATE flows SET name=?, graph=?, notes=?, updated=? WHERE id=?",
              (name, g, old["notes"] if notes is None else notes[:2000], now, fid))
        return fid
    fid = db.new_id()[:12]
    db.ex("INSERT INTO flows(id,name,steps,graph,notes,created,updated) VALUES(?,?,?,?,?,?,?)", (fid, name, "[]", g, (notes or "")[:2000], now, now))
    return fid


def versions(fid: str) -> list[dict]:
    return db.q("SELECT id, at, name FROM flow_vers WHERE flow_id=? ORDER BY id DESC", (fid,))


def version(fid: str, vid: int) -> dict | None:
    r = db.one("SELECT graph FROM flow_vers WHERE flow_id=? AND id=?", (fid, vid))
    return fg.clean(json.loads(r["graph"])) if r else None


def delete(fid: str) -> None:
    db.ex("DELETE FROM flows WHERE id=?", (fid,))
    db.ex("DELETE FROM flow_vers WHERE flow_id=?", (fid,))


# ---------- chạy ----------

def _run_file(rid: int):
    return paths.DATA / "runs" / f"{int(rid)}.json"


def record(rid: int, since: float = 0) -> dict | None:
    """Các khối của 1 lần chạy: đang chạy thì từ bộ nhớ, xong rồi thì từ file. since: chỉ phần mới đổi."""
    lv = _live.get(rid)
    if lv:
        rec = list(lv["rec"])
        return {**{k: lv[k] for k in ("flow", "profile", "started", "status", "msg", "ended")}, "id": rid,
                "rec": [{**r, "n": i} for i, r in enumerate(rec) if (r.get("rev") or r["at"]) > since or r["status"] == "running"], "total": len(rec)}
    try:
        d = json.loads(_run_file(rid).read_text("utf-8"))
        d["rec"] = [{**r, "n": i} for i, r in enumerate(d["rec"])]
        d["total"] = len(d["rec"])
        return d
    except (OSError, ValueError):
        return None


def _cleanup() -> None:
    d = paths.DATA / "runs"
    if not d.is_dir():
        return
    fs = sorted(d.glob("*.json"), key=lambda f: int(f.stem) if f.stem.isdecimal() else 0, reverse=True)
    for f in fs[KEEP_RUNS:]:
        f.unlink(missing_ok=True)
        for x in d.glob(f"{f.stem}-*.jpg"):
            x.unlink(missing_ok=True)
    for k in sorted(_live)[:-20]:
        if _live[k]["status"] != "running":
            _live.pop(k, None)


def _connect(pw, p: dict, robot_open: bool):
    if not robot_open:
        profiles.open_(p["id"], robot=True)
    for _ in range(40):
        ep = profiles.endpoint(p["id"])
        if ep:
            return pw.chromium.connect_over_cdp(ep)
        time.sleep(0.25)
    raise RuntimeError("Không nối được trình duyệt")


def _target(ctx, page) -> str:
    c = ctx.new_cdp_session(page)
    try:
        return c.send("Target.getTargetInfo")["targetInfo"]["targetId"]
    finally:
        c.detach()


def _page(ctx, pid: str, opts: dict):
    """Chạy thử dùng lại 1 tab để xem kết quả và chạy tiếp từng khối; chạy thật mở tab mới."""
    if opts.get("test"):
        from .flow.picker import active_target
        want = _tabs.get(pid) or ""
        have = {_target(ctx, x): x for x in ctx.pages if not x.url.startswith("devtools://")}
        if want in have:
            return have[want]
        if opts.get("node") and active_target(pid) in have:
            return have[active_target(pid)]
    return ctx.new_page()


def run_one(flow: dict, pid: str, close_after: bool = False, task_id: str = "", stop: threading.Event | None = None,
            index: int = 0, total: int = 1, opts: dict | None = None) -> str:
    """opts: test (giữ tab, dùng dữ liệu ghim), until (dừng sau khối này), node (chỉ chạy khối này), trigger (dữ liệu truyền vào)."""
    from playwright.sync_api import sync_playwright
    opts, stop = opts or {}, stop or threading.Event()
    p = next((x for x in profiles.listing() if x["id"] == pid), None)
    if not p:
        return "Không có hồ sơ"
    rid = db.ex("INSERT INTO runs(task_id, flow_id, profile_id, started, status, test) VALUES(?,?,?,?,?,?)",
                (task_id, flow["id"], pid, time.time(), "running", int(bool(opts.get("test")))))
    lv = _live[rid] = {"flow": flow["id"], "profile": pid, "started": time.time(), "status": "running", "msg": "", "ended": None, "rec": []}
    if opts.get("on_start"):
        opts["on_start"](rid)
    was_open = profiles.is_running(pid)
    msg, status, r = "", "ok", None
    try:
        profiles._free(pid)                 # _live đã ghi ở trên: app khác xin mượn cùng lúc thì thấy quy trình này
        if p["engine"] not in ("chromium", "chrome"):
            raise RuntimeError("Quy trình chỉ chạy với nhân no1tdChromium hoặc Chrome gốc")
        if was_open and p["engine"] == "chrome" and not profiles.endpoint(pid):
            raise RuntimeError("Hồ sơ đang mở tay — đóng lại để robot tự mở")
        with sync_playwright() as pw:
            br = _connect(pw, p, was_open)
            ctx = br.contexts[0]
            page = _page(ctx, pid, opts)
            r = Runner(flow["graph"], flow, p, ctx, page, stop=stop, trigger=opts.get("trigger"), index=index, total=total, rid=rid,
                       until=opts.get("until", ""), pins=bool(opts.get("test")), rec=lv["rec"])
            try:
                if opts.get("node"):
                    _one_node(r, flow, opts["node"])
                else:
                    r.start()
            except Finish as e:
                status, msg = "error" if e.error else "ok", e.msg
            finally:
                if opts.get("test"):
                    _last[flow["id"]] = {"vars": r.vars, "out": r.node_out, "secrets": r.secrets}
                    try:
                        _tabs[pid] = _target(ctx, r.page)
                    except Exception:
                        _tabs.pop(pid, None)
                else:
                    try:
                        r.page.close()
                    except Exception:
                        pass
                br.close()
    except Stopped:
        status, msg = "stop", "Đã dừng"
    except Exception as e:
        status, msg = "error", brief(e)
    finally:
        if r:
            msg = r._mask(msg)
        if status == "error":
            db.log(f"Quy trình {flow['name']} · {p['name']}: {msg}", "error", pid)
        if close_after and not was_open:
            try:
                profiles.close(pid)
            except profiles.ProfileBusy:        # app khác đang mượn: không phải của mình
                pass
        for x in lv["rec"]:
            if x["status"] == "running":
                x.update(status="stop", rev=time.time())
        lv.update(status=status, msg=msg, ended=time.time())
        try:
            f = _run_file(rid)
            f.parent.mkdir(exist_ok=True)
            f.write_text(json.dumps({**{k: v for k, v in lv.items()}, "id": rid, "graph": fg.public(flow["graph"])}, ensure_ascii=False, default=str), "utf-8")
            _cleanup()
        except OSError:
            pass
        db.ex("UPDATE runs SET ended=?, status=?, msg=?, steps=? WHERE id=?", (time.time(), status, msg, len(lv["rec"]), rid))
    return msg


def _one_node(r: Runner, flow: dict, node: str) -> None:
    """Chạy riêng 1 khối, dùng dữ liệu của lần chạy thử trước làm đầu vào."""
    n = r.by.get(node)
    if not n:
        raise RuntimeError("Không có khối này")
    last = _last.get(flow["id"])
    if last:
        r.vars, r.node_out, r.secrets = dict(last["vars"]), dict(last["out"]), list(last["secrets"])
    elif n["type"] != "start":
        s = next(x for x in flow["graph"]["nodes"] if x["type"] == "start")
        r.json = r.do_start(s)
    if n["type"] in ("break", "continue", "loop"):
        raise RuntimeError("Khối này phải chạy cùng cả quy trình")
    prev = [r.by[e["from"]]["name"] for e in flow["graph"]["edges"] if e["to"] == node]
    r.json = next((r.node_out[x] for x in prev if x in r.node_out), r.json)
    r.do(n)


def run(flow_id: str, ids: list[str], parallel: int = 1, close_after: bool = False, task_id: str = "", graph=None, opts: dict | None = None) -> str:
    """graph: chạy thử đúng sơ đồ đang soạn (chưa lưu cũng được)."""
    flow = get(flow_id) if flow_id else None
    if graph is not None:
        flow = {**(flow or {"id": flow_id or "nhap", "name": "Quy trình mới"}), "graph": fg.clean(graph)}
    if not flow:
        raise RuntimeError("Không có quy trình này")
    if not (opts or {}).get("node"):
        bad = fg.problems(flow["graph"])
        if bad:
            names = {n["id"]: n["name"] for n in flow["graph"]["nodes"]}
            i, why = next(iter(bad.items()))
            raise RuntimeError(f"{names[i]}: {why}" + (f" (và {len(bad) - 1} khối nữa)" if len(bad) > 1 else ""))
    key = task_id or (opts or {}).get("key") or flow["id"]      # key riêng: cùng quy trình chạy được ở nhiều hồ sơ cùng lúc
    first = threading.Event()
    with _lock:
        if key in _running:
            raise RuntimeError("Quy trình này đang chạy")
        stop = threading.Event()
        _running[key] = {"stop": stop, "total": len(ids), "done": 0, "flow": flow["name"], "started": time.time(), "runs": []}

    def seen(rid):
        _running[key]["runs"].append(rid)
        first.set()

    def go():
        try:
            def one(a):
                i, pid = a
                if stop.is_set():
                    return
                try:
                    run_one(flow, pid, close_after, task_id, stop, i, len(ids), {**(opts or {}), "on_start": seen})
                except Exception as e:                      # 1 hồ sơ hỏng không kéo theo hồ sơ khác
                    db.log(f"Quy trình {flow['name']}: {brief(e)}", "error", pid)
                finally:
                    with _lock:
                        _running[key]["done"] += 1
            with ThreadPoolExecutor(max(1, min(10, parallel))) as ex:
                list(ex.map(one, enumerate(ids)))
        finally:
            _running.pop(key, None)
            first.set()
            if task_id:
                db.ex("UPDATE tasks SET status='done', last_run=? WHERE id=?", (time.time(), task_id))
    st = _running[key]
    threading.Thread(target=go, daemon=True, name=f"rpa-{key}").start()
    if not (opts or {}).get("test"):
        db.log(f"Chạy quy trình {flow['name']} trên {len(ids)} hồ sơ")
    first.wait(5)
    return str(st["runs"][0]) if st["runs"] else ""


def stop(key: str) -> None:
    r = _running.get(key)
    if r:
        r["stop"].set()


def using(pid: str) -> bool:
    """Có lần chạy nào đang dùng hồ sơ này."""
    return any(v["profile"] == pid and v["status"] == "running" for v in list(_live.values()))


def on_profile(pid: str) -> list[dict]:
    """Các lần chạy đang dùng hồ sơ này: khoá để dừng, tên quy trình, số hồ sơ cùng lượt."""
    return [{"key": k, "flow": v["flow"], "total": v["total"]} for k, v in list(_running.items())
            if any((_live.get(int(i)) or {}).get("profile") == pid and _live[int(i)]["status"] == "running" for i in list(v["runs"]))]


def of_profile(pid: str) -> list[dict]:
    """Nhiệm vụ có hồ sơ này, kèm kết quả lần chạy gần nhất trên chính nó."""
    rows = [t for t in tasks() if pid in t["profiles_l"]]
    for t in rows:
        t["last"] = (db.one("SELECT status FROM runs WHERE flow_id=? AND profile_id=? AND test=0 ORDER BY id DESC LIMIT 1", (t["flow_id"], pid)) or {}).get("status", "")
    return rows


def running() -> dict:
    return {k: {kk: vv for kk, vv in v.items() if kk != "stop"} for k, v in list(_running.items())}


# ---------- nhiệm vụ hẹn giờ ----------

def tasks() -> list[dict]:
    rows = db.q("SELECT t.*, f.name flow_name FROM tasks t LEFT JOIN flows f ON f.id=t.flow_id ORDER BY t.created DESC")
    for r in rows:
        r["profiles_l"] = json.loads(r["profiles"] or "[]")
        r["running"] = r["id"] in _running
    return rows


def save_task(tid: str | None, name: str, flow_id: str, ids: list[str], schedule: str, at: float | None,
              every_min: int, parallel: int, close_after: bool) -> str:
    schedule = schedule if schedule in ("once", "every", "daily", "manual") else "once"
    nxt = _next(schedule, at, every_min, None)
    vals = (" ".join(name.split())[:80] or "Nhiệm vụ", flow_id, json.dumps(ids), schedule, at, max(0, every_min),
            max(1, min(10, parallel)), int(close_after), nxt)
    if tid and db.one("SELECT id FROM tasks WHERE id=?", (tid,)):
        db.ex("UPDATE tasks SET name=?, flow_id=?, profiles=?, schedule=?, at=?, every_min=?, parallel=?, close_after=?, "
              "next_run=? WHERE id=?", vals + (tid,))
        return tid
    tid = db.new_id()[:12]
    db.ex("INSERT INTO tasks(name, flow_id, profiles, schedule, at, every_min, parallel, close_after, next_run, id, created) "
          "VALUES(?,?,?,?,?,?,?,?,?,?,?)", vals + (tid, time.time()))
    return tid


def _next(schedule: str, at, every_min: int, last) -> float | None:
    now = time.time()
    if schedule == "once":
        return at if at and (last is None) else None
    if schedule == "every" and every_min > 0:
        return (last or now) + every_min * 60 if last else (at or now)
    if schedule == "daily" and at:
        t = at
        while t <= now or (last and t <= last):
            t += 86400
        return t
    return None


def run_task(tid: str) -> None:
    t = db.one("SELECT * FROM tasks WHERE id=?", (tid,))
    if not t:
        raise RuntimeError("Không có nhiệm vụ này")
    ids = [i for i in json.loads(t["profiles"] or "[]") if profiles.get(i)]
    if not ids:
        raise RuntimeError("Nhiệm vụ chưa chọn hồ sơ")
    db.ex("UPDATE tasks SET status='running', next_run=? WHERE id=?",
          (_next(t["schedule"], t["at"], t["every_min"], time.time()), tid))
    run(t["flow_id"], ids, t["parallel"], bool(t["close_after"]), tid)


def scheduler() -> None:
    """Luồng nền: 15 s / lần chạy nhiệm vụ tới giờ."""
    def loop():
        while True:
            try:
                for t in db.q("SELECT id FROM tasks WHERE enabled=1 AND next_run IS NOT NULL AND next_run<=?", (time.time(),)):
                    if t["id"] not in _running:
                        try:
                            run_task(t["id"])
                        except Exception as e:
                            db.log(f"Nhiệm vụ không chạy được: {e}", "error")
                            db.ex("UPDATE tasks SET next_run=NULL, status='error' WHERE id=?", (t["id"],))
            except Exception:
                pass
            time.sleep(15)
    threading.Thread(target=loop, daemon=True, name="rpa-scheduler").start()
