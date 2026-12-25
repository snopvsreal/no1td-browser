"""App desktop: pywebview (WebView2) không viền, thanh tiêu đề vẽ bằng HTML (như dytool). Máy chủ chạy trong luồng."""
from __future__ import annotations

import sys
import threading
import time
import urllib.request

import uvicorn
import webview

from . import APP_NAME, paths

URL = ""
APP_ID = "no1td.browser"


class WindowApi:
    def __init__(self):
        self._window = None

    def win(self, act: str):
        from . import winchrome
        w = self._window
        if act == "min":
            from . import native_pane
            native_pane.before_minimize()
            w.minimize()
        elif act == "max":
            w.restore() if winchrome.is_maximized(w.native) else w.maximize()
        elif act == "close":
            w.destroy()


def _serve(port: int) -> None:
    from .web.app import create_app
    cfg = uvicorn.Config(create_app(), host="127.0.0.1", port=port, log_level="warning", access_log=False)
    uvicorn.Server(cfg).run()


def _wait(url: str, sec: float = 30) -> bool:
    end = time.time() + sec
    while time.time() < end:
        try:
            urllib.request.urlopen(url + "/partials/rev", timeout=1)
            return True
        except Exception:
            time.sleep(0.15)
    return False


def _already(url: str) -> bool:
    try:
        urllib.request.urlopen(url + "/partials/rev", timeout=0.6)
        return True
    except Exception:
        return False


def _frameless(window, url: str) -> None:
    try:
        from System import Action
        from . import winchrome
        window.events.loaded.wait(20)
        form = window.native
        for _ in range(50):
            if form is not None:
                break
            time.sleep(0.1)
            form = window.native
        form.Invoke(Action(lambda: (winchrome.install(form), winchrome.enable_drag_regions(form))))
        from . import native_pane                # hồ sơ mở trong app: cửa sổ trình duyệt bám theo cửa sổ này
        form.Invoke(Action(lambda: native_pane.set_host(form.Handle.ToInt64(), form.browser.webview.Handle.ToInt64(),
                                                        lambda: form.BeginInvoke(Action(lambda: (form.Activate(), form.browser.webview.Focus()))))))
        winchrome.listeners.append(native_pane.host_changed)
        from . import appview
        appview.recover()                       # trước khi tải giao diện: trang hỏi /appview ngay lúc vào
    except Exception as e:
        print("Không bật được khung cửa sổ tự vẽ:", e, flush=True)
    _wait(url)
    try:
        from . import appview
        if appview.available():             # vào thẳng màn trình duyệt
            url += "/browser"
    except Exception:
        pass
    window.load_url(url)


_mutex = None


def _front() -> None:
    """Bấm biểu tượng lần 2: đưa cửa sổ đang mở lên trước."""
    import ctypes
    u = ctypes.WinDLL("user32")
    h = u.FindWindowW(None, APP_NAME)
    if h:
        if u.IsIconic(h):
            u.ShowWindow(h, 9)
        u.SetForegroundWindow(h)


def main() -> None:
    global URL
    for st in (sys.stdout, sys.stderr):
        try:
            st.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
    from .web.app import PORT
    URL = f"http://127.0.0.1:{PORT}"
    if _already(URL):                   # app đã mở: không mở lần 2
        _front()
        return
    import ctypes
    if APP_ID == "no1td.browser":       # bộ cài nhìn khoá này để biết app đang mở (AppMutex)
        global _mutex
        _mutex = ctypes.windll.kernel32.CreateMutexW(None, False, "Local\\no1tdBrowser-app")
    ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(APP_ID)
    from . import backup, profiles, rpa, updater
    threading.Thread(target=_serve, args=(PORT,), daemon=True, name="server").start()
    from .engines import chromium
    threading.Thread(target=chromium.named, daemon=True, name="named").start()      # tên + trang chủ của nhân (1 lần)
    rpa.scheduler()
    backup.scheduler()
    profiles.watch_proxies()
    updater.watch()
    w, h = 1440, 880
    try:
        s = webview.screens[0]
        w, h = max(min(1680, int(s.width * 0.9)), min(1200, s.width)), max(min(1050, int(s.height * 0.88)), min(720, s.height))
    except Exception:
        pass
    api = WindowApi()
    win = webview.create_window(APP_NAME, html='<body style="margin:0;background:#f2f3f1"></body>', width=w, height=h,
                                min_size=(960, 600), background_color="#f2f3f1", frameless=True, easy_drag=False,
                                text_select=True, js_api=api)
    api._window = win
    updater.quitter = win.destroy

    def closing():
        if backup.job.get("state") == "running" and not win.create_confirmation_dialog("Thoát no1tdBrowser", "Đang sao lưu hoặc khôi phục. Dừng lại và thoát?"):
            return False
        try:
            n = len(profiles.running_ids())
        except Exception:
            n = 0
        if n:
            ok = win.create_confirmation_dialog("Thoát no1tdBrowser", f"Đang mở {n} hồ sơ. Đóng tất cả và thoát?")
            if not ok:
                return False
            profiles.close_all()
        return True
    win.events.closing += closing
    webview.settings["ALLOW_DOWNLOADS"] = True
    webview.start(_frameless, (win, URL), private_mode=False, storage_path=str(paths.DATA / "webview"),
                  icon=str(paths.ROOT / "n1b/web/static/icon.ico"))         # không có thì taskbar hiện biểu tượng Python


if __name__ == "__main__":
    main()
