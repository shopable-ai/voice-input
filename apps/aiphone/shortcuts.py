import os
import subprocess
import sys
import webbrowser
from dataclasses import dataclass
from pathlib import Path, PureWindowsPath
from urllib.parse import quote_plus, urlsplit


class ShortcutError(ValueError):
    pass


@dataclass(frozen=True)
class Shortcut:
    phrase: str
    target: str
    is_url: bool

    def destination(self, text: str) -> str:
        query = text[len(self.phrase):].strip().removesuffix("。").rstrip()
        return self.target.replace("%s", quote_plus(query))


def read_shortcuts(path: Path) -> tuple[Shortcut, ...]:
    shortcuts = {}
    for number, line in enumerate(path.read_text(encoding="utf-8-sig").splitlines(), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        phrase, separator, target = (part.strip() for part in line.partition("："))
        target = target.removeprefix('"').removesuffix('"')
        if not phrase or not separator or not target or phrase in shortcuts:
            raise ShortcutError(f"{path}:{number} 的指令格式错误或重复")

        is_url = target.startswith("https://")
        if is_url:
            try:
                url = urlsplit(target)
                valid = (
                    url.hostname and not url.username and not url.password
                    and target.count("%s") == url.query.count("%s")
                    and not any(character.isspace() or character == "\\" for character in target)
                )
            except ValueError:
                valid = False
        else:
            windows_path = PureWindowsPath(target)
            valid = (
                "%s" not in target and (
                    (windows_path.is_absolute() and len(windows_path.drive) == 2)
                    or (target.startswith("/") and not target.startswith("//"))
                )
            )
        if not valid:
            raise ShortcutError(f"{path}:{number} 需要 HTTPS 地址或本机绝对路径")
        shortcuts[phrase] = Shortcut(phrase, target, is_url)
    return tuple(sorted(shortcuts.values(), key=lambda shortcut: len(shortcut.phrase), reverse=True))


def open_shortcut(shortcut: Shortcut, text: str) -> None:
    target = shortcut.destination(text)
    if shortcut.is_url:
        if not webbrowser.open(target):
            raise ShortcutError("无法打开浏览器")
        return
    path = Path(target)
    if not path.is_absolute() or not path.exists():
        raise ShortcutError("快捷指令指向的本机路径不存在")
    if sys.platform == "win32":
        os.startfile(path)
    elif sys.platform == "darwin":
        subprocess.run(["/usr/bin/open", str(path)], check=True, timeout=5, capture_output=True)
    else:
        raise ShortcutError("当前系统不支持打开本机快捷指令")
