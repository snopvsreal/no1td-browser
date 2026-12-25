"""Nhân no1tdFox = Camoucat đổi tên (github.com/daijro/camoucat, MPL-2.0; driver camoucore MIT), tải từ kho nhân (store.py). Hồ sơ = PROFILES/<id>/ với
fingerprint.json (dấu vân tay Firefox sinh 1 lần bằng fpgen lúc tạo -> lần mở nào cũng giống nhau) + ud/ (dữ liệu
Firefox: cookie, lịch sử). Mỗi trình duyệt chạy trong 1 luồng riêng (Playwright sync API gắn với luồng tạo ra nó).
Cài nhân, GeoIP: vào data/firefox (mặc định camoucat để ở AppData — máy người dùng chặn exe trong AppData)."""
from __future__ import annotations

import ctypes
import json
import os
import queue
import re
import subprocess
import sys
import threading
import time
import urllib.parse
import uuid
from concurrent.futures import Future
from pathlib import Path

from .. import paths
from ..fp import merged, urls, words
from . import EngineError, Session, store

NAME = "firefox"
LABEL = "no1tdFox"
TAG_PREFIX, ASSET = "no1tdfox-", "no1tdFox-Windows-x86_64.zip"
TREE = paths.FIREFOX_DIR / "no1tdFox"                              # nhân đang dùng
HOME = (paths.ROOT / "n1b" / "home" / "home.html").as_uri()        # trang chủ, cùng kiểu với chrome://no1td
BLANK = ("", "about:blank", HOME)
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
    exe = TREE / "camoucat.exe"
    if exe.exists():
        return exe
    for name in ("camoucat.exe", "camoufox.exe"):       # nhân tải bằng app 0.1.1 trở về trước: vẫn dùng tới lần cập nhật
        for p in (paths.FIREFOX_DIR / "cache").rglob(name):
            return p
    return None


def installed() -> bool:
    return _exe() is not None


def _tag() -> str:
    try:
        return str(json.loads((TREE / "version.json").read_text("utf-8")).get("tag", ""))
    except (OSError, ValueError):
        return ""


def install() -> None:
    """Tải lần đầu hoặc cập nhật từ kho nhân. Bản đang có giữ nguyên tới khi bản mới giải nén xong."""
    rel = store.latest(TAG_PREFIX)
    tag = str(rel["tag_name"])
    if _tag() != tag:
        _install_tree(rel, tag)
    _extras()


def _install_tree(rel: dict, tag: str) -> None:
    import shutil
    import zipfile
    a = store.assets(rel).get(ASSET)
    if not a:
        raise EngineError(f"Bản phát hành {tag} thiếu {ASSET}")
    base = paths.FIREFOX_DIR
    base.mkdir(parents=True, exist_ok=True)
    new, old, pack = base / "no1tdFox.moi", base / "no1tdFox.cu", base / "no1tdFox.zip"
    for d in (new, old):                    # dở dang từ lần trước
        shutil.rmtree(d, ignore_errors=True)
    need = int(a.get("size") or 0) * 3      # file zip + phần giải nén (~1,5 lần)
    if shutil.disk_usage(base).free < need:
        raise EngineError(f"Ổ đĩa cần trống ít nhất {need / 1e9:.0f} GB để tải no1tdFox")
    try:
        store.fetch(a, pack)
        with zipfile.ZipFile(pack) as z:
            z.extractall(new)
        if not all((new / x).exists() for x in ("camoucat.exe", "application.ini", "properties.json", "xul.dll")):
            raise EngineError("File no1tdFox tải về thiếu thành phần")
        ver, _, build = tag.removeprefix(TAG_PREFIX).partition("-")
        (new / "version.json").write_text(json.dumps({"version": ver, "build": build, "tag": tag}), "utf-8")
        try:
            if TREE.exists():
                TREE.rename(old)
            new.rename(TREE)
        except OSError as e:
            if old.exists() and not TREE.exists():
                old.rename(TREE)
            raise EngineError("Không thay được no1tdFox đang có. Đóng hết hồ sơ no1tdFox rồi thử lại") from e
    finally:
        pack.unlink(missing_ok=True)
        shutil.rmtree(new, ignore_errors=True)
    shutil.rmtree(old, ignore_errors=True)
    shutil.rmtree(base / "cache" / "camoucat" / "browsers", ignore_errors=True)     # nhân Camoucat của app cũ (~2,5 GB)


