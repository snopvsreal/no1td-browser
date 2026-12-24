"""Shortcut ngoài Desktop: bấm = mở hồ sơ (qua app no1tdBrowser đang chạy, hoặc tự bật app)."""
from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

from . import paths, profiles


def _desktop() -> Path:
    try:
        r = subprocess.run(["powershell", "-NoProfile", "-Command", "[Environment]::GetFolderPath('Desktop')"],
                           capture_output=True, text=True, timeout=10)
        d = Path(r.stdout.strip())
        if d.is_dir():
            return d
    except Exception:
        pass
    return Path(os.path.expanduser("~")) / "Desktop"


def create(pid: str) -> str:
    p = profiles.get(pid)
    if not p:
        raise RuntimeError("Không có hồ sơ này")
    exe = Path(sys.executable)
    pyw, args = exe.with_name("pythonw.exe") if exe.with_name("pythonw.exe").exists() else exe, f"-m n1b.cli open {pid}"
    if (paths.ROOT / "no1tdBrowser.exe").exists():      # bản cài: qua file chạy của app
        pyw, args = paths.ROOT / "no1tdBrowser.exe", f"open {pid}"
    name = re.sub(r'[\\/:*?"<>|]', "_", p["name"])[:60] or pid[:8]
    lnk = _desktop() / f"{name} (no1tdBrowser).lnk"
    icon = paths.ROOT / "n1b" / "web" / "static" / "icon.ico"
    ps = ("$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:N1B_LNK);"
          "$s.TargetPath=$env:N1B_EXE;$s.Arguments=$env:N1B_ARGS;$s.WorkingDirectory=$env:N1B_DIR;"
          "if(Test-Path $env:N1B_ICON){$s.IconLocation=$env:N1B_ICON};$s.Save()")
    env = {**os.environ, "N1B_LNK": str(lnk), "N1B_EXE": str(pyw), "N1B_ARGS": args,
           "N1B_DIR": str(paths.ROOT), "N1B_ICON": str(icon)}
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], env=env, check=True, capture_output=True, timeout=20)
    return str(lnk)
