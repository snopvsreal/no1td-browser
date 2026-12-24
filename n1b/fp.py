"""Cài đặt hồ sơ chung cho cả 2 nhân (kiểu PolyLogin), lưu ở profiles.settings (JSON). Mỗi nhân tự đổi sang tham số
riêng của nó (engines/chromium.py, engines/firefox.py) và khai báo ô nào nó làm được (`caps`)."""
from __future__ import annotations

OS_CHOICES = {          # khoá -> (tên hiện, nhân hỗ trợ)
    "windows": ("Windows", ("chromium", "firefox", "chrome")),
    "macos": ("macOS", ("chromium", "firefox")),
    "linux": ("Linux", ("chromium", "firefox")),
    "android": ("Android", ("chromium",)),
}

ENGINES = {"chromium": "no1tdChromium", "firefox": "no1tdFirefox", "chrome": "Chrome gốc"}

WEBRTC = {"off": "Vô hiệu hoá", "replace": "Thay bằng IP proxy", "tcp": "Chỉ TCP", "real": "Thực"}
NO_WEBRTC = {"firefox": "tcp", "chromium": "real"}         # kiểu mà nhân đó không làm được
TZ = {"ip": "Dựa trên IP", "real": "Thực", "custom": "Tuỳ chỉnh"}
GEO = {"ip": "Dựa trên IP", "custom": "Tuỳ chỉnh", "block": "Chặn"}
GEO_PROMPT = {"ask": "Hỏi mỗi lần", "allow": "Luôn cho phép"}
LANG = {"ip": "Dựa trên IP", "custom": "Tuỳ chỉnh"}
SCREEN = {"profile": "Theo mẫu máy", "custom": "Tuỳ chỉnh", "host": "Màn hình thật"}
NOISE = {"canvas": "Canvas", "webgl": "WebGL", "audio": "AudioContext", "client_rects": "ClientRects",
         "fonts": "Font", "sensors": "Cảm biến"}
WEBGPU = {"match": "Trùng với WebGL", "off": "Vô hiệu hoá"}
HW = {"profile": "Theo mẫu máy", "custom": "Tuỳ chỉnh"}
TRI = {"default": "Mặc định", "on": "Bật", "off": "Tắt"}
ALLOW = {"allow": "Cho phép", "block": "Chặn"}
QUIC = {"auto": "Tự động", "on": "Bật", "off": "Tắt"}
PERM = {"ask": "Hỏi", "allow": "Cho phép", "block": "Chặn"}
PERMS = {"perm_notif": "Thông báo", "perm_cam": "Camera", "perm_mic": "Micro", "perm_popup": "Cửa sổ bật lên",
         "perm_clip": "Đọc bộ nhớ tạm", "perm_lan": "Quét mạng nội bộ"}
OPEN = {"start": "Trang khởi động", "last": "Các tab lần trước"}
HELLO = {"": "Theo mẫu máy", "on": "Có", "off": "Không"}
# giá trị Client Hints thật của từng bản hệ điều hành (nhân Chromium)
OS_VER = {"windows": {"10.0.0": "Windows 10", "15.0.0": "Windows 11 23H2", "19.0.0": "Windows 11 24H2, 25H2"},
          "macos": {"14.8.9": "macOS 14 Sonoma", "15.8.2": "macOS 15 Sequoia", "26.7.2": "macOS 26 Tahoe", "27.2.0": "macOS 27"}}
DPR_CHOICES = ["1", "1.25", "1.5", "1.75", "2", "2.5", "3"]
TOUCH_CHOICES = {"0": "Không cảm ứng", "5": "5 điểm chạm", "10": "10 điểm chạm"}
RATE_CHOICES = {"44100": "44.100 Hz", "48000": "48.000 Hz"}
RTT_CHOICES = [50, 100, 150, 200, 300, 500]
DOWN_CHOICES = ["1.5", "3", "5", "8", "10"]

