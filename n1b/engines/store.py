"""Kho nhân của app: các bản phát hành ở github.com/snopvsreal/no1tdBrowser-engine, 2 nhân chung 1 kho, phân biệt bằng tag
(no1tdchromium-… / no1tdfox-…). File nào cũng phải khớp SHA256 GitHub công bố (asset.digest) mới dùng."""
from __future__ import annotations

import os
from pathlib import Path

from . import EngineError

REPO = "snopvsreal/no1tdBrowser-engine"


def latest(*prefixes: str) -> dict:
    """Bản phát hành mới nhất có tag bắt đầu bằng 1 trong các tiền tố."""
    import httpx
    r = httpx.get(f"https://api.github.com/repos/{REPO}/releases?per_page=30", follow_redirects=True,
                  headers={"Accept": "application/vnd.github+json"}, timeout=httpx.Timeout(20, connect=10))
    r.raise_for_status()
    found = [x for x in r.json() if str(x.get("tag_name", "")).startswith(prefixes) and not x.get("draft")]
    if not found:
        raise EngineError("Chưa có bản nhân trình duyệt nào để tải")
    return max(found, key=lambda x: x.get("published_at") or "")


def assets(rel: dict) -> dict:
    return {a["name"]: a for a in rel.get("assets", [])}


def fetch(asset: dict, dest: Path, step=None) -> Path:
    import hashlib
    import httpx
    digest = str(asset.get("digest") or "")
    if not digest.startswith("sha256:"):
        raise EngineError(f"{asset.get('name')}: không có mã SHA256 — không dùng")
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".part")
    h, n = hashlib.sha256(), 0
    try:
        with httpx.stream("GET", asset["browser_download_url"], follow_redirects=True,
                          timeout=httpx.Timeout(60, connect=15)) as r:
            r.raise_for_status()
            with tmp.open("wb") as f:
                for chunk in r.iter_bytes(1 << 20):
                    f.write(chunk)
                    h.update(chunk)
                    n += len(chunk)
                    if step:
                        step(n)
        if h.hexdigest() != digest[7:].lower():
            raise EngineError(f"{asset.get('name')}: SHA256 không khớp — không dùng")
        os.replace(tmp, dest)
    finally:
        tmp.unlink(missing_ok=True)
    return dest
