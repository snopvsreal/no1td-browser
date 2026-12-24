"""Cửa sổ dùng thử bản đang làm: trình duyệt THẬT nhưng dữ liệu riêng ở data-khung/, không đụng hồ sơ của app chính.
  .venv\\Scripts\\pythonw.exe scripts\\thu.py"""
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.append(str(ROOT / "libs-thu"))      # cryptography, tới khi cài vào .venv
os.chdir(ROOT)
os.environ["N1B_DATA"], os.environ["N1B_PORT"] = str(ROOT / "data-khung"), "51406"
from n1b import desktop            # noqa: E402

desktop.APP_NAME, desktop.APP_ID = "no1tdBrowser - dùng thử trình duyệt trong app", "no1td.browser.thu3"
desktop.main()
