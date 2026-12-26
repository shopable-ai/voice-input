"""Mac 本机听写设置。仅依赖标准库，使用当前用户独占的目录。

python3 -B local_control.py --state ~/.voice-input/control/state.json --port 18770
open ~/.voice-input/control/state.json.html

每次打开本地 HTML 都会更换登录票据和会话。进程独占该目录的管理锁。
外部写入者应使用同目录原子替换，避免与页面同时提交。状态文件只在
启动且不存在时初始化。页面提交前复查版本，无法互斥未配合加锁的外部写入。
"""

import argparse
import fcntl
import json
import os
import secrets
import shlex
import stat
import tempfile
import threading
import time
from contextlib import contextmanager
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from string import Template
from urllib.parse import parse_qsl


HOST = "127.0.0.1"
PANEL = "/voice-control/"
COOKIE = "voice_control"
SESSION_SECONDS = 8 * 3600
MARKER = "<!doctype html><!-- voice-input local login -->"


def unique_fields(pairs):
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError("字段重复")
    return fields


def read_state(path):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as file:
        info = os.fstat(file.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid() or info.st_size > 4096:
            raise ValueError("状态文件异常")
        raw = file.read(4097)
    state = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_fields)
    if (not isinstance(state, dict) or set(state) != {"enabled", "recommended"}
            or type(state["enabled"]) is not bool or state["recommended"] not in ("04", "offline")):
        raise ValueError("状态应只包含 enabled 布尔值和 recommended（04 或 offline）")
    # Keep the edit version outside the shared two-field JSON, including for external writes.
    version = f'{info.st_ino}-{info.st_mtime_ns}-{int(state["enabled"])}-{state["recommended"]}'
    return state, version


class StaleEdit(Exception):
    pass


def replace_private(path, content, *, version=None, create_only=False):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as file:
        temp = Path(file.name)
        try:
            os.fchmod(file.fileno(), 0o600)
            file.write(content.encode("utf-8"))
            file.flush()
            os.fsync(file.fileno())
            if version is not None and read_state(path)[1] != version:
                raise StaleEdit
            if create_only:
                # Publish a complete default without replacing a concurrent initializer.
                os.link(temp, path)
            else:
                os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)


def save_state(path, enabled, recommended, version=None):
    data = {"enabled": enabled, "recommended": recommended}
    replace_private(path, json.dumps(data) + "\n", version=version, create_only=version is None)


def token():
    return secrets.token_urlsafe(32)


class Control(ThreadingHTTPServer):
    def __init__(self, state, port):
        self.state = state
        self.launcher = state.with_name(state.name + ".html")
        self.lock = threading.Lock()
        self.session = None
        super().__init__((HOST, port), Handler)
        self.host = f"{HOST}:{self.server_port}"
        self.origin = "http://" + self.host

    def rotate_ticket(self):
        ticket, nonce = token(), token()
        html = f'''{MARKER}
<html lang="zh-CN"><meta charset="utf-8"><title>打开话就绪设置</title>
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none';
form-action {self.origin}/login; script-src 'nonce-{nonce}'">
<form action="{self.origin}/login" method="post" autocomplete="off">
<input type="hidden" name="ticket" value="{ticket}"><button>打开话就绪设置</button></form>
<script nonce="{nonce}">document.forms[0].submit()</script></html>'''
        replace_private(self.launcher, html)
        self.ticket = ticket


@contextmanager
def serve(state, port=18770):
    state = Path(state).expanduser().absolute()
    state.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    directory = os.open(state.parent, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)
    try:
        info = os.fstat(directory)
        if info.st_uid != os.geteuid() or info.st_mode & 0o077:
            raise PermissionError("请将 --state 放入当前用户独占的目录（0700）")
        fcntl.flock(directory, fcntl.LOCK_EX | fcntl.LOCK_NB)
        with Control(state, port) as server:
            launcher = server.launcher
            if launcher.is_symlink() or (launcher.exists() and (
                    not launcher.is_file() or launcher.stat().st_size > 4096
                    or not launcher.read_bytes().startswith(MARKER.encode()))):
                raise ValueError("本地入口文件名已占用")
            try:
                read_state(state)
            except FileNotFoundError:
                try:
                    save_state(state, True, "04")
                except FileExistsError:
                    read_state(state)
            server.rotate_ticket()
            try:
                yield server
            finally:
                with server.lock:
                    server.ticket = server.session = None
                    launcher.unlink(missing_ok=True)
    finally:
        os.close(directory)


