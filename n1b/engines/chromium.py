"""Nhân no1tdBrowser (Chromium, SDK shardx). Hồ sơ = thư mục PROFILES/<id>/ với profile.json (dấu vân tay gốc lấy
từ thư viện 220 mẫu máy thật). Cài đặt của app (fp.py) áp lên BẢN SAO cấu hình lúc mở — profile.json giữ nguyên mẫu,
đổi cài đặt không làm dấu vân tay trôi."""
from __future__ import annotations

import contextlib
import json
import os
import shlex
import threading
import time
from pathlib import Path

from .. import paths
from ..fp import merged
from . import EngineError, Session

NAME = "chromium"
LABEL = "no1tdBrowser"
OS_MAP = {"windows": "Windows", "macos": "macOS", "linux": "Linux", "android": "Android"}
CAPS = {"webrtc": ("off", "replace", "real"), "noise": ("canvas", "webgl", "audio", "client_rects", "fonts", "sensors"),
        "android": True, "webgl_pick": False}
MIRROR_REPO = "snopvsreal/no1tdBrowser-engine"
TAG_PREFIXES = ("no1tdbrowser-", "shardx-")

_sdk = None
_sdk_lock = threading.Lock()
_fixed = False


@contextlib.contextmanager
def _quiet():
    global _fixed
    if not _fixed:
        import sys
        for s in (sys.stdout, sys.stderr):
            try:
                s.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass
        _fixed = True
    yield


def sdk():
    global _sdk
    with _sdk_lock:
        if _sdk is None:
            from shardx import ShardX
            _sdk = ShardX(cache_dir=str(paths.ENGINE_DIR), profiles_dir=str(paths.PROFILES))
            _use_mirror(_sdk.runtime)
        return _sdk


# ---------------- tải nhân: bản phát hành trên GitHub, bắt buộc khớp SHA256 ----------------

def _assets() -> dict:
    import httpx
    r = httpx.get(f"https://api.github.com/repos/{MIRROR_REPO}/releases?per_page=30", follow_redirects=True,
                  headers={"Accept": "application/vnd.github+json"}, timeout=httpx.Timeout(20, connect=10))
    r.raise_for_status()
    found = [x for x in r.json() for p in TAG_PREFIXES if str(x.get("tag_name", "")).startswith(p) and not x.get("draft")]
    if not found:
        raise EngineError("Chưa có bản nhân trình duyệt nào để tải")
    rel = max(found, key=lambda x: x.get("published_at") or "")
    return {a["name"]: a for a in rel.get("assets", [])}


def _fetch(asset: dict, dest: Path) -> Path:
    import hashlib
    import httpx
    digest = str(asset.get("digest") or "")
    if not digest.startswith("sha256:"):
        raise EngineError(f"{asset.get('name')}: không có mã SHA256 — không dùng")
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".part")
    h = hashlib.sha256()
    try:
        with httpx.stream("GET", asset["browser_download_url"], follow_redirects=True,
                          timeout=httpx.Timeout(60, connect=15)) as r:
            r.raise_for_status()
            with tmp.open("wb") as f:
                for chunk in r.iter_bytes(1 << 16):
                    f.write(chunk)
                    h.update(chunk)
        if h.hexdigest() != digest[7:].lower():
            raise EngineError(f"{asset.get('name')}: SHA256 không khớp — không dùng")
        os.replace(tmp, dest)
    finally:
        tmp.unlink(missing_ok=True)
    return dest


def _name(assets: dict, key: str) -> str:
    new = key.replace("ShardX-", "no1tdBrowser-", 1)
    return new if new in assets else key


