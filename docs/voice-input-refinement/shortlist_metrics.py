"""Cold/first, warm P95 and protocol diagnostics for the fixed 28-case screen."""
import json, math, sys

for file in sys.argv[1:]:
    with open(file) as f: rows=[json.loads(line) for line in f]
    native_thought=visible_tags=0
    changed_correct=needed=fixed=0
    for row in rows:
        reply = row['envelope']
        review = row['review']
        candidate = review['suggestionText'] if review['status']=='suggestion-ready' else review['localText']
        changed_correct += row['rawText']==row['reference'] and candidate!=row['reference']
        needed += row['rawText']!=row['reference']
        fixed += row['rawText']!=row['reference'] and candidate==row['reference']
        if not reply or not reply['body']: continue
        parsed = json.loads(reply['body'])
        message = parsed.get('choices',[{}])[0].get('message',{})
        native_thought += bool(message.get('thinking') or message.get('reasoning') or message.get('reasoning_content'))
        content = message.get('content','').lower()
        visible_tags += '<think>' in content or '</think>' in content
    warm = sorted(r['review']['elapsedMs'] for r in rows[1:])
    print(json.dumps(dict(file=file,n=len(rows),first_ms=rows[0]['review']['elapsedMs'],subsequent_p95_ms=warm[math.ceil(.95*len(warm))-1],needed=needed,fixed=fixed,changed_correct=changed_correct,valid_review=sum(r['review']['suggestionText'] is not None for r in rows),nonempty_reasoning=native_thought,visible_thinking_tags=visible_tags)))
