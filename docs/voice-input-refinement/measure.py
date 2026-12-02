"""Corpus-micro error rates. CJK WER uses a declared mixed-script tokenizer."""
import json, math, re, sys
from pathlib import Path

def distance(a,b):
    previous = list(range(len(b)+1))
    for i,x in enumerate(a,1):
        row = [i]
        for j,y in enumerate(b,1):
            row.append(min(previous[j]+1,row[-1]+1,previous[j-1]+(x!=y)))
        previous = row
    return previous[-1]

def tokens(text):
    return re.findall(r'[A-Za-z0-9_]+|[^\s]',text)

def percentile(values,p):
    return sorted(values)[math.ceil(len(values)*p)-1]

def measure(file):
    rows = [json.loads(line) for line in Path(file).read_text().splitlines()]
    totals = dict(cerr=0,chars=0,werr=0,words=0)
    raw_errors = hits = eligible = token_count = token_time = 0
    terms = 'React Native|GitHub|Codex|ASR|LLM|Markdown|API|PRD|SQLite|Kotlin|TypeScript'.split('|')
    clean = changed_clean = exact = retained = valid = http = inner = 0
    times = []
    for r in rows:
        ref,raw = r['reference'],r['rawText']
        rv = r['review']
        actual = rv['suggestionText'] if rv['status']=='suggestion-ready' else rv['localText']
        raw_errors += distance(raw,ref)
        for term in terms:
            if term in ref:
                eligible += 1
                hits += term in actual
        exact += actual == ref
        retained += rv['rawText'] == raw
        clean += ref == raw
        changed_clean += ref == raw and actual != raw
        for kind,tokenize,den in [('cerr',list,'chars'),('werr',tokens,'words')]:
            a,b = tokenize(ref),tokenize(actual)
            totals[kind] += distance(a,b)
            totals[den] += len(a)
        valid += rv['suggestionText'] is not None
        envelope = r['envelope'] or {}
        http += envelope.get('status') == 200
        try:
            reply = json.loads(envelope['body'])
            token_count += reply['usage']['completion_tokens']
            token_time += rv['elapsedMs']
            json.loads(reply['choices'][0]['message']['content'])
            inner += 1
        except (KeyError,TypeError,ValueError,IndexError):
            pass
        times.append(rv['elapsedMs'])
    print(json.dumps(dict(file=file,n=len(rows),exact=exact,raw_retained=retained,clean=clean,changed_clean=changed_clean,http200=http,valid_inner_json=inner,accepted_model_result=valid,term_hits=hits,term_refs=eligible,raw_CER=raw_errors/totals['chars'],relative_CER_reduction=(1-totals['cerr']/raw_errors) if raw_errors else None,completion_tokens_per_wall_second=1000*token_count/token_time if token_time else None,CER=totals['cerr']/totals['chars'],WER=totals['werr']/totals['words'],p50_ms=percentile(times,.5),p95_ms=percentile(times,.95)),ensure_ascii=False))

for file in sys.argv[1:]:
    measure(file)
