"""Mouse aur keyboard chalana (Windows). hand.js ise tabhi chalata hai jab user ne "Allow" dabaya ho.

stdin par har line ek JSON: {act, x, y, text, key, enter, dry}; x, y asli pixel. Ho gaya to "ok" likhta hai. Chalu rehta hai, taaki har baar shuru hone mein waqt na lage.
"""

import ctypes
import json
import sys
import time
from ctypes import wintypes

user32 = ctypes.WinDLL("user32", use_last_error=True)
user32.SetProcessDpiAwarenessContext.argtypes = [ctypes.c_void_p]
user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))


class Mouse(ctypes.Structure):
    _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("data", wintypes.DWORD), ("flags", wintypes.DWORD), ("time", wintypes.DWORD), ("extra", ctypes.c_size_t)]


class Key(ctypes.Structure):
    _fields_ = [("vk", wintypes.WORD), ("scan", wintypes.WORD), ("flags", wintypes.DWORD), ("time", wintypes.DWORD), ("extra", ctypes.c_size_t)]


class Either(ctypes.Union):
    _fields_ = [("mi", Mouse), ("ki", Key)]


class Input(ctypes.Structure):
    _fields_ = [("type", wintypes.DWORD), ("u", Either)]


user32.SendInput.argtypes = [wintypes.UINT, ctypes.POINTER(Input), ctypes.c_int]
DRY = False


def send(*items) -> None:
    if DRY:
        return
    batch = (Input * len(items))(*items)
    if user32.SendInput(len(items), batch, ctypes.sizeof(Input)) != len(items):
        raise OSError("Windows ne roka")


def mouse(flags: int, data: int = 0) -> Input:
    return Input(0, Either(mi=Mouse(0, 0, data & 0xFFFFFFFF, flags, 0, 0)))


def key(vk: int = 0, scan: int = 0, flags: int = 0) -> Input:
    return Input(1, Either(ki=Key(vk, scan, flags, 0, 0)))


UP, UNICODE, EXTENDED = 0x2, 0x4, 0x1
LEFT, RIGHT = (0x2, 0x4), (0x8, 0x10)
WHEEL = 0x800
KEYS = {
    "enter": 0x0D, "tab": 0x09, "backspace": 0x08, "space": 0x20, "home": 0x24, "end": 0x23, "page up": 0x21, "page down": 0x22,
    "left": 0x25, "up": 0x26, "right": 0x27, "down": 0x28,
}
FAR = {0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28}
WITH_CTRL = "acvxzsfty"


MORE_KEYS = {"esc": 0x1B, "delete": 0x2E, "insert": 0x2D, **{f"f{i}": 0x6F + i for i in range(1, 13)}}
FAR |= {0x2D, 0x2E}
HOLD = {"ctrl": 0x11, "alt": 0x12, "shift": 0x10}


def press(name: str) -> None:
    """Ek key ya jod (ctrl+s, ctrl+down, alt+f4, ctrl+shift+n): sikhaye hue office ke kaam ke liye."""
    *mods, last = name.lower().strip().split("+")
    if any(m not in HOLD for m in mods):
        raise KeyError(name)
    vk = KEYS.get(last) or MORE_KEYS.get(last) or (ord(last.upper()) if len(last) == 1 and last.isalnum() else None)
    if vk is None:
        raise KeyError(name)
    more = EXTENDED if vk in FAR else 0
    held = [HOLD[m] for m in mods]
    send(*(key(h) for h in held), key(vk, flags=more), key(vk, flags=more | UP), *(key(h, flags=UP) for h in reversed(held)))


WIN, ALT, CTRL, SHIFT = 0x5B, 0x12, 0x11, 0x10
QUICK = {
    "volume_up": [(0xAF,)] * 5, "volume_down": [(0xAE,)] * 5, "mute": [(0xAD,)], "play_pause": [(0xB3,)], "next_track": [(0xB0,)], "previous_track": [(0xB1,)],
    "show_desktop": [(WIN, 0x44)], "switch_window": [(ALT, 0x09)], "maximize_window": [(WIN, 0x26)], "minimize_window": [(WIN, 0x28), (WIN, 0x28)], "close_window": [(ALT, 0x73)],
    "new_tab": [(CTRL, 0x54)], "close_tab": [(CTRL, 0x57)], "next_tab": [(CTRL, 0x09)], "go_back": [(ALT, 0x25)], "refresh": [(0x74,)], "full_screen": [(0x7A,)], "screenshot": [(WIN, 0x2C)],
}


def quick(name: str) -> None:
    if name.startswith("scroll_"):
        for _ in range(6):
            send(mouse(WHEEL, 120 if name == "scroll_up" else -120))
            time.sleep(0.03)
        return
    for combo in QUICK[name]:
        more = [EXTENDED if vk in FAR | {WIN, 0x2C} or vk >= 0xAD else 0 for vk in combo]
        send(*(key(vk, flags=m) for vk, m in zip(combo, more)), *(key(vk, flags=m | UP) for vk, m in reversed(list(zip(combo, more)))))
        time.sleep(0.06)


