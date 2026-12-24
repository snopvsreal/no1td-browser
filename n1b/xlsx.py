"""Xuất / nhập hồ sơ bằng Excel (.xlsx) hoặc CSV."""
from __future__ import annotations

import csv
import io

from . import db, profiles, proxies

COLS = ["name", "engine", "os", "group", "tags", "notes", "proxy", "cookies", "start_url", "webrtc"]


def export(ids: list[str] | None = None) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Font
    wb = Workbook()
    ws = wb.active
    ws.title = "Hồ sơ"
    ws.append(["id"] + COLS + ["created", "last_run"])
    for c in ws[1]:
        c.font = Font(bold=True)
    rows = profiles.listing() if not ids else [profiles.get(i) for i in ids if profiles.get(i)]
    for p in rows:
        s = p["settings_d"]
        px = proxies.get(p["proxy_id"]) if p["proxy_id"] else None
        ws.append([p["id"], p["name"], p["engine"], p["os"], p.get("group_name") or _gname(p["group_id"]),
                   ", ".join(p["tags_l"]), p["notes"], px["url"] if px else "", "", s.get("start_url", ""),
                   s.get("webrtc", ""), _d(p["created"]), _d(p["last_run"])])
    for col, w in zip("ABCDEFGHIJKLM", (34, 24, 10, 10, 16, 20, 30, 34, 10, 24, 10, 18, 18)):
        ws.column_dimensions[col].width = w
    b = io.BytesIO()
    wb.save(b)
    return b.getvalue()


def template() -> bytes:
    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    ws.append(COLS)
    ws.append(["Shop 01", "chromium", "windows", "Shop", "facebook, shop", "", "1.2.3.4:8000:user:pass", "", "https://facebook.com", "replace"])
    ws.append(["Shop 02", "firefox", "macos", "Shop", "", "", "", "", "", ""])
    b = io.BytesIO()
    wb.save(b)
    return b.getvalue()


def _gname(gid):
    r = db.one("SELECT name FROM groups WHERE id=?", (gid,)) if gid else None
    return r["name"] if r else ""


def _d(ts):
    import datetime
    return datetime.datetime.fromtimestamp(ts).strftime("%Y-%m-%d %H:%M") if ts else ""


def _rows(data: bytes, filename: str) -> list[dict]:
    if filename.lower().endswith(".csv"):
        text = data.decode("utf-8-sig", errors="replace")
        return list(csv.DictReader(io.StringIO(text)))
    from openpyxl import load_workbook
    ws = load_workbook(io.BytesIO(data), read_only=True, data_only=True).active
    it = ws.iter_rows(values_only=True)
    head = [str(h or "").strip().lower() for h in next(it, [])]
    return [{h: ("" if v is None else str(v)) for h, v in zip(head, r)} for r in it if any(r)]


def import_rows(data: bytes, filename: str) -> tuple[int, list[str]]:
    from . import fp
    n, bad = 0, []
    for i, r in enumerate(_rows(data, filename)[:2000], start=2):
        name = (r.get("name") or "").strip()
        if not name:
            continue
        try:
            gid = None
            g = (r.get("group") or "").strip()
            if g:
                row = db.one("SELECT id FROM groups WHERE name=?", (g,))
                gid = row["id"] if row else db.ex("INSERT INTO groups(name, created) VALUES(?, strftime('%s','now'))", (g,))
            px = ""
            if (r.get("proxy") or "").strip():
                added, errs = proxies.add_bulk(r["proxy"], "http", "skip")
                px = added[0] if added else (proxies.listing(proxies.host_port(proxies.normalize(r["proxy"])))[:1] or [{}])[0].get("id", "")
            s = fp.clean({**fp.DEFAULTS, "start_url": r.get("start_url", ""), "webrtc": r.get("webrtc") or "replace"},
                         r.get("engine") or "chromium")
            profiles.create(name, (r.get("engine") or "chromium").strip().lower(), (r.get("os") or "windows").strip().lower(),
                            gid, r.get("tags", ""), r.get("notes", ""), px, s, cookies=r.get("cookies", ""))
            n += 1
        except Exception as e:
            bad.append(f"dòng {i}: {e}")
    return n, bad
