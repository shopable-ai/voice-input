"""Take a bounded, reproducible short-utterance subset of licensed FLEURS cmn test."""
import asyncio, csv, io, json, os, re, subprocess, sys, tarfile
from pathlib import Path
from replay import replay

REVISION = '70bb2e84b976b7e960aa89f1c648e09c59f894dd'
BASE = 'https://hf-mirror.com/datasets/google/fleurs/resolve/'+REVISION+'/data/cmn_hans_cn'
folder = Path(sys.argv[1])
folder.mkdir(exist_ok=True,parents=True)
tsv = folder/'test.tsv'
if not tsv.exists():
    subprocess.run(['curl','-fLsS','--max-time','30',BASE+'/test.tsv','-o',str(tsv)],check=True)
with tsv.open() as f:
    metadata = {r[1]:r for r in csv.reader(f,delimiter='\t',quoting=csv.QUOTE_NONE)}
manifest = folder/'selected.json'
if not manifest.exists():
    selected = []
    with subprocess.Popen(['curl','-fLsS','--max-time','90',BASE+'/audio/test.tar.gz'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL) as proc:
        try:
            with tarfile.open(fileobj=proc.stdout,mode='r|gz') as archive:
                for item in archive:
                    name = Path(item.name).name
                    row = metadata.get(name)
                    if not row or not re.fullmatch(r'\d+\.wav',name) or not item.isfile() or not (0 < item.size <= 2000000): continue
                    if not 2 <= int(row[5])/16000 <= 9 or any(r['sentence']==row[0] for r in selected): continue
                    path = folder/name
                    path.write_bytes(archive.extractfile(item).read())
                    selected.append(dict(id=name,sentence=row[0],reference=row[2],normalized_reference=row[3]))
                    if len(selected)==50: break
        finally:
            proc.terminate()
    assert len(selected)==50, len(selected)
    manifest.write_text(json.dumps(selected,ensure_ascii=False))
if os.environ.get('PREPARE_ONLY')!='1':
    async def main():
        for row in json.loads(manifest.read_text()):
            await asyncio.sleep(2)
            result=await replay(folder/row['id'],row['reference'])
            result.update(revision=REVISION,sentence=row['sentence'],normalized_reference=row['normalized_reference'])
            print(json.dumps(result,ensure_ascii=False),flush=True)
            if result['final_ms']>2000: raise RuntimeError('ASR final response exceeded load guard')
    asyncio.run(main())
