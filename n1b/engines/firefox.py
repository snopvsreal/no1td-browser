"""Nhân Firefox = Camoucat (github.com/daijro/camoucat, MPL-2.0; driver camoucore MIT). Hồ sơ = PROFILES/<id>/ với
fingerprint.json (dấu vân tay Firefox sinh 1 lần bằng fpgen lúc tạo -> lần mở nào cũng giống nhau) + ud/ (dữ liệu
Firefox: cookie, lịch sử). Mỗi trình duyệt chạy trong 1 luồng riêng (Playwright sync API gắn với luồng tạo ra nó).
Cài nhân, GeoIP: vào data/firefox (mặc định camoucat để ở AppData — máy người dùng chặn exe trong AppData)."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

from .. import paths
from ..fp import merged
from . import EngineError, Session

NAME = "firefox"
LABEL = "Firefox"
OS_MAP = {"windows": "windows", "macos": "macos", "linux": "linux"}
CAPS = {"webrtc": ("off", "replace", "real"), "noise": ("canvas",), "android": False, "webgl_pick": True}


def redirect() -> None:
    """Chuyển thư mục cài nhân / GeoIP của camoucore vào data/firefox. Gọi trước khi dùng camoucat."""
    import camoucore.product as product
    import camoucore.geolocation as geo
    base = paths.FIREFOX_DIR
    product.user_cache_dir = lambda name, *a, **k: str(base / "cache" / name)
    product.user_config_dir = lambda name, *a, **k: str(base / "config" / name)
    geo.GEOIP_DIR = base / "geoip"
    geo.MMDB_DIR = geo.GEOIP_DIR / "mmdb"
    geo.GEOIP_CONFIG = geo.GEOIP_DIR / "config.yml"
    os.environ.setdefault("CAMOUCAT_TELEMETRY", "0")


def _exe() -> Path | None:
    for p in (paths.FIREFOX_DIR / "cache").rglob("camoucat.exe"):
        return p
    for p in (paths.FIREFOX_DIR / "cache").rglob("camoufox.exe"):
        return p
    return None


def installed() -> bool:
    return _exe() is not None


def install() -> None:
    """Tải nhân Firefox + GeoIP + mô hình dấu vân tay (tiến trình riêng: lệnh fetch của camoucat)."""
    code = "from n1b.engines import firefox as f; f.redirect(); import sys; sys.argv=['camoucat','fetch']; " \
           "from camoucat.__main__ import cli; cli()"
    r = subprocess.run([sys.executable, "-c", code], cwd=str(paths.ROOT), capture_output=True, text=True,
                       encoding="utf-8", errors="replace", timeout=3600)
    if r.returncode != 0 or not installed():
        tail = (r.stderr or r.stdout or "").strip().splitlines()[-3:]
        raise EngineError("Không tải được nhân Firefox: " + " / ".join(tail))


def version() -> str:
    exe = _exe()
    if not exe:
        return ""
    for f in (exe.parent / "version.json",):
        try:
            return str(json.loads(f.read_text("utf-8")).get("version", ""))
        except (OSError, ValueError):
            pass
    return exe.parent.name


# ---------------- hồ sơ ----------------

def _fp_file(pid: str) -> Path:
    return paths.PROFILES / pid / "fingerprint.json"


def _generate(os_key: str) -> dict:
    redirect()
    from camoucat.fingerprints import generate_fingerprint
    return generate_fingerprint(os=OS_MAP.get(os_key, "windows"))


def create(os_key: str, template: str = "") -> str:
    from .. import db
    pid = db.new_id()
    d = paths.PROFILES / pid
    d.mkdir(parents=True, exist_ok=True)
    _fp_file(pid).write_text(json.dumps(_generate(os_key)), "utf-8")
    return pid


def regenerate(pid: str, os_key: str, template: str = "") -> None:
    _fp_file(pid).write_text(json.dumps(_generate(os_key)), "utf-8")


def clone_files(src: str, dst: str) -> None:
    d = paths.PROFILES / dst
    d.mkdir(parents=True, exist_ok=True)
    os_key = "windows"
    try:
        ua = json.loads(_fp_file(src).read_text("utf-8")).get("navigator", {}).get("userAgent", "")
        os_key = "macos" if "Mac OS" in ua else "linux" if "Linux" in ua else "windows"
    except (OSError, ValueError):
        pass
    _fp_file(dst).write_text(json.dumps(_generate(os_key)), "utf-8")


def _seen_cpu(n) -> object:
    """Camoucat không báo nhiều nhân hơn máy thật (trang web đo được)."""
    try:
        redirect()
        from camoucore.camoucat.fingerprints import host_cpu_count
        return min(int(n), host_cpu_count() or int(n))
    except Exception:
        return n or ""


def info(pid: str) -> dict:
    from .chromium import gpu_name
    try:
        fp = json.loads(_fp_file(pid).read_text("utf-8"))
    except (OSError, ValueError):
        return {}
    nav = fp.get("navigator") or {}
    sc = fp.get("screen") or {}
    gl = fp.get("webgl") or {}
    ren = gl.get("unmaskedRenderer") or gl.get("renderer") or (fp.get("gpu") or {}).get("renderer") or ""
    return {"ua": nav.get("userAgent", ""), "version": version(),
            "screen": f"{sc.get('width')}×{sc.get('height')}" if sc else "", "webgl": gpu_name(str(ren))[:120],
            "cpu": f"{_seen_cpu(nav.get('hardwareConcurrency'))} nhân", "ram": "—", "template": "fpgen",
            "noise_caps": CAPS["noise"]}


def _proxy(url: str | None) -> dict | None:
    if not url:
        return None
    from urllib.parse import unquote, urlsplit
    u = urlsplit(url)
    out = {"server": f"{u.scheme}://{u.hostname}:{u.port}"}
    if u.username:
        out["username"] = unquote(u.username)
        out["password"] = unquote(u.password or "")
    return out


class FirefoxSession(Session):
    engine = NAME

    def __init__(self, pid: str):
        self.profile_id = pid
        self._stop = threading.Event()
        self._ready = threading.Event()
        self._closed = threading.Event()
        self._err: Exception | None = None
        self._thread: threading.Thread | None = None

    def alive(self) -> bool:
        return bool(self._thread and self._thread.is_alive() and not self._closed.is_set())

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(15)


_running: dict[str, FirefoxSession] = {}


def running(pid: str) -> bool:
    s = _running.get(pid)
    return bool(s and s.alive())


def launch(pid: str, s: dict, proxy: str | None, extensions: list[str], headless: bool = False) -> Session:
    redirect()
    s = merged(s)
    exe = _exe()
    if not exe:
        raise EngineError("Chưa tải nhân Firefox — vào Cài đặt › Nhân trình duyệt")
    try:
        fp = json.loads(_fp_file(pid).read_text("utf-8"))
    except (OSError, ValueError) as e:
        raise EngineError("Hồ sơ hỏng: thiếu dấu vân tay") from e
    opts: dict = {"persistent_context": True, "user_data_dir": str(paths.PROFILES / pid / "ud"), "headless": headless,
                  "fingerprint": fp, "i_know_what_im_doing": True, "telemetry": False, "executable_path": str(exe),
                  "block_webrtc": s["webrtc"] == "off", "block_images": s["images"] == "block",
                  "canvas_noise": "canvas" in s["noise"], "enable_cache": True}
    px = _proxy(proxy)
    if px:
        opts["proxy"] = px
    want_geoip = s["tz"] == "ip" or s["lang"] == "ip" or s["geo"] == "ip" or s["webrtc"] == "replace"
    if want_geoip:
        opts["geoip"] = True
    if s["lang"] == "custom" and s["lang_value"]:
        opts["locale"] = s["lang_value"]
    cfg: dict = {}
    if s["tz"] == "custom" and s["tz_value"]:
        cfg["timezone"] = s["tz_value"]
    if s["geo"] == "custom":
        try:
            cfg.update({"geolocation:latitude": float(s["lat"]), "geolocation:longitude": float(s["lng"]),
                        "geolocation:accuracy": float(s["acc"] or 50)})
        except ValueError:
            pass
    if s["cpu"] == "custom":
        cfg["navigator.hardwareConcurrency"] = int(s["cpu_value"])
    if s["screen"] == "custom":
        opts["window"] = (int(s["screen_w"]), int(s["screen_h"]))
    if cfg:
        opts["config"] = cfg
    prefs: dict = {"browser.sessionstore.resume_from_crash": False, "browser.startup.page": 0}
    if s["geo"] == "block":
        prefs["geo.enabled"] = False
    elif s["geo_prompt"] == "allow":
        prefs["permissions.default.geo"] = 1
    if s["dnt"] != "default":
        prefs["privacy.donottrackheader.enabled"] = s["dnt"] == "on"
    if s["sound"] == "block":
        prefs["media.volume_scale"] = "0.0"
    if s["hw_accel"] == "off":
        prefs["layers.acceleration.disabled"] = True
    if s["kyber_off"]:
        prefs["security.tls.enable_kyber"] = False
        prefs["network.http.http3.enable_kyber"] = False
    opts["firefox_user_prefs"] = prefs
    if extensions:
        opts["addons"] = extensions
    args = []
    from .chromium import parse_args
    if s["args"]:
        args = parse_args(s["args"])
    if args:
        opts["args"] = args

    sess = FirefoxSession(pid)

    def run():
        try:
            from camoucat.sync_api import Camoucat
            with Camoucat(**opts) as ctx:
                ctx.on("close", lambda *_: sess._closed.set())
                page = ctx.pages[0] if ctx.pages else ctx.new_page()
                if s["start_url"]:
                    try:
                        page.goto(s["start_url"], wait_until="domcontentloaded", timeout=60000)
                    except Exception:
                        pass
                sess._ready.set()
                while not sess._stop.is_set() and not sess._closed.is_set():
                    try:
                        if not ctx.pages:          # người dùng đóng hết tab = đóng trình duyệt
                            break
                        ctx.pages[0].wait_for_timeout(500)
                    except Exception:
                        break
        except Exception as e:
            sess._err = e
        finally:
            sess._closed.set()
            sess._ready.set()
            _running.pop(pid, None)

    t = threading.Thread(target=run, daemon=True, name=f"firefox-{pid[:8]}")
    sess._thread = t
    _running[pid] = sess
    t.start()
    sess._ready.wait(180)
    if sess._err:
        raise EngineError(f"Không mở được Firefox: {sess._err}")
    return sess
