"""Prepare pinned public speech recognition assets for the Android build only."""
import hashlib
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[3] / '.runtime/voice-mandarin'
RELEASES = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/'
LIBRARY = 'sherpa-onnx-1.12.20.aar'
BUNDLE = 'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17'
MODEL = 'sensevoice-2024-07-17'
FILES = {
    'model.int8.onnx': 'c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51',
    'tokens.txt': 'f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc',
}


def matches(path, expected):
    if not path.is_file():
        return False
    with path.open('rb') as src:
        return hashlib.file_digest(src, 'sha256').hexdigest() == expected


def fetch(destination, resource, digest):
    subprocess.run(['curl', '-fsSL', '--proto', '=https', '--retry', '2', RELEASES + resource,
                    '-o', str(destination)], check=True)
    if not matches(destination, digest):
        raise ValueError('Unexpected artifact: ' + resource)


def prepare():
    (ROOT / MODEL).mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=ROOT) as scratch:
        stage = Path(scratch)
        aar_hash = 'e3905b1258b577d8d374db798618602ceaaff5805cbf9b356ab25267cd98144d'
        if not matches(ROOT / LIBRARY, aar_hash):
            fetch(stage / LIBRARY, 'v1.12.20/' + LIBRARY, aar_hash)
            (stage / LIBRARY).replace(ROOT / LIBRARY)
        vad = 'silero_vad.onnx'
        vad_hash = '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6'
        if not matches(ROOT / MODEL / vad, vad_hash):
            fetch(stage / vad, 'asr-models/' + vad, vad_hash)
            (stage / vad).replace(ROOT / MODEL / vad)
        if all(matches(ROOT / MODEL / name, digest) for name, digest in FILES.items()):
            return
        archive = stage / 'model.tar.bz2'
        fetch(archive, 'asr-models/' + BUNDLE + '.tar.bz2',
              '7d1efa2138a65b0b488df37f8b89e3d91a60676e416f515b952358d83dfd347e')
        with tarfile.open(archive, 'r|bz2') as source:
            for member in source:
                name = Path(member.name).name
                if member.isfile() and name in FILES and member.name == BUNDLE + '/' + name:
                    with source.extractfile(member) as src, (stage / name).open('xb') as dest:
                        shutil.copyfileobj(src, dest)
        for name, digest in FILES.items():
            if not matches(stage / name, digest):
                raise ValueError('Invalid Mandarin asset: ' + name)
        for name in FILES:
            (stage / name).replace(ROOT / MODEL / name)


if __name__ == '__main__':
    prepare()