def _extras() -> None:
    """GeoIP (múi giờ, ngôn ngữ theo IP) + mô hình dấu vân tay. Tiến trình riêng: camoucore in tiến độ ra màn hình."""
    code = ("from n1b.engines import firefox as f; f.redirect()\n"
            "from camoucore.geolocation import download_mmdb, needs_update\n"
            "from camoucore.fpgen_model import ensure_fpgen_model\n"
            "if needs_update(): download_mmdb()\n"
            "ensure_fpgen_model()")
    r = subprocess.run([sys.executable, "-c", code], cwd=str(paths.ROOT), capture_output=True, text=True,
                       encoding="utf-8", errors="replace", timeout=1800)
    if r.returncode != 0:
        tail = (r.stderr or r.stdout or "").strip().splitlines()[-3:]
        raise EngineError("Đã có no1tdFox nhưng chưa tải được dữ liệu GeoIP: " + " / ".join(tail))


def version() -> str:
    exe = _exe()
    if not exe:
        return ""
    try:
        v = json.loads((exe.parent / "version.json").read_text("utf-8"))
        return "-".join(str(v[k]) for k in ("version", "build") if v.get(k))
    except (OSError, ValueError):
        return exe.parent.name


# ---------------- hồ sơ ----------------

def _fp_file(pid: str) -> Path:
    return paths.PROFILES / pid / "fingerprint.json"


def gpus(os_key: str) -> list[tuple[str, str]]:
    """Card đồ hoạ Firefox thật từng báo trên hệ điều hành này: ("hãng|chuỗi đầy đủ", tên card)."""
    from .chromium import gpu_name
    redirect()
    from camoucore.camoucat.webgl import firefox_gpus
    out = {}
    for v, x in firefox_gpus(OS_MAP.get(os_key, "windows")):
        if "Basic Render" not in x and "Generic" not in x and x != "Mozilla":
            out.setdefault(gpu_name(x), f"{v}|{x}")
    return sorted(((k, g) for g, k in out.items()), key=lambda x: x[1].lower())


def _gpu(fp: dict, s: dict) -> dict:
    """Card trang web thấy: người dùng chọn, không thì đúng card ghi trong vân tay (camoucat tự rút card khác khi bật nhiễu)."""
    from camoucore.camoucat.webgl import firefox_gpus
    ua = (fp.get("navigator") or {}).get("userAgent", "")
    osn = "macos" if "Mac OS" in ua else "linux" if "Linux" in ua else "windows"
    own = fp.get("gpu") or {}
    for v, x in (tuple((s["webgl_pick"] + "|").split("|")[:2]), (own.get("vendor"), own.get("renderer"))):
        if (v, x) in firefox_gpus(osn):
            return {"webgl_config": (v, x), "os": osn}
    return {}


