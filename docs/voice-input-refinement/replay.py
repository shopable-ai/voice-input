"""Replay FSDD test recordings through the existing local online FunASR."""
import asyncio
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from websockets.asyncio.client import connect

WORDS = 'zero one two three four five six seven eight nine'.split()

async def replay(path, reference=None):
    pcm = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(path), '-ar', '16000', '-ac', '1', '-f', 's16le', '-'])
    started_at = time.time()
    async with connect('ws://127.0.0.1:18767', open_timeout=3) as socket:
        await socket.send(json.dumps(dict(mode='online', is_speaking=True, chunk_size=[5,10,5], chunk_interval=10, wav_name=path.stem)))
        for offset in range(0,len(pcm),1920):
            frame = pcm[offset:offset+1920]
            await socket.send(frame)
            await asyncio.sleep(len(frame)/32000)
        start = time.monotonic()
        await socket.send('{"is_speaking":false}')
        text = ''
        while True:
            msg = json.loads(await asyncio.wait_for(socket.recv(), 5))
            assert msg['wav_name'] == path.stem
            text += msg['text']
            if msg['is_final']:
                break
        return dict(id=path.stem,started_at=started_at,finished_at=time.time(), audio_sha256=hashlib.sha256(path.read_bytes()).hexdigest(), reference=reference if reference is not None else WORDS[int(path.name[0])], raw=text, final_ms=round(1000*(time.monotonic()-start),2))

async def main():
    folder = Path(sys.argv[1]) / 'recordings'
    completed = set()
    if len(sys.argv) > 2:
        completed = {json.loads(line)['id'] for line in Path(sys.argv[2]).read_text().splitlines()}
    selected = set(os.environ.get('FSDD_IDS','').split(',')) - {''}
    for path in sorted(folder.glob('*_0.wav')):
        if path.stem in completed or (selected and path.stem not in selected):
            continue
        await asyncio.sleep(2)
        row = await replay(path)
        print(json.dumps(row,ensure_ascii=False),flush=True)
        if row['final_ms'] > 2000:
            raise RuntimeError('ASR final response exceeded load guard')

if __name__ == "__main__":
    asyncio.run(main())
