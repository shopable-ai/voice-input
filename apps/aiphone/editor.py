import re
from dataclasses import dataclass
from typing import Mapping, Protocol

import regex


TEXT_LIMIT = 4000
FORMAT_LIMIT = 128
DELETE_LIMIT = 100
ENTER_LIMIT = 20
PREVIEW_LIMIT = 20000
GRAPHEME = regex.compile(r"\X")
SENTENCE_BOUNDARY = re.compile(r"[，。？！\n\r]")
CONTROL_CHARACTER = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff]")


class InvalidEdit(ValueError):
    pass


class EditConflict(ValueError):
    pass


class InputTarget(Protocol):
    def context(self) -> object: ...
    def paste(self, text: str) -> None: ...
    def replace_previous(self, expected: str, text: str) -> None: ...
    def backspace(self, count: int) -> None: ...
    def delete_sentence(self) -> None: ...
    def enter(self, count: int) -> None: ...


def _read_text(data: Mapping[str, object], name: str, limit: int) -> str | None:
    value = data.get(name)
    if name not in data:
        return None
    if not isinstance(value, str) or len(value) > limit or CONTROL_CHARACTER.search(value):
        raise InvalidEdit(f"{name} 必须是长度不超过 {limit} 的有效文字")
    return value.replace("\r\n", "\n").replace("\r", "\n")


def _read_count(data: Mapping[str, object], name: str, limit: int) -> int:
    if name not in data:
        return 0
    value = data[name]
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,3}", value):
        value = int(value)
    if type(value) is not int or not 0 <= value <= limit:
        raise InvalidEdit(f"{name} 必须是 0 到 {limit} 之间的整数")
    return value


@dataclass(frozen=True)
class Edit:
    text: str
    action: str
    origin: str | None
    rendered: str
    delete: int
    pre_enter: int
    post_enter: int

    @classmethod
    def parse(cls, data: Mapping[str, object]) -> "Edit":
        text = _read_text(data, "text", TEXT_LIMIT) or ""
        origin = _read_text(data, "origin", TEXT_LIMIT)
        prefix = _read_text(data, "prefix", FORMAT_LIMIT) or ""
        postfix = _read_text(data, "postfix", FORMAT_LIMIT) or ""
        wrapper = _read_text(data, "wrapper", FORMAT_LIMIT)
        delete = _read_count(data, "doDelete", DELETE_LIMIT)
        pre_enter = _read_count(data, "preEnter", ENTER_LIMIT)
        post_enter = _read_count(data, "doEnter", ENTER_LIMIT)
        action = data.get("action", "append")
        if not isinstance(action, str) or action not in ("append", "replace"):
            raise InvalidEdit("action 必须是 append 或 replace")
        if wrapper is None:
            rendered = f"{prefix}{text}{postfix}"
        else:
            rendered = f"{wrapper}{text}{wrapper}" if text else ""
            if wrapper == "**" and text and text[-1] in "，。？！":
                rendered = f"**{text[:-1]}**{text[-1]}"
        if not text and (prefix == "- " or "##" in prefix):
            post_enter = 0
        if action == "replace" and (not rendered or pre_enter or delete):
            raise InvalidEdit("替换需要新文字，且不能与删除或前置回车同时提交")
        if not (rendered or delete or pre_enter or post_enter):
            raise InvalidEdit("缺少文字或编辑参数")
        return cls(text, action, origin, rendered, delete, pre_enter, post_enter)


def sentence_start(text: str) -> int:
    """Find the start of the last sentence inside a bounded selection."""
    meaningful_end = len(text.rstrip(" \t"))
    if not meaningful_end:
        return 0
    start = 0
    for boundary in SENTENCE_BOUNDARY.finditer(text, 0, meaningful_end - 1):
        start = boundary.end()
    while start and start < meaningful_end and text[start] in " \t":
        start += 1
    return start


class PreviewTarget:
    def __init__(self):
        self.text = ""

    def context(self):
        return self

    def paste(self, text):
        self.text = (self.text + text)[-PREVIEW_LIMIT:]

    def replace_previous(self, expected, text):
        if not self.text.endswith(expected):
            raise EditConflict("光标前的内容已变化，请重新追加文字")
        self.text = (self.text[:-len(expected)] + text)[-PREVIEW_LIMIT:]

    def backspace(self, count):
        characters = GRAPHEME.findall(self.text)
        self.text = "".join(characters[:-count]) if count else self.text

    def delete_sentence(self):
        selection = "".join(GRAPHEME.findall(self.text)[-DELETE_LIMIT:])
        self.text = self.text[:len(self.text) - len(selection) + sentence_start(selection)]

    def enter(self, count):
        self.paste("\n" * count)


@dataclass(frozen=True)
class PreviousEdit:
    raw: str
    rendered: str
    context: object


class Editor:
    def __init__(self, target: InputTarget):
        self.target = target
        self.previous: PreviousEdit | None = None

    def apply(self, edit: Edit) -> None:
        context = self.target.context()
        previous = self.previous
        if previous is not None and previous.context != context:
            self.previous = previous = None

        extends_previous = (
            previous is not None and bool(edit.origin) and edit.origin == previous.raw
            and edit.text.startswith(previous.raw) and not (edit.delete or edit.pre_enter)
        )
        revise = edit.action == "replace" or extends_previous
        if revise and (previous is None or edit.origin not in (None, previous.raw)):
            raise EditConflict("当前窗口没有可替换的上一段文字")

        self.previous = None
        if edit.delete == 1:
            self.target.delete_sentence()
        elif edit.delete:
            self.target.backspace(edit.delete)
        if edit.pre_enter:
            self.target.enter(edit.pre_enter)
        if edit.rendered:
            if revise and previous is not None:
                self.target.replace_previous(previous.rendered, edit.rendered)
            else:
                self.target.paste(edit.rendered)
        if edit.post_enter:
            self.target.enter(edit.post_enter)
        elif edit.rendered:
            self.previous = PreviousEdit(edit.text, edit.rendered, context)