def _generate(os_key: str) -> dict:
    redirect()
    from camoucat.fingerprints import generate_fingerprint
    for _ in range(12):         # bỏ mẫu không có card thật (máy ảo): trang web để ý ngay
        fp = generate_fingerprint(os=OS_MAP.get(os_key, "windows"))
        ren = str((fp.get("gpu") or {}).get("renderer") or "")
        if ren and "Basic Render" not in ren and "Generic" not in ren and ren != "Mozilla":
            break
    return fp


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
    ver = version()
    ua = re.sub(r"(rv:|Firefox/)[\d.]+", lambda m: m[1] + ver.split(".")[0] + ".0", nav.get("userAgent", "")) if ver[:1].isdigit() else nav.get("userAgent", "")
    return {"ua": ua, "version": ver,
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


def _load_cookies(pid: str, ctx) -> None:
    """Cookie chờ nạp (dán ở form, chép từ nhân khác): nạp trước khi mở trang rồi xoá file."""
    f = paths.PROFILES / pid / "pending_cookies.json"
    if not f.exists():
        return
    try:
        items = [{k: v for k, v in c.items() if k != "hostOnly"} for c in json.loads(f.read_text("utf-8"))]
        try:
            ctx.add_cookies(items)
        except Exception:                   # 1 cookie sai là cả loạt bị từ chối -> nạp từng cái
            for c in items:
                try:
                    ctx.add_cookies([c])
                except Exception:
                    pass
        f.unlink(missing_ok=True)
    except (OSError, ValueError):
        pass


class FirefoxSession(Session):
    engine = NAME

    def __init__(self, pid: str):
        self.profile_id = pid
        self._stop = threading.Event()
        self._ready = threading.Event()
        self._closed = threading.Event()
        self._err: Exception | None = None
        self._thread: threading.Thread | None = None
        self._q: queue.SimpleQueue = queue.SimpleQueue()    # việc của khung trong app, chạy ở luồng của Firefox
        self.pages: dict[str, object] = {}                  # mã tab -> trang
        self.subs: dict = {}                                # tab của khung -> hàm nhận tin (fox_view.py)
        self._dlg: dict = {}                                # mã tab -> hộp nhắc đang chờ trả lời
        self._dl: dict = {}
        self._own = False                                   # trang sắp hiện là do khung mở

    # ---------- khung trong app (fox_view.py) ----------
    def call(self, fn, *a) -> Future:
        f: Future = Future()
        if self._closed.is_set():
            f.set_exception(EngineError("no1tdFox đã đóng"))
        else:
            self._q.put((f, fn, a))
        return f

    def _drain(self) -> None:
        while True:
            try:
                f, fn, a = self._q.get_nowait()
            except queue.Empty:
                return
            try:
                f.set_result(fn(*a))
            except Exception as e:      # noqa: BLE001 — trang vừa đóng, quá giờ…
                f.set_exception(e)

    def _emit(self, **m) -> None:
        for cb in list(self.subs.values()):
            try:
                cb(m)
            except Exception as e:      # noqa: BLE001
                print("Tin Firefox:", e, flush=True)

    def _add(self, page) -> str:
        tid = uuid.uuid4().hex.upper()
        self.pages[tid] = page
        main = page.main_frame
        page.on("request", lambda q: self._emit(t="loading", tid=tid, on=True) if q.is_navigation_request() and q.frame == main else None)
        page.on("framenavigated", lambda fr: self.tell(tid) if fr == main else None)
        page.on("domcontentloaded", lambda *_: self.tell(tid))
        page.on("load", lambda *_: (self._emit(t="loading", tid=tid, on=False), self.tell(tid)))
        page.on("requestfailed", lambda q: self._emit(t="loading", tid=tid, on=False) if q.is_navigation_request() and q.frame == main else None)
        page.on("dialog", lambda d: self._dialog(tid, d))
        page.on("download", lambda d: (self._emit(t="loading", tid=tid, on=False), self._download(d)))

        def gone(*_):
            self.pages.pop(tid, None)
            self._dlg.pop(tid, None)
            self._emit(t="closed", tid=tid)
        page.on("close", gone)
        return tid

    def _new_page(self, page) -> None:
        if self._own:
            return
        k = ctypes.windll.user32.GetAsyncKeyState
        self._emit(t="new", tid=self._add(page), bg=bool(k(0x11) & 0x8000 or k(0x04) & 0x8001))     # Ctrl+bấm, bấm nút giữa = mở nền

    def tell(self, tid: str) -> None:
        p = self.pages.get(tid)
        if not p or not self.subs:
            return
        url = "" if p.url in BLANK else p.url
        try:
            title = "" if tid in self._dlg else p.title()
        except Exception:       # noqa: BLE001 — đang chuyển trang
            title = ""
        self._emit(t="state", tid=tid, url=url, title=title, back=True, fwd=True)

    def blank(self, tid: str) -> bool:
        p = self.pages.get(tid)
        return bool(p and p.url in ("about:blank", ""))

    def new(self, _tid) -> str:
        """Tab mới trong CÙNG cửa sổ: lệnh new_page của bộ điều khiển mở hẳn cửa sổ khác -> mở qua một trang đang có."""
        self._own = True
        try:
            # lượt sau: trang vừa rồi đang chuyển (sang trang báo lỗi…) nên lệnh rơi mất
            for tid, p in list(reversed(self.pages.items())) * 3:
                if tid in self._dlg:                # trang đang chờ trả lời hộp nhắc: không chạy lệnh được
                    continue
                try:
                    with self._ctx.expect_page(timeout=1500) as got:
                        p.evaluate("void window.open('about:blank', '_blank', 'noopener')")
                    return self._add(got.value)
                except Exception:       # noqa: BLE001
                    continue
            raise EngineError("no1tdFox không mở được tab mới")
        finally:
            self._own = False

    def front(self, tid: str) -> None:
        self.pages[tid].bring_to_front()

    def go(self, tid: str, url: str) -> None:
        try:
            self.pages[tid].goto(url, wait_until="commit", timeout=3000)     # quá giờ: chỉ thôi chờ, trang vẫn tải tiếp
        except Exception:       # noqa: BLE001 — trang lỗi do Firefox tự hiện
            pass
        self.tell(tid)

    def nav(self, tid: str, act: str) -> None:
        p = self.pages[tid]
        try:
            if act == "stop":
                p.evaluate("window.stop()")
                self._emit(t="loading", tid=tid, on=False)
            else:
                {"back": p.go_back, "fwd": p.go_forward, "reload": p.reload}[act](wait_until="commit", timeout=3000)
        except Exception:       # noqa: BLE001 — không còn trang trước / sau
            pass
        self.tell(tid)

    def zoom(self, tid: str, width: float) -> None:
        """Mức thu phóng = bề rộng khung / bề rộng trang tự thấy (Firefox không cho hỏi thẳng)."""
        if tid in self._dlg:
            return
        w = self.pages[tid].evaluate("document.documentElement.clientWidth")
        p = 100 * width / w if w else 100
        self._emit(t="zoom", tid=tid, p=min((30, 50, 67, 80, 90, 100, 110, 120, 133, 150, 170, 200, 240, 300, 400, 500), key=lambda z: abs(z - p)))

    def wipe(self, tid: str) -> str:
        """Xoá cookie + dữ liệu của đúng trang đang xem."""
        p = self.pages[tid]
        host = urllib.parse.urlparse(p.url).hostname or ""
        if not host or tid in self._dlg:
            return ""
        self._ctx.clear_cookies(domain=re.compile(r"^\.?" + re.escape(host.removeprefix("www.")) + r"$|(^|\.)" + re.escape(host) + "$"))
        p.evaluate("""async () => { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}
          try { for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); } catch (e) {}
          try { for (const k of await caches.keys()) await caches.delete(k); } catch (e) {} }""")
        self.nav(tid, "reload")
        return host

    def shut(self, tid: str) -> None:
        p = self.pages.get(tid)
        if p:
            p.close()

    def _dialog(self, tid: str, d) -> None:
        if not self.subs:
            return                              # cửa sổ riêng: người dùng bấm ngay trên hộp của Firefox
        self._dlg[tid] = d
        self._emit(t="dialog", tid=tid, on=True, kind=d.type, msg=d.message, text=d.default_value or "",
                   host=urllib.parse.urlparse(self.pages[tid].url).hostname or "")

    def answer(self, tid: str, ok: bool, text: str) -> None:
        d = self._dlg.pop(tid, None)
        self._emit(t="dialog", tid=tid, on=False)
        if d:
            (d.accept(text) if d.type == "prompt" else d.accept()) if ok else d.dismiss()

    def _download(self, dl) -> None:
        """Playwright để file ở thư mục tạm rồi xoá lúc đóng -> chép ra thư mục Tải xuống. Chạy ở nhánh riêng, không chặn việc khác."""
        from ..page_menu import downloads_dir
        name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", dl.suggested_filename or "file")[-150:]
        to, n = Path(downloads_dir()) / name, 1
        while to.exists() or str(to) in [x["path"] for x, _ in self._dl.values()]:
            to, n = to.with_name(f"{Path(name).stem} ({n}){Path(name).suffix}"), n + 1
        g = uuid.uuid4().hex
        d = {"id": g, "name": to.name, "got": 0, "total": 0, "state": "inProgress", "path": str(to)}
        self._dl[g] = (d, dl)
        self._emit(t="dl", d=d)
        try:
            dl.save_as(str(to))
            d.update(state="completed", got=to.stat().st_size, total=to.stat().st_size)
        except Exception:       # noqa: BLE001 — bị huỷ, mất mạng
            d["state"] = "canceled"
        self._emit(t="dl", d=d)

    def dl_cancel(self, _tid, g: str) -> None:
        if g in self._dl:
            self._dl[g][1].cancel()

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


def launch(pid: str, s: dict, proxy: str | None, extensions: list[str], headless: bool = False, app: bool = False) -> Session:
    redirect()
    s = merged(s)
    exe = _exe()
    if not exe:
        raise EngineError("Chưa tải no1tdFox — vào Cài đặt › Nhân trình duyệt")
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
        opts["locale"] = list(dict.fromkeys([s["lang_value"], *words(s["langs_extra"])]))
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
        w, h = int(s["screen_w"]), int(s["screen_h"])
        opts["window"] = (w, h - 40)
        cfg.update({"screen.width": w, "screen.height": h, "screen.availWidth": w, "screen.availHeight": h - 40, "screen.availTop": 0, "screen.availLeft": 0})
    if s["dpr"]:
        cfg["window.devicePixelRatio"] = float(s["dpr"])
    if s["touch"]:
        cfg["navigator.maxTouchPoints"] = int(s["touch"])
    if s["audio_rate"]:
        cfg["AudioContext:sampleRate"] = int(s["audio_rate"])
    if s["media"] == "custom":
        cfg.update({"mediaDevices:enabled": True, "mediaDevices:micros": int(s["mic_n"]), "mediaDevices:speakers": int(s["spk_n"]),
                    "mediaDevices:webcams": int(s["cam_n"])})
    if s["gpc"] != "default":
        cfg["navigator.globalPrivacyControl"] = s["gpc"] == "on"
    if s["fonts"] == "custom" and words(s["font_list"]):
        opts.update(fonts=words(s["font_list"]), custom_fonts_only=True)
    opts.update(_gpu(fp, s))
    if cfg:
        opts["config"] = cfg
    prefs: dict = {"browser.sessionstore.resume_from_crash": False, "browser.startup.page": 0, "browser.startup.homepage": HOME,
                   # cửa sổ trắng mở sớm: hiện lúc Firefox còn bận nạp, không kịp giấu -> chớp ra màn hình (fox_guard.py)
                   "browser.startup.blankWindow": False, "browser.startup.preXulSkeletonUI": False,
                   # khung trong app che 2 thanh của Firefox theo chiều cao cố định (fox_view.BAR)
                   "browser.toolbars.bookmarks.visibility": "never", "browser.uidensity": 0, "browser.tabs.inTitlebar": 1,
                   # Firefox tự tạo lối tắt "duyệt web riêng tư" trong Start Menu: báo là đã tạo rồi
                   "browser.privacySegmentation.createdShortcut": True,
                   "browser.link.open_newwindow": 3, "browser.link.open_newwindow.restriction": 0}
    for k, names in {"perm_notif": ("desktop-notification",), "perm_cam": ("camera",), "perm_mic": ("microphone",)}.items():
        if s[k] != "ask":
            prefs.update({f"permissions.default.{n}": 1 if s[k] == "allow" else 2 for n in names})
    if s["perm_popup"] != "ask":
        prefs["dom.disable_open_during_load"] = s["perm_popup"] == "block"
    if s["save_pw"] != "default":
        prefs["signon.rememberSignons"] = s["save_pw"] == "on"
    if s["geo"] == "block":
        prefs["geo.enabled"] = False
    elif s["geo_prompt"] == "allow":
        prefs["permissions.default.geo"] = 1
    if s["dnt"] != "default":
        prefs["privacy.donottrackheader.enabled"] = s["dnt"] == "on"
        if s["dnt"] == "on":
            cfg["navigator.doNotTrack"] = "1"
            opts["config"] = cfg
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
                _load_cookies(pid, ctx)
                sess._ctx = ctx
                page = ctx.pages[0] if ctx.pages else ctx.new_page()
                for x in ctx.pages:
                    sess._add(x)
                ctx.on("page", sess._new_page)
                if not app:
                    try:
                        first, *rest = urls(s) or [HOME]
                        for x in rest:
                            sess.go(sess.new(None), x)
                        page.goto(first, wait_until="domcontentloaded", timeout=60000)
                        page.bring_to_front()
                    except Exception:
                        pass
                sess._ready.set()
                bad = 0
                while not sess._stop.is_set() and not sess._closed.is_set() and bad < 5:
                    sess._drain()
                    try:
                        if not ctx.pages:          # người dùng đóng hết tab = đóng trình duyệt
                            break
                        ctx.pages[-1].wait_for_timeout(30 if sess.subs else 250)
                        bad = 0
                    except Exception:              # tab vừa bị đóng giữa lúc chờ: còn tab khác thì chạy tiếp
                        bad += 1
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
        raise EngineError(f"Không mở được no1tdFox: {sess._err}")
    return sess