def move(x: int, y: int) -> None:
    """Mouse dheere se le jao, taaki dikhe kahan ja raha hai."""
    if DRY:
        return
    at = wintypes.POINT()
    user32.GetCursorPos(ctypes.byref(at))
    for i in range(1, 13):
        t = i / 12
        t = t * t * (3 - 2 * t)
        user32.SetCursorPos(round(at.x + (x - at.x) * t), round(at.y + (y - at.y) * t))
        time.sleep(0.012)


def click(button: tuple[int, int], times: int = 1) -> None:
    for _ in range(times):
        send(mouse(button[0]), mouse(button[1]))
        time.sleep(0.06)


kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
kernel32.GlobalAlloc.restype = ctypes.c_void_p
kernel32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
kernel32.GlobalLock.restype = ctypes.c_void_p
kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
user32.GetClipboardData.restype = ctypes.c_void_p
user32.SetClipboardData.argtypes = [wintypes.UINT, ctypes.c_void_p]
user32.SetClipboardData.restype = ctypes.c_void_p
PICTURES_OR_FILES = {2, 3, 8, 14, 15, 17}  # bitmap, metafile, DIB, enh metafile, files, DIBV5


def _open_clipboard() -> bool:
    for _ in range(20):
        if user32.OpenClipboard(None):
            return True
        time.sleep(0.02)
    return False


def _clipboard_text() -> tuple[bool, str | None]:
    """(chhoona theek hai?, purana text). Clipboard mein photo ya file ho to haath nahi lagana."""
    if not _open_clipboard():
        return False, None
    try:
        fmt, formats = 0, set()
        while fmt := user32.EnumClipboardFormats(fmt):
            formats.add(fmt)
        if formats & PICTURES_OR_FILES:
            return False, None
        handle = user32.GetClipboardData(13) if 13 in formats else None
        if not handle:
            return True, None
        ptr = kernel32.GlobalLock(handle)
        try:
            return True, ctypes.wstring_at(ptr)
        finally:
            kernel32.GlobalUnlock(handle)
    finally:
        user32.CloseClipboard()


def _set_clipboard(text: str | None) -> bool:
    if not _open_clipboard():
        return False
    try:
        user32.EmptyClipboard()
        if text is None:
            return True
        data = text.encode("utf-16-le") + b"\0\0"
        handle = kernel32.GlobalAlloc(0x0002, len(data))  # GMEM_MOVEABLE
        ptr = kernel32.GlobalLock(handle)
        ctypes.memmove(ptr, data, len(data))
        kernel32.GlobalUnlock(handle)
        return bool(user32.SetClipboardData(13, handle))
    finally:
        user32.CloseClipboard()


def _keys_one_by_one(text: str) -> None:
    for ch in text:
        if ch in "\r\n\t" or not ch.isprintable():
            ch = " "
        raw = ch.encode("utf-16-le")
        for unit in (int.from_bytes(raw[i : i + 2], "little") for i in range(0, len(raw), 2)):
            send(key(scan=unit, flags=UNICODE))
            send(key(scan=unit, flags=UNICODE | UP))
        time.sleep(0.018)  # naye Notepad jaise app tez akshar gira dete the


def type_text(text: str) -> None:
    """Ek saath paste: tez, aur koi akshar girta ya dohraata nahi. User ka purana clipboard text wapas rakhte hain."""
    if DRY:
        return
    text = "".join(" " if (ch in "\r\t" or (not ch.isprintable() and ch != "\n")) else ch for ch in text)
    ok, old = _clipboard_text()
    if ok and _set_clipboard(text.replace("\n", "\r\n")):
        time.sleep(0.05)
        press("ctrl+v")
        time.sleep(0.35)  # app paste kar le, phir purana wapas
        _set_clipboard(old)
        return
    _keys_one_by_one(text.replace("\n", " "))


def run(job: dict) -> None:
    what = job["act"]
    if job.get("x") is not None:
        move(job["x"], job["y"])
        time.sleep(0.08)
    if what == "click":
        click(LEFT)
    elif what == "double_click":
        click(LEFT, 2)
    elif what == "right_click":
        click(RIGHT)
    elif what in ("scroll_up", "scroll_down"):
        for _ in range(5):
            send(mouse(WHEEL, 120 if what == "scroll_up" else -120))
            time.sleep(0.03)
    elif what == "quick":
        quick(job["key"])
    elif what == "press":
        press(job["key"])
    elif what == "type":
        if job.get("x") is not None:
            click(LEFT)
            time.sleep(0.25)
        type_text(job["text"])
        if job.get("enter"):
            time.sleep(0.1)
            press("enter")
    else:
        raise ValueError(what)


if __name__ == "__main__":
    for line in sys.stdin.buffer:
        try:
            job = json.loads(line.decode("utf-8"))
            DRY = bool(job.get("dry"))
            run(job)
            print("ok", flush=True)
        except Exception:
            print("no", flush=True)
