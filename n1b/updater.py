"""Cập nhật app ngay trong app: hỏi bản mới ở GitHub, tải bộ cài (bắt buộc khớp SHA256), đóng app, cài đè rồi mở lại.
Việc cài do 1 script PowerShell chạy ngoài app làm (Python đang chạy thì không thay được chính nó). Script cất n1b\\ và python\\
cũ sang old-update\\ trước, cài lỗi thì trả lại. data\\ không đụng tới."""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

from . import __version__, db, paths

REPO = "snopvsreal/no1td-browser"
API = f"https://api.github.com/repos/{REPO}/releases/latest"
FILES = f"https://github.com/{REPO}/releases/download/"
DIR = paths.DATA / "updates"
EVERY = 6 * 3600

# state: "" | checking | down | apply | error
job = {"state": "", "msg": "", "done": 0, "total": 0, "new": "", "at": 0.0, "notes": ""}
quitter = None              # desktop.py gán: đóng cửa sổ app
_asset: dict = {}
_lock = threading.Lock()


class UpdateError(Exception):
    pass


def _ver(s: str) -> tuple:
    return tuple(int(x) for x in re.findall(r"\d+", s)[:4])


def installed() -> bool:
    """Bản cài bằng bộ cài. Chạy từ mã nguồn thì không tự cập nhật."""
    return (paths.ROOT / "no1tdBrowser.exe").is_file() and (paths.ROOT / "python/python.exe").is_file()


def available() -> str:
    return job["new"] if installed() else ""


def _ask() -> None:
    import httpx
    r = httpx.get(API, follow_redirects=True, headers={"Accept": "application/vnd.github+json"}, timeout=httpx.Timeout(20, connect=10))
    if r.status_code in (403, 429):
        raise UpdateError("GitHub giới hạn số lần hỏi, thử lại sau 1 giờ")
    r.raise_for_status()
    rel = r.json()
    tag = str(rel.get("tag_name") or "")
    if not re.fullmatch(r"v\d+\.\d+\.\d+", tag):
        raise UpdateError("Không đọc được số bản mới nhất")
    ver = tag[1:]
    new = _ver(ver) > _ver(__version__)
    if new:
        name = f"no1tdBrowser-Setup-{ver}.exe"
        a = next((x for x in rel.get("assets", []) if x.get("name") == name), None)
        if not a or not str(a.get("digest") or "").startswith("sha256:") or a.get("browser_download_url") != f"{FILES}{tag}/{name}":
            raise UpdateError(f"Bản {ver} chưa có bộ cài dùng được")
        _asset.clear()
        _asset.update(a)
    job.update(new=ver if new else "", at=time.time(), notes=str(rel.get("body") or "")[:4000])


def check(quiet: bool = False) -> None:
    with _lock:
        if job["state"] in ("checking", "down", "apply"):
            return
        job.update(state="checking", msg="")
    try:
        _ask()
        job.update(state="", msg="")
    except Exception as e:      # noqa: BLE001 — mất mạng, GitHub lỗi
        msg = str(e) if isinstance(e, UpdateError) else "Không hỏi được bản mới, kiểm tra mạng rồi thử lại"
        job.update(state="" if quiet else "error", msg="" if quiet else msg)


def watch() -> None:
    """Mở app: đọc kết quả lần cập nhật trước, rồi hỏi bản mới 6 giờ một lần."""
    if not installed():
        return
    _last()

    def run():
        time.sleep(15)
        shutil.rmtree(paths.ROOT / "old-update", ignore_errors=True)       # ~300 MB: dọn ở nền, không làm chậm lúc mở app
        while True:
            check(quiet=True)
            time.sleep(EVERY)
    threading.Thread(target=run, daemon=True, name="updates").start()


def _last() -> None:
    f = DIR / "result.json"
    if f.is_file():
        try:
            r = json.loads(f.read_text("utf-8-sig"))
            if r.get("ok") and r.get("to") == __version__:
                db.log(f"Đã cập nhật app lên {__version__}")
                db.put("update_note", {"msg": f"Đã cập nhật lên {__version__}"})
            else:
                msg = {"open": "App cũ chưa đóng hết", "move": "Windows còn giữ file của app"}.get(str(r.get("code")), "Bộ cài báo lỗi")
                db.log(f"Cập nhật lên {r.get('to')} không xong ({msg}), vẫn dùng bản {__version__}", "error")
                db.put("update_note", {"msg": f"Cập nhật không xong: {msg}. Vẫn dùng bản {__version__}", "err": True})
        except Exception as e:      # noqa: BLE001
            print("Kết quả cập nhật:", e, flush=True)
        f.unlink(missing_ok=True)
    for x in (*DIR.glob("*.exe"), *DIR.glob("*.part")):
        x.unlink(missing_ok=True)


def pop_note() -> dict | None:
    """Thông báo sau khi cập nhật, hiện đúng 1 lần."""
    n = db.get("update_note", None)
    if n:
        db.put("update_note", None)
    return n


def blocked() -> str:
    from . import backup, leases, rpa
    from .web.app import _install_state
    if backup.job.get("state") == "running":
        return "Đang sao lưu hoặc khôi phục, đợi xong rồi cập nhật"
    if "running" in _install_state.values():
        return "Đang tải nhân trình duyệt, đợi xong rồi cập nhật"
    if rpa.running():
        return "Đang chạy quy trình tự động, đợi xong hoặc dừng rồi cập nhật"
    if s := leases.summary():
        return f"{s}, đợi xong rồi cập nhật"
    return ""