class Handler(BaseHTTPRequestHandler):
    timeout = 5

    def log_message(self, *args):
        # Never log request lines, cookies or login details.
        pass

    def header(self, name):
        values = self.headers.get_all(name, [])
        if len(values) > 1:
            raise ValueError("请求头重复")
        return values[0] if values else None

    def reply(self, code, body, *, nonce=None, cookie=None, location=None):
        data = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ("text/html" if nonce else "text/plain") + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "same-origin")
        policy = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
        if nonce:
            policy += f"; style-src 'nonce-{nonce}'; script-src 'nonce-{nonce}'"
        self.send_header("Content-Security-Policy", policy)
        if cookie:
            self.send_header("Set-Cookie", f"{COOKIE}={cookie}; Path={PANEL}; HttpOnly; SameSite=Strict")
        if location:
            self.send_header("Location", location)
        self.end_headers()
        self.wfile.write(data)

    def trusted_navigation(self):
        if (self.header("Host") != self.server.host or self.header("Sec-Fetch-Dest") != "document"
                or self.header("Sec-Fetch-Mode") != "navigate"):
            return False
        origin = self.header("Origin")
        site = self.header("Sec-Fetch-Site")
        if self.command == "GET":
            return site in ("none", "same-origin") and origin in (None, self.server.origin)
        if self.path == "/login":
            # A top-level file:// form has an opaque origin. Only its one-use ticket can log in.
            return origin == "null" and site in ("cross-site", "none")
        return origin == self.server.origin and site == "same-origin"

    def form(self):
        length = self.header("Content-Length") or ""
        if (self.header("Transfer-Encoding") is not None or not length.isdecimal()
                or not 0 < int(length) <= 2048
                or self.header("Content-Type") != "application/x-www-form-urlencoded"):
            raise ValueError
        body = self.rfile.read(int(length))
        if len(body) != int(length):
            raise ValueError
        return unique_fields(parse_qsl(body.decode("ascii"), strict_parsing=True, keep_blank_values=True,
                                       max_num_fields=4, encoding="ascii", errors="strict"))

    def authenticated(self):
        server = self.server
        cookie = SimpleCookie(self.header("Cookie") or "").get(COOKIE)
        return (server.session and time.monotonic() < server.expires and cookie
                and cookie.value.isascii() and secrets.compare_digest(cookie.value, server.session))

    def dispatch(self):
        server = self.server
        if not self.trusted_navigation():
            return self.reply(403, "请从这台 Mac 上的本地 HTML 入口打开。")
        post = self.command == "POST"
        if self.path not in (("/login", PANEL) if post else (PANEL, PANEL + "saved")):
            return self.reply(404, "页面不存在。")
        fields = self.form() if post else {}
        with server.lock:
            if self.path == "/login":
                if (set(fields) != {"ticket"} or not server.ticket
                        or not secrets.compare_digest(fields["ticket"], server.ticket)):
                    return self.reply(403, "入口已更新，请重新打开本地 HTML 文件。")
                server.rotate_ticket()
                server.session, server.csrf = token(), token()
                server.expires = time.monotonic() + SESSION_SECONDS
                # Start a new same-origin navigation before using the Strict cookie.
                return self.reply(200, f'<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" '
                                  f'content="0;url={PANEL}"><a href="{PANEL}">进入话就绪设置</a>',
                                  nonce=token(), cookie=server.session)
            if not self.authenticated():
                return self.reply(401, "请重新打开 Mac 上的本地 HTML 文件登录。")
            if post:
                if not secrets.compare_digest(fields.get("csrf", ""), server.csrf):
                    return self.reply(403, "页面已失效，请刷新后再试。")
                if (set(fields) - {"csrf", "version", "enabled", "recommended"}
                        or not fields.get("version") or fields.get("enabled", "on") != "on"
                        or fields.get("recommended") not in ("offline", "04")):
                    raise ValueError
                enabled = "enabled" in fields
                save_state(server.state, enabled, fields["recommended"] if enabled else "offline", fields["version"])
                return self.reply(303, "", location=PANEL + "saved")
            state, version = read_state(server.state)
            nonce = token()
            return self.reply(200, page(state, version, server.csrf, nonce, self.path.endswith("saved")), nonce=nonce)

    def handle_request(self):
        try:
            self.dispatch()
        except StaleEdit:
            self.reply(409, "设置已被其他窗口或进程修改。请返回并刷新，核对后再保存。")
        except (ConnectionError, TimeoutError):
            pass
        except (ValueError, CookieError, RecursionError):
            self.reply(400, "请求或状态文件格式异常，请核对后重试。")
        except OSError:
            self.reply(503, "无法读写本地设置，请检查文件并刷新确认。")

    do_GET = do_POST = handle_request


def page(state, version, csrf, nonce, saved):
    online = state["enabled"] and state["recommended"] == "04"
    return PAGE.substitute(nonce=nonce, csrf=csrf, version=version, panel=PANEL,
                           enabled="checked" if state["enabled"] else "",
                           offline="" if online else "checked", online="checked" if online else "",
                           message="已保存" if saved else "")