SCREEN_PRESETS = ["1280x720", "1366x768", "1440x900", "1536x864", "1600x900", "1680x1050", "1920x1080",
                  "1920x1200", "2560x1440", "3840x2160"]
CPU_CHOICES = [2, 4, 6, 8, 10, 12, 16, 20, 24, 32]
RAM_CHOICES = [2, 4, 8, 16, 32, 64]

LANG_CHOICES = {"vi-VN": "Tiếng Việt", "en-US": "English (US)", "en-GB": "English (UK)", "en-AU": "English (Australia)", "en-CA": "English (Canada)", "en-IN": "English (India)", "en-SG": "English (Singapore)", "en-PH": "English (Philippines)", "zh-CN": "中文 (简体)",
                "zh-TW": "中文 (繁體)", "ja-JP": "日本語", "ko-KR": "한국어", "th-TH": "ไทย", "id-ID": "Bahasa Indonesia",
                "fr-FR": "Français", "de-DE": "Deutsch", "es-ES": "Español", "pt-BR": "Português (BR)",
                "ru-RU": "Русский", "pl-PL": "Polski"}

DEFAULTS = {
    "webrtc": "replace", "tz": "ip", "tz_value": "", "geo": "ip", "geo_prompt": "ask", "lat": "", "lng": "",
    "acc": "50", "lang": "ip", "lang_value": "vi-VN", "screen": "profile", "screen_w": "1920", "screen_h": "1080",
    "noise": [], "webgpu": "match", "cpu": "profile", "cpu_value": "8", "ram": "profile", "ram_value": "8",
    "dnt": "default", "hw_accel": "default", "images": "allow", "sound": "allow", "kyber_off": False, "quic": "auto",
    "start_url": "", "args": "", "extensions": None, "bookmarks": [], "webgl_pick": "",
    "os_ver": "", "dpr": "", "touch": "", "audio_rate": "", "hello": "", "media": "profile", "mic_n": "1", "spk_n": "1", "cam_n": "1",
    "fonts": "profile", "font_list": "", "battery": "profile", "bat_level": "80", "bat_charging": True,
    "net": "profile", "net_rtt": "50", "net_down": "10", "noise_seed": "0", "langs_extra": "", "gpc": "default", "save_pw": "default",
    "open_mode": "start", "perm_notif": "ask", "perm_cam": "ask", "perm_mic": "ask", "perm_popup": "ask", "perm_clip": "ask", "perm_lan": "ask",
}


def merged(settings: dict | None) -> dict:
    s = dict(DEFAULTS)
    for k, v in (settings or {}).items():
        if k in DEFAULTS:
            s[k] = v
    return s