def _use_mirror(rt) -> None:
    import shutil
    import zipfile
    state: dict = {}

    def assets() -> dict:
        if "a" not in state:
            state["a"] = _assets()
        return state["a"]

    def fetch_manifest() -> dict:
        try:
            a = assets().get("runtime.json")
            if not a:
                return {}
            p = _fetch(a, rt.root / ".mirror-runtime.json")
            state["m"] = json.loads(p.read_text("utf-8"))
            p.unlink(missing_ok=True)
            return state["m"]
        except Exception as e:
            print(f"Không đọc được danh sách phiên bản nhân: {e}", flush=True)
            return {}

    def download(arch, dest: Path, unpacks: bool = False):
        a = assets().get(_name(assets(), arch.key))
        if not a:
            raise EngineError(f"Bản phát hành thiếu {arch.key}")
        tmp = _fetch(a, dest / f".{arch.key}.tmp")
        return tmp, ((state.get("m") or {}).get("archives") or {}).get(arch.key, "")

    def install_fingerprints() -> None:
        from shardx.runtime import FINGERPRINTS_ARCHIVE, FINGERPRINTS_TOP_DIR, RETIRED_TEMPLATES
        a = assets().get(_name(assets(), FINGERPRINTS_ARCHIVE.key))
        if not a:
            raise EngineError("Bản phát hành thiếu thư viện dấu vân tay")
        staging = rt.fingerprints_dir / ".staging"
        shutil.rmtree(staging, ignore_errors=True)
        tmp = _fetch(a, staging / "bundle.zip")
        with zipfile.ZipFile(tmp) as z:
            z.extractall(staging)
        src = staging / FINGERPRINTS_TOP_DIR
        for p in (src if src.exists() else staging).iterdir():
            if p.suffix == ".json":
                shutil.copy(p, rt.fingerprints_dir / p.name)
        for old in RETIRED_TEMPLATES:
            (rt.fingerprints_dir / f"{old}.json").unlink(missing_ok=True)
        shutil.rmtree(staging, ignore_errors=True)

    rt._fetch_manifest = fetch_manifest
    rt._download = download
    rt._install_fingerprints = install_fingerprints


def installed() -> bool:
    return any(paths.ENGINE_DIR.glob("ShardX-*/chrome.exe"))


def install() -> None:
    with _quiet():
        sdk().runtime.install()


def version() -> str:
    for f in paths.ENGINE_DIR.glob("ShardX-*/*.manifest"):
        return f.stem
    return ""


# ---------------- hồ sơ ----------------

def templates(os_key: str) -> list[str]:
    plat = OS_MAP.get(os_key, "Windows")
    s = sdk()
    with _quiet():
        return sorted(s.list_profiles(platform=plat))


_tpl_info: dict[str, dict] = {}


def template_info(name: str) -> dict:
    """Thông số của 1 mẫu máy để hiện trong thư viện (đọc 1 lần, nhớ lại)."""
    if name not in _tpl_info:
        try:
            c = json.loads((paths.ENGINE_DIR / "fingerprints" / f"{Path(name).name}.json").read_text("utf-8"))
        except (OSError, ValueError):
            c = {}
        nav, sc = c.get("navigator") or {}, c.get("screen") or {}
        _tpl_info[name] = {"gpu": gpu_name((c.get("webgl") or {}).get("renderer", "")), "cpu": nav.get("hardware_concurrency") or "",
                           "ram": f"{float(nav['device_memory']):g}" if nav.get("device_memory") else "",
                           "screen": f"{sc.get('width')}×{sc.get('height')}" if sc.get("width") else ""}
    return _tpl_info[name]


def gpu_name(r: str) -> str:
    """ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x2504) Direct3D11 vs_5_0…, D3D11) -> NVIDIA GeForce RTX 3060"""
    import re
    r = r.replace(", or similar", "").strip()
    m = re.match(r"ANGLE \((.*)\)$", r)
    parts = [x.strip() for x in m.group(1).split(",")] if m else [r]
    s = parts[1] if len(parts) > 1 else parts[0]
    s = re.sub(r"\s*(\(0x[0-9a-fA-F]+\)|Direct3D.*|OpenGL.*|vs_\d.*)", "", s)
    return s.replace("(R)", "").replace("(TM)", "").split("/PCIe")[0].replace("ANGLE Metal Renderer: ", "").replace("  ", " ").strip()


def create(os_key: str, template: str = "") -> str:
    """Tạo hồ sơ mới (mẫu máy thật + phần cứng ngẫu nhiên). Trả id."""
    s = sdk()
    with _quiet():
        if template:
            p = s.create_profile(template)
        else:
            p = s.create_profile(platform=OS_MAP.get(os_key, "Windows"))
    cfg = p.config
    cfg["timezone"] = "auto"
    cfg.setdefault("navigator", {})["language"] = "auto"
    with _quiet():
        s.save_profile(p)
    return p.id


def regenerate(pid: str, os_key: str, template: str = "") -> None:
    """Dấu vân tay mới, giữ cookie / dữ liệu."""
    s = sdk()
    with _quiet():
        if template:
            p = s.create_profile(template)
        else:
            p = s.create_profile(platform=OS_MAP.get(os_key, "Windows"))
    cfg = p.config
    cfg["timezone"] = "auto"
    cfg.setdefault("navigator", {})["language"] = "auto"
    (paths.PROFILES / pid / "profile.json").write_text(json.dumps(cfg, indent=2), "utf-8")
    s.delete_profile(p.id)


