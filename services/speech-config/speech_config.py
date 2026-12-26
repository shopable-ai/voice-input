"""Private speech gateway files. Only the explicit run command starts a service."""
import argparse
import getpass
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
import warnings


SERVICES = Path(__file__).resolve().parents[1]
REGIONS = ('cn-beijing', 'ap-southeast-1')
REGIONAL = {'bailian-asr': '--region', 'omni-composition': '--allow-upload'}
BAIDU_KEY = r'[A-Za-z0-9_+=./~-]{8,256}'
IAT_FIELD = r'[A-Za-z0-9_.~+/=-]{1,256}'
FIELDS = {
    'baidu-asr': {'BAIDU_ASR_API_KEY': BAIDU_KEY, 'BAIDU_ASR_SECRET_KEY': BAIDU_KEY},
    'xfyun-iat-v2': {'XFYUN_IAT_APP_ID': IAT_FIELD, 'XFYUN_IAT_API_KEY': IAT_FIELD,
                     'XFYUN_IAT_API_SECRET': IAT_FIELD},
    'xfyun-spark-audio': {'XFYUN_SPARK_AUDIO_BEARER': r'[A-Za-z0-9._~+/:=-]{8,512}'},
    'bailian-asr': {'BAILIAN_WORKSPACE_ID': r'[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?',
                    'DASHSCOPE_API_KEY': r'[A-Za-z0-9_.~+/=-]{1,512}'},
    'doubao-asr': {'DOUBAO_ASR_API_KEY': r'[!-~]{1,512}'},
    'omni-composition': {'DASHSCOPE_WORKSPACE_ID': r'[a-z0-9][a-z0-9-]{0,62}',
                         'DASHSCOPE_API_KEY': r'[!-~]{1,512}'},
}
PROGRAMS = {'xfyun-spark-audio': 'spark_audio.py', 'omni-composition': 'compose.py'}


def location(service, region=None):
    if service not in FIELDS or region not in (REGIONS if service in REGIONAL else (None,)):
        raise ValueError('invalid service or region')
    root = Path.home() / '.config'
    if service == 'baidu-asr':
        return root / 'voice-input-baidu' / 'credentials.json'
    suffix = '.' + region if region else ''
    return root / 'voice-input-speech' / f'{service}{suffix}.credentials.json'


def check_directory(folder):
    info = folder.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError('unsafe directory')


def validate(service, data):
    fields = FIELDS[service]
    if not isinstance(data, dict) or data.keys() != fields.keys():
        raise ValueError('invalid fields')
    for name, pattern in fields.items():
        if not isinstance(data[name], str) or not re.fullmatch(pattern, data[name]):
            raise ValueError('invalid field')
    return data


def unique_fields(pairs):
    data = dict(pairs)
    if len(data) != len(pairs):
        raise ValueError('duplicate field')
    return data


def load(service, region=None):
    path = location(service, region)
    check_directory(path.parent)
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_nlink != 1
                or info.st_mode & 0o077 or info.st_size > 2048):
            raise ValueError('unsafe file')
        data = json.loads(stream.read(2049), object_pairs_hook=unique_fields)
    return validate(service, data)


def configure(service, region):
    path = location(service, region)
    if not sys.stdin.isatty():
        sys.exit('请在本机交互终端录入，禁止通过管道传递密钥。')
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    check_directory(path.parent)
    if os.path.lexists(path):
        raise FileExistsError()
    with warnings.catch_warnings():
        warnings.simplefilter('error', getpass.GetPassWarning)
        data = {key: getpass.getpass(key + ' (隐藏输入) ').strip() for key in FIELDS[service]}
    validate(service, data)
    # Link only a complete private file. A concurrent writer cannot be overwritten.
    with tempfile.NamedTemporaryFile(mode='w', dir=path.parent, encoding='utf-8') as tmp:
        json.dump(data, tmp)
        tmp.flush()
        os.fsync(tmp.fileno())
        os.link(tmp.name, path)
    print(f'{path.name} 已保存，未联网验证。')


def status(selected):
    print('仅检查本机文件，不检查环境注入、云端鉴权或余额。')
    failed = False
    for service in ([selected] if selected else FIELDS):
        ready = False
        for region in REGIONS if service in REGIONAL else (None,):
            label = service + (' ' + region if region else '')
            try:
                load(service, region)
            except FileNotFoundError:
                print(label, '未保存')
            except (OSError, ValueError, RecursionError):
                print(label, '不可用，请检查权限及格式')
                failed = True
            else:
                print(label, '文件就绪')
                ready = True
        if selected and not ready:
            failed = True
    if not selected:
        print('qwen-realtime 仅当次隐藏输入')
    return int(failed)


class Parser(argparse.ArgumentParser):
    def error(self, message):
        # Never echo a malformed option or a secret accidentally passed as an argument.
        self.exit(2, '参数无效。请查看 --help，勿在命令行传入密钥。\n')


def run(service, args):
    # The native CLIs retain all upload and quota checks. Never insert cloud flags.
    probe = service == 'xfyun-iat-probe'
    if probe:
        service = 'xfyun-iat-v2'
    if service not in FIELDS:
        raise ValueError('invalid service')
    region = None
    if service in REGIONAL:
        parser = Parser(add_help=False, allow_abbrev=service == 'bailian-asr')
        parser.add_argument(REGIONAL[service], dest='region', choices=REGIONS, action='append')
        parsed, _ = parser.parse_known_args(args)
        if parsed.region:
            region, = parsed.region
    offline = ((service == 'omni-composition' and not region)
               or (service == 'xfyun-spark-audio' and not {'--allow-upload', '--check-config'}.intersection(args)))
    env = {k: os.environ[k] for k in ('HOME', 'PATH', 'LANG', 'LC_ALL', 'TMPDIR') if k in os.environ}
    if not offline:
        if any(name in os.environ for name in FIELDS[service]):
            sys.exit('检测到该服务的环境配置。请直接使用原入口，或在未注入凭据的终端使用文件。')
        values = load(service, region)
        if service != 'baidu-asr':  # The native gateway reads its own file directly.
            env.update(values)
    script = SERVICES / service / ('probe.py' if probe else PROGRAMS.get(service, 'gateway.py'))
    os.execve(sys.executable, [sys.executable, '-B', str(script), *args], env)


def main(argv=None):
    parser = Parser(description=__doc__, allow_abbrev=False)
    commands = parser.add_subparsers(required=True, dest='command')
    check = commands.add_parser('status', help='离线检查文件')
    check.add_argument('service', choices=FIELDS, nargs='?')
    create = commands.add_parser('configure', help='无回显录入一组，保留已有文件')
    create.add_argument('service', choices=FIELDS)
    create.add_argument('--region', choices=REGIONS, help='百炼识别与 Omni 需要指定地域')
    launch = commands.add_parser('run', help='按原参数运行一个指定的网关或对照工具')
    launch.add_argument('service', choices=[*FIELDS, 'xfyun-iat-probe'])
    launch.add_argument('args', nargs=argparse.REMAINDER)
    args = parser.parse_args(argv)
    try:
        if args.command == 'status':
            return status(args.service)
        if args.command == 'configure':
            configure(args.service, args.region)
        else:
            run(args.service, args.args)
    except FileExistsError:
        sys.exit('已有配置，未覆盖。')
    except (OSError, ValueError, RecursionError, EOFError, KeyboardInterrupt, getpass.GetPassWarning):
        sys.exit('未完成。请检查本机配置、权限、字段及地域。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
