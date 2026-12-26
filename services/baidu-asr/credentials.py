"""Local-only credential entry and readiness checks. Never emit credential values."""
import argparse
from dataclasses import dataclass
import getpass
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
import warnings


NAMES = ("BAIDU_ASR_API_KEY", "BAIDU_ASR_SECRET_KEY")
CONFIG = Path.home() / ".config" / "voice-input-baidu" / "credentials.json"


@dataclass(frozen=True, repr=False)
class Credentials:
    api_key: str
    secret_key: str

    @classmethod
    def validate(cls, api_key, secret_key):
        for value in (api_key, secret_key):
            if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_+=./~-]{8,256}", value):
                raise ValueError("missing or invalid application credentials")
        return cls(api_key, secret_key)

    @classmethod
    def load(cls, path=CONFIG):
        # Never mix two applications by combining a file and environment.
        if any(name in os.environ for name in NAMES):
            return cls.validate(*(os.getenv(name) for name in NAMES))
        check_directory(path.parent)
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, 'rb') as stream:
            info = os.fstat(fd)
            if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                    or info.st_mode & 0o077 or info.st_size > 2048):
                raise ValueError("insecure configuration file")
            data = json.load(stream)
        if not isinstance(data, dict) or set(data) != set(NAMES):
            raise ValueError("invalid configuration")
        return cls.validate(*(data[name] for name in NAMES))


def check_directory(directory):
    info = directory.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError("insecure configuration directory")


def configure(path=CONFIG):
    if not sys.stdin.isatty():
        raise ValueError("a private terminal is required")
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    check_directory(path.parent)
    if path.exists():
        raise FileExistsError()
    with warnings.catch_warnings():
        warnings.simplefilter('error', getpass.GetPassWarning)
        values = [getpass.getpass(name + ' (hidden): ').strip() for name in NAMES]
    save(values, path)


def save(values, path=CONFIG):
    Credentials.validate(*values)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    check_directory(path.parent)
    with tempfile.NamedTemporaryFile(mode='w', dir=path.parent) as stream:
        json.dump(dict(zip(NAMES, values)), stream)
        stream.flush()
        os.link(stream.name, path)  # Publish only complete, new files.


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--configure', action='store_true', help='Create a new private file outside the repo')
    args = parser.parse_args()
    try:
        if args.configure:
            configure()
        Credentials.load()
    except FileExistsError:
        sys.exit('Existing configuration preserved.')
    except (OSError, ValueError, EOFError, getpass.GetPassWarning, RecursionError):
        sys.exit('BAIDU_ASR_API_KEY + BAIDU_ASR_SECRET_KEY not ready. Check source, permissions and format.')
    print('BAIDU_ASR_API_KEY + BAIDU_ASR_SECRET_KEY ready locally. Authentication and quota unverified.')


if __name__ == '__main__':
    main()
