import json, hashlib,struct,collections,subprocess
from pathlib import Path
d=Path(__file__).resolve().parent.parent;s=d/'native-src'
def ws(words):return ''.join((' ' if i and not w.get('join') else '')+w['text'] for i,w in enumerate(words))
def parse(file,ctx):
 results=[];load=None
 for line in (d/file).read_text().splitlines():
  x=json.loads(line)
  if x['kind']=='load':load=x
  if x['kind']=='start':
   n=x['name'];partial=[];final=[];last='';chunks=[];started=x;commits=[]
  if x['kind'] in ('chunk','finish'):
   if x['kind']=='chunk':chunks.append(x)
   for e in x.get('events') or []:
    if e['type']=='partial':
     t=ws(e.get('open',[])+e.get('tail',[]))
     if t and t!=last:partial.append({'wall_ms':x['wall_ms'],'audio_ms':x['audio_ms'],'text':t,'nonprefix_revision':bool(last and not t.startswith(last))});last=t
    elif e['type']=='commit':final+=e.get('words',[]);commits.append({'kind':'commit','wall_ms':x['wall_ms'],'text':ws(e.get('words',[]))});last=''
    elif e['type']=='replace':final=e.get('words',[]);commits.append({'kind':'replace','wall_ms':x['wall_ms'],'text':ws(final)});last=''
  if x['kind']=='end':
   result={'sample':n,'audio_s':started['duration_s'],'beam':started['beam'],'context_title':ctx,'load':load,'first_partial':partial[0] if partial else None,'distinct_nonempty_partials':len(partial),'nonprefix_revisions':sum(t['nonprefix_revision'] for t in partial),'all_chunks':len(chunks),'expected_chunks':(started['samples']+639)//640,'max_enqueue_lateness_ms':max(c['sent_ms']-c['audio_ms'] for c in chunks),'final':ws(final),'finish':x,'peak_rss_MiB':x['peak_rss_bytes']/2**20,'partials':partial,'commit_events':commits,'raw_file':file}
   assert result['all_chunks']==result['expected_chunks']==x['chunks']
   results.append(result)
 return results
a=d/'native-src/target/aarch64-linux-android/release/libtinyasr.a'
data=a.read_bytes(); assert data[:8]==b'!<arch>\n'; i=8;machines=collections.Counter()
while i+60<=len(data):
 hdr=data[i:i+60]; assert hdr[58:60]==b'\x60\n';n=int(hdr[48:58]);member=data[i+60:i+60+n]
 if member[:4]==b'\x7fELF':
  endian='<' if member[5]==1 else '>';typ,mach=struct.unpack_from(endian+'HH',member,16);machines[(member[4],typ,mach)]+=1
 i+=60+n+(n%2)
assert all(k==(2,1,183) for k in machines)
tree=json.loads((s/'tree.json').read_text()); source=[]
for x in tree['tree']:
 if x['type']=='blob' and (x['path'].startswith(('src/','include/')) or x['path'] in ('Cargo.toml','Cargo.lock','LICENSE','README.md','build.rs')):
  b=(s/x['path']).read_bytes(); assert len(b)==x['size'] and hashlib.sha1(f'blob {len(b)}\0'.encode()+b).hexdigest()==x['sha'];source.append({'path':x['path'],'bytes':x['size'],'git_blob_sha1':x['sha']})
files={}
for f in ['models/zh.tzf.gz','speech.wav','stream-mixed.wav','native-src/native-stream.c','native-src/native-stream-context.c','native-src/summarize-native.py','native-src/native-stream','native-src/native-stream-context','native-src/target/release/libtinyasr.a','native-src/target/aarch64-linux-android/release/libtinyasr.a','native-stream-raw.jsonl','native-beam4-raw.jsonl','native-context-raw.jsonl','native-src/native-build.log','native-src/android-static-build.log','native-src/android-symbols.txt','native-src/android-object-file.txt','native-src/native-symbols.txt']:
 p=d/f;files[f]={'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()}
r={'stage':'native Rust/C ABI compile and streamed file test; separate Android Rust archive compile verification, no JNI or phone test',
 'upstream':{'repo':'https://github.com/dkaraush/tinyasr','commit':'c2e03f26442ab2e4b9e14c3919a85eede2f86d84','committed_at':'2026-12-29T14:22:19Z','source_files':source,'source_total_bytes':sum(x['bytes'] for x in source),'source_verified':True},
 'mac_native':{'device':'ShopMe MacBook Pro M2 Max arm64','rustc':'1.98.1 (48a229cea 2026-09-01)','cargo':'1.98.1','build_command':'cargo build --release --offline --features c-api','compiler_elapsed_s':10.98,'archive':'native-src/target/release/libtinyasr.a','harness':'native-src/native-stream','harness_arch':'Mach-O 64-bit executable arm64','symbols':(s/'native-symbols.txt').read_text().splitlines(),
 'audio':'Same two Mac Tingting synthetic WAVs as WASM, converted with ffmpeg to f32le mono 16 kHz; C uses 640-sample pushes at 40ms realtime intervals (engine chunk reports 640ms). No live mic or personal audio.',
 'tests':parse('native-stream-raw.jsonl',None)+parse('native-beam4-raw.jsonl',None)+parse('native-context-raw.jsonl','React Python API')},
 'android_static':{'build_command':'cargo build --release --offline --features c-api --target aarch64-linux-android','compiler_elapsed_s':10.75,'archive':'native-src/target/aarch64-linux-android/release/libtinyasr.a','elf64_aarch64_relocatable_members':sum(machines.values()),'all_elf_members_aarch64':True,'symbols':(s/'android-symbols.txt').read_text().splitlines(),'sample_object_file':(s/'android-object-file.txt').read_text().strip(),'NDK':'Not found in standard directories; no added tooling; static archive only. JNI linking, .so, packaging and device execution NOT attempted.'},
 'interpretation':{'native_vs_wasm':'Same 4 threads / beam1 and audio. Native final text identical to WASM; terminal latency shorter on this test; provisional words can be wrong. The measurements are from separate runs, so not a controlled repeated speed benchmark.','beam4':'On mixed synthetic sample, beam1 misrecognized Python as person; beam4 alone corrected the word and React capitalization; adding glossary did not show further improvement. One TTS sentence, not general human accuracy evidence.','memory':'macOS ru_maxrss is whole harness process peak RSS in bytes; not engine-only, Android PSS, or vendor benchmark; long-running process retained allocator memory.','network':'Source-only public API download, compile with --offline, native harness reads local model/audio; no actual system packet capture. No user audio or mic.'},
 'files':files}
(d/'native-stage-result.json').write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n')
print('saved',d/'native-stage-result.json',(d/'native-stage-result.json').stat().st_size)
for t in r['mac_native']['tests']:print(t['sample'],t['beam'],t['context_title'],t['first_partial']['wall_ms'],t['finish']['finish_ms'],round(t['peak_rss_MiB'],1),t['final'])
