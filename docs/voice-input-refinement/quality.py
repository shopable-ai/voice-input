"""Compare paired context and single-segment outcomes by segment identity."""
import json, sys
from collections import Counter

def load(path):
    with open(path) as f:
        return {x['review']['identity']['segmentId']:x for x in map(json.loads,f)}

def output(row):
    review = row['review']
    return review['suggestionText'] if review['status']=='suggestion-ready' else review['localText']

a,b = map(load,sys.argv[1:3])
assert a.keys()==b.keys()
changes = Counter()
for key in a:
    x,y = a[key],b[key]
    assert x['rawText']==y['rawText'] and x['reference']==y['reference']
    left,right = output(x),output(y)
    changes['same_output' if left==right else 'different_output'] += 1
    if left!=right:
        changes['improved_exact'] += right==y['reference'] and left!=x['reference']
        changes['lost_exact'] += right!=y['reference'] and left==x['reference']
print(json.dumps(changes))
