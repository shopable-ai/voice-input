"""R2.5 real Chromium, synthetic speech/results only. Never physical audio or delivery proof."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os, json
ROOT=Path(__file__).resolve().parents[1]
OUT=Path(os.environ.get('BF_EVIDENCE','/tmp/voice-input-bf'));OUT.mkdir(parents=True,exist_ok=True)
URL=(ROOT/'voice-input.html').as_uri()+'?dev=1'
with sync_playwright() as p:
 b=p.chromium.launch()
 def fresh():
  ctx=b.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True)
  page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.add_init_script("""(() => {
    const key = 'voice-gesture-demo-r2';
    if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify({asr:{url:'wss://asr.example.test/'},devices:[
      {name:'Mac A',online:true},{name:'Mac B',online:true},{name:'Windows',online:false},
    ]}));
  })()""")
  page.goto(URL);page.wait_for_function('!!window.__voiceR23');page.get_by_role('tab',name='本地文稿').click()
  return ctx,page,errors
 def gesture(page,dy=0,hold=False):
  r=page.locator('#toucharea').bounding_box();x=r['x']+r['width']*.4;y=r['y']+r['height']*.48
  page.mouse.move(x,y);page.mouse.down()
  if hold:return
  if dy:page.mouse.move(x,y+dy)
  page.mouse.up()
 def fx(page,**x):page.evaluate('x=>window.__voiceR23.setNext(x)',x)
 def rows(page):return page.evaluate('window.__voiceR23.rows')
 def md(page):return page.evaluate('window.__voiceDemo.state.md')
 def events(page):return page.evaluate('window.__voiceDemo.feedback')
 def wait(page,seq,state):page.wait_for_function('([seq,state])=>window.__voiceR23.rows.some(s=>s.seq===seq&&s.state===state)',arg=[seq,state])
 def kinds(page,sid):return [e['kind'] for e in events(page) if e.get('segmentId')==sid and not e['preview']]
 def select(page,i):
  if page.locator('#deviceTabList').is_hidden():page.locator('#foldTop').click()
  page.locator('#deviceTabList .tab').nth(i).click()
 def open_recovery(page):
  page.locator('#settingsButton').click();page.locator('#openService').click();page.locator('#openPendingSegments').click()
 def finish(ctx,errors,name):
  assert not errors,errors;ctx.close();print('PASS',name,flush=True)
 ctx,page,errors=fresh();gesture(page);wait(page,1,'local');s=rows(page)[0]
 assert kinds(page,s['id'])==['start','stop','commit'],events(page)
 assert all(e['evidenceLevel']=='SIMULATED' for e in events(page))
 page.screenshot(path=OUT/'local.png');finish(ctx,errors,'BF-01/03/06 local start, stop, completion')
 ctx,page,errors=fresh();before=md(page);fx(page,asrFail=True);gesture(page);wait(page,1,'asrFailed')
 assert kinds(page,rows(page)[0]['id'])==['start','stop','error'];assert md(page)==before
 fx(page,asrTimeout=True);gesture(page);wait(page,2,'asrFailed');assert 'error' in kinds(page,rows(page)[1]['id'])
 finish(ctx,errors,'BF-04 ASR error and timeout do not write')
 ctx,page,errors=fresh();before=md(page);fx(page,localFail=True);gesture(page);wait(page,1,'localFailed');s=rows(page)[0]
 assert md(page)==before and 'commit' not in kinds(page,s['id']) and 'error' in kinds(page,s['id'])
 open_recovery(page);page.locator('[data-segment="'+s['id']+'"]').click()
 page.screenshot(path=OUT/'local-failure.png');page.get_by_role('button',name='重试保存',exact=True).click();wait(page,1,'local')
 assert kinds(page,s['id']).count('commit')==1;finish(ctx,errors,'BF-06 local rollback, explicit retry')
 ctx,page,errors=fresh();select(page,3);gesture(page)
 assert not rows(page) and [event['stage'] for event in events(page)]==['captureBlocked']
 assert events(page)[0]['reasonCode']=='offline';finish(ctx,errors,'BF-07 offline before capture')
 ctx,page,errors=fresh();select(page,1);fx(page,deliveryUnknown=True);gesture(page);wait(page,1,'deliveryUnknown');s=rows(page)[0]
 assert 'pending' in kinds(page,s['id']) and 'send' not in kinds(page,s['id'])
 open_recovery(page);page.locator('[data-segment="'+s['id']+'"]').click()
 assert not page.get_by_role('button',name='重试原目标',exact=True).count()
 assert not page.get_by_role('button',name='取消该段',exact=True).count()
 page.screenshot(path=OUT/'delivery-unknown.png');page.reload();wait(page,1,'deliveryUnknown')
 assert not any(e['kind']=='send' for e in events(page));finish(ctx,errors,'BF-08/09 unknown retained, no retry or success')
 ctx,page,errors=fresh();select(page,1);gesture(page);wait(page,1,'sent');s=rows(page)[0];assert kinds(page,s['id']).count('send')==1
 page.reload();wait(page,1,'sent');assert not any(e['kind']=='send' for e in events(page));finish(ctx,errors,'BF-08/11 simulated receipt distinct, no historical success replay')
 ctx,page,errors=fresh();fx(page,asr=400,asrFail=True);gesture(page);gesture(page,hold=True);wait(page,1,'asrFailed')
 assert page.evaluate('window.__voiceDemo.state.active') and 'error' in kinds(page,rows(page)[0]['id'])
 assert page.locator('#tempText').inner_text().strip()
 page.mouse.up();wait(page,2,'ready');finish(ctx,errors,'BF-10 old failure does not overwrite current capture')
 ctx,page,errors=fresh();gesture(page,dy=-60);assert any(e['kind']=='cancelled' for e in events(page));assert not rows(page)
 page.locator('#settingsButton').click();page.locator('#openPreferences').click();page.locator('#soundToggle').uncheck();page.locator('#testFailure').click()
 cue=events(page)[-1];assert cue['preview'] and cue['soundStatus']=='disabled'
 page.locator('#hapticToggle').uncheck();page.locator('#soundToggle').check();page.locator('#testPending').click()
 cue=events(page)[-1];assert cue['preview'] and cue['hapticStatus']=='disabled'
 page.locator('#done').click();page.reload();page.locator('#settingsButton').click();page.locator('#openPreferences').click();assert page.locator('#soundToggle').is_checked() and not page.locator('#hapticToggle').is_checked()
 page.screenshot(path=OUT/'feedback-settings.png');finish(ctx,errors,'BF-11/12/13 cancel, independent preview and persistence')
 # Run generated standalone lab in a real browser; its memory is isolated from origin.
 ctx=b.new_context(viewport={'width':1240,'height':1000});page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto((ROOT/'tests/interaction-lab/voice-input-interaction-lab.html').as_uri())
 expect(page.locator('#target')).to_contain_text('未配对',timeout=8000)
 page.locator('#labEnv').select_option('paired')
 expect(page.locator('#target')).to_contain_text('Mac A')
 page.locator('#labCondition').select_option('unknown')
 page.wait_for_function("()=>window.__labR3State?.condition==='unknown'")
 thumb=page.frame_locator('#phone').locator('#thumbDisc');thumb.scroll_into_view_if_needed();rect=thumb.bounding_box()
 page.mouse.move(rect['x']+rect['width']/2,rect['y']+rect['height']/2);page.mouse.down()
 page.wait_for_function("()=>window.__labR3State.traces.some(t=>t.state==='recording')")
 page.mouse.up()
 expect(page.locator('#counts')).to_contain_text('投递待确认 1',timeout=8000)
 page.locator('summary').filter(has_text='盲操作反馈事件').click()
 expect(page.locator('#feedbackLog')).to_contain_text('pending')
 page.screenshot(path=OUT/'lab-unknown.png');finish(ctx,errors,'BF lab generated standalone loads actual feedback log')
 b.close()
