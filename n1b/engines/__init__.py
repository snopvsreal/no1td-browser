"""Lớp nhân thay được: mỗi nhân có create / regenerate / launch / info / caps. Thêm nhân mới = thêm 1 module ở đây."""
from __future__ import annotations


class EngineError(RuntimeError):
    pass


class Session:
    """1 trình duyệt đang chạy. stop() đóng; alive() còn chạy không; endpoint = địa chỉ cho Playwright / Puppeteer."""

    engine = ""
    endpoint = ""
    pid = 0

    def alive(self) -> bool:
        return False

    def stop(self) -> None:
        pass


def get(name: str):
    if name == "firefox":
        from . import firefox
        return firefox
    if name == "chrome":
        from . import chrome_goc
        return chrome_goc
    from . import chromium
    return chromium
