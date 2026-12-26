"""Run selected existing focused-write cases in a staged tree on the same standalone bundle."""
import os, subprocess, sys, tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[3]
app = Path.cwd()
if (app/'src/offlinePolicy.ts').is_file() is False or app.samefile(root/'apps/voice-input-mobile'):
    sys.exit('Run in the isolated staged mobile directory')
source = app/'tests/web-voice-settings-direct.acceptance.cjs'
sample = root/'apps/voice-input-mobile/evidence/web-voice-quality-latency-2026-12-04/samples/S3.wav'
script = source.read_text().replace('19162', '19172').replace('writeMicrophoneTone(wav);', 'fs.copyFileSync(process.env.SAMPLE,wav);')
# Run a bounded subset verbatim, including the setup operations needed for undo.
keys = 'A02-zh A02-tap A03-cancel A03-disconnect A03-empty A03-timeout A04-switch A06-first A06-near A06-lf A06-undo'.split()
start = 'async function scenario(a,key,expected,fn) {'
assert start in script and 'fs.copyFileSync(process.env.SAMPLE' in script
script = script.replace(start,start+'\n  if(!'+str(keys)+'.includes(key))return;')
with tempfile.NamedTemporaryFile(dir=source.parent, mode='w',suffix='.cjs') as runner:
    runner.write(script)
    runner.flush()
    subprocess.run(['node',runner.name,sys.argv[1],'^(normal|tap|fail|invalid|undo)$'],check=True,
                   env={**os.environ,'SAMPLE':str(sample),'VOICE_WEB_ORIGIN':'http://127.0.0.1:19172'})
