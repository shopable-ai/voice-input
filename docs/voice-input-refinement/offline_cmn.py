"""Offline, low-priority replay of public FLEURS with provisioned ASR weights."""
from contextlib import redirect_stdout
import hashlib, importlib.util, json, subprocess, sys, time
from pathlib import Path
from urllib.request import urlopen

subset, source, weights = map(Path,sys.argv[1:4])
live_pid = sys.argv[4]
spec = importlib.util.spec_from_file_location('verified_online_asr',source)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

def verify_idle():
    with urlopen('http://127.0.0.1:18767/health',timeout=1) as reply:
        if json.load(reply).get('model_revision')!='v2.0.4':
            raise RuntimeError('Live ASR revision changed')
    result = subprocess.run(['lsof','-nP','-a','-p',live_pid,'-iTCP','-sTCP:ESTABLISHED'],capture_output=True)
    if result.stdout.strip() or result.returncode not in (0,1):
        raise RuntimeError('Live ASR busy or listener check failed')

verify_idle()
with redirect_stdout(sys.stderr):
    model = module.AutoModel(model=str(weights.resolve()),device='cpu',ncpu=1,disable_update=True,disable_pbar=True,disable_log=True)
service = module.OnlineService(model,None)
for row in json.loads((subset/'selected.json').read_text()):
    verify_idle()
    path = subset/row['id']
    audio = subprocess.check_output(['ffmpeg','-v','error','-i',str(path),'-ar','16000','-ac','1','-f','s16le','-'])
    start = time.monotonic()
    cache,parts = {},[]
    boundary = len(audio)//module.CHUNK_BYTES*module.CHUNK_BYTES
    for offset in range(0,boundary,module.CHUNK_BYTES):
        parts.append(service.recognize(audio[offset:offset+module.CHUNK_BYTES],cache,False))
    parts.append(service.recognize(audio[boundary:],cache,True))
    print(json.dumps(dict(id=path.stem,sentence=row['sentence'],reference=row['reference'],
        normalized_reference=row['normalized_reference'],raw=''.join(parts),
        audio_sha256=hashlib.sha256(path.read_bytes()).hexdigest(),audio_s=len(audio)/32000,
        decode_s=time.monotonic()-start,asr_revision=module.MODEL_REVISION,mode='offline-one-cpu-thread'),ensure_ascii=False),flush=True)
