"""Quy trình tự động (RPA kiểu PolyLogin, không cần viết code) + Nhiệm vụ hẹn giờ.
Mỗi quy trình = danh sách bước; chạy bằng Playwright nối CDP vào hồ sơ (nhân no1tdBrowser). Mỗi hồ sơ 1 luồng."""
from __future__ import annotations

import json
import random
import threading
import time
from concurrent.futures import ThreadPoolExecutor

from . import db, paths, profiles

# loại bước: tên hiện, các trường (khoá, nhãn, gợi ý)
STEPS = {
    "goto": ("Mở địa chỉ", [("url", "Địa chỉ", "https://…")]),
    "click": ("Bấm phần tử", [("sel", "Bộ chọn", "button:has-text(\"Đăng\") hoặc #id")]),
    "type": ("Gõ chữ", [("sel", "Bộ chọn", "input[name=q]"), ("text", "Nội dung", "{{name}} · dòng ngẫu nhiên: a|b|c")]),
    "press": ("Bấm phím", [("key", "Phím", "Enter, Control+A, Tab…")]),
    "wait": ("Chờ", [("min", "Từ (giây)", "1"), ("max", "Tới (giây)", "3")]),
    "wait_sel": ("Chờ phần tử hiện", [("sel", "Bộ chọn", ".loaded"), ("timeout", "Tối đa (giây)", "30")]),
    "scroll": ("Cuộn trang", [("px", "Số px (âm = lên)", "800"), ("times", "Số lần", "3")]),
    "hover": ("Rê chuột", [("sel", "Bộ chọn", "")]),
    "select": ("Chọn trong danh sách", [("sel", "Bộ chọn", "select#x"), ("value", "Giá trị", "")]),
    "new_tab": ("Mở tab mới", [("url", "Địa chỉ", "")]),
    "close_tab": ("Đóng tab hiện tại", []),
    "reload": ("Tải lại trang", []),
    "screenshot": ("Chụp màn hình", [("name", "Tên file", "anh")]),
    "eval": ("Chạy JavaScript", [("code", "Mã", "document.title")]),
    "if_sel": ("Nếu có phần tử thì bỏ qua N bước", [("sel", "Bộ chọn", ""), ("skip", "Bỏ qua (bước)", "1")]),
    "repeat": ("Lặp lại N bước trước", [("steps", "Số bước", "2"), ("times", "Số lần", "3")]),
}

_running: dict[str, dict] = {}           # khoá chạy -> trạng thái
_lock = threading.Lock()


def get(fid: str) -> dict | None:
    r = db.one("SELECT * FROM flows WHERE id=?", (fid,))
    if r:
        r["steps_l"] = json.loads(r["steps"] or "[]")
    return r


def listing() -> list[dict]:
    rows = db.q("SELECT * FROM flows ORDER BY updated DESC")
    for r in rows:
        r["steps_l"] = json.loads(r["steps"] or "[]")
    return rows


def clean_steps(raw) -> list[dict]:
    out = []
    for s in raw if isinstance(raw, list) else []:
        if not isinstance(s, dict) or s.get("t") not in STEPS:
            continue
        st = {"t": s["t"]}
        for k, _l, _p in STEPS[s["t"]][1]:
            st[k] = str(s.get(k, ""))[:4000]
        out.append(st)
    return out[:300]


def save(fid: str | None, name: str, steps, notes: str = "") -> str:
    name = " ".join(name.split())[:80] or "Quy trình"
    steps = json.dumps(clean_steps(steps), ensure_ascii=False)
    if fid and get(fid):
        db.ex("UPDATE flows SET name=?, steps=?, notes=?, updated=? WHERE id=?", (name, steps, notes[:2000], time.time(), fid))
        return fid
    fid = db.new_id()[:12]
    db.ex("INSERT INTO flows(id,name,steps,notes,created,updated) VALUES(?,?,?,?,?,?)",
          (fid, name, steps, notes[:2000], time.time(), time.time()))
    return fid


def delete(fid: str) -> None:
    db.ex("DELETE FROM flows WHERE id=?", (fid,))


def _text(v: str, p: dict) -> str:
    v = v.replace("{{name}}", p["name"]).replace("{{id}}", p["id"]).replace("{{notes}}", p.get("notes") or "")
    if "|" in v and "\n" not in v:
        v = random.choice(v.split("|"))
    return v


