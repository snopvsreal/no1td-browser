"""App mẫu để xem / chụp giao diện: dữ liệu giả trong data-demo/, cổng 51400, không mở trình duyệt thật.
  .venv\\Scripts\\python.exe scripts\\demo.py            (--keep = giữ dữ liệu lần trước)
  thêm --window = mở trong cửa sổ app Windows như app thật"""
import json
import os
import random
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ["N1B_DATA"] = str(ROOT / "data-demo")
os.environ["N1B_PORT"] = "51400"
if "--keep" not in sys.argv:
    shutil.rmtree(ROOT / "data-demo", ignore_errors=True)

from n1b import db, fp, live, paths, profiles, proxies, rpa            # noqa: E402
from n1b.engines import Session, chromium, firefox               # noqa: E402

NOW = time.time()
RND = random.Random(7)
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"
GPU = ["NVIDIA GeForce RTX 3060", "Intel(R) UHD Graphics 630", "AMD Radeon RX 6600", "NVIDIA GeForce GTX 1650", "Apple M2"]
TPL = {"windows": [f"windows-{b}-{i:02d}" for b in ("rtx3060", "uhd630", "gtx1650", "rx6600") for i in range(1, 13)],
       "macos": [f"macos-m{g}-{i:02d}" for g in (1, 2, 3) for i in range(1, 9)],
       "linux": [f"linux-mesa-{i:02d}" for i in range(1, 12)], "android": [f"android-pixel-{i:02d}" for i in range(1, 16)]}


class Fake(Session):
    endpoint = ""

    def __init__(self, pid):
        self.p, self.on = pid, True

    def alive(self):
        return self.on

    def stop(self):
        self.on = False


def fake_open(pid, headless=False, robot=False):
    p = profiles.get(pid)
    if not p:
        raise profiles.ProfileError("Không có hồ sơ này")
    profiles._opening.add(pid)
    time.sleep(1.2)
    profiles._opening.discard(pid)
    if p["proxy_id"] and (proxies.get(p["proxy_id"]) or {}).get("status") == "bad":
        msg = "Không kết nối được proxy — kiểm tra lại proxy hoặc đổi sang proxy khác"
        db.log(f"Không mở được {p['name']}: {msg}", "error", pid)
        raise profiles.ProfileError(msg)
    profiles._sessions[pid] = Fake(pid)
    db.ex("UPDATE profiles SET last_run=? WHERE id=?", (time.time(), pid))
    db.log(f"Mở {p['name']}", profile_id=pid)


profiles.open_ = fake_open
chromium.installed = lambda: True
chromium.version = lambda: "159.0.7780.0"
chromium.running = lambda pid: False
chromium.templates = lambda k: TPL[k]


def fake_create(os_key="windows", template=""):
    pid = db.new_id()
    cfg(pid, os_key)
    return pid


def fx_create(os_key="windows", template=""):
    pid = db.new_id()
    d = paths.PROFILES / pid
    d.mkdir(parents=True, exist_ok=True)
    (d / "fingerprint.json").write_text(json.dumps({"navigator": {"userAgent": "Mozilla/5.0 Firefox/159.0", "hardwareConcurrency": 8},
        "screen": {"width": 1920, "height": 1080}, "webgl": {"renderer": "Mesa Intel UHD 620" if os_key == "linux" else "Intel UHD Graphics 630"}}), "utf-8")
    return pid


def cfg(pid, os_key):
    w, h = (412, 915) if os_key == "android" else RND.choice([(1920, 1080), (2560, 1440), (1536, 864), (1440, 900)])
    d = paths.PROFILES / pid
    d.mkdir(parents=True, exist_ok=True)
    (d / "profile.json").write_text(json.dumps({
        "name": RND.choice(TPL[os_key]), "navigator": {"user_agent": UA, "hardware_concurrency": RND.choice([4, 8, 12, 16]),
        "device_memory": 8}, "client_hints": {"brand_full_version": "159.0.7780.0", "platform_version": {"windows": "15.0.0", "macos": "15.4.0", "android": "16.0.0"}.get(os_key, "6.2.0")}, "screen": {"width": w, "height": h},
        "webgl": {"renderer": f"ANGLE ({ {'macos': 'Apple M2', 'android': 'Adreno 740'}.get(os_key) or RND.choice(GPU[:4])} Direct3D11 vs_5_0 ps_5_0)"}}), "utf-8")


chromium.create = fake_create
chromium.regenerate = lambda pid, os_key, template="": cfg(pid, os_key)
chromium.clone_files = lambda a, b: cfg(b, "windows")
firefox.installed = lambda: True
firefox.version = lambda: "159.0"
firefox.create = fx_create
firefox.running = lambda pid: False


chromium.template_info = lambda n: {"gpu": GPU[sum(map(ord, n[:-2])) % 4] if "macos" not in n else "Apple M" + n[7], "cpu": [4, 8, 12, 16][ord(n[-1]) % 4],
                                    "ram": [4, 8, 16][ord(n[-1]) % 3], "screen": ["1920×1080", "2560×1440", "1536×864"][ord(n[-2]) % 3]}

