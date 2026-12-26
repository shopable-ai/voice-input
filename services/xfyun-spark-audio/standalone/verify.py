"""Verify the packaged Android decoder, the pinned model tree and release entry."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile
from stage import ZIP, ZIP_SHA, MODEL, check

apk=Path(sys.argv[1])
model=Path(sys.argv[2]) if len(sys.argv)>2 else ZIP
check(hashlib.sha256(model.read_bytes()).hexdigest()==ZIP_SHA,'Incorrect reference model')
base=json.loads(subprocess.check_output([sys.executable,'scripts/verify-android-apk.py','--unsigned',str(apk)]))
with ZipFile(apk) as bundle, ZipFile(model) as archive:
    hashes={}
    for name in archive.namelist():
        if name.endswith('/'):
            continue
        check(name.startswith(MODEL+'/'),'Unexpected asset')
        data=bundle.read('assets/'+name)
        check(data==archive.read(name),'Model mismatch '+name)
        hashes[name]=hashlib.sha256(data).hexdigest()
    check(len(hashes)==14,'Incomplete model')
    for lib in ('libvosk.so','libjnidispatch.so'):
        data=bundle.read('lib/arm64-v8a/'+lib)
        check(data[:4]==b'\x7fELF' and data[18:20]==b'\xb7\0','Expected arm64 library')
        hashes[lib]=hashlib.sha256(data).hexdigest()
    module='expo.modules.voiceoffline.VoiceOfflineNativeModule'
    check(any(module.replace('.','/').encode() in bundle.read(n) for n in bundle.namelist() if n.endswith('.dex')), 'Module missing from dex')
    check(b'VoiceOfflineNative' in bundle.read('assets/index.android.bundle'),'Offline adapter missing from JS')
    base.update(offline=module,model_sha256=ZIP_SHA,contents=hashes,bytes=apk.stat().st_size)
print(json.dumps(base,indent=2))
