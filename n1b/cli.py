"""n1b                 -> mở app desktop
n1b --an            -> chạy ngầm, không hiện cửa sổ (app khác bật để dùng API); bấm biểu tượng app là hiện
n1b serve           -> chỉ máy chủ (mở http://127.0.0.1:51325 bằng trình duyệt)
n1b open <mã hồ sơ> -> mở 1 hồ sơ (shortcut ngoài Desktop dùng lệnh này)"""
from __future__ import annotations

import json
import sys
import time
import urllib.request


def main() -> None:
    a = sys.argv[1:]
    if not a or a[0] == "app":
        from .desktop import main as run
        run()
    elif a[0] == "--an":
        from .desktop import main as run
        run(hidden=True)
    elif a[0] == "serve":
        import uvicorn
        from . import leases, rpa
        from .web.app import PORT, create_app
        rpa.scheduler()
        leases.watch()
        print(f"no1tdBrowser: http://127.0.0.1:{PORT}", flush=True)
        uvicorn.run(create_app(), host="127.0.0.1", port=PORT, log_level="warning")
    elif a[0] == "open" and len(a) > 1:
        from .web.app import PORT
        url = f"http://127.0.0.1:{PORT}/api/v1/profiles/{a[1]}/start?robot=0"
        try:
            urllib.request.urlopen(urllib.request.Request(url, method="POST"), timeout=120)
        except Exception:
            # app chưa chạy: mở hồ sơ ngay trong tiến trình này, chờ tới khi đóng
            from . import profiles
            profiles.open_(a[1])
            while profiles.is_running(a[1]):
                time.sleep(2)
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
