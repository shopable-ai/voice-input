"""Fetch or verify the seven public ASCEND WAVs and prepare the offline replay input."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen


MANIFEST = Path(__file__).with_name('natural-speech-ascend.json')
VIEWER = 'https://datasets-server.huggingface.co'


def download(url, limit):
    with urlopen(Request(url, headers={'Cache-Control': 'no-cache'}), timeout=30) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f'Download exceeded the expected limit of {limit} bytes')
    return data


def viewer_rows(manifest):
    indexes = [sample['row_idx'] for sample in manifest['samples']]
    query = urlencode(dict(dataset=manifest['dataset'], config=manifest['config'],
                           split=manifest['split'], offset=min(indexes),
                           length=max(indexes) - min(indexes) + 1))
    result = json.loads(download(f'{VIEWER}/rows?{query}', 256 * 1024))
    return {entry['row_idx']: entry['row'] for entry in result['rows']}


def fetch_sample(manifest, sample, rows):
    index = sample['row_idx']
    row = rows[index]
    if row['id'] != sample['id'] or row['transcription'] != sample['reference']:
        raise ValueError(f'Viewer row {index} differs from the manifest')
    url = row['audio'][0]['src']
    parts = urlsplit(url)
    path = (f'/cached-assets/{manifest["dataset"]}/--/{manifest["revision"]}/--/'
            f'{manifest["config"]}/{manifest["split"]}/{index}/audio/audio.wav')
    if (parts.scheme, parts.netloc, parts.path) != ('https', urlsplit(VIEWER).netloc, path):
        raise ValueError(f'Viewer row {index} does not expose audio from the pinned revision')
    return download(url, sample['bytes'])


def prepare(folder, local_only):
    manifest = json.loads(MANIFEST.read_text(encoding='utf-8'))
    selected = []
    staged = {}
    rows = None
    for sample in manifest['samples']:
        wave = folder / f'{sample["id"]}.wav'
        if local_only or wave.exists():
            data = wave.read_bytes()
        else:
            if rows is None:
                rows = viewer_rows(manifest)
            data = fetch_sample(manifest, sample, rows)
            staged[wave] = data
        if len(data) != sample['bytes'] or sha256(data).hexdigest() != sample['sha256']:
            raise ValueError(f'{wave.name} failed the pinned byte count or SHA-256 check')
        selected.append(dict(id=wave.name, sentence=sample['id'], reference=sample['reference'],
                             normalized_reference=sample['reference']))

    folder.mkdir(parents=True, exist_ok=True)
    for wave, data in staged.items():
        with wave.open('xb') as output:
            output.write(data)
    (folder / 'selected.json').write_text(
        json.dumps(selected, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Verified {len(selected)} public clips in {folder}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--verify-local', action='store_true', help='verify existing WAVs without network access')
    args = parser.parse_args()
    prepare(args.folder, args.verify_local)
