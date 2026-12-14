"""Vicky ka kaam dekhna (seekhne ke liye): asli mouse aur keyboard ki har harkat, ek line JSON mein.

Sirf tab chalta hai jab Vicky ne khud "seekho" kaha ho (electron/learn.js); app mein "Learning" patti dikhti hai.
Sara ke apne click/type (SendInput, "injected") nahi likhe jaate.

stdout par:
  {"t":"click","x","y","b":"left|right|middle"}     asli pixel
  {"t":"scroll","x","y","d":+1|-1}
  {"t":"typing"}                                    naya likhna shuru (learn.js usi waqt dekhta hai ki field password ka to nahi)
  {"t":"text","s":"..."}                            likha hua, ek saath
  {"t":"key","k":"enter|ctrl+c|alt+tab|..."}
Parent (Electron) band ho to ye bhi band.
"""

import ctypes
import json
import os
import sys
import threading
import time
from ctypes import wintypes

user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
user32.SetProcessDpiAwarenessContext.argtypes = [ctypes.c_void_p]
user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))

WH_KEYBOARD_LL, WH_MOUSE_LL = 13, 14
WM_KEYDOWN, WM_SYSKEYDOWN = 0x0100, 0x0104
WM_LBUTTONDOWN, WM_RBUTTONDOWN, WM_MBUTTONDOWN, WM_MOUSEWHEEL = 0x0201, 0x0204, 0x0207, 0x020A
INJECTED = 0x01 | 0x02  # LLKHF_INJECTED / LLMHF_INJECTED, aur lower-IL wala


class KBD(ctypes.Structure):
    _fields_ = [("vk", wintypes.DWORD), ("scan", wintypes.DWORD), ("flags", wintypes.DWORD), ("time", wintypes.DWORD), ("extra", ctypes.c_size_t)]


class MS(ctypes.Structure):
    _fields_ = [("x", wintypes.LONG), ("y", wintypes.LONG), ("data", wintypes.DWORD), ("flags", wintypes.DWORD), ("time", wintypes.DWORD), ("extra", ctypes.c_size_t)]


HOOK = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM)
user32.SetWindowsHookExW.argtypes = [ctypes.c_int, HOOK, wintypes.HINSTANCE, wintypes.DWORD]
user32.SetWindowsHookExW.restype = ctypes.c_void_p
user32.CallNextHookEx.argtypes = [ctypes.c_void_p, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM]
user32.CallNextHookEx.restype = ctypes.c_ssize_t
user32.GetKeyState.restype = ctypes.c_short
user32.ToUnicodeEx.argtypes = [wintypes.UINT, wintypes.UINT, ctypes.POINTER(ctypes.c_ubyte), wintypes.LPWSTR, ctypes.c_int, wintypes.UINT, ctypes.c_void_p]
user32.GetKeyboardLayout.restype = ctypes.c_void_p
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.c_void_p]
user32.GetForegroundWindow.restype = wintypes.HWND

NAMES = {
    0x0D: "enter", 0x1B: "esc", 0x09: "tab", 0x08: "backspace", 0x2E: "delete", 0x20: "space",
    0x25: "left", 0x26: "up", 0x27: "right", 0x28: "down", 0x21: "page up", 0x22: "page down", 0x24: "home", 0x23: "end",
    0x5B: "win", 0x5C: "win", **{0x70 + i: f"f{i + 1}" for i in range(12)},
}
MODS = {0x10, 0x11, 0x12, 0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5, 0x5B, 0x5C, 0x14}

out_lock = threading.Lock()
typed: list[str] = []
last_type = 0.0


def emit(**data) -> None:
    with out_lock:
        sys.stdout.write(json.dumps(data, ensure_ascii=False) + "\n")
        sys.stdout.flush()


def flush() -> None:
    global typed
    if typed:
        s, typed = "".join(typed), []
        emit(t="text", s=s)


def down(vk: int) -> bool:
    return bool(user32.GetKeyState(vk) & 0x8000)


