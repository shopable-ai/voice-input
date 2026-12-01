import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from apps.aiphone.editor import PreviewTarget
from apps.aiphone.main import DEFAULT_CONFIG, create_app
from apps.aiphone.shortcuts import ShortcutError, read_shortcuts


TOKEN = "test-pairing-code"
AUTH = {"Authorization": f"Bearer {TOKEN}"}


class TestReceiver(unittest.TestCase):
    def setUp(self):
        self.target = PreviewTarget()
        app = create_app(self.target, TOKEN, shortcuts=read_shortcuts(DEFAULT_CONFIG), trusted_hosts=["localhost"])
        app.testing = True
        self.client = app.test_client()

    def send(self, **payload):
        return self.client.post("/text/input", json=payload, headers=AUTH)

    def assert_preview(self, expected, **payload):
        response = self.send(**payload)
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertEqual(response.json, {"errno": 0, "data": "done", "preview": expected})

    def test_home_and_health(self):
        response = self.client.get("/")
        self.assertIn("AI 麦克风", response.get_data(as_text=True))
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        with self.client.get("/static/app.js") as script:
            self.assertEqual(script.status_code, 200)
        self.assertEqual(self.client.get("/text/check").json, {"errno": 0, "data": "config ok", "mode": "preview"})

    def test_requires_bearer_and_local_origin(self):
        self.assertEqual(self.client.get("/text/input", query_string={"text": "拒绝"}).status_code, 401)
        self.assertEqual(self.client.post("/text/input", json={"text": "拒绝"},
                                         headers={**AUTH, "Origin": "http://example.com"}).status_code, 403)
        self.assertEqual(self.client.get("/text/check", base_url="http://example.com").status_code, 400)
        self.assertEqual(self.client.head("/text/input?text=拒绝", headers=AUTH).status_code, 405)
        self.assertEqual(self.target.text, "")
        response = self.client.post("/text/input", json={"text": "接受"},
                                    headers={**AUTH, "Origin": "http://localhost"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.target.text, "接受")

    def test_validates_full_operation_before_editing(self):
        self.assert_preview("保留", text="保留")
        for payload in ({}, {"doDelete": 1, "doEnter": "x"}, {"preEnter": True}, {"doDelete": -1},
                        {"doDelete": 101}, {"text": "字" * 4001}, {"text": "\u0000"},
                        {"action": []}, {"text": "新", "action": "replace", "preEnter": 1}):
            with self.subTest(payload=str(payload)[:60]):
                response = self.send(**payload)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json["errno"], 1000)
        self.assertEqual(self.target.text, "保留")

    def test_rejects_malformed_or_oversized_body(self):
        for body, media_type, code in [("{", "application/json", 400), ("[]", "application/json", 400),
                                       (r'{"text":"\ud800"}', "application/json", 400),
                                       ("abc", "text/plain", 415), ("x" * 65537, "application/json", 413)]:
            with self.subTest(code=code):
                response = self.client.post("/text/input", data=body, content_type=media_type, headers=AUTH)
                self.assertEqual(response.status_code, code)
                self.assertIn("errmsg", response.json)

    def test_legacy_get_shapes_and_duplicate_parameters(self):
        response = self.client.get("/text/input", headers=AUTH,
                                   query_string={"text": "你好", "action": "append", "origin": "", "preEnter": "1"})
        self.assertEqual(response.json, {"errno": 0, "data": "done", "preview": "\n你好"})
        response = self.client.get("/text/input?text=a&text=b", headers=AUTH)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.target.text, "\n你好")

    def test_cumulative_append_preserves_repeated_phrases_and_wrapper(self):
        self.assert_preview("**哈哈**", text="哈哈", wrapper="**")
        self.assert_preview("**哈哈哈哈**。", text="哈哈哈哈。", origin="哈哈", wrapper="**")
        self.assert_preview("**哈哈哈哈**。再发", text="再发", origin="过期的原文")

    def test_replace_replaces_entire_formatted_previous_segment(self):
        self.assert_preview("已有 ", text="已有 ")
        self.assert_preview("已有 **你好**！", text="你好！", wrapper="**")
        self.assertEqual(self.send(text="新", action="replace", origin="错误").status_code, 409)
        self.assert_preview("已有 「修改」", text="修改", action="replace", origin="你好！", prefix="「", postfix="」")
        self.assert_preview("已有 「修改」\n", doEnter=1)
        self.assertEqual(self.send(text="新", action="replace").status_code, 409)

    def test_replace_confirms_previous_content_at_the_cursor(self):
        self.assert_preview("上一段", text="上一段")
        self.target.paste("不同")
        self.assertEqual(self.send(text="替换", action="replace").status_code, 409)
        self.assertEqual(self.target.text, "上一段不同")

    def test_delete_sentence_and_grapheme_backspaces(self):
        self.assert_preview("第一句。 第二句👨‍👩‍👧‍👦！", text="第一句。 第二句👨‍👩‍👧‍👦！")
        self.assert_preview("第一句。 ", doDelete=1)
        self.assert_preview("第一句。 \n- ", prefix="- ", preEnter=1, doEnter=1)
        self.assert_preview("第一句。 \n- é🙂", text="é🙂")
        self.assert_preview("第一句。 \n- ", doDelete=2)

    def test_preview_recognizes_shortcuts_without_opening_browser(self):
        with patch("apps.aiphone.main.open_shortcut") as opener:
            self.assert_preview("保留", text="保留")
            response = self.send(text="谷歌搜索你好。", doDelete=1)
        opener.assert_not_called()
        self.assertEqual(response.json, {"errno": 0, "data": "open ok", "preview": "保留"})

    def test_desktop_path_dispatch_and_window_change(self):
        class Target:
            window = 1

            def context(self):
                return self.window

            def paste(self, text):
                self.text = text

        target = Target()
        app = create_app(target, TOKEN, shortcuts=read_shortcuts(DEFAULT_CONFIG))
        client = app.test_client()
        self.assertEqual(client.post("/text/input", headers=AUTH, json={"text": "上一段"}).json,
                         {"errno": 0, "data": "done"})
        target.window = 2
        self.assertEqual(client.post("/text/input", headers=AUTH,
                                     json={"text": "新", "action": "replace"}).status_code, 409)
        self.assertEqual(target.text, "上一段")
        with patch("apps.aiphone.shortcuts.webbrowser.open", return_value=True) as opener:
            response = client.post("/text/input", headers=AUTH, json={"text": "谷歌搜索 索引 & 工具。"})
        opener.assert_called_once_with(
            "https://www.google.com/search?ie=UTF-8&q=%E7%B4%A2%E5%BC%95+%26+%E5%B7%A5%E5%85%B7"
        )
        self.assertEqual(response.json, {"errno": 0, "data": "open ok"})


class TestShortcuts(unittest.TestCase):
    def test_legacy_configuration_can_be_loaded_as_custom_config(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "config.txt"
            path.write_text('打开：C:\\Tools\n打开编辑器："C:\\Program Files\\Editor.exe"\n', encoding="utf-8-sig")
            shortcuts = read_shortcuts(path)
        self.assertEqual([shortcut.phrase for shortcut in shortcuts], ["打开编辑器", "打开"])
        self.assertEqual(shortcuts[0].target, r"C:\Program Files\Editor.exe")

    def test_config_rejects_conflicting_or_invalid_targets(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "config.txt"
            for content in ("打开：relative/exe", "打开：https://%s.example.com", "打开：https://example.com\n打开：/x"):
                with self.subTest(content=content):
                    path.write_text(content, encoding="utf-8")
                    with self.assertRaises(ShortcutError):
                        read_shortcuts(path)