# Ảnh trang giả (SVG): mỗi hồ sơ một kiểu trang
SITES = [("Trình quản lý bán hàng", "banhang.vidu.test", "#1f6feb"), ("Kênh video", "video.vidu.test", "#c4302b"),
         ("Bảng quảng cáo", "quangcao.vidu.test", "#2d7d46"), ("Studio", "studio.vidu.test", "#5b3fa0")]


def site(pid):
    return SITES[sum(map(ord, pid)) % 4], sum(map(ord, pid)) % 4


def fake_shot(pid):
    if not live.previews_on() or pid not in profiles._sessions:
        return None
    (t, h, c), k = site(pid)
    b = [f'<rect width="1280" height="800" fill="#fff"/><rect width="1280" height="64" fill="{c}"/>',
         f'<text x="32" y="42" font-family="Segoe UI" font-size="26" fill="#fff">{t}</text>']
    if k in (0, 2):
        b.append('<rect y="64" width="220" height="736" fill="#eef1f4"/>')
        b += [f'<rect x="28" y="{100 + i * 46}" width="{120 + i * 7 % 40}" height="14" fill="#b9c2cb"/>' for i in range(9)]
        b += [f'<rect x="{260 + i * 330}" y="100" width="300" height="120" fill="#f4f6f8" stroke="#dde2e7"/>' for i in range(3)]
        b += [f'<rect x="260" y="{260 + i * 52}" width="960" height="1" fill="#dde2e7"/><rect x="280" y="{280 + i * 52}" width="{300 + i * 37 % 160}" height="14" fill="#c7ced6"/>' for i in range(10)]
    else:
        b += [f'<rect x="{32 + (i % 4) * 308}" y="{100 + i // 4 * 230}" width="284" height="160" fill="{["#d9dfe5", "#c9d6d2", "#e3d7cc", "#d3cfe0"][(i * 3 + i // 4) % 4]}"/><rect x="{32 + (i % 4) * 308}" y="{274 + i // 4 * 230}" width="200" height="14" fill="#b9c2cb"/>' for i in range(12)]
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 800" width="1280" height="800">' + "".join(b) + "</svg>").encode(), "image/svg+xml"


def fake_tabs(pid):
    if pid not in profiles._sessions:
        return []
    (t, h, c), k = site(pid)
    return [{"id": f"{i:032x}", "title": x, "host": y, "icon": ""} for i, (x, y) in enumerate([(t, h), ("Hộp thư", "mail.vidu.test"), ("Tài liệu", "docs.vidu.test")][:2 + k % 2])]


live.shot, live.tabs = fake_shot, fake_tabs
live.can_shot = lambda p: live.previews_on() and p.get("engine") != "firefox" and p["id"] in profiles._sessions
live.focus = lambda pid: True
live.tab_act = lambda *a: None