def clone_files(src: str, dst: str) -> None:
    """Hồ sơ nhân bản: cùng mẫu máy, phần cứng ngẫu nhiên lại, chưa đăng nhập."""
    cfg = json.loads((paths.PROFILES / src / "profile.json").read_text("utf-8"))
    from shardx import randomize_hardware
    randomize_hardware(cfg, profile_id=dst)
    d = paths.PROFILES / dst
    d.mkdir(parents=True, exist_ok=True)
    (d / "profile.json").write_text(json.dumps(cfg, indent=2), "utf-8")


def _cfg(pid: str) -> dict:
    try:
        return json.loads((paths.PROFILES / pid / "profile.json").read_text("utf-8"))
    except (OSError, ValueError) as e:
        raise EngineError("Hồ sơ hỏng: thiếu profile.json") from e


def _seen_screen(cfg: dict) -> dict:
    """Màn hình trang web thật sự đọc được: hồ sơ Windows / Linux dùng màn hình của máy, macOS / Android theo mẫu."""
    c = {"screen": dict(cfg.get("screen") or {}), "client_hints": cfg.get("client_hints") or {}, "navigator": cfg.get("navigator") or {}}
    try:
        from shardx.profile import Profile
        from shardx.screen import apply_screen_strategy, default_mode_for
        p = Profile(cfg)
        apply_screen_strategy(c, "profile" if p.claims_mobile else default_mode_for(p.platform))
    except Exception:                       # thiếu SDK / không đọc được màn hình: hiện số của mẫu
        pass
    return c["screen"]


def info(pid: str) -> dict:
    try:
        c = _cfg(pid)
    except EngineError:
        return {}
    nav = c.get("navigator") or {}
    sc = _seen_screen(c)
    ch = c.get("client_hints") or {}
    return {"ua": nav.get("user_agent", ""), "version": ch.get("brand_full_version", ""), "platform_version": ch.get("platform_version", ""),
            "screen": f"{sc.get('width')}×{sc.get('height')}" if sc else "",
            "webgl": gpu_name((c.get("webgl") or {}).get("renderer", "")), "cpu": f"{nav.get('hardware_concurrency', '')} nhân",
            "ram": f"{nav.get('device_memory', '')} GB", "template": c.get("name", ""), "noise_caps": CAPS["noise"]}


def _apply(cfg: dict, s: dict, pid: str) -> None:
    from shardx.profile import Profile
    nav = cfg.setdefault("navigator", {})
    if s["tz"] == "ip":
        cfg["timezone"] = "auto"
    elif s["tz"] == "custom" and s["tz_value"]:
        cfg["timezone"] = s["tz_value"]
    else:
        cfg["timezone"] = _host_tz()
    if s["lang"] == "custom" and s["lang_value"]:
        lang = s["lang_value"]
        base = lang.split("-")[0]
        nav.update(language=lang, accept_language=f"{lang},{base};q=0.9,en-US;q=0.8,en;q=0.7",
                   languages=[lang, base, "en-US", "en"])
        cfg["icu_locale"] = lang
    else:
        nav["language"] = "auto"
    if s["geo"] == "custom":
        try:
            cfg["geolocation"] = {"mode": "manual", "latitude": float(s["lat"]), "longitude": float(s["lng"]),
                                  "accuracy": float(s["acc"] or 50)}
        except ValueError:
            cfg["geolocation"] = {"mode": "auto"}
    elif s["geo"] == "ip":
        cfg["geolocation"] = {"mode": "auto"}
    else:
        cfg.pop("geolocation", None)
    if s["screen"] == "custom":
        w, h = int(s["screen_w"]), int(s["screen_h"])
        sc = cfg.setdefault("screen", {})
        sc.update(width=w, height=h, avail_width=w, avail_height=max(200, h - 40))
        win = cfg.setdefault("window", {})
        win.update(outer_width=w, outer_height=max(200, h - 40), inner_width=w, inner_height=max(200, h - 127))
    if s["cpu"] == "custom":
        nav["hardware_concurrency"] = int(s["cpu_value"])
    if s["ram"] == "custom":
        nav["device_memory"] = min(8, int(s["ram_value"]))      # web chỉ thấy tối đa 8 GB
    prof = Profile(cfg, id=pid)
    prof.set_noise(*[n for n in s["noise"] if n in CAPS["noise"]])
    cfg["noise"] = prof.config["noise"]


def _host_tz() -> str:
    off = -time.timezone if not time.daylight else -time.altzone
    h = round(off / 3600)
    return "UTC" if h == 0 else f"Etc/GMT{'-' if h > 0 else '+'}{abs(h)}"


