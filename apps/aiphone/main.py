import argparse
import hmac
import secrets
import subprocess
import sys
from ipaddress import IPv4Address
from pathlib import Path
from threading import Lock

from flask import Flask, jsonify, render_template, request
from waitress import create_server
from werkzeug.exceptions import HTTPException, MethodNotAllowed

from .desktop import DesktopError, DesktopTarget
from .editor import Edit, EditConflict, Editor, InputTarget, InvalidEdit, PreviewTarget
from .shortcuts import Shortcut, ShortcutError, open_shortcut, read_shortcuts


DEFAULT_CONFIG = Path(__file__).with_name("config.txt")
REQUEST_LIMIT = 64 * 1024


def create_app(
    target: InputTarget,
    token: str,
    *,
    shortcuts: tuple[Shortcut, ...] = (),
    trusted_hosts: list[str] | None = None,
) -> Flask:
    app = Flask(__name__)
    app.config.update(MAX_CONTENT_LENGTH=REQUEST_LIMIT, TRUSTED_HOSTS=trusted_hosts)
    app.json.ensure_ascii = False
    editor = Editor(target)
    lock = Lock()
    preview = target if isinstance(target, PreviewTarget) else None
    token_bytes = token.encode("ascii")

    def error(status: int, message: str, *, errno: int | None = None):
        return jsonify(errno=errno or status, errmsg=message), status

    @app.after_request
    def set_headers(response):
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Content-Security-Policy"] = (
            "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; "
            "img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
        )
        return response

    @app.errorhandler(HTTPException)
    def http_error(exception):
        if not request.path.startswith("/text/"):
            return exception
        response = exception.get_response()
        messages = {
            400: "请求格式错误",
            404: "接口不存在",
            405: "不支持该请求方法",
            413: "请求内容超出大小限制",
            415: "请使用 application/json",
        }
        status = exception.code or 500
        response.data = app.json.dumps({"errno": status, "errmsg": messages.get(status, "请求失败")})
        response.mimetype = "application/json"
        return response

    @app.get("/")
    def home():
        return render_template("index.html")

    @app.get("/text/check")
    def check():
        return jsonify(errno=0, data="config ok", mode="preview" if preview is not None else "desktop")

    @app.route("/text/input", methods=["GET", "POST"])
    def send_text():
        if request.method == "HEAD":
            raise MethodNotAllowed(valid_methods=["GET", "POST", "OPTIONS"])
        origin = request.headers.get("Origin")
        if origin is not None and origin != request.host_url.rstrip("/"):
            return error(403, "请在当前服务提供的页面中发送文字")
        scheme, _, value = request.headers.get("Authorization", "").partition(" ")
        if scheme.lower() != "bearer" or not hmac.compare_digest(value.encode("utf-8"), token_bytes):
            response, status = error(401, "请输入电脑终端显示的连接码")
            response.headers["WWW-Authenticate"] = 'Bearer realm="AIPhone"'
            return response, status

        payload = request.args if request.method == "GET" else request.get_json()
        if request.method == "GET" and any(len(values) != 1 for _, values in request.args.lists()):
            return error(400, "编辑参数不能重复", errno=1000)
        try:
            if request.method == "POST" and not isinstance(payload, dict):
                raise InvalidEdit("请求必须是 JSON 对象")
            edit = Edit.parse(payload)
        except InvalidEdit as exception:
            return error(400, str(exception), errno=1000)

        shortcut = next((item for item in shortcuts if edit.text.startswith(item.phrase)), None)
        with lock:
            try:
                if shortcut is None:
                    editor.apply(edit)
                elif preview is None:
                    open_shortcut(shortcut, edit.text)
            except (DesktopError, EditConflict, ShortcutError) as exception:
                return error(409, str(exception))
            except (OSError, subprocess.SubprocessError) as exception:
                app.logger.warning("Input target operation failed (%s)", type(exception).__name__)
                return error(503, "电脑暂时无法执行该操作")

            result = {"errno": 0, "data": "open ok" if shortcut is not None else "done"}
            if preview is not None:
                result["preview"] = preview.text
            return jsonify(result)

    return app


def main(argv=None):
    parser = argparse.ArgumentParser(description="启动 AI 麦克风电脑接收端")
    parser.add_argument("--host", type=IPv4Address, default=IPv4Address("127.0.0.1"),
                        help="监听地址。手机连接时请填写电脑的局域网 IPv4 地址")
    parser.add_argument("--port", type=int, default=8088, help="监听端口，默认 8088")
    parser.add_argument("--desktop", action="store_true", help="向当前电脑窗口输入文字，默认使用网页预览")
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG, help="UTF-8 快捷指令配置文件")
    args = parser.parse_args(argv)
    if args.host.is_unspecified or args.host.is_multicast or args.host == IPv4Address("255.255.255.255"):
        parser.error("--host 需要本机的具体 IPv4 地址")
    if not 1 <= args.port <= 65535:
        parser.error("--port 需要 1 到 65535 之间的整数")

    host = str(args.host)
    trusted_hosts = [host, "localhost"] if host == "127.0.0.1" else [host]
    try:
        shortcuts = read_shortcuts(args.config)
        target = DesktopTarget() if args.desktop else PreviewTarget()
        token = secrets.token_urlsafe(18)
        app = create_app(target, token, shortcuts=shortcuts, trusted_hosts=trusted_hosts)
        server = create_server(
            app, host=host, port=args.port, channel_timeout=30,
            max_request_body_size=REQUEST_LIMIT, max_request_header_size=REQUEST_LIMIT,
        )
    except (DesktopError, ShortcutError, UnicodeError, OSError) as exception:
        print(f"启动失败：{exception}", file=sys.stderr)
        return 1

    print(f"AI 麦克风{'桌面输入' if args.desktop else '预览'}：http://{host}:{args.port}/", flush=True)
    print(f"连接码：{token}", flush=True)
    server.run()
    return 0