PAGE = Template('''<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>话就绪 · 识别设置</title>
<style nonce="$nonce">
*{box-sizing:border-box}
body{margin:0;background:#f4f6f5;color:#152f30;font:16px/1.6 system-ui,"PingFang SC",sans-serif}
main{max-width:580px;margin:clamp(24px,9vh,110px) auto;padding:0 18px}
header,.row,footer{display:flex;align-items:center;gap:12px}
header{font-weight:650;letter-spacing:.05em;color:#096e60}
svg{background:#096e60;border-radius:11px;padding:7px}
header small{margin-left:auto;font-weight:400}
h1{font-size:28px;margin:26px 0 16px;letter-spacing:.02em}
form{background:white;border:1px solid #dce5e2;border-radius:22px;padding:clamp(18px,5vw,30px);
box-shadow:0 8px 28px #173d3510}
small,p,aside{font-size:14px;color:#516967}p{margin:5px 0 0}
.row{justify-content:space-between;cursor:pointer;padding-bottom:22px;border-bottom:1px solid #e2eae8}
.row small,.row strong{display:block}.row small{margin-top:4px}
#enabled{appearance:none;margin:0;flex:none;width:48px;height:28px;background:#778987;
border-radius:18px;cursor:pointer;padding:4px}
#enabled:before{content:"";display:block;width:20px;height:20px;border-radius:50%;background:white}
#enabled:checked{background:#087765}#enabled:checked:before{transform:translateX(20px)}
fieldset{margin:22px 0 0;padding:0;border:0;min-width:0}legend{font-weight:620;padding:0}
.choices{margin:12px 0;display:flex;gap:10px}
.choices label{flex:1;display:flex;align-items:center;justify-content:center;gap:7px;
border-radius:12px;padding:12px 2px;border:1px solid #d7e2de;cursor:pointer}
.choices input{margin:0;accent-color:#087765;width:16px;height:16px}
.choices label:has(:checked){color:#075c50;background:#ebf8f3;border-color:#168271;font-weight:600}
.choices label:has(:disabled){opacity:.48;cursor:default}
footer{justify-content:flex-end;margin-top:22px;color:#096e60;font-size:14px}
button{border:0;background:#096e60;color:white;font:inherit;font-size:16px;font-weight:600;
padding:10px 24px;cursor:pointer;border-radius:12px}button:hover{background:#075548}
:focus-visible{outline:3px solid #2777cb;outline-offset:4px}aside{margin:18px 6px;line-height:1.8}
</style></head><body><main>
<header><svg aria-hidden="true" width="36" height="36" viewBox="0 0 24 24">
<path stroke="white" stroke-width="2.6" stroke-linecap="round" d="M3 10v4 M7.5 6v12 M12 3v18 M16.5 8v8 M21 10v4"/>
</svg>话就绪<small>仅限此 Mac 管理</small></header>
<h1>语音识别设置</h1>
<form method="post" action="$panel" autocomplete="off">
<input type="hidden" name="csrf" value="$csrf"><input type="hidden" name="version" value="$version">
<label class="row"><span><strong>讯飞听写 V2.0</strong>
<small>使用时，语音经此 Mac 转交讯飞云端。</small></span>
<input id="enabled" type="checkbox" role="switch" name="enabled" $enabled></label>
<fieldset><legend>向手机推荐</legend><div class="choices">
<label><input id="offline" type="radio" name="recommended" value="offline" $offline>本机离线</label>
<label><input id="online" type="radio" name="recommended" value="04" $online>讯飞听写</label></div>
<p id="hint">推荐不会替你切换或授权。关闭讯飞后仅推荐本机离线。</p></fieldset>
<footer><span role="status" id="status">$message</span><button>保存设置</button></footer></form>
<aside>手机与此 Mac 需在同一局域网，使用讯飞时 Mac 须保持在线。<br>
在手机「设置 → 语音服务」刷新后选择，使用讯飞还需在手机授权。更改从下一段录音生效，当前录音不切换。</aside>
</main><script nonce="$nonce">
const get = id => document.getElementById(id);
function sync() {
  get('online').disabled = !get('enabled').checked;
  if (get('online').disabled) get('offline').checked = true;
  get('hint').textContent = get('online').disabled ? '关闭后仅推荐本机离线，需在手机上手动切换。' : '推荐不会替你切换识别方式或授权。';
}
document.forms[0].onchange = () => { sync(); get('status').textContent = '尚未保存'; };
sync();
</script></body></html>''')


def main():
    parser = argparse.ArgumentParser(description="话就绪 · Mac 本机听写设置")
    parser.add_argument("--state", required=True, type=Path, help="私有目录中的 JSON 状态文件")
    parser.add_argument("--port", type=int, default=18770, help="127.0.0.1 监听端口（默认 18770）")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("端口应在 1 到 65535 之间")
    try:
        with serve(args.state, args.port) as server:
            print(f"话就绪设置仅监听 {server.host}，在此 Mac 上运行以下命令打开", flush=True)
            print(f"open {shlex.quote(str(server.launcher))}", flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError, RecursionError) as error:
        parser.exit(1, f"无法启动本地管理页，{error}\n")


if __name__ == "__main__":
    main()
