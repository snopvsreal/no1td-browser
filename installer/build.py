"""Làm bộ cài: python installer/build.py -> installer/out/no1tdBrowser-Setup-<bản>.exe
Cần: uv, Python 3.12 bản rời (python-build-standalone, uv tự tải), Inno Setup 7, Pillow (hình cửa sổ cài)."""
import compileall
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

R = Path(__file__).resolve().parent.parent
B, APP = R / "build", R / "build" / "app"
UV = os.environ.get("UV_EXE") or shutil.which("uv")
ISCC = os.environ.get("ISCC") or r"C:\Tools\InnoSetup\ISCC.exe"
PY = Path(os.environ["N1B_PYTHON"])                      # thư mục Python 3.12 bản rời
SKIP = ("patchright/driver",)                           # Node riêng của patchright (~100 MB): shardx chỉ cần nạp được gói, app điều khiển qua playwright
run = lambda *a, **k: subprocess.run([str(x) for x in a], check=True, cwd=R, **k)

ver = re.search(r'^version = "([^"]+)"', (R / "pyproject.toml").read_text("utf-8"), re.M).group(1)
assert f'__version__ = "{ver}"' in (R / "n1b/__init__.py").read_text("utf-8"), "số bản ở pyproject và n1b/__init__.py khác nhau"
shutil.rmtree(B, ignore_errors=True)
APP.mkdir(parents=True)

# 1) Python đi kèm
drop = shutil.ignore_patterns("__pycache__", "idlelib", "include", "libs", "tcl", "tkinter", "turtledemo", "ensurepip", "test", "site-packages", "Scripts", "EXTERNALLY-MANAGED", "*.pdb")
shutil.copytree(PY, APP / "python", ignore=drop)
SITE = APP / "python/Lib/site-packages"
SITE.mkdir(parents=True)

# 2) thư viện đúng phiên bản trong uv.lock
req = B / "req.txt"
run(UV, "export", "--frozen", "--no-dev", "--no-emit-project", "-o", req, stdout=subprocess.DEVNULL)
run(UV, "pip", "install", "--python", PY / "python.exe", "--target", SITE, "--require-hashes", "--no-deps", "--link-mode", "copy", "-r", req)
for x in SKIP:
    shutil.rmtree(SITE / x)
shutil.rmtree(SITE / "bin", ignore_errors=True)
(SITE / "n1b.pth").write_text("../../..\n", "ascii")     # thấy gói n1b ở thư mục app dù chạy từ đâu

# 3) mã của app
shutil.copytree(R / "n1b", APP / "n1b", ignore=shutil.ignore_patterns("__pycache__"))
for f in ("README.md", "THIRD-PARTY.txt"):
    shutil.copy(R / f, APP / f)
compileall.compile_dir(APP / "n1b", quiet=1)
subprocess.run([APP / "python/python.exe", "-m", "compileall", "-q", SITE], check=False)

# 4) no1tdBrowser.exe
v4 = ".".join((ver.split(".") + ["0"] * 4)[:4])
(B / "version.cs").write_text(f'[assembly: System.Reflection.AssemblyVersion("{v4}")]\n[assembly: System.Reflection.AssemblyFileVersion("{v4}")]\n', "ascii")
csc = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
run(csc, "/nologo", "/codepage:65001", "/target:winexe", "/optimize+", r"/win32icon:n1b\web\static\icon.ico", "/reference:System.Windows.Forms.dll",
    rf"/out:{APP / 'no1tdBrowser.exe'}", r"installer\launcher.cs", r"build\version.cs")

# 5) hình cửa sổ cài
from PIL import Image, ImageDraw, ImageFont
ico = Image.open(R / "n1b/web/static/icon.png").convert("RGBA")
im = Image.new("RGB", (480, 918), "#14201e")
im.paste(ico.resize((176, 176), Image.LANCZOS), (56, 300), ico.resize((176, 176), Image.LANCZOS))
d = ImageDraw.Draw(im)
font = next(iter(sorted((R / "installer/fonts").glob("*.ttf"))))
d.text((56, 520), "no1tdBrowser", font=ImageFont.truetype(str(font), 52), fill="#ffffff")
im.save(B / "side.png")
ico.resize((110, 110), Image.LANCZOS).save(B / "small.png")

# 6) thử nạp trong Python đi kèm rồi mới đóng gói
run(APP / "python/python.exe", "-c", "import n1b.cli, n1b.desktop, n1b.web.app, shardx, camoucat, playwright.sync_api, cryptography, webview, clr; print('nạp đủ thư viện')",
    env={**{k: v for k, v in os.environ.items() if not k.startswith("PYTHON")}, "PYTHONNOUSERSITE": "1", "PYTHONUTF8": "1", "N1B_DATA": str(B / "thu-data")})
run(ISCC, "/Q", f"/DAppVer={ver}", "installer/no1tdbrowser.iss")
out = R / f"installer/out/no1tdBrowser-Setup-{ver}.exe"
print(out, f"{out.stat().st_size / 1e6:.0f} MB")
