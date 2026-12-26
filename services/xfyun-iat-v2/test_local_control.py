"""Only temporary files and ephemeral IPv4 loopback ports. No browser or gateway."""

import json
import re
import stat
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlencode

import local_control as control


DEFAULT = {"enabled": True, "recommended": "04"}
OFF = {"enabled": False, "recommended": "offline"}


def hidden(html, name):
    return re.search(f'name="{name}" value="([a-zA-Z0-9_-]+)"', html).group(1)


class Files(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.state = Path(temp.name) / "private" / "state.json"

    def test_private_start_restart_and_stop(self):
        with control.serve(self.state, 0) as server:
            self.assertEqual(server.server_address[0], "127.0.0.1")
            self.assertEqual(stat.S_IMODE(self.state.parent.stat().st_mode), 0o700)
            for path in (server.launcher, self.state):
                self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
            self.assertEqual(json.loads(self.state.read_text()), DEFAULT)
            self.assertIn("<title>打开话就绪设置</title>", server.launcher.read_text())
            with self.assertRaises(BlockingIOError), control.serve(self.state, 0):
                self.fail("second writer accepted")
        self.assertFalse(server.launcher.exists())
        self.state.write_text(json.dumps(OFF))
        with control.serve(self.state, 0):
            self.assertEqual(json.loads(self.state.read_text()), OFF)

    def test_initializer_preserves_a_concurrent_writer(self):
        def concurrent_write(source, destination):
            destination.write_text(json.dumps(OFF))
            raise FileExistsError

        with patch.object(control.os, "link", side_effect=concurrent_write), control.serve(self.state, 0):
            self.assertEqual(json.loads(self.state.read_text()), OFF)

    def test_reject_shared_directory_and_symlinks(self):
        self.state.parent.mkdir()
        self.state.parent.chmod(0o755)
        with self.assertRaises(PermissionError), control.serve(self.state, 0):
            self.fail()
        self.state.parent.chmod(0o700)
        original = self.state.parent / "other"
        original.write_text(json.dumps(DEFAULT))
        for name in (self.state, self.state.with_suffix(".json.html")):
            name.symlink_to(original)
            with self.assertRaises((OSError, ValueError)), control.serve(self.state, 0):
                self.fail()
            name.unlink()
        self.assertEqual(original.read_text(), json.dumps(DEFAULT))

    def test_invalid_state_is_never_reset(self):
        self.state.parent.mkdir(mode=0o700)
        for data in (b"{", b"\xff", b"{}", b'[]', b'{"enabled":1,"recommended":"04"}',
                     b'{"enabled":true,"recommended":"other"}',
                     b'{"enabled":true,"enabled":false,"recommended":"04"}',
                     b'{"enabled":false,"recommended":"offline","extra":1}'):
            self.state.write_bytes(data)
            with self.assertRaises(ValueError), control.serve(self.state, 0):
                self.fail()
            self.assertEqual(self.state.read_bytes(), data)


class Http(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.path = Path(stack.enter_context(tempfile.TemporaryDirectory())) / "settings.json"
        self.server = stack.enter_context(control.serve(self.path, 0))
        worker = threading.Thread(target=self.server.serve_forever, args=(0.01,))
        worker.start()
        stack.callback(worker.join)
        stack.callback(self.server.shutdown)
        self.cookie = None

    def request(self, path=control.PANEL, form=None, **extra):
        headers = {"Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document",
                   "Sec-Fetch-Site": "same-origin"}
        body = None
        if form is not None:
            body = urlencode(form)
            headers["Content-Type"] = "application/x-www-form-urlencoded"
            headers["Origin"] = self.server.origin
        if path == "/login":
            headers.update({"Origin": "null", "Sec-Fetch-Site": "cross-site"})
        elif self.cookie:
            headers["Cookie"] = self.cookie
        headers.update(extra)
        conn = HTTPConnection(*self.server.server_address, timeout=3)
        try:
            conn.request("GET" if form is None else "POST", path, body=body,
                         headers={k: v for k, v in headers.items() if v is not None})
            response = conn.getresponse()
            return response.status, response.headers, response.read().decode()
        finally:
            conn.close()

    def login(self):
        html = self.server.launcher.read_text()
        self.assertIn(f'action="{self.server.origin}/login" method="post"', html)
        ticket = hidden(html, "ticket")
        code, headers, body = self.request("/login", {"ticket": ticket})
        self.assertEqual(code, 200)
        self.assertNotIn(ticket, body + str(headers) + self.server.launcher.read_text())
        self.assertIn("HttpOnly", headers["Set-Cookie"])
        self.assertIn("SameSite=Strict", headers["Set-Cookie"])
        self.cookie = headers["Set-Cookie"].split(";")[0]
        return ticket

    def fields(self):
        code, headers, page = self.request()
        self.assertEqual(code, 200)
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertIn("frame-ancestors 'none'", headers["Content-Security-Policy"])
        for text in ("<title>话就绪 · 识别设置</title>", "讯飞听写 V2.0", "本机离线", "同一局域网", "手机授权", "下一段录音"):
            self.assertIn(text, page)
        return {"csrf": hidden(page, "csrf"), "version": hidden(page, "version"), "recommended": "offline"}

    def test_ticket_session_expiry_and_rotation(self):
        self.assertEqual(self.request()[0], 401)
        ticket = hidden(self.server.launcher.read_text(), "ticket")
        self.assertEqual(self.request("/login?ticket=" + ticket)[0], 404)
        for headers in ({"Origin": None}, {"Origin": self.server.origin}, {"Sec-Fetch-Dest": "iframe"},
                        {"Sec-Fetch-Site": "same-origin"}, {"Host": "localhost"}):
            self.assertEqual(self.request("/login", {"ticket": ticket}, **headers)[0], 403)
        self.assertEqual(self.request("/login", {"ticket": "wrong"})[0], 403)
        ticket = self.login()
        self.assertEqual(self.request("/login", {"ticket": ticket})[0], 403)
        cookie, fields = self.cookie, self.fields()
        self.login()
        self.assertNotEqual(self.fields()["csrf"], fields["csrf"])
        self.assertEqual(self.request(Cookie=cookie)[0], 401)
        self.assertEqual(self.request(form=fields)[0], 403)
        self.server.expires = 0
        self.assertEqual(self.request()[0], 401)

    def test_trust_and_csrf(self):
        self.login()
        fields = self.fields()
        for key, value in (("Host", "127.0.0.1:1"), ("Origin", None), ("Origin", "null"),
                           ("Origin", "http://localhost"), ("Sec-Fetch-Site", "same-site"),
                           ("Sec-Fetch-Site", "cross-site"), ("Sec-Fetch-Mode", "cors"),
                           ("Sec-Fetch-Dest", None)):
            self.assertEqual(self.request(form=fields, **{key: value})[0], 403)
        self.assertEqual(self.request(**{"Sec-Fetch-Site": "cross-site"})[0], 403)
        self.assertEqual(self.request(form=fields, Cookie=None)[0], 401)
        self.assertEqual(self.request(form={**fields, "csrf": "wrong"})[0], 403)
        del fields["csrf"]
        self.assertEqual(self.request(form=fields)[0], 403)
        self.assertEqual(json.loads(self.path.read_text()), DEFAULT)

    def test_bad_input_is_not_saved(self):
        self.login()
        fields = self.fields()
        for extra in ({"recommended": "other"}, {"enabled": "false"}, {"extra": ""}, {"version": ""}):
            self.assertEqual(self.request(form={**fields, **extra})[0], 400)
        self.assertEqual(self.request(form=list(fields.items()) + [("csrf", fields["csrf"])])[0], 400)
        self.assertEqual(self.request(form=fields, **{"Content-Type": "text/plain"})[0], 400)
        self.assertEqual(json.loads(self.path.read_text()), DEFAULT)

    def test_switch_and_recommend(self):
        self.login()
        for expected in (OFF, {**DEFAULT, "recommended": "offline"}, DEFAULT):
            fields = self.fields()
            fields["recommended"] = expected["recommended"]
            if expected["enabled"]:
                fields["enabled"] = "on"
            code, headers, _ = self.request(form=fields)
            self.assertEqual(code, 303)
            self.assertEqual(headers["Location"], control.PANEL + "saved")
            self.assertIn("已保存", self.request(headers["Location"])[2])
            self.assertEqual(json.loads(self.path.read_text()), expected)
            self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)

    def test_concurrent_requests_and_external_change(self):
        self.login()
        fields = self.fields()
        with ThreadPoolExecutor(2) as pool:
            codes = list(pool.map(lambda data: self.request(form=data)[0], (fields, {**fields, "enabled": "on"})))
        self.assertEqual(sorted(codes), [303, 409])
        fields = self.fields()
        self.path.write_text(json.dumps(DEFAULT))
        self.assertEqual(self.request(form=fields)[0], 409)
        self.assertEqual(json.loads(self.path.read_text()), DEFAULT)

    def test_failed_replace_and_missing_or_corrupt_state(self):
        self.login()
        fields = self.fields()
        before = set(self.path.parent.iterdir())
        with patch.object(control.os, "replace", side_effect=OSError):
            self.assertEqual(self.request(form=fields)[0], 503)
        self.assertEqual(before, set(self.path.parent.iterdir()))
        self.assertEqual(json.loads(self.path.read_text()), DEFAULT)
        self.path.write_text("{")
        self.assertEqual(self.request(form=fields)[0], 400)
        self.assertEqual(self.path.read_text(), "{")
        self.path.unlink()
        self.assertEqual(self.request(form=fields)[0], 503)
        self.assertFalse(self.path.exists())


if __name__ == "__main__":
    unittest.main()
