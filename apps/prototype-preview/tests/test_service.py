from playwright.sync_api import sync_playwright
from pathlib import Path
root = Path(__file__).resolve().parents[1]
s=(root/'voice-input.html').read_text()
with sync_playwright() as p:
 b=p.chromium.launch()
 page=b.new_page(viewport={'width':390,'height':844});errors=[];requests=[]
 page.on('pageerror',lambda e:errors.append(str(e)));page.on('request',lambda r:requests.append(r.url))
 page.set_content('<script>window.__mockStore={};Object.defineProperty(window,"localStorage",{value:{getItem:k=>__mockStore[k]||null,setItem:(k,v)=>__mockStore[k]=v},configurable:true});</script>'+s,wait_until='load');state=lambda:page.evaluate('__voiceDemo.state')
 def settings():page.click('#more');page.click('#openSettings')
 def service():settings();page.click('#openService')
 def hidden():assert page.locator('.settings:visible').count()==0
 def check(t):page.click('#checkService');assert t in page.locator('#asrStatus').inner_text(),page.locator('#asrStatus').inner_text()
 settings();page.click('#closeSettings');hidden()
 settings();page.click('#done');hidden();settings();page.keyboard.press('Escape');hidden()
 settings();page.click('#openPipeline');page.click('#closePipeline');hidden();settings();page.click('#openPipeline');page.click('#savePipeline');hidden();print('Root and subpage Save, X, Escape dismiss all settings PASS',flush=True)
 service();assert page.locator('#asrFields').is_hidden();page.select_option('#asrMode','local');check('请输入');page.fill('#asrUrl','https://asr.example.com/v1/transcribe');check('协议');page.fill('#asrUrl','ws://public.example.com/asr');check('明文');page.fill('#asrUrl','ws://192.168.1.101:8000/asr');page.fill('#asrModel','local-model');check('格式有效');page.click('#saveService');hidden();assert state()['asr']['mode']=='local';assert state()['asr']['profiles']['local']['model']=='local-model';assert state()['target']==0
 service();page.fill('#asrUrl','ws://192.168.1.102:8000/asr');page.click('#closeService');hidden();assert state()['asr']['profiles']['local']['url']=='ws://192.168.1.101:8000/asr';print('Local endpoint validation, save and cancel, target unchanged PASS',flush=True)
 service();page.select_option('#asrMode','company');page.fill('#asrUrl','http://asr.example.com/v1');check('HTTPS');page.fill('#asrUrl','https://user:pass@asr.example.com/v1');check('无账号');page.fill('#asrUrl','https://asr.example.com/v1?token=secret');check('无账号');page.fill('#asrUrl','https://asr.example.com/v1');check('请确认');page.check('#asrRemoteConsent');page.select_option('#asrAuth','none');check('认证');page.select_option('#asrAuth','bearer');check('格式有效');page.click('#saveService');hidden();assert state()['asr']['mode']=='company'
 store=page.evaluate('window.__mockStore');page.set_content('<script>window.__mockStore='+__import__('json').dumps(store,ensure_ascii=False)+';Object.defineProperty(window,"localStorage",{value:{getItem:k=>__mockStore[k]||null,setItem:(k,v)=>__mockStore[k]=v},configurable:true});</script>'+s,wait_until='load');assert state()['asr']['mode']=='company';service();assert page.locator('#asrUrl').input_value()=='https://asr.example.com/v1';page.select_option('#asrMode','local');assert page.locator('#asrUrl').input_value()=='ws://192.168.1.101:8000/asr';page.click('#saveService');hidden();assert state()['asr']['profiles']['company']['url']=='https://asr.example.com/v1';print('Company TLS, authentication, consent, separate profile and reload persistence PASS',flush=True)
 # Config UI never contacts server; switching recognition configuration doesn't send a segment.
 assert requests==[],requests
 assert len(state()['deliveries'])==0
 service();page.select_option('#asrMode','none');page.click('#saveService');hidden();assert state()['asr']['mode']=='none';print('No network requests to configured endpoint or delivery; clear active service PASS',flush=True)
 # Ring membership, labels and background fixed while moving.
 assert page.locator('#svg .direction-labels text').count()==11
 assert all('远' not in t for t in page.locator('#svg .direction-labels text').all_text_contents())
 radii=page.evaluate('''()=>Array.from(document.querySelectorAll('#svg .direction-labels text')).map(e=>({key:e.dataset.f,r:Math.hypot(+e.getAttribute('x')-170,+e.getAttribute('y')-150)}))''')
 for d in radii:assert (96<d['r']<143) if d['key'] in ('h1','h4','nn') else d['r']<96,d
 for w,h in [(390,844),(360,640),(320,568),(844,390)]:
  page.set_viewport_size({'width':w,'height':h});page.locator('#tabs .tab').first.click();page.locator('#tabs .tab').nth(1).click();service();page.select_option('#asrMode','company');assert page.locator('#closeService').is_visible();page.click('#closeService');hidden()
 assert not errors,errors;print('Two-ring layout, labels, 4 sizes, settings close, no JS errors PASS',flush=True);b.close()
