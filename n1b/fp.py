"""Cài đặt hồ sơ chung cho cả 2 nhân (kiểu PolyLogin), lưu ở profiles.settings (JSON). Mỗi nhân tự đổi sang tham số
riêng của nó (engines/chromium.py, engines/firefox.py) và khai báo ô nào nó làm được (`caps`)."""
from __future__ import annotations

OS_CHOICES = {          # khoá -> (tên hiện, nhân hỗ trợ)
    "windows": ("Windows", ("chromium", "firefox", "chrome")),
    "macos": ("macOS", ("chromium", "firefox")),
    "linux": ("Linux", ("chromium", "firefox")),
    "android": ("Android", ("chromium",)),
}

ENGINES = {"chromium": "no1tdBrowser", "firefox": "Firefox", "chrome": "Chrome gốc"}

WEBRTC = {"off": "Vô hiệu hoá", "replace": "Thay bằng IP proxy", "real": "Thực"}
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

SCREEN_PRESETS = ["1280x720", "1366x768", "1440x900", "1536x864", "1600x900", "1680x1050", "1920x1080",
                  "1920x1200", "2560x1440", "3840x2160"]
CPU_CHOICES = [2, 4, 6, 8, 10, 12, 16, 20, 24, 32]
RAM_CHOICES = [2, 4, 8, 16, 32, 64]

LANG_CHOICES = {"vi-VN": "Tiếng Việt", "en-US": "English (US)", "en-GB": "English (UK)", "zh-CN": "中文 (简体)",
                "zh-TW": "中文 (繁體)", "ja-JP": "日本語", "ko-KR": "한국어", "th-TH": "ไทย", "id-ID": "Bahasa Indonesia",
                "fr-FR": "Français", "de-DE": "Deutsch", "es-ES": "Español", "pt-BR": "Português (BR)",
                "ru-RU": "Русский", "pl-PL": "Polski"}

DEFAULTS = {
    "webrtc": "replace", "tz": "ip", "tz_value": "", "geo": "ip", "geo_prompt": "ask", "lat": "", "lng": "",
    "acc": "50", "lang": "ip", "lang_value": "vi-VN", "screen": "profile", "screen_w": "1920", "screen_h": "1080",
    "noise": [], "webgpu": "match", "cpu": "profile", "cpu_value": "8", "ram": "profile", "ram_value": "8",
    "dnt": "default", "hw_accel": "default", "images": "allow", "sound": "allow", "kyber_off": False, "quic": "auto",
    "start_url": "", "args": "", "extensions": None, "bookmarks": [], "webgl_pick": "",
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
            "quic": QUIC}
    for k, choices in pick.items():
        v = form.get(k)
        if v in choices:
            s[k] = v
    for k in ("tz_value", "lang_value", "start_url", "args", "webgl_pick"):
        s[k] = str(form.get(k) or "").strip()[:2000]
    for k in ("lat", "lng", "acc"):
        v = str(form.get(k) or "").strip().replace(",", ".")
        try:
            float(v)
            s[k] = v
        except ValueError:
            s[k] = DEFAULTS[k]
    for k, lo, hi in (("screen_w", 320, 9999), ("screen_h", 320, 9999), ("cpu_value", 1, 64), ("ram_value", 1, 128)):
        try:
            s[k] = str(max(lo, min(hi, int(str(form.get(k) or DEFAULTS[k])))))
        except ValueError:
            s[k] = DEFAULTS[k]
    noise = form.get("noise") or []
    if isinstance(noise, str):
        noise = [noise]
    s["noise"] = [n for n in noise if n in NOISE]
    s["kyber_off"] = bool(form.get("kyber_off"))
    if engine == "firefox" and s["webrtc"] == "real":
        pass
    return s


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
    for k, name in NOISE.items():
        if k in eng_info.get("noise_caps", NOISE):
            rows.append((name, "Nhiễu" if k in s["noise"] else "Thật của mẫu"))
    rows += [("Do Not Track", TRI[s["dnt"]]), ("Hình ảnh", ALLOW[s["images"]]), ("Âm thanh", ALLOW[s["sound"]])]
    return rows