def clean(form: dict, engine: str) -> dict:
    """Dữ liệu form -> settings hợp lệ (giá trị lạ thì về mặc định)."""
    s = merged({})
    pick = {"webrtc": WEBRTC, "tz": TZ, "geo": GEO, "geo_prompt": GEO_PROMPT, "lang": LANG, "screen": SCREEN,
            "webgpu": WEBGPU, "cpu": HW, "ram": HW, "dnt": TRI, "hw_accel": TRI, "images": ALLOW, "sound": ALLOW,
            "quic": QUIC, "os_ver": {v for x in OS_VER.values() for v in x}, "dpr": DPR_CHOICES, "touch": TOUCH_CHOICES,
            "audio_rate": RATE_CHOICES, "hello": HELLO, "media": HW, "fonts": HW, "battery": HW, "net": HW, "gpc": TRI, "save_pw": TRI,
            "open_mode": OPEN, "net_down": DOWN_CHOICES, **{k: PERM for k in PERMS}}
    for k, choices in pick.items():
        v = form.get(k)
        if v in choices:
            s[k] = v
    for k in ("tz_value", "lang_value", "start_url", "args", "webgl_pick", "font_list", "langs_extra"):
        s[k] = str(form.get(k) or "").replace("\r", "").strip()[:4000]
    for k in ("lat", "lng", "acc"):
        v = str(form.get(k) or "").strip().replace(",", ".")
        try:
            float(v)
            s[k] = v
        except ValueError:
            s[k] = DEFAULTS[k]
    for k, lo, hi in (("screen_w", 320, 9999), ("screen_h", 320, 9999), ("cpu_value", 1, 64), ("ram_value", 1, 128),
                      ("mic_n", 0, 5), ("spk_n", 0, 5), ("cam_n", 0, 5), ("bat_level", 1, 100), ("net_rtt", 0, 3000), ("noise_seed", 0, 2**31 - 1)):
        try:
            s[k] = str(max(lo, min(hi, int(str(DEFAULTS[k] if form.get(k) in (None, "") else form.get(k))))))
        except ValueError:
            s[k] = DEFAULTS[k]
    noise = form.get("noise") or []
    if isinstance(noise, str):
        noise = [noise]
    s["noise"] = [n for n in noise if n in NOISE]
    s["kyber_off"] = bool(form.get("kyber_off"))
    s["bat_charging"] = form.get("bat_charging") in (True, "1", "on", 1)
    if s["webrtc"] == NO_WEBRTC.get(engine):              # nhân này không có kiểu đó
        s["webrtc"] = "replace"
    for k in ("extensions", "bookmarks"):               # không nằm trong các ô của form: có thì giữ, đừng xoá lựa chọn cũ
        if isinstance(form.get(k), list):
            s[k] = form[k]
    return s


def urls(s: dict) -> list[str]:
    """Trang khởi động: mỗi dòng 1 trang."""
    return [x.strip() for x in str(s.get("start_url") or "").split("\n") if x.strip()][:20]


def words(text: str) -> list[str]:
    """Danh sách người dùng gõ, ngăn bằng dấu phẩy hoặc xuống dòng, bỏ trùng."""
    return list(dict.fromkeys(x.strip().strip("\"'") for x in str(text or "").replace("\n", ",").split(",") if x.strip()))


def warnings(engine: str, os_key: str, settings: dict, host: dict | None = None) -> list[str]:
    """Những chỗ các mục đang chọn mâu thuẫn với nhau (hoặc với máy thật)."""
    s, out, h = merged(settings), [], host or {}
    if engine == "chrome":
        return []
    if s["ram"] == "custom" and int(s["ram_value"]) > 8 and engine == "chromium":
        out.append("Trang web chỉ thấy tối đa 8 GB RAM")
    if s["cpu"] == "custom" and h.get("cpu") and int(s["cpu_value"]) > h["cpu"]:
        out.append(f"CPU {s['cpu_value']} nhân nhiều hơn máy thật ({h['cpu']} nhân)")
    if s["screen"] == "custom" and h.get("w") and (int(s["screen_w"]) > h["w"] or int(s["screen_h"]) > h["h"]) and os_key != "android":
        out.append(f"Màn hình lớn hơn màn hình thật ({h['w']}×{h['h']})")
    if os_key == "macos" and s["touch"] not in ("", "0"):
        out.append("Máy Mac không có màn hình cảm ứng")
    if os_key == "macos" and s["dpr"] not in ("", "2"):
        out.append("Máy Mac thường có tỉ lệ hiển thị 2")
    if os_key == "android" and s["touch"] == "0":
        out.append("Điện thoại phải có cảm ứng")
    if s["media"] == "custom":
        out += [f"Đã cho phép {n} nhưng số {n} là 0" for k, c, n in (("perm_cam", "cam_n", "camera"), ("perm_mic", "mic_n", "micro")) if s[k] == "allow" and s[c] == "0"]
    if s["fonts"] == "custom":
        f = words(s["font_list"])
        out += [] if len(f) >= 20 else [f"Chỉ có {len(f)} phông, ít hơn hẳn máy thường"]
    if engine == "chromium" and s["hw_accel"] == "off" and s["webgpu"] == "match":
        out.append("Tắt tăng tốc phần cứng thì WebGPU không chạy")
    if s["open_mode"] == "last" and engine == "chromium" and urls(s):
        out.append("Đang mở lại tab lần trước, trang khởi động không dùng")
    if engine == "firefox" and "canvas" in s["noise"]:
        out.append("Nhiễu Canvas của no1tdFirefox đổi mỗi lần mở")
    if "Basic Render" in str(h.get("gpu")) and not s["webgl_pick"]:
        out.append("Mẫu máy này không có card đồ hoạ thật, nên chọn card khác hoặc Tạo mới")
    bad = [a.split("=")[0] for a in s["args"].split() if a.lower().startswith(("--user-agent", "--lang", "--window-size", "--force-device-scale-factor", "--proxy"))]
    if bad:
        out.append(f"{bad[0]} ghi đè cài đặt vân tay")
    return out


