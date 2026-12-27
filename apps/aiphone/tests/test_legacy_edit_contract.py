import unittest

from apps.aiphone.editor import PreviewTarget
from apps.aiphone.main import create_app


class LegacyEditContractTest(unittest.TestCase):
    def make_preview(self):
        preview = PreviewTarget()
        client = create_app(preview, "test-token").test_client()

        def send(**params):
            response = client.get(
                "/text/input", query_string=params, headers={"Authorization": "Bearer test-token"}
            )
            self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
            self.assertEqual(response.json, {"errno": 0, "data": "done", "preview": preview.text})
            return preview.text

        return send

    def test_sentence_delete_stops_at_chinese_punctuation_or_newline(self):
        for prior_boundary in ("，", "。", "？", "！", "\n", "\r\n", "\r"):
            with self.subTest(boundary=prior_boundary):
                send = self.make_preview()
                normalized = prior_boundary.replace("\r\n", "\n").replace("\r", "\n")
                preserved = f"前{normalized}  "
                sample = "待删e\u0301🎙️！"
                self.assertEqual(send(text=f"前{prior_boundary}  {sample}"), preserved + sample)
                self.assertEqual(send(doDelete=1), preserved)

    def test_english_punctuation_is_not_a_sentence_boundary(self):
        send = self.make_preview()
        self.assertEqual(send(text="A. B?"), "A. B?")
        self.assertEqual(send(doDelete=1), "")

    def test_backspace_count_precedes_formatting_and_enter(self):
        send = self.make_preview()
        sample = "保留。e\u0301👨‍👩‍👧‍👦"
        self.assertEqual(send(text=sample), sample)
        self.assertEqual(
            send(text="新词！", doDelete=2, preEnter=1, doEnter=2, prefix="忽略", postfix="忽略", wrapper="**"),
            "保留。\n**新词**！\n\n",
        )

    def test_resend_flag_does_not_deduplicate_an_append(self):
        send = self.make_preview()
        self.assertEqual(send(text="整稿\n", action="append", reSend=1), "整稿\n")
        self.assertEqual(send(text="整稿\n", action="append", reSend=1), "整稿\n整稿\n")
