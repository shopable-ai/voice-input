"""Require timestamp overlap before classifying a replay as ASR+LLM."""
import json, math, sys

def read(path):
    with open(path) as f: return [json.loads(line) for line in f]

def p95(items):
    return sorted(items)[math.ceil(.95*len(items))-1]

base = {r['id']:r for r in read(sys.argv[1])}
llm = [r['envelope'] for r in read(sys.argv[3]) if r['envelope']]
paired = []
for r in read(sys.argv[2]):
    if any(e['startedMs']<r['finished_at']*1000 and e['finishedMs']>r['started_at']*1000 for e in llm):
        original = base[r['id']]
        assert original['audio_sha256'] == r['audio_sha256']
        paired.append((r['id'],original['final_ms'],r['final_ms']))
a,b = (p95([r[i] for r in paired]) for i in [1,2])
print(json.dumps(dict(pairs=paired,p95_baseline_ms=a,p95_coexist_ms=b,relative_change=b/a-1)))
