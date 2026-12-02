"""Strict and normalized CER for FLEURS; diagnostic normalization is explicit."""
import json, math, sys, unicodedata
from pathlib import Path

def norm(s):
    return ''.join(c for c in unicodedata.normalize('NFKC',s).lower() if not c.isspace() and not unicodedata.category(c).startswith('P'))

def distance(a,b):
    prev=list(range(len(b)+1))
    for i,x in enumerate(a,1):
        nxt=[i]
        for j,y in enumerate(b,1): nxt.append(min(prev[j]+1,nxt[-1]+1,prev[j-1]+(x!=y)))
        prev=nxt
    return prev[-1]

for file in sys.argv[1:]:
    rows=[json.loads(line) for line in Path(file).read_text().splitlines()]
    err=raw_err=den=exact=0
    for r in rows:
        review=r['review']
        out=review['suggestionText'] if review['status']=='suggestion-ready' else review['localText']
        reference=norm(r['reference'])
        den+=len(reference)
        err+=distance(norm(out),reference)
        raw_err+=distance(norm(r['rawText']),reference)
        exact+=norm(out)==reference
    print(json.dumps(dict(file=file,n=len(rows),normalized_reference_chars=den,raw_errors=raw_err,output_errors=err,normalized_CER=err/den,normalized_exact=exact)))
