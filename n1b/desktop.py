"""App desktop: pywebview (WebView2) không viền, thanh tiêu đề vẽ bằng HTML (như dytool). Máy chủ chạy trong luồng."""
from __future__ import annotations

import sys
import threading
import time
import urllib.error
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


class Shell:
    """Cửa sổ app hiện / ẩn. Ẩn = máy chủ và trình duyệt vẫn chạy cho app khác dùng qua API, giao diện không tải."""
    IDLE = 600                              # giây: chạy ngầm mà không ai dùng thì tự thoát

    def __init__(self, url: str, hidden: bool):
        self.win, self.url, self.hidden, self.quitting = None, url, hidden, False
        self.want = threading.Event()       # người dùng / app khác muốn thấy cửa sổ
        self.up = threading.Event()         # giao diện đã tải
        self.once = False                   # người dùng đã đóng cửa sổ: xong việc đang mượn là thoát luôn
        self.lock = threading.Lock()
        self.own: set[str] = set()          # hồ sơ đang mở lúc người dùng đóng cửa sổ
        if not hidden:
            self.want.set()

    def state(self) -> str:
        return "hidden" if self.hidden else "shown"

    def show(self) -> None:
        self.want.set()
        if not self.up.is_set():            # đang khởi động: _frameless hiện rồi tải giao diện
            return
        with self.lock:
            if self.hidden:
                self.hidden = self.once = False
                self.win.show()
                self.load()                 # trang vừa tải tự hỏi hồ sơ cần đưa lên
                _front()
                return
        _front()
        self.win.evaluate_js("window.n1bWant && n1bWant()")

    def load(self) -> None:
        from . import appview
        self.win.load_url(self.url + ("/browser" if appview.available() else ""))       # vào thẳng màn trình duyệt

    def hide(self) -> None:
        from . import appview, profiles
        self.own = profiles.running_ids() | set(appview.ids())
        with self.lock:
            self.hidden = self.once = True
            self.want.clear()
            self.win.hide()
            self.win.load_url("about:blank")

    def tidy(self) -> None:
        """Người dùng đã đóng cửa sổ: hồ sơ đang mở lúc đó thì đóng như thoát app (kể cả cái còn đang mở dở). Hồ sơ API mở sau đó: để yên."""
        from . import appview, profiles
        for pid in profiles.running_ids() & self.own:
            if not appview._busy(pid) and self.hidden and not self.want.is_set():
                try:
                    profiles.close(pid)
                except profiles.ProfileBusy:
                    pass

    def busy(self) -> bool:
        from . import backup, leases, profiles, rpa, updater
        from .web.app import _install_state
        return bool(leases.all_() or rpa.running() or backup.job.get("state") == "running" or "running" in _install_state.values()
                    or updater.job["state"] in ("down", "apply") or profiles._opening or profiles.running_ids())

    def watch(self) -> None:
        """Đang ẩn mà hết việc thì thoát: đóng cửa sổ rồi thì thoát sớm, bật ngầm từ đầu thì chờ IDLE."""
        from . import leases
        free = time.time()
        while not self.quitting:
            time.sleep(2)
            if self.hidden and self.once:
                self.tidy()
            if not self.hidden or self.busy():
                free = time.time()
            elif time.time() - free > (6 if self.once else self.IDLE) and leases.freeze("no1tdBrowser đang thoát"):
                with self.lock:
                    if not self.hidden or self.want.is_set():
                        leases.freeze("")
                        continue
                    self.quitting = True
                self.win.destroy()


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


def _frameless(window, url: str, shell: Shell) -> None:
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
    with shell.lock:
        shell.up.set()
        if shell.hidden and not shell.want.is_set():
            return
        if shell.hidden:
            shell.hidden = False
            window.show()
    shell.load()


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


def _ask3(title: str, text: str) -> int:
    """Hỏi Có / Không / Huỷ. 6 = Có, 7 = Không, còn lại = Huỷ."""
    import ctypes
    u = ctypes.WinDLL("user32")
    return u.MessageBoxW(u.FindWindowW(None, APP_NAME), text, title, 0x3 | 0x30 | 0x10000)