def start() -> None:
    if not installed():
        raise UpdateError("App chạy từ mã nguồn, không tự cập nhật được")
    if why := blocked():
        raise UpdateError(why)
    with _lock:
        if job["state"] in ("down", "apply"):
            return
        if not job["new"] or not _asset:
            raise UpdateError("Chưa có bản mới")
        job.update(state="down", msg="", done=0, total=int(_asset.get("size") or 0))
    threading.Thread(target=_run, daemon=True, name="update").start()


def _run() -> None:
    try:
        from . import leases, profiles
        from .engines import store
        need = int(_asset.get("size") or 0) + 900_000_000       # bộ cài + bản mới giải nén + bản cũ cất tạm
        if shutil.disk_usage(paths.ROOT).free < need:
            raise UpdateError("Ổ đĩa còn dưới 1 GB trống")
        setup = store.fetch(_asset, DIR / _asset["name"], lambda n: job.update(done=n))
        if why := blocked():
            raise UpdateError(why)
        if quitter is None:
            raise UpdateError("Chỉ cập nhật được từ cửa sổ app")
        if not leases.freeze("no1tdBrowser đang cập nhật"):
            raise UpdateError(blocked() or "Có app vừa dùng hồ sơ, thử lại sau")
        job.update(state="apply")
        profiles.close_all()
        if profiles.running_ids():
            raise UpdateError("Còn hồ sơ chưa đóng được, đóng tay rồi thử lại")
        _launch(setup)
        quitter()
    except Exception as e:      # noqa: BLE001
        from . import leases
        leases.freeze("")
        job.update(state="error", msg=str(e) if isinstance(e, UpdateError) else f"Không cập nhật được: {e}")
        db.log(job["msg"], "error")


def _launch(setup: Path) -> None:
    (DIR / "result.json").unlink(missing_ok=True)
    ps = DIR / "apply.ps1"
    ps.write_text(SCRIPT.replace("\n", "\r\n"), "ascii", newline="")
    env = {k: v for k, v in os.environ.items() if not k.startswith("PYTHON")}
    exe = Path(os.environ.get("SystemRoot", r"C:\Windows")) / r"System32\WindowsPowerShell\v1.0\powershell.exe"
    subprocess.Popen([str(exe), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(ps), "-AppPid", str(os.getpid()),
                      "-Root", str(paths.ROOT), "-Setup", str(setup), "-To", job["new"], "-Out", str(DIR / "result.json"), "-Log", str(DIR / "setup.log")],
                     cwd=str(DIR), env=env, creationflags=0x08000000 | 0x00000200, close_fds=True,       # NO_WINDOW | NEW_PROCESS_GROUP
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


# chỉ ASCII: PowerShell 5.1 đọc file theo bảng mã của máy
SCRIPT = r'''param([int]$AppPid, [string]$Root, [string]$Setup, [string]$To, [string]$Out, [string]$Log)
$old = Join-Path $Root 'old-update'
$py = Join-Path $Root 'python'
$parts = 'n1b', 'python'
$code = 'setup'
$ok = $false

function Stop-AppPython {
  $pre = $py + '\'
  Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($pre, [StringComparison]::OrdinalIgnoreCase) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
function Move-Part($from, $to) {
  for ($i = 0; $i -lt 20; $i++) {
    try { [IO.Directory]::Move($from, $to); return $true } catch { Start-Sleep -Milliseconds 500 }
  }
  return $false
}
function Restore-Old {
  foreach ($p in $parts) {
    $o = Join-Path $old $p
    if (Test-Path -LiteralPath $o) {
      $n = Join-Path $Root $p
      if (Test-Path -LiteralPath $n) { Remove-Item -LiteralPath $n -Recurse -Force -ErrorAction SilentlyContinue }
      [void](Move-Part $o $n)
    }
  }
}

try {
  Wait-Process -Id $AppPid -Timeout 45 -ErrorAction SilentlyContinue
  Stop-AppPython
  Start-Sleep -Milliseconds 800
  if (Get-Process -Id $AppPid -ErrorAction SilentlyContinue) { $code = 'open' }
  else {
    if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force -ErrorAction SilentlyContinue }
    [void][IO.Directory]::CreateDirectory($old)
    $moved = $true
    foreach ($p in $parts) { if (-not (Move-Part (Join-Path $Root $p) (Join-Path $old $p))) { $moved = $false; break } }
    if (-not $moved) { $code = 'move'; Restore-Old }
    else {
      $a = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /DIR="' + $Root + '" /LOG="' + $Log + '"'
      $r = Start-Process -FilePath $Setup -ArgumentList $a -Wait -PassThru
      $ok = ($r.ExitCode -eq 0) -and (Test-Path -LiteralPath (Join-Path $py 'pythonw.exe')) -and (Test-Path -LiteralPath (Join-Path $Root 'n1b\cli.py'))
      if (-not $ok) { $code = 'setup'; Restore-Old }
    }
  }
} catch {
  $ok = $false
  Restore-Old
}
$j = @{ ok = $ok; code = $(if ($ok) { 'ok' } else { $code }); to = $To } | ConvertTo-Json -Compress
[IO.File]::WriteAllText($Out, $j)
Start-Process -FilePath (Join-Path $Root 'no1tdBrowser.exe') -WorkingDirectory $Root
'''
