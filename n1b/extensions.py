"""Thư viện tiện ích dùng chung (kiểu PolyLogin): thêm từ Chrome Web Store (tải .crx chính thức của Google) hoặc từ
thư mục đã giải nén (có manifest.json). Mỗi tiện ích bật / tắt chung; hồ sơ có bộ riêng (settings.extensions = danh
sách id) hoặc None = dùng mọi tiện ích đang bật. Firefox: chỉ nhận thư mục tiện ích Firefox (manifest có gecko)."""
from __future__ import annotations

import io
import json
import re
import shutil
import struct
import time
import zipfile
from pathlib import Path

from . import db, paths


class ExtError(RuntimeError):
    pass


def _name(d: Path) -> tuple[str, str, bool]:
    try:
        m = json.loads((d / "manifest.json").read_text("utf-8-sig"))
    except (OSError, ValueError):
        return d.name, "", False
    name = str(m.get("name") or d.name)
    if name.startswith("__MSG_") and name.endswith("__"):
        key = name[6:-2]
        for loc in (m.get("default_locale") or "en", "en", "en_US"):
            try:
                msgs = json.loads((d / "_locales" / loc / "messages.json").read_text("utf-8-sig"))
                hit = next((v for k, v in msgs.items() if k.lower() == key.lower()), None)
                if hit and hit.get("message"):
                    name = hit["message"]
                    break
            except (OSError, ValueError):
                continue
    gecko = bool((m.get("browser_specific_settings") or m.get("applications") or {}).get("gecko"))
    return name, str(m.get("version") or ""), gecko


def listing() -> list[dict]:
    rows = db.q("SELECT * FROM extensions ORDER BY created DESC")
    for r in rows:
        d = paths.EXTENSIONS / r["id"]
        r["ok"] = (d / "manifest.json").exists()
        r["firefox"] = _name(d)[2] if r["ok"] else False
    return rows


def _register(ext_id: str, source: str) -> dict:
    name, ver, _g = _name(paths.EXTENSIONS / ext_id)
    db.ex("INSERT INTO extensions(id, name, version, source, enabled, created) VALUES(?,?,?,?,1,?) "
          "ON CONFLICT(id) DO UPDATE SET name=excluded.name, version=excluded.version, source=excluded.source",
          (ext_id, name, ver, source, time.time()))
    return {"id": ext_id, "name": name, "version": ver}


def add_store(src: str) -> dict:
    import httpx
    m = re.search(r"\b([a-p]{32})\b", src.strip())
    if not m:
        raise ExtError("Không thấy mã tiện ích — dán link chromewebstore.google.com/detail/… hoặc mã 32 chữ")
    ext_id = m.group(1)
    url = ("https://clients2.google.com/service/update2/crx?response=redirect&prodversion=159.0.0.0"
           f"&acceptformat=crx2,crx3&x=id%3D{ext_id}%26installsource%3Dondemand%26uc")
    try:
        r = httpx.get(url, follow_redirects=True, timeout=httpx.Timeout(60, connect=15))
        r.raise_for_status()
    except httpx.HTTPError as e:
        raise ExtError(f"Không tải được tiện ích {ext_id}") from e
    b = r.content
    if b[:4] != b"Cr24":
        raise ExtError("Google không trả về tiện ích (sai mã hoặc đã bị gỡ khỏi Web Store)")
    ver = struct.unpack("<I", b[4:8])[0]
    if ver == 3:
        start = 12 + struct.unpack("<I", b[8:12])[0]
    elif ver == 2:
        pk, sig = struct.unpack("<II", b[8:16])
        start = 16 + pk + sig
    else:
        raise ExtError(f"Định dạng .crx lạ (phiên bản {ver})")
    _unzip(io.BytesIO(b[start:]), ext_id)
    return _register(ext_id, "store")


def _unzip(fh, ext_id: str) -> None:
    dest = paths.EXTENSIONS / ext_id
    tmp = paths.EXTENSIONS / f".{ext_id}.tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    try:
        with zipfile.ZipFile(fh) as z:
            root = tmp.resolve()
            for info in z.infolist():
                target = (tmp / info.filename).resolve()
                if root not in target.parents and target != root:
                    raise ExtError("Tiện ích có đường dẫn lạ — không cài")
            z.extractall(tmp)
        if not (tmp / "manifest.json").exists():
            raise ExtError("Tiện ích thiếu manifest.json")
        shutil.rmtree(dest, ignore_errors=True)
        tmp.replace(dest)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def add_folder(folder: str) -> dict:
    src = Path(folder)
    if not (src / "manifest.json").exists():
        raise ExtError("Thư mục không có manifest.json")
    ext_id = "f" + db.new_id()[:31].translate(str.maketrans("0123456789", "abcdefghij"))
    ext_id = re.sub(r"[^a-p]", "a", ext_id)[:32]
    shutil.copytree(src, paths.EXTENSIONS / ext_id)
    return _register(ext_id, "folder:" + str(src))


def add_zip(data: bytes) -> dict:
    ext_id = re.sub(r"[^a-p]", "a", "z" + db.new_id().translate(str.maketrans("0123456789", "abcdefghij")))[:32]
    _unzip(io.BytesIO(data), ext_id)
    return _register(ext_id, "zip")


def set_enabled(ext_id: str, on: bool) -> None:
    db.ex("UPDATE extensions SET enabled=? WHERE id=?", (1 if on else 0, ext_id))


def remove(ext_id: str) -> None:
    if not re.fullmatch(r"[a-p]{32}", ext_id):
        raise ExtError("Mã tiện ích không hợp lệ")
    shutil.rmtree(paths.EXTENSIONS / ext_id, ignore_errors=True)
    db.ex("DELETE FROM extensions WHERE id=?", (ext_id,))


def paths_for(profile: dict) -> list[str]:
    """Thư mục tiện ích nạp khi mở hồ sơ."""
    chosen = (profile.get("settings_d") or {}).get("extensions")
    rows = listing()
    if chosen is None:
        ids = [r["id"] for r in rows if r["enabled"]]
    else:
        ids = [r["id"] for r in rows if r["id"] in chosen]
    out = []
    for r in rows:
        if r["id"] in ids and r["ok"] and (r["firefox"] == (profile["engine"] == "firefox")):
            out.append(str(paths.EXTENSIONS / r["id"]))
    return out