def _prefs(pid: str, s: dict) -> None:
    """Quyền vị trí, ảnh, Do Not Track: ghi vào Preferences của hồ sơ trước khi mở."""
    pf = paths.PROFILES / pid / "Default" / "Preferences"
    try:
        prefs = json.loads(pf.read_text("utf-8"))
    except (OSError, ValueError):
        prefs = {}
    cs = prefs.setdefault("profile", {}).setdefault("default_content_setting_values", {})
    cs["geolocation"] = 2 if s["geo"] == "block" else (1 if s["geo_prompt"] == "allow" else 3)
    cs["images"] = 2 if s["images"] == "block" else 1
    if s["dnt"] != "default":
        prefs["enable_do_not_track"] = s["dnt"] == "on"
    prefs.setdefault("session", {})["restore_on_startup"] = 5
    prefs.setdefault("profile", {})["exit_type"] = "Normal"
    pf.parent.mkdir(parents=True, exist_ok=True)
    pf.write_text(json.dumps(prefs, ensure_ascii=False), "utf-8")


_BLOCKED = ("--user-data-dir", "--fingerprint-profile", "--remote-debugging", "--remote-allow-origins",
            "--proxy-server", "--load-extension", "--disable-extensions-except", "--headless", "--shardx-")


def parse_args(text: str) -> list[str]:
    try:
        args = shlex.split(text or "", posix=True)
    except ValueError as e:
        raise EngineError(f"Tham số khởi động sai cú pháp: {e}") from e
    for a in args:
        if not a.startswith("--"):
            raise EngineError(f"Tham số phải bắt đầu bằng -- : {a}")
        if a.lower().startswith(_BLOCKED):
            raise EngineError(f"Tham số {a.split('=')[0]} do app tự đặt")
    return args


class ChromiumSession(Session):
    engine = NAME

    def __init__(self, bs, pid: str):
        self._bs = bs
        self.endpoint = bs.cdp_url or ""
        self.profile_id = pid
        self.pid = getattr(bs, "pid", 0) or 0

    def alive(self) -> bool:
        return _running(self.profile_id)

    def stop(self) -> None:
        try:
            self._bs.stop()
        except Exception:
            pass


def _running(pid: str) -> bool:
    lock = paths.PROFILES / pid / "lockfile"
    if not lock.exists():
        return False
    try:
        os.remove(lock)
        return False
    except PermissionError:
        return True
    except OSError:
        return False


def running(pid: str) -> bool:
    return _running(pid)


def launch(pid: str, s: dict, proxy: str | None, extensions: list[str], headless: bool = False) -> Session:
    from shardx.profile import Profile
    s = merged(s)
    cfg = _cfg(pid)
    _apply(cfg, s, pid)
    _prefs(pid, s)
    for f in ("Current Session", "Current Tabs", "Last Session", "Last Tabs"):
        (paths.PROFILES / pid / "Default" / f).unlink(missing_ok=True)
    for f in (paths.PROFILES / pid / "Default" / "Sessions").glob("*_*"):      # bản Chromium mới để phiên tab ở đây
        if f.name.startswith(("Session_", "Tabs_")):
            f.unlink(missing_ok=True)
    kw: dict = {"cdp": True, "headless": headless, "hide_profile_name": True,
                "webrtc": {"off": "block", "replace": "auto", "real": "auto"}[s["webrtc"]]}
    if proxy:
        kw["proxy"] = proxy
    if s["screen"] == "host":
        kw["screen_mode"] = "use_host"
    elif s["screen"] == "custom":           # không đặt thì SDK ghi đè bằng màn hình thật (mặc định của Windows / Linux)
        kw["screen_mode"] = "profile"
    if s["quic"] in ("on", "off"):
        kw["quic"] = s["quic"] == "on"
    args = parse_args(s["args"])
    if s["sound"] == "block":
        args.append("--mute-audio")
    if s["hw_accel"] == "off":
        args.append("--disable-gpu")
    feats_off = []
    if s["kyber_off"]:
        feats_off += ["PostQuantumKyber", "UseMLKEM"]
    if s["webgpu"] == "off":
        feats_off.append("WebGPU")
    if feats_off:
        args.append("--disable-features=" + ",".join(feats_off))
    if extensions:
        args.append("--load-extension=" + ",".join(extensions))
    if s["start_url"]:
        args.append(s["start_url"])
    if args:
        kw["extra_args"] = args
    try:
        with _quiet():
            bs = sdk().launch(Profile(cfg, id=pid), **kw)
    except Exception as e:
        raise EngineError(f"Không mở được hồ sơ: {e}") from e
    return ChromiumSession(bs, pid)
