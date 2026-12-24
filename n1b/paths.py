"""Nơi để dữ liệu. Mọi thứ nằm trong thư mục app (gói gọn 1 thư mục như dytool): data/ cạnh mã nguồn / cạnh file chạy.
Đặt biến N1B_DATA để dùng chỗ khác (thử nghiệm)."""
from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("N1B_DATA") or ROOT / "data")
ENGINE_DIR = DATA / "engine"              # nhân no1tdBrowser + 220 mẫu dấu vân tay (SDK shardx)
PROFILES = DATA / "profiles"              # mỗi hồ sơ 1 thư mục <id 32 hex>
TRASH = DATA / "trash"
KEPT = DATA / "kept"                      # dữ liệu nhân cũ của hồ sơ đã đổi nhân: kept/<id>/<nhân>
EXTENSIONS = DATA / "extensions"
FIREFOX_DIR = DATA / "firefox"            # nhân Firefox (Camoucat)
LOGS = DATA / "logs"
DB_FILE = DATA / "app.db"

for _d in (DATA, PROFILES, TRASH, EXTENSIONS, LOGS):
    _d.mkdir(parents=True, exist_ok=True)


def profile_dir(pid: str) -> Path:
    return PROFILES / pid
