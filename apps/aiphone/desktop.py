import sys
import time
from collections.abc import Hashable
from contextlib import contextmanager, suppress


_COPY_TIMEOUT = 0.35
_COPY_POLL_INTERVAL = 0.01
_PASTE_DELAY = 0.15


class DesktopError(RuntimeError):
    """A desktop input error suitable for display in the app."""


def _normalize(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n")


@contextmanager
def _desktop_errors(message):
    try:
        yield
    except DesktopError:
        raise
    except Exception as exc:
        raise DesktopError(message) from exc


class _ClipboardEdit:
    """Track clipboard changes so a stale copy cannot verify an edit."""

    def __init__(self, version, read, write):
        self._version = version
        self._read = read
        self._write = write
        self._initial_version = self._last_version = version()
        self._original = read()
        # Reading delayed clipboard data can itself change the sequence number.
        if version() != self._last_version:
            self._initial_version = self._last_version = version()
            self._original = read()
        self.check_current()

    def check_current(self):
        if self._version() != self._last_version:
            raise DesktopError("操作期间剪贴板已变化，请重试")

    def write(self, text):
        self.check_current()
        self._write(text)
        self._last_version = self._version()

    def wait_for_copy(self):
        before = self._last_version
        deadline = time.monotonic() + _COPY_TIMEOUT
        while True:
            version = self._version()
            # Reading also asks Windows to render delayed clipboard data.
            text = self._read()
            if self._version() == version and version != before:
                self._last_version = version
                if text:
                    return _normalize(text)
            if time.monotonic() >= deadline:
                raise DesktopError("无法复制并验证光标前的文字，请将光标放在可编辑文本中后重试")
            time.sleep(_COPY_POLL_INTERVAL)

    def restore(self):
        if self._last_version != self._initial_version and self._version() == self._last_version:
            self._write(self._original)


class DesktopTarget:
    def __init__(self):
        if sys.platform not in ("darwin", "win32"):
            raise DesktopError("桌面输入仅支持 macOS 和 Windows")

        with _desktop_errors("无法初始化桌面输入，请检查桌面依赖是否已安装"):
            from .editor import DELETE_LIMIT, GRAPHEME, sentence_start

            self._delete_limit = DELETE_LIMIT
            self._grapheme = GRAPHEME
            self._sentence_start = sentence_start
            if sys.platform == "darwin":
                self._setup_macos()
            else:
                self._setup_windows()

            from pynput.keyboard import Controller, Key, KeyCode

            self._keyboard = Controller()
            self._key = Key
            if sys.platform == "darwin":
                self._modifier = Key.cmd
                self._copy_key, self._paste_key = "c", "v"
            else:
                self._modifier = Key.ctrl
                # Use Win32 virtual keys so shortcuts work with non-Latin layouts.
                self._copy_key = KeyCode.from_vk(ord("C"))
                self._paste_key = KeyCode.from_vk(ord("V"))

    def _setup_macos(self):
        import ApplicationServices as ax
        from AppKit import NSPasteboard, NSPasteboardTypeString, NSWorkspace

        if not ax.AXIsProcessTrusted():
            raise DesktopError(
                "请在 macOS 系统设置 → 隐私与安全性 → 辅助功能中授权启动 AI 麦克风的"
                "终端、Python 或应用，然后重新启动 AI 麦克风"
            )

        workspace = NSWorkspace.sharedWorkspace()
        clipboard = NSPasteboard.generalPasteboard()

        def focused_window():
            app = workspace.frontmostApplication()
            if app is None:
                return None
            pid = app.processIdentifier()
            error, window = ax.AXUIElementCopyAttributeValue(
                ax.AXUIElementCreateApplication(pid), ax.kAXFocusedWindowAttribute, None
            )
            return (pid, window if error == ax.kAXErrorSuccess else None)

        def write_clipboard(text):
            clipboard.clearContents()
            if text is not None and not clipboard.setString_forType_(text, NSPasteboardTypeString):
                raise DesktopError("无法写入 macOS 剪贴板")

        self._read_context = focused_window
        self._clipboard_version = clipboard.changeCount
        self._read_clipboard = lambda: clipboard.stringForType_(NSPasteboardTypeString)
        self._write_clipboard = write_clipboard

    def _setup_windows(self):
        from ctypes import WinDLL
        from ctypes.wintypes import DWORD, HWND

        import pyperclip

        user32 = WinDLL("user32", use_last_error=True)
        foreground = user32.GetForegroundWindow
        foreground.argtypes = []
        foreground.restype = HWND

        sequence = user32.GetClipboardSequenceNumber
        sequence.argtypes = []
        sequence.restype = DWORD

        self._read_context = foreground
        self._clipboard_version = sequence
        self._read_clipboard = pyperclip.paste
        self._write_clipboard = pyperclip.copy

    def context(self) -> Hashable:
        with _desktop_errors("无法识别当前窗口，请切换到目标编辑窗口后重试"):
            window = self._read_context()
            if not window:
                raise DesktopError("没有活动窗口，请先切换到目标编辑窗口")
            return window

    def _require_context(self, window):
        if self.context() != window:
            raise DesktopError("桌面输入期间活动窗口已切换，请在目标窗口重试")

    def _shortcut(self, key):
        with self._keyboard.pressed(self._modifier):
            self._keyboard.tap(key)

    def _shift_arrows(self, key, count):
        with self._keyboard.pressed(self._key.shift):
            for _ in range(count):
                self._keyboard.tap(key)

    @contextmanager
    def _clipboard_edit(self):
        with _desktop_errors("桌面输入失败，请检查目标窗口和剪贴板后重试"):
            clipboard = _ClipboardEdit(
                self._clipboard_version, self._read_clipboard, self._write_clipboard
            )
            try:
                yield clipboard
            finally:
                with suppress(Exception):
                    clipboard.restore()

    @contextmanager
    def _selection(self, window, count):
        self._require_context(window)
        try:
            self._shift_arrows(self._key.left, count)
            yield
        except Exception:
            with suppress(Exception):
                self._require_context(window)
                self._keyboard.tap(self._key.right)
            raise

    def _copy_selection(self, window, clipboard):
        self._require_context(window)
        clipboard.check_current()
        self._shortcut(self._copy_key)
        text = clipboard.wait_for_copy()
        self._require_context(window)
        return text

    def _paste(self, window, clipboard, text):
        clipboard.write(text)
        self._require_context(window)
        clipboard.check_current()
        self._shortcut(self._paste_key)
        # The target handles the shortcut asynchronously and needs time to read the clipboard.
        time.sleep(_PASTE_DELAY)

    def paste(self, text: str) -> None:
        if text:
            window = self.context()
            with self._clipboard_edit() as clipboard:
                self._paste(window, clipboard, text)

    def replace_previous(self, expected: str, text: str) -> None:
        if not expected:
            raise DesktopError("缺少要替换的上一段文字")
        expected = _normalize(expected)
        window = self.context()
        with self._clipboard_edit() as clipboard, self._selection(
            window, len(self._grapheme.findall(expected))
        ):
            if self._copy_selection(window, clipboard) != expected:
                raise DesktopError("光标前的内容已变化，请重新追加文字")
            if text:
                self._paste(window, clipboard, text)
            else:
                self._require_context(window)
                clipboard.check_current()
                self._keyboard.tap(self._key.backspace)

    def delete_sentence(self) -> None:
        window = self.context()
        with self._clipboard_edit() as clipboard, self._selection(window, self._delete_limit):
            selected = self._copy_selection(window, clipboard)
            matches = list(self._grapheme.finditer(selected))
            if len(matches) > self._delete_limit:
                raise DesktopError("当前选区超过删除范围，请取消选区后重试")

            offset = self._sentence_start(selected)
            if offset:
                prefix_count = next(
                    (index for index, match in enumerate(matches, 1) if match.end() == offset), None
                )
                if prefix_count is None or prefix_count == len(matches):
                    raise DesktopError("无法确认句子边界，请手动选择要删除的文字")
                self._require_context(window)
                self._shift_arrows(self._key.right, prefix_count)
                if self._copy_selection(window, clipboard) != selected[offset:]:
                    raise DesktopError("无法验证要删除的句子，请手动选择要删除的文字")

            self._require_context(window)
            clipboard.check_current()
            self._keyboard.tap(self._key.backspace)

    def _repeat_key(self, key, count):
        if count > 0:
            with _desktop_errors("桌面按键输入失败，请检查目标窗口后重试"):
                self.context()
                for _ in range(count):
                    self._keyboard.tap(key)

    def backspace(self, count: int) -> None:
        self._repeat_key(self._key.backspace, count)

    def enter(self, count: int) -> None:
        self._repeat_key(self._key.enter, count)
