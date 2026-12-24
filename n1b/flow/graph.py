"""Sơ đồ {v, nodes:[{id,type,name,x,y,params,disabled,onError,retry,pin,note,w,h}], edges:[{from,out,to}]}: làm sạch, kiểm tra,
chuyển quy trình dạng danh sách cũ sang."""
from __future__ import annotations

import json
import re
import uuid

from .nodes import NODES, OPS, outs

MAX_NODES = 500
GX, GY = 200, 96                    # bước xếp ngang; lệch dọc giữa các nhánh


def nid() -> str:
    return uuid.uuid4().hex[:8]


def _s(v, n=20_000) -> str:
    return ("1" if v is True else "" if v is False or v is None else str(v))[:n]


def _val(p: dict, v):
    t = p["t"]
    if t in ("pairs", "vars", "fields", "conds", "cases"):
        keys = {"pairs": ("k", "v"), "vars": ("k", "v", "secret"), "fields": ("k", "sel", "attr"), "conds": ("l", "op", "r"),
                "cases": ("name", "l", "op", "r")}[t]
        out = [{k: _s(x.get(k)) for k in keys} for x in (v if isinstance(v, list) else []) if isinstance(x, dict)][:100]
        for x in out:
            if "op" in x and x["op"] not in OPS:
                x["op"] = "eq"
        return out
    if t == "select":
        return v if v in p["opts"] else p["d"]
    return _s(p["d"] if v is None else v, 100_000 if t in ("code", "area") else 20_000)


def clean(g) -> dict:
    """Dữ liệu từ giao diện / file nhập -> sơ đồ hợp lệ. Khối lạ bị bỏ, dây trỏ vào chỗ không có bị bỏ."""
    g = g if isinstance(g, dict) else {}
    nodes, seen, names = [], set(), set()
    for n in (g.get("nodes") if isinstance(g.get("nodes"), list) else [])[:MAX_NODES]:
        if not isinstance(n, dict) or n.get("type") not in NODES:
            continue
        d = NODES[n["type"]]
        i = str(n.get("id") or "")
        if not re.fullmatch(r"[\w-]{1,40}", i) or i in seen:
            i = nid()
        seen.add(i)
        base = " ".join(_s(n.get("name"), 80).replace('"', "'").split()) or d["name"]
        name, k = base, 1
        while name in names:
            k += 1
            name = f"{base} {k}"
        names.add(name)
        par = n.get("params") if isinstance(n.get("params"), dict) else {}
        try:
            x, y = (max(-1e5, min(1e5, float(n.get(a) or 0))) for a in ("x", "y"))
        except (TypeError, ValueError):
            x = y = 0.0
        o = {"id": i, "type": n["type"], "name": name, "x": round(x), "y": round(y), "params": {p["k"]: _val(p, par.get(p["k"])) for p in d["params"]}}
        if n.get("disabled") and n["type"] != "start":
            o["disabled"] = True
        if n.get("onError") in ("continue", "branch"):
            o["onError"] = n["onError"]
        r = n.get("retry") if isinstance(n.get("retry"), dict) else {}
        try:
            if int(r.get("n") or 0) > 0:
                o["retry"] = {"n": min(10, int(r["n"])), "wait": max(0.0, min(600.0, float(r.get("wait") or 2)))}
        except (TypeError, ValueError):
            pass
        if n.get("note"):
            o["note"] = _s(n["note"], 500)
        if "pin" in n and len(json.dumps(n["pin"], ensure_ascii=False)) < 200_000:
            o["pin"] = n["pin"]
        if n["type"] == "sticky":
            try:
                o["w"], o["h"] = (round(max(a, min(1600, float(n.get(k) or b)))) for k, a, b in (("w", 120, 240), ("h", 60, 140)))
            except (TypeError, ValueError):
                o["w"], o["h"] = 240, 140
        nodes.append(o)
    if not any(n["type"] == "start" for n in nodes):
        nodes.insert(0, start_node(min((n["x"] for n in nodes), default=GX) - GX, min((n["y"] for n in nodes), default=0)))
    by = {n["id"]: n for n in nodes}
    edges, dup, first = [], set(), next(n["id"] for n in nodes if n["type"] == "start")
    for n in [n for n in nodes if n["type"] == "start" and n["id"] != first]:      # chỉ 1 khối Bắt đầu
        nodes.remove(n)
        by.pop(n["id"])
    for e in (g.get("edges") if isinstance(g.get("edges"), list) else [])[:MAX_NODES * 4]:
        if not isinstance(e, dict):
            continue
        a, o, b = str(e.get("from")), str(e.get("out") or "main"), str(e.get("to"))
        if a not in by or b not in by or by[b]["type"] in ("start", "sticky") or o not in dict(outs(by[a])) or (a, o, b) in dup:
            continue
        dup.add((a, o, b))
        edges.append({"from": a, "out": o, "to": b})
    return {"v": 1, "nodes": nodes, "edges": edges}


