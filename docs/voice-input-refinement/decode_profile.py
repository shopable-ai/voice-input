"""Native Ollama timing diagnostic. This is separate from protocol acceptance."""
import json,sys,time
from urllib.request import Request,urlopen

for model in sys.argv[1:]:
    for text in ['请用马可当记录会议。','不要修改 API v2 或 /tmp/config.json。','我我想测试语音输入。']:
        body = dict(model=model,stream=False,think=False,format='json',messages=[
            dict(role='system',content='保守修复语音错字，不确定时保留原文。只输出含 text 字段的 JSON。'),
            dict(role='user',content=text)],
            options=dict(temperature=0,seed=42,num_ctx=4096,num_predict=120))
        req = Request('http://127.0.0.1:11434/api/chat',data=json.dumps(body).encode(),headers={'Content-Type':'application/json'})
        start = time.monotonic()
        with urlopen(req,timeout=30) as response: result=json.load(response)
        count = result.get('eval_count',0)
        duration = result.get('eval_duration',0)
        print(json.dumps(dict(model=model,text=text,wall_ms=round((time.monotonic()-start)*1000),
             reported_model=result.get('model'),load_ms=result.get('load_duration',0)/1e6,
             prompt_tokens=result.get('prompt_eval_count'),decode_tokens=count,decode_duration_ns=duration,
             tokens_per_s=count*1e9/duration if duration else None,thinking_present=bool(result['message'].get('thinking')),
             finish=result.get('done_reason')),ensure_ascii=False),flush=True)