def os_name(os_key: str, platform_version: str = "") -> str:
    """Windows báo platform_version 13 trở lên = Windows 11 (theo tài liệu User-Agent Client Hints)."""
    name = OS_CHOICES.get(os_key, (os_key,))[0]
    major = str(platform_version or "").split(".")[0]
    if not major.isdecimal():
        return name
    if os_key == "windows":
        return f"{name} {11 if int(major) >= 13 else 10}"
    return f"{name} {major}" if os_key in ("macos", "android") else name


def short_gpu(name: str) -> str:
    s = name
    for x in ("NVIDIA Corporation", "NVIDIA GeForce ", "NVIDIA ", "AMD Radeon ", "Intel ", "Graphics "):
        s = s.replace(x, "")
    s = s.strip(" ,")
    return name if s in ("", "Graphics") else s


def spec(row: dict, info: dict) -> dict:
    """1 ô "Dấu vân tay" trong bảng: thứ trang web nhìn thấy."""
    if row["engine"] == "chrome":
        return {"os": OS_CHOICES["windows"][0], "browser": "Chrome gốc", "hw": "Máy thật, không đổi"}
    s = merged(row.get("settings_d"))
    ver = str(info.get("version") or "").split(".")[0]
    cpu = f"{s['cpu_value']} nhân" if s["cpu"] == "custom" else info.get("cpu") or ""
    ram = f"{s['ram_value']} GB" if s["ram"] == "custom" else info.get("ram") or ""
    hw = [x for x in (short_gpu(info.get("webgl") or ""), cpu, ram) if x and x != "—" and x[0] != " "]
    return {"os": os_name(row["os"], info.get("platform_version", "")),
            "browser": ("Firefox " if row["engine"] == "firefox" else "Chrome ") + ver.replace("—", ""), "hw": " · ".join(hw)}


def match(row: dict, proxy: dict | None) -> list[tuple[str, str, str]]:
    """Cài đặt có đi theo IP không: (tên, giá trị, ok | warn | "" = người dùng tự đặt)."""
    s = merged(row.get("settings_d"))
    out = [("Múi giờ", "Theo IP", "ok") if s["tz"] == "ip" else
           ("Múi giờ", s["tz_value"] or TZ["custom"], "") if s["tz"] == "custom" else
           ("Múi giờ", "Múi giờ của máy", "warn" if proxy else ""),
           ("Ngôn ngữ", "Theo IP", "ok") if s["lang"] == "ip" else ("Ngôn ngữ", LANG_CHOICES.get(s["lang_value"], s["lang_value"]), ""),
           {"replace": ("WebRTC", "IP của proxy" if proxy else "Theo IP", "ok"), "off": ("WebRTC", "Đã tắt", "ok"),
            "tcp": ("WebRTC", "Chỉ TCP", "ok"),
            "real": ("WebRTC", "IP thật", "warn" if proxy else "")}[s["webrtc"]],
           {"ip": ("Vị trí", "Theo IP", "ok"), "block": ("Vị trí", "Chặn", "ok"),
            "custom": ("Vị trí", f"{s['lat']}, {s['lng']}", "")}[s["geo"]]]
    return out