def start_node(x=0, y=0) -> dict:
    return {"id": nid(), "type": "start", "name": "Bắt đầu", "x": round(x), "y": round(y), "params": {"vars": []}}


def empty() -> dict:
    return {"v": 1, "nodes": [start_node()], "edges": []}


def reachable(g: dict) -> set[str]:
    nxt: dict[str, list] = {}
    for e in g["edges"]:
        nxt.setdefault(e["from"], []).append(e["to"])
    todo, seen = [n["id"] for n in g["nodes"] if n["type"] == "start"], set()
    while todo:
        i = todo.pop()
        if i not in seen:
            seen.add(i)
            todo += nxt.get(i, [])
    return seen


NEED = {"goto": ["url"], "click": ["sel"], "type": ["sel"], "press": ["key"], "hover": ["sel"], "select": ["sel"], "check": ["sel"], "drag": ["sel", "to"],
        "upload": ["sel", "files"], "download": ["sel"], "wait_sel": ["sel"], "wait_url": ["url"], "get": ["sel"], "scrape": ["sel", "fields"],
        "eval": ["code"], "if": ["conds"], "switch": ["cases"], "flow": ["flow"], "read_file": ["file"], "write_file": ["file"], "http": ["url"], "set": ["vars"]}


def problems(g: dict) -> dict[str, str]:
    """Khối đang được nối mà thiếu tham số bắt buộc."""
    live, out = reachable(g), {}
    for n in g["nodes"]:
        if n["id"] not in live or n.get("disabled"):
            continue
        need = list(NEED.get(n["type"], []))
        if n["type"] == "loop":
            need = {"list": ["list"], "elements": ["sel"], "while": ["conds"]}.get(n["params"]["mode"], [])
        for k in need:
            if not n["params"].get(k):
                p = next(p for p in NODES[n["type"]]["params"] if p["k"] == k)
                out[n["id"]] = f"Chưa điền {p['label']}"
                break
    return out


def from_steps(steps: list[dict]) -> dict:
    """Quy trình cũ (danh sách bước) -> sơ đồ chạy y hệt: "bỏ qua N bước" thành khối Nếu, "lặp lại N bước" thành Quay lại."""
    g = empty()
    ids = [nid() for _ in steps]
    rand = lambda s, k: "1" if "|" in str(s.get(k, "")) and "\n" not in str(s.get(k, "")) else ""      # noqa: E731
    for i, s in enumerate(steps):
        t, p = s["t"], {k: v for k, v in s.items() if k != "t"}
        nxt = lambda j: ids[j] if j < len(ids) else None      # noqa: E731
        links = [("main", nxt(i + 1))]
        if t == "type":
            p.update(clear="", enter="", speed="human", rand=rand(s, "text"))
        elif t in ("goto", "new_tab") and rand(s, "url"):
            p["url"] = "{{ pick(%s) }}" % json.dumps(s["url"], ensure_ascii=False)
        elif t == "scroll":
            p["to"] = "px"
            p["px"], p["times"] = p.get("px") or "800", p.get("times") or "1"
        elif t == "wait":
            p["min"] = p.get("min") or "1"
            p["max"] = p.get("max") or p["min"]
        elif t == "close_tab":
            p["which"] = "cur"
        elif t == "if_sel":
            t, p = "if", {"mode": "all", "conds": [{"l": s.get("sel", ""), "op": "exists", "r": ""}]}
            links = [("true", nxt(i + 1 + _int(s.get("skip"), 1))), ("false", nxt(i + 1))]
        elif t == "repeat":
            p = {"times": str(_int(s.get("times"), 1))}
            links = [("back", ids[max(0, i - _int(s.get("steps"), 1))]), ("done", nxt(i + 1))]
        g["nodes"].append({"id": ids[i], "type": t, "name": "", "x": (i + 1) * GX, "y": 0, "params": p})
        g["edges"] += [{"from": ids[i], "out": o, "to": b} for o, b in links if b]
    if ids:
        g["edges"].insert(0, {"from": g["nodes"][0]["id"], "out": "main", "to": ids[0]})
    return clean(g)


def _int(v, d) -> int:
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return d


def risky(g: dict) -> list[str]:
    """Khối chạm ra ngoài trang web, để nhắc khi nhập file của người khác."""
    t = {n["type"] for n in g["nodes"]}
    return [NODES[k]["name"] for k in ("http", "read_file", "upload", "eval", "cookie") if k in t]