def seed():
    gs = {}
    for n in ("Shop Mỹ phẩm", "Kênh nấu ăn", "Quảng cáo", "Cá nhân"):
        gs[n] = db.ex("INSERT INTO groups(name, created) VALUES(?,?)", (n, NOW))
    ips = [("203.0.113.14", "VN", "Hà Nội", 82, "ok"), ("198.51.100.27", "US", "Dallas", 214, "ok"),
           ("203.0.113.88", "VN", "Đà Nẵng", 64, "ok"), ("192.0.2.61", "SG", "Singapore", 47, "ok"),
           ("198.51.100.140", "JP", "Tokyo", 96, "ok"), ("", "", "Không kết nối được", None, "bad"),
           ("203.0.113.201", "VN", "Hồ Chí Minh", 38, "ok"), ("192.0.2.9", "US", "New York", 251, "ok")]
    text = "\n".join(f"gw{i}.vidu.test:80{i:02d}:user{i}:pass{i}" for i in range(1, 13))
    px, _ = proxies.add_bulk(text, "http", "keep", "")
    for i, x in enumerate(px):
        if i < 8:
            ip, cc, city, ms, st = ips[i]
            db.ex("UPDATE proxies SET ip=?, country=?, city=?, ms=?, status=?, checked=?, label=? WHERE id=?",
                  (ip, cc, city, ms, st, NOW - 600 * (i + 1), f"Dân cư {cc or 'VN'} {i + 1:02d}", x))
    db.ex("UPDATE proxies SET kind='link', change_url='https://vidu.test/doi-ip', rot=? WHERE id=?",
          (json.dumps({"kind": "link", "change_url": "https://vidu.test/doi-ip"}), px[6]))
    names = [("Shop Mỹ phẩm 01", "Shop Mỹ phẩm", ["facebook", "bán hàng"], "Tài khoản chính, đã bật 2 lớp"),
             ("Shop Mỹ phẩm 02", "Shop Mỹ phẩm", ["facebook"], "Tài khoản phụ"),
             ("Shop Mỹ phẩm 03", "Shop Mỹ phẩm", ["shopee", "bán hàng"], ""),
             ("Bếp Nhà Mây", "Kênh nấu ăn", ["youtube", "tiktok"], "Đăng video 11h và 19h"),
             ("Bếp Nhà Mây — Trang", "Kênh nấu ăn", ["facebook"], ""),
             ("Quảng cáo Google 01", "Quảng cáo", ["google ads"], "Ngân sách tháng 12"),
             ("Quảng cáo Meta 01", "Quảng cáo", ["meta ads", "facebook"], "Chờ duyệt thẻ"),
             ("Quảng cáo Meta 02", "Quảng cáo", ["meta ads"], ""),
             ("Email cá nhân", "Cá nhân", ["gmail"], ""), ("Ngân hàng", "Cá nhân", [], "Chỉ mở khi cần"),
             ("Thử giao diện web", None, ["test"], "So sánh hiển thị macOS"),
             ("Kiểm tra Android", None, ["test"], ""), ("Nghiên cứu thị trường", None, [], ""),
             ("TikTok Studio 01", "Kênh nấu ăn", ["tiktok"], ""), ("TikTok Studio 02", "Kênh nấu ăn", ["tiktok"], ""),
             ("Zalo OA", "Shop Mỹ phẩm", ["zalo"], "Trả lời khách buổi sáng"),
             ("Sàn Lazada", "Shop Mỹ phẩm", ["lazada", "bán hàng"], ""), ("Pinterest", "Quảng cáo", [], "")]
    ids = []
    for i, (n, g, t, note) in enumerate(reversed(names)):
        k = len(names) - 1 - i
        eng = "firefox" if k in (8, 12) else ("chrome" if k == 9 else "chromium")
        osk = "macos" if k == 10 else ("android" if k == 11 else ("linux" if k == 12 else "windows"))
        pid = profiles.create(n, eng, osk, gs.get(g), t, note, px[k % 8] if k not in (8, 9, 10, 17) else "")
        db.ex("UPDATE profiles SET last_run=?, created=?, last_ip=?, last_country=? WHERE id=?",
              (NOW - RND.randint(200, 900000) if k != 12 else None, NOW - 86400 * (k + 2), "203.0.113.5", "VN", pid))
        ids.insert(0, pid)
    for k in (0, 3):
        db.ex("UPDATE profiles SET pinned=1 WHERE id=?", (ids[k],))
    for k in (0, 3, 6, 13):
        profiles._sessions[ids[k]] = Fake(ids[k])
        db.ex("UPDATE profiles SET last_run=? WHERE id=?", (NOW - 60 * (k + 4), ids[k]))
        db.log(f"Mở {names[k][0]}", profile_id=ids[k])
    old = profiles.create("Shop cũ", "chromium", "windows")
    db.ex("UPDATE profiles SET deleted_at=? WHERE id=?", (NOW - 86400 * 9, old))
    for i, (n, v, s) in enumerate([("uBlock Origin", "1.62.0", "store"), ("Google Dịch", "2.0.16", "store"),
                                   ("Cookie-Editor", "1.13.0", "file")]):
        db.ex("INSERT INTO extensions(id,name,version,source,enabled,created) VALUES(?,?,?,?,?,?)",
              (chr(97 + i) * 32, n, v, s, 1 if i < 2 else 0, NOW))
    st = list(rpa.STEPS)
    f1 = rpa.save(None, "Mở trang và chụp ảnh", [{"t": k} for k in st[:5]], "")
    rpa.save(None, "Kiểm tra đăng nhập", [{"t": k} for k in st[2:9]], "")
    rpa.save_task(None, "Chụp trang buổi sáng", f1, ids[:3], "daily", NOW + 3600 * 5, 0, 2, True)
    for i in reversed(range(6)):
        db.ex("INSERT INTO runs(task_id,flow_id,profile_id,started,ended,status,msg) VALUES('',?,?,?,?,?,?)",
              (f1, ids[i], NOW - 900 * (i + 1), NOW - 900 * (i + 1) + 8.4, "error" if i == 2 else "ok",
               "Không thấy phần tử #login sau 15 giây" if i == 2 else ""))
    db.log("Proxy gw6.vidu.test:8006 không kết nối được", "warn")
    db.log("Không mở được Quảng cáo Google 01: Không kết nối được proxy", "error", ids[5])


if not db.one("SELECT id FROM profiles LIMIT 1"):
    seed()
if __name__ == "__main__":
    if "--window" in sys.argv:
        from n1b import desktop
        rpa.scheduler = lambda: None            # dữ liệu giả: không chạy nhiệm vụ hẹn giờ
        desktop.APP_NAME, desktop.APP_ID = "no1tdBrowser - bản xem thử", "no1td.browser.demo"
        desktop.main()
        sys.exit()
    import uvicorn
    from n1b.web.app import PORT, create_app
    print(f"App mẫu: http://127.0.0.1:{PORT}", flush=True)
    uvicorn.run(create_app(), host="127.0.0.1", port=PORT, log_level="warning")