def run_one(flow: dict, pid: str, close_after: bool = False, task_id: str = "", stop: threading.Event | None = None) -> str:
    from playwright.sync_api import sync_playwright
    p = profiles.get(pid)
    if not p:
        return "Không có hồ sơ"
    rid = db.ex("INSERT INTO runs(task_id, flow_id, profile_id, started, status) VALUES(?,?,?,?,?)",
                (task_id, flow["id"], pid, time.time(), "running"))
    was_open = profiles.is_running(pid)
    msg, status = "", "ok"
    try:
        if p["engine"] not in ("chromium", "chrome"):
            raise RuntimeError("Quy trình chỉ chạy với nhân no1tdBrowser hoặc Chrome gốc")
        if was_open and p["engine"] == "chrome" and not profiles.endpoint(pid):
            raise RuntimeError("Hồ sơ đang mở tay — đóng lại để robot tự mở")
        if not was_open:
            profiles.open_(pid, robot=True)
        ep = ""
        for _ in range(40):
            ep = profiles.endpoint(pid)
            if ep:
                break
            time.sleep(0.25)
        if not ep:
            raise RuntimeError("Không nối được trình duyệt")
        steps = flow["steps_l"]
        with sync_playwright() as pw:
            br = pw.chromium.connect_over_cdp(ep)
            ctx = br.contexts[0]
            page = ctx.new_page()
            i, loops = 0, {}
            while i < len(steps):
                if stop and stop.is_set():
                    raise RuntimeError("Đã dừng")
                s = steps[i]
                t = s["t"]
                if t == "goto":
                    page.goto(_text(s["url"], p), wait_until="domcontentloaded", timeout=60000)
                elif t == "click":
                    page.click(s["sel"], timeout=30000)
                elif t == "type":
                    page.click(s["sel"], timeout=30000)
                    page.keyboard.type(_text(s["text"], p), delay=random.randint(40, 140))
                elif t == "press":
                    page.keyboard.press(s["key"] or "Enter")
                elif t == "wait":
                    a, b = float(s.get("min") or 1), float(s.get("max") or s.get("min") or 1)
                    page.wait_for_timeout(int(random.uniform(min(a, b), max(a, b)) * 1000))
                elif t == "wait_sel":
                    page.wait_for_selector(s["sel"], timeout=int(float(s.get("timeout") or 30) * 1000))
                elif t == "scroll":
                    for _ in range(max(1, min(50, int(s.get("times") or 1)))):
                        page.mouse.wheel(0, int(s.get("px") or 800))
                        page.wait_for_timeout(random.randint(300, 900))
                elif t == "hover":
                    page.hover(s["sel"], timeout=30000)
                elif t == "select":
                    page.select_option(s["sel"], s["value"], timeout=30000)
                elif t == "new_tab":
                    page = ctx.new_page()
                    if s.get("url"):
                        page.goto(_text(s["url"], p), wait_until="domcontentloaded", timeout=60000)
                elif t == "close_tab":
                    page.close()
                    page = ctx.pages[-1] if ctx.pages else ctx.new_page()
                elif t == "reload":
                    page.reload(wait_until="domcontentloaded")
                elif t == "screenshot":
                    d = paths.DATA / "screenshots"
                    d.mkdir(exist_ok=True)
                    page.screenshot(path=str(d / f"{p['name']}-{s.get('name') or 'anh'}-{int(time.time())}.png".replace("/", "_")))
                elif t == "eval":
                    page.evaluate(s["code"])
                elif t == "if_sel":
                    if page.query_selector(s["sel"]):
                        i += int(s.get("skip") or 1)
                elif t == "repeat":
                    n = loops.get(i, int(s.get("times") or 1))
                    if n > 0:
                        loops[i] = n - 1
                        i = max(-1, i - int(s.get("steps") or 1) - 1)
                i += 1
            try:
                page.close()
            except Exception:
                pass
            br.close()
    except Exception as e:
        status, msg = "error", str(e).splitlines()[0][:300]
        db.log(f"Quy trình {flow['name']} · {p['name']}: {msg}", "error", pid)
    finally:
        if close_after and not was_open:
            profiles.close(pid)
        db.ex("UPDATE runs SET ended=?, status=?, msg=? WHERE id=?", (time.time(), status, msg, rid))
    return msg


def run(flow_id: str, ids: list[str], parallel: int = 1, close_after: bool = False, task_id: str = "") -> str:
    flow = get(flow_id)
    if not flow:
        raise RuntimeError("Không có quy trình này")
    key = task_id or flow_id
    with _lock:
        if key in _running:
            raise RuntimeError("Quy trình này đang chạy")
        stop = threading.Event()
        _running[key] = {"stop": stop, "total": len(ids), "done": 0, "flow": flow["name"], "started": time.time()}

    def go():
        try:
            def one(pid):
                run_one(flow, pid, close_after, task_id, stop)
                _running[key]["done"] += 1
            with ThreadPoolExecutor(max(1, min(10, parallel))) as ex:
                list(ex.map(one, ids))
        finally:
            _running.pop(key, None)
            if task_id:
                db.ex("UPDATE tasks SET status='done', last_run=? WHERE id=?", (time.time(), task_id))
    threading.Thread(target=go, daemon=True, name=f"rpa-{key}").start()
    db.log(f"Chạy quy trình {flow['name']} trên {len(ids)} hồ sơ")
    return key


def stop(key: str) -> None:
    r = _running.get(key)
    if r:
        r["stop"].set()


def running() -> dict:
    return {k: {kk: vv for kk, vv in v.items() if kk != "stop"} for k, v in _running.items()}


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