def _wake() -> bool:
    """App đã chạy: nhờ nó đưa cửa sổ lên. False = nó vừa tắt. Đang chạy kiểu chỉ máy chủ (n1b serve) thì mở giao diện bằng trình duyệt."""
    import ctypes
    import json
    ctypes.WinDLL("user32").AllowSetForegroundWindow(0xFFFFFFFF)     # tiến trình này vừa được người dùng bấm: nhường quyền đứng trước
    try:
        with urllib.request.urlopen(urllib.request.Request(URL + "/app/show", method="POST"), timeout=20) as r:
            if json.loads(r.read()).get("window"):
                return True
    except urllib.error.HTTPError:          # app bản cũ còn chạy
        _front()
        return True
    except OSError:
        return False
    import webbrowser
    webbrowser.open(URL)
    return True


def _claim(hidden: bool) -> bool:
    """Giành quyền chạy. False = đã có app khác chạy (đã nhờ nó hiện cửa sổ). Bản kia đang khởi động hoặc đang thoát thì chờ."""
    global _mutex
    import ctypes
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.CreateMutexW.restype, k.CloseHandle.argtypes = ctypes.c_void_p, [ctypes.c_void_p]
    name = "Local\\no1tdBrowser-app" + ("" if APP_ID == "no1td.browser" else URL.rpartition(":")[2])      # bộ cài nhìn khoá này để biết app đang mở (AppMutex)
    for _ in range(120):
        if _already(URL) and (hidden or _wake()):
            return False
        _mutex = k.CreateMutexW(None, False, name)
        if ctypes.get_last_error() != 183:
            return True
        k.CloseHandle(_mutex)
        time.sleep(0.5)
    return False


def main(hidden: bool = False) -> None:
    global URL
    for st in (sys.stdout, sys.stderr):
        try:
            st.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
    from .web.app import PORT
    URL = f"http://127.0.0.1:{PORT}"
    if not _claim(hidden):
        return
    import ctypes
    ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(APP_ID)
    from . import appview, backup, leases, profiles, rpa, updater
    shell = Shell(URL, hidden)
    appview.window.update(show=shell.show, state=shell.state)       # trước máy chủ: app khác hỏi ngay lúc vừa lên
    threading.Thread(target=_serve, args=(PORT,), daemon=True, name="server").start()
    from .engines import chromium
    threading.Thread(target=chromium.named, daemon=True, name="named").start()      # tên + trang chủ của nhân (1 lần)
    rpa.scheduler()
    backup.scheduler()
    profiles.watch_proxies()
    updater.watch()
    leases.watch()
    w, h = 1440, 880
    try:
        s = webview.screens[0]
        w, h = max(min(1680, int(s.width * 0.9)), min(1200, s.width)), max(min(1050, int(s.height * 0.88)), min(720, s.height))
    except Exception:
        pass
    api = WindowApi()
    win = webview.create_window(APP_NAME, html='<body style="margin:0;background:#f2f3f1"></body>', width=w, height=h,
                                min_size=(960, 600), background_color="#f2f3f1", frameless=True, easy_drag=False,
                                text_select=True, js_api=api, hidden=hidden)
    api._window = win
    shell.win = win
    threading.Thread(target=shell.watch, daemon=True, name="shell").start()

    def bye():
        shell.quitting = True
        win.destroy()
    updater.quitter = bye

    def closing():
        if shell.quitting:
            return True
        if not leases.freeze("no1tdBrowser đang thoát"):
            s = leases.summary() or "Có app đang dùng hồ sơ"
            a = _ask3("Thoát no1tdBrowser", f"{s}.\n\nCó: ẩn cửa sổ, xong việc thì app tự thoát.\nKhông: ngắt việc đó và thoát ngay.")
            if a == 6:
                threading.Thread(target=shell.hide, daemon=True).start()
                return False
            if a != 7:
                return False
            leases.force_freeze("no1tdBrowser đang thoát")
            profiles.close_all()
            return True
        if leave():
            return True
        leases.freeze("")
        return False

    def leave() -> bool:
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
    webview.start(_frameless, (win, URL, shell), private_mode=False, storage_path=str(paths.DATA / "webview"),
                  icon=str(paths.ROOT / "n1b/web/static/icon.ico"))         # không có thì taskbar hiện biểu tượng Python


if __name__ == "__main__":
    main()