def summary(row: dict, eng_info: dict) -> list[tuple[str, str]]:
    """Cột "Tổng quan" (giống PolyLogin): mọi giá trị đang áp dụng."""
    s = merged(row.get("settings_d"))
    if row["engine"] == "chrome":
        return [("Trình duyệt", ENGINES["chrome"]), ("Phiên bản", eng_info.get("version") or "—"),
                ("Thông tin máy", "Thật, không thay đổi"), ("Proxy", "Không dùng"), ("Âm thanh", ALLOW[s["sound"]])]
    rows = [
        ("Trình duyệt", ENGINES.get(row["engine"], row["engine"])),
        ("Phiên bản", eng_info.get("version") or "—"),
        ("Hệ điều hành", os_name(row["os"], eng_info.get("platform_version", ""))),
        ("User-Agent", eng_info.get("ua") or "—"),
        ("Múi giờ", s["tz_value"] if s["tz"] == "custom" and s["tz_value"] else TZ[s["tz"]]),
        ("WebRTC", WEBRTC[s["webrtc"]]),
        ("Vị trí", f"{s['lat']}, {s['lng']}" if s["geo"] == "custom" else GEO[s["geo"]]),
        ("Ngôn ngữ", LANG_CHOICES.get(s["lang_value"], s["lang_value"]) if s["lang"] == "custom" else LANG[s["lang"]]),
        ("Màn hình", f"{s['screen_w']}×{s['screen_h']}" if s["screen"] == "custom" else eng_info.get("screen") or SCREEN[s["screen"]]),
        ("Card đồ hoạ", eng_info.get("webgl") or "—"),
        ("CPU", f"{s['cpu_value']} nhân" if s["cpu"] == "custom" else eng_info.get("cpu") or "—"),
        ("RAM", f"{s['ram_value']} GB" if s["ram"] == "custom" else eng_info.get("ram") or "—"),
    ]
    if row["engine"] == "chromium" and s["os_ver"] in OS_VER.get(row["os"], {}):
        rows[2] = ("Hệ điều hành", OS_VER[row["os"]][s["os_ver"]])
    if s["webgl_pick"]:
        rows[9] = ("Card đồ hoạ", eng_info.get("gpu_pick") or rows[9][1])
    ch = row["engine"] == "chromium"
    rows += [("Tỉ lệ hiển thị", s["dpr"]), ("Cảm ứng", TOUCH_CHOICES.get(s["touch"], "")), ("Âm thanh ra", RATE_CHOICES.get(s["audio_rate"], "")),
             ("Thiết bị", f"{s['mic_n']} micro, {s['spk_n']} loa, {s['cam_n']} camera" if s["media"] == "custom" else ""),
             ("Phông", f"{len(words(s['font_list']))} phông" if s["fonts"] == "custom" else ""),
             ("Pin", f"{s['bat_level']} %" + (", đang sạc" if s["bat_charging"] else "") if ch and s["battery"] == "custom" else ""),
             ("Mạng", f"{s['net_down']} Mb/s, {s['net_rtt']} ms" if ch and s["net"] == "custom" else "")]
    rows += [(n, PERM[s[k]]) for k, n in PERMS.items() if s[k] != "ask"]
    for k, name in NOISE.items():
        if k in eng_info.get("noise_caps", NOISE):
            rows.append((name, "Nhiễu" if k in s["noise"] else "Thật của mẫu"))
    rows += [("Do Not Track", TRI[s["dnt"]]), ("Hình ảnh", ALLOW[s["images"]]), ("Âm thanh", ALLOW[s["sound"]])]
    return rows
