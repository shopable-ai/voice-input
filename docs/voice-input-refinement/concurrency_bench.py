"""One sequential pair and one simultaneous pair, through two independent clients."""
import concurrent.futures
import json
import os
import subprocess
import sys
import time

def request(index):
    env = dict(os.environ,SAMPLE_OFFSET=str(index),SAMPLE_LIMIT='1')
    output = subprocess.check_output(['node','probe.cjs',sys.argv[1],'paired-single','--anchored'],env=env)
    row = json.loads(output)
    return dict(index=index,http=(row['envelope'] or {}).get('status'),error=row['review']['error'],ms=row['review']['elapsedMs'])

for concurrency in (1,2):
    start = time.monotonic()
    with concurrent.futures.ThreadPoolExecutor(max_workers=concurrency) as pool:
        replies = list(pool.map(request,[4,9]))
    elapsed = time.monotonic()-start
    print(json.dumps(dict(concurrency=concurrency,replies=replies,elapsed_s=elapsed,requests_per_s=len(replies)/elapsed)),flush=True)