def public(g: dict) -> dict:
    """Bản xuất ra file: bỏ giá trị biến bí mật và dữ liệu ghim."""
    g = json.loads(json.dumps(g))
    for n in g["nodes"]:
        n.pop("pin", None)
        if n["type"] == "start":
            for v in n["params"]["vars"]:
                if v.get("secret"):
                    v["v"] = ""
    return g


# ---------- mẫu ----------

def _t(nodes, edges):
    names = {n[0]: nid() for n in nodes}
    s = start_node(0, 0)
    s["params"]["vars"] = nodes[0][4] if len(nodes[0]) > 4 else []
    names[nodes[0][0]] = s["id"]
    out = [s] + [{"id": names[k], "type": t, "name": k, "x": x * GX, "y": y * GY, "params": p} for k, t, (x, y), p, *_ in nodes[1:]]
    return clean({"nodes": out, "edges": [{"from": names[a], "out": o, "to": names[b]} for a, o, b in edges]})


def templates() -> dict:
    return {
        "chup": ("Mở trang và chụp màn hình", _t([
            ("Bắt đầu", "start", (0, 0), {}, [{"k": "dia_chi", "v": "https://example.com"}]),
            ("Mở trang", "goto", (1, 0), {"url": "{{ $vars.dia_chi }}"}), ("Chờ chút", "wait", (2, 0), {"min": "1", "max": "3"}),
            ("Chụp màn hình", "screenshot", (3, 0), {"name": "trang"})],
            [("Bắt đầu", "main", "Mở trang"), ("Mở trang", "main", "Chờ chút"), ("Chờ chút", "main", "Chụp màn hình")])),
        "danh-sach": ("Lấy danh sách ra file Excel", _t([
            ("Bắt đầu", "start", (0, 0), {}, [{"k": "dia_chi", "v": "https://books.toscrape.com"}]),
            ("Mở trang", "goto", (1, 0), {"url": "{{ $vars.dia_chi }}"}),
            ("Lấy sách", "scrape", (2, 0), {"sel": ".product_pod", "fields": [{"k": "ten", "sel": "h3 a", "attr": "title"}, {"k": "gia", "sel": ".price_color"}]}),
            ("Có sách không", "if", (3, 0), {"conds": [{"l": "{{ $json.length }}", "op": "gt", "r": "0"}]}),
            ("Ghi file", "write_file", (4, -1), {"file": "sach.xlsx", "mode": "rows", "list": "{{ $json }}"}),
            ("Báo trống", "log", (4, 1), {"msg": "Trang không có sách", "level": "warn"})],
            [("Bắt đầu", "main", "Mở trang"), ("Mở trang", "main", "Lấy sách"), ("Lấy sách", "main", "Có sách không"),
             ("Có sách không", "true", "Ghi file"), ("Có sách không", "false", "Báo trống")])),
        "tu-khoa": ("Tìm lần lượt từng từ khoá", _t([
            ("Bắt đầu", "start", (0, 0), {}, [{"k": "tu_khoa", "v": "mèo con\nchó con\nthỏ"}]),
            ("Từng từ khoá", "loop", (1, 0), {"mode": "list", "list": "{{ $vars.tu_khoa }}"}),
            ("Mở Wikipedia", "goto", (2, -1), {"url": "https://vi.wikipedia.org/wiki/Special:Search"}),
            ("Gõ từ khoá", "type", (3, -1), {"sel": "input[name=search]", "text": "{{ $item }}", "enter": "1"}),
            ("Chờ xem", "wait", (4, -1), {"min": "2", "max": "4"}), ("Ghi tiêu đề", "page_info", (5, -1), {}),
            ("Lưu kết quả", "write_file", (6, -1), {"file": "tu-khoa.csv", "mode": "row", "vars": [{"k": "tu_khoa", "v": "{{ $item }}"}, {"k": "tieu_de", "v": "{{ $json.title }}"}]}),
            ("Xong", "log", (2, 1), {"msg": "Đã tìm {{ $json.count }} từ khoá"})],
            [("Bắt đầu", "main", "Từng từ khoá"), ("Từng từ khoá", "loop", "Mở Wikipedia"), ("Mở Wikipedia", "main", "Gõ từ khoá"), ("Gõ từ khoá", "main", "Chờ xem"),
             ("Chờ xem", "main", "Ghi tiêu đề"), ("Ghi tiêu đề", "main", "Lưu kết quả"), ("Lưu kết quả", "main", "Từng từ khoá"), ("Từng từ khoá", "done", "Xong")])),
    }
