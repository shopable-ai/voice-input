"""Sample Ollama runner RSS and reported GPU allocation, distinct from system peak."""
import json
import subprocess
import sys
import time
from urllib.request import urlopen

for _ in range(int(sys.argv[1])):
    with urlopen('http://127.0.0.1:11434/api/ps',timeout=3) as response:
        models = json.load(response)['models']
    processes = subprocess.check_output(['ps','-axo','rss=,comm='],text=True)
    rss = [int(line.split()[0]) for line in processes.splitlines() if line.rstrip().endswith('/llama-server')]
    print(json.dumps(dict(timestamp=time.time(),runner_rss_kib=rss,models=[{k:m.get(k) for k in ['name','digest','size','size_vram','context_length']} for m in models])),flush=True)
    time.sleep(2)