def char(vk: int, scan: int) -> str:
    state = (ctypes.c_ubyte * 256)()
    for k in (0x10, 0x11, 0x12, 0x14, 0xA0, 0xA1):
        s = user32.GetKeyState(k)
        state[k] = (0x80 if s & 0x8000 else 0) | (s & 1)
    buf = ctypes.create_unicode_buffer(8)
    hwnd = user32.GetForegroundWindow()
    layout = user32.GetKeyboardLayout(user32.GetWindowThreadProcessId(hwnd, None))
    n = user32.ToUnicodeEx(vk, scan, state, buf, 8, 4, layout)  # 4: dead key ki haalat na bigde
    return buf.value[:n] if n > 0 else ""


@HOOK
def on_key(code, wparam, lparam):
    global last_type
    if code == 0 and wparam in (WM_KEYDOWN, WM_SYSKEYDOWN):
        k = ctypes.cast(lparam, ctypes.POINTER(KBD)).contents
        if not k.flags & INJECTED and k.vk not in MODS:
            ctrl, alt, win = down(0x11), down(0x12), down(0x5B) or down(0x5C)
            if ctrl or alt or win:
                flush()
                name = NAMES.get(k.vk) or (chr(k.vk).lower() if 0x30 <= k.vk <= 0x5A else f"key{k.vk}")
                emit(t="key", k="+".join([*(["ctrl"] if ctrl else []), *(["alt"] if alt else []), *(["win"] if win else []), *(["shift"] if down(0x10) else []), name]))
            elif k.vk == 0x08 and typed:
                typed.pop()  # galti mita di: likhe hue mein se bhi
            elif k.vk in NAMES and k.vk != 0x20:
                flush()
                emit(t="key", k=NAMES[k.vk])
            elif s := char(k.vk, k.scan):
                if not typed:
                    emit(t="typing")
                typed.append(s)
                last_type = time.monotonic()
    return user32.CallNextHookEx(None, code, wparam, lparam)


@HOOK
def on_mouse(code, wparam, lparam):
    if code == 0 and wparam in (WM_LBUTTONDOWN, WM_RBUTTONDOWN, WM_MBUTTONDOWN, WM_MOUSEWHEEL):
        m = ctypes.cast(lparam, ctypes.POINTER(MS)).contents
        if not m.flags & INJECTED:
            flush()
            if wparam == WM_MOUSEWHEEL:
                emit(t="scroll", x=m.x, y=m.y, d=1 if ctypes.c_short(m.data >> 16).value > 0 else -1)
            else:
                emit(t="click", x=m.x, y=m.y, b={WM_LBUTTONDOWN: "left", WM_RBUTTONDOWN: "right"}.get(wparam, "middle"))
    return user32.CallNextHookEx(None, code, wparam, lparam)


def quiet_flush() -> None:
    """Likhna ruk gaya (2 second): jo likha wo bhej do."""
    while True:
        time.sleep(0.5)
        if typed and time.monotonic() - last_type > 2:
            flush()


def watch_parent() -> None:
    pid = int(os.environ.get("SARHA_PARENT_PID") or 0)
    if not pid:
        return
    h = kernel32.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
    if h:
        kernel32.WaitForSingleObject(h, 0xFFFFFFFF)
    os._exit(0)


def main() -> None:
    threading.Thread(target=quiet_flush, daemon=True).start()
    threading.Thread(target=watch_parent, daemon=True).start()
    keys = user32.SetWindowsHookExW(WH_KEYBOARD_LL, on_key, None, 0)
    mouse = user32.SetWindowsHookExW(WH_MOUSE_LL, on_mouse, None, 0)
    if not keys or not mouse:
        emit(t="error", s="Windows did not let me watch the mouse and keyboard.")
        return
    emit(t="ready")
    msg = wintypes.MSG()
    while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
        user32.TranslateMessage(ctypes.byref(msg))
        user32.DispatchMessageW(ctypes.byref(msg))


if __name__ == "__main__":
    main()
