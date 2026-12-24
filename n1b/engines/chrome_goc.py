"""Nhân "Chrome gốc": Google Chrome đã cài trên máy, thông tin thật của máy. Không dấu vân tay giả, không nhiễu, không
proxy, không tiện ích của app. Hồ sơ = thư mục PROFILES/<id>/ (user-data-dir).
Mở tay = Chrome bình thường. Robot / API mở (robot=True) = có cổng CDP và --enable-automation, nên trang web biết đúng
là trình duyệt đang bị điều khiển."""
from __future__ import annotations

import json
import os
import subprocess
import time
from pathlib import Path

from .. import db, paths
from ..fp import merged
from . import EngineError, Session
from .chromium import _running, parse_args

NAME = "chrome"
CAPS = {"webrtc": ("real",), "noise": (), "android": False, "webgl_pick": False}
_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
_KHONG_CHO = ("--disable-blink-features", "--user-agent", "--proxy-", "--no-sandbox")


def _exe() -> Path | None:
    for v in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
        p = Path(os.environ.get(v) or "?") / "Google" / "Chrome" / "Application" / "chrome.exe"
        if p.is_file():
            return p
    return None


def installed() -> bool:
    return _exe() is not None


def install() -> None:
    raise EngineError("Chrome gốc dùng Google Chrome đã cài trên máy — tải ở google.com/chrome")


def version() -> str:
    exe = _exe()
    vs = [d.name for d in exe.parent.iterdir() if d.is_dir() and d.name.replace(".", "").isdigit()] if exe else []
    return max(vs, key=lambda v: [int(x) for x in v.split(".")], default="")


def create(os_key: str, template: str = "") -> str:
    pid = db.new_id()
    (paths.PROFILES / pid).mkdir(parents=True, exist_ok=True)
    return pid


def regenerate(pid: str, os_key: str, template: str = "") -> None:
    raise EngineError("Chrome gốc dùng thông tin thật của máy, không có dấu vân tay để đổi")


def clone_files(src: str, dst: str) -> None:
    (paths.PROFILES / dst).mkdir(parents=True, exist_ok=True)


def info(pid: str) -> dict:
    return {"version": version(), "noise_caps": ()}


def running(pid: str) -> bool:
    return _running(pid)


def _cong(pid: str) -> str:
    try:
        port = int((paths.PROFILES / pid / "DevToolsActivePort").read_text().splitlines()[0])
        return f"http://127.0.0.1:{port}"
    except (OSError, ValueError, IndexError):
        return ""


def _tim_pid(pid: str) -> int:
    """Tiến trình Chrome chính của đúng hồ sơ này (khi app không còn giữ phiên)."""
    ps = "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { $_.CommandLine -like '*" + pid + \
         "*' -and $_.CommandLine -notlike '*--type=*' } | Select-Object -First 1 -ExpandProperty ProcessId"
    try:
        out = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True, timeout=15,
                             creationflags=_NO_WINDOW).stdout.strip()
        return int(out or 0)
    except (ValueError, OSError, subprocess.SubprocessError):
        return 0


def dong(pid: str, proc_id: int = 0) -> None:
    """Đóng êm để Chrome kịp lưu cookie; quá 10 giây mới buộc tắt."""
    if not _running(pid):
        return
    ep, da_gui = _cong(pid), False
    if ep:
        try:
            from websockets.sync.client import connect
            from ..cdp import browser_ws
            with connect(browser_ws(ep), open_timeout=3, max_size=None) as c:
                c.send(json.dumps({"id": 1, "method": "Browser.close"}))
                try:
                    c.recv(timeout=3)
                except Exception:
                    pass
            da_gui = True
        except Exception:
            pass
    proc_id = proc_id or _tim_pid(pid)
    if not da_gui and proc_id:
        subprocess.run(["taskkill", "/PID", str(proc_id)], capture_output=True, creationflags=_NO_WINDOW)
    het = time.time() + 10
    while time.time() < het:
        if not _running(pid):
            return
        time.sleep(0.2)
    if proc_id:
        subprocess.run(["taskkill", "/PID", str(proc_id), "/T", "/F"], capture_output=True, creationflags=_NO_WINDOW)


class ChromeSession(Session):
    engine = NAME

    def __init__(self, proc: subprocess.Popen, pid: str, endpoint: str):
        self._proc = proc
        self.profile_id = pid
        self.pid = proc.pid
        self.endpoint = endpoint

    def alive(self) -> bool:
        return self._proc.poll() is None

    def stop(self) -> None:
        if self.alive():
            dong(self.profile_id, self.pid)


def launch(pid: str, s: dict, proxy: str | None, extensions: list[str], headless: bool = False,
           robot: bool = False) -> Session:
    exe = _exe()
    if not exe:
        raise EngineError("Máy chưa cài Google Chrome")
    if proxy:
        raise EngineError("Chrome gốc không dùng proxy — bỏ proxy khỏi hồ sơ này rồi mở lại")
    if _running(pid):
        raise EngineError("Hồ sơ đang mở — đóng cửa sổ Chrome của hồ sơ này rồi mở lại")
    s = merged(s)
    them = parse_args(s["args"])
    for a in them:
        if a.lower().startswith(_KHONG_CHO):
            raise EngineError(f"Chrome gốc không nhận tham số {a.split('=')[0]}")
    d = paths.PROFILES / pid
    d.mkdir(parents=True, exist_ok=True)
    cong = d / "DevToolsActivePort"
    cong.unlink(missing_ok=True)
    argv = [str(exe), f"--user-data-dir={d}", "--no-first-run", "--no-default-browser-check", "--disable-background-mode"]
    if robot or headless:
        argv += ["--enable-automation", "--remote-debugging-port=0"]
    if headless:
        argv.append("--headless=new")
    if s["sound"] == "block":
        argv.append("--mute-audio")
    if s["hw_accel"] == "off":
        argv.append("--disable-gpu")
    argv += them
    if s["start_url"]:
        argv.append(s["start_url"])
    try:
        proc = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except OSError as e:
        raise EngineError(f"Không mở được Chrome: {e}") from e
    het = time.time() + 20
    while time.time() < het:
        if proc.poll() is not None:
            raise EngineError("Chrome tự đóng ngay sau khi mở")
        if _running(pid) and (_cong(pid) or not (robot or headless)):
            return ChromeSession(proc, pid, _cong(pid))
        time.sleep(0.1)
    subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True, creationflags=_NO_WINDOW)
    raise EngineError("Chrome mở quá lâu, đã dừng")
