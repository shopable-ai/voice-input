#!/usr/bin/env python3
"""Generate an acoustic replay schedule from original, non-sensitive prompts."""

import argparse
import json
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import wave


PROMPTS = {
    "short": [("Tingting", "今天核对语音输入")],
    "repeat": [("Tingting", "请把这一段写入文稿")],
    "mixed": [("Tingting", "先检查"), ("Samantha", "WebSocket"), ("Tingting", "再读回"), ("Samantha", "SQLite")],
    "second-mixed": [("Tingting", "请记录"), ("Samantha", "Android API"), ("Tingting", "的版本号")],
    "long": [("Tingting", "今天我们核对录音和文稿。请先说一段较长的话，确认实时字幕可以更新。松开手以后请等待终稿，再检查标题和正文的顺序。最后重新打开应用，确认刚才的内容已经完整保存。")],
    "follow-up": [("Tingting", "长段结束，现在继续录下一段")],
}
SCHEDULE = [
    ("short", "plain"), ("repeat", "plain"), ("repeat", "h2"), ("long", "plain"),
    ("follow-up", "plain"), ("mixed", "h2"), ("short", "recenter"), ("second-mixed", "h4"),
    ("repeat", "plain"), ("long", "plain"), ("follow-up", "plain"), ("mixed", "h2"),
    ("short", "plain"), ("second-mixed", "plain"), ("repeat", "plain"), ("mixed", "plain"),
    ("short", "plain"), ("repeat", "h2"), ("second-mixed", "plain"), ("long", "plain"),
]
RATE = 16000


def synthesize(parts, output, scratch):
    pcm = bytearray(b"\0" * (2 * RATE // 4))
    for voice, phrase in parts:
        aiff = scratch / "speech.aiff"
        subprocess.run(["say", "-v", voice, "-r", "165", "-o", str(aiff), phrase], check=True)
        pcm.extend(subprocess.check_output([
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(aiff),
            "-ac", "1", "-ar", str(RATE), "-f", "s16le", "pipe:1",
        ]))
        pcm.extend(b"\0" * (2 * RATE // 10))
    with wave.open(str(output), "wb") as audio:
        audio.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        audio.writeframes(pcm)
    return len(pcm) * 1000 // (2 * RATE) + 1500


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path, help="new private corpus directory")
    args = parser.parse_args()
    args.out.mkdir(mode=0o700)
    with TemporaryDirectory(dir=args.out) as temp:
        holds = {
            key: synthesize(parts, args.out / f"{key}.wav", Path(temp))
            for key, parts in PROMPTS.items()
        }
    segments = [[fmt, str(holds[key]), f"{key}.wav"] for key, fmt in SCHEDULE]
    references = [" ".join(phrase for _, phrase in PROMPTS[key]) for key, _ in SCHEDULE]
    for name, payload in (("segments.json", segments), ("references.json", references)):
        descriptor = os.open(args.out / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as file:
            file.write(json.dumps(payload, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
