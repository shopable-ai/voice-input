"""R2.4-A Chromium regression of canonical HTML, using simulated speech/receiver."""
import os,json
from pathlib import Path
from playwright.sync_api import sync_playwright
from preview_fixture import READY_ASR
HTML=Path(os.environ.get('VOICE_HTML',Path(__file__).resolve().parents[1]/'voice-input.html')).read_text()
OUT=Path(os.environ.get('VOICE_EVIDENCE','/tmp/voice-input-device-overlay'));OUT.mkdir(parents=True,exist_ok=True)
SIZES=[(320,480),(320,568),(360,640),(390,844),(430,932)]
SELECTORS=['#tabs','#deviceTabList','#tabs .tab','#tabs .add','#foldTop','#voicePreview','#toucharea']
SEED={'asr':READY_ASR,'devices':[{'id':f'd{i}','name':f'电脑 {i:02d}','online':True} for i in range(24)],'target':0,'sound':False,'haptic':False}
def load(browser,w,h,local=False,embedded=False,seed=None):
    page=browser.new_page(viewport={'width':w+(72 if embedded else 0),'height':h+(64 if embedded else 0)},has_touch=True,device_scale_factor=1)
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    frame=page.main_frame
    if embedded:
        page.set_content(f'<body style="margin:0;padding:32px 36px"><iframe style="display:block;border:0;width:{w}px;height:{h}px"></iframe></body>')
        frame=page.locator('iframe').element_handle().content_frame()
    frame.evaluate('''s=>{window.__VOICE_DEV__=true;let value=JSON.stringify(s);Object.defineProperty(window,'localStorage',{value:{getItem:()=>value,setItem:(k,v)=>{value=v}}})}''',{**SEED,'target':-1 if local else 0,'localSelected':local,**(seed or {})})
    frame.set_content(HTML);frame.locator('#deviceTabList').wait_for();page.wait_for_timeout(80)
    return page,frame,errors

def snap(f,remember=False):
    return f.evaluate('''({selectors,remember})=>{const nodes=selectors.flatMap(s=>[...document.querySelectorAll(s)]);if(remember)window.__overlayNodes=nodes;return {rects:nodes.map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]}),same:!!window.__overlayNodes&&nodes.every((n,i)=>n===window.__overlayNodes[i])&&nodes.length===window.__overlayNodes.length,scroll:document.querySelector('#deviceTabList').scrollTop,active:window.__voiceDemo.state.active,target:window.__voiceDemo.state.target,locked:document.querySelector('#tabs').inert,disabled:[...document.querySelectorAll('#tabs button,#foldTop')].every(b=>b.disabled)}}''',{'selectors':SELECTORS,'remember':remember})
def compare(a,b):
    assert len(a['rects'])==len(b['rects'])
    delta=max(abs(x-y) for r,s in zip(a['rects'],b['rects']) for x,y in zip(r,s));assert delta<=.5,(delta,a,b)
    assert a['scroll']==b['scroll'],(a['scroll'],b['scroll']);assert b['same'],'DOM identity changed';return delta

def start(page,f):
    r=f.locator('#toucharea').bounding_box();x=r['x']+r['width']*.25;y=r['y']+r['height']*.58
    page.mouse.move(x,y);page.mouse.down();assert f.evaluate('window.__voiceDemo.state.active');return x,y

def end(page,f,cancel=False):
    if cancel:page.keyboard.press('Escape')
    page.mouse.up();assert not f.evaluate('window.__voiceDemo.state.active')
def scroll(f):
    pos=f.locator('#deviceTabList').evaluate('(e)=>{e.scrollTop=58;return e.scrollTop}');assert pos>0;return pos

def overlap_probe(f):
    # Expose hit-test eligibility only; z-index/paint geometry are untouched.
    return f.evaluate('''()=>{const t=document.querySelector('#tabs'),p=document.querySelector('#voicePreview'),b=[...t.querySelectorAll('.tab')].find(e=>{const a=e.getBoundingClientRect(),c=p.getBoundingClientRect(),l=document.querySelector('#deviceTabList').getBoundingClientRect();return Math.min(a.bottom,c.bottom,l.bottom)-Math.max(a.top,c.top,l.top)>4});if(!b)return null;const a=b.getBoundingClientRect(),c=p.getBoundingClientRect(),l=document.querySelector('#deviceTabList').getBoundingClientRect(),x=(Math.max(a.left,c.left)+Math.min(a.right,c.right))/2,y=(Math.max(a.top,c.top,l.top)+Math.min(a.bottom,c.bottom,l.bottom))/2;const old=t.inert;t.inert=false;const sheet=document.createElement('style');sheet.textContent='#tabs,#tabs *,#voicePreview,#voicePreview *{pointer-events:auto!important}';document.head.append(sheet);try{const stack=document.elementsFromPoint(x,y).map(e=>e.closest('#tabs')?'tabs':e.closest('#voicePreview')?'preview':e.id).filter(e=>e==='tabs'||e==='preview');return {x,y,top:stack[0],stack:[...new Set(stack)]};}finally{sheet.remove();t.inert=old;}}''')
def rows(f):return f.evaluate('window.__voiceR23.rows')
results=[]
with sync_playwright() as pw:
    opts={'args':['--no-sandbox']}
    if os.environ.get('CHROMIUM_EXECUTABLE'):opts['executable_path']=os.environ['CHROMIUM_EXECUTABLE']
    browser=pw.chromium.launch(**opts)
    for w,h,local,embed in [(w,h,local,False) for w,h in SIZES for local in (False,True)]+[(320,480,False,True),(390,640,True,True)]:
        page,f,errors=load(browser,w,h,local,embed);tag=f'{w}x{h}-'+('split' if local else 'full')+('-iframe' if embed else '')
        scroll(f);a=snap(f,True);maximum=0;paint_before=overlap_probe(f);paint_record=None
        if not local:assert paint_before and paint_before['top']=='tabs',(tag,paint_before)
        if w==390 and h==844 and not local:page.screenshot(path=OUT/'idle.png')
        for i in range(5):
            start(page,f);b=snap(f);maximum=max(maximum,compare(a,b));assert b['active'] and b['locked'] and b['disabled'] and b['target']==a['target']
            if i==0:
                if not local:
                    paint_record=overlap_probe(f);assert paint_record and paint_record['top']=='preview',(tag,paint_record)
                    assert f.evaluate('''({x,y})=>!!document.elementFromPoint(x,y)?.closest('#toucharea')''',paint_record),(tag,paint_record)
                    if w==390 and h==844:page.screenshot(path=OUT/'recording.png')
                f.evaluate("document.querySelector('#tabs [data-device-id=\"d1\"]').click();document.querySelector('#tabs .add').click();document.querySelector('#foldTop').click()")
                assert f.evaluate('window.__voiceDemo.state.target')==a['target'] and f.locator('#deviceSettings').is_hidden()
                f.locator('#tempText').evaluate("e=>e.textContent='长实时转写与 Markdown '.repeat(100)");maximum=max(maximum,compare(a,snap(f)))
            end(page,f,cancel=i%2==1);c=snap(f);maximum=max(maximum,compare(a,c));assert not c['locked'] and not c['disabled']
            if i==0 and w==390 and h==844 and not local:page.screenshot(path=OUT/'ended.png')
        if not local:assert overlap_probe(f)['top']=='tabs'
        assert not errors,(tag,errors)
        results.append({'case':tag,'cycles':5,'max_delta_css_px':maximum,'scrollTop':a['scroll'],'rail_rect':a['rects'][0],'preview_rect':a['rects'][-2],'paint_idle':paint_before,'paint_record':paint_record,'node_identity':True,'page_errors':errors});print('PASS',tag,'5 cycles, scroll',a['scroll'],'delta',maximum,flush=True);page.close()
    page,f,errors=load(browser,390,844)
    scroll(f);a=snap(f,True);maximum=0
    for i in range(50):
        start(page,f);maximum=max(maximum,compare(a,snap(f)));end(page,f,cancel=i%2==0);maximum=max(maximum,compare(a,snap(f)))
    assert len(rows(f))==25 and not errors,(len(rows(f)),errors)
    results.append({'case':'50-continuous-same-page','cycles':50,'max_delta_css_px':maximum,'scrollTop':a['scroll'],'node_identity':True});print('PASS 50 continuous cycles in one context',flush=True)
    # Real Chromium touch events exercise pointer capture, touchcancel and a subsequent capture.
    cdp=page.context.new_cdp_session(page);r=f.locator('#toucharea').bounding_box();x=r['x']+r['width']*.25;y=r['y']+r['height']*.58
    for event in ('touchCancel','touchEnd'):
        cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y,'id':1}]});assert snap(f)['active'];compare(a,snap(f))
        cdp.send('Input.dispatchTouchEvent',{'type':event,'touchPoints':[]});assert not snap(f)['active'];compare(a,snap(f))
    assert len(rows(f))==26 and not errors;print('PASS actual touchstart / touchcancel / touchend',flush=True);page.close()
    page,f,errors=load(browser,390,844)
    f.evaluate("window.__voiceR23.setNext({asr:1800,send:200})");start(page,f);end(page,f);assert rows(f)[0]['dest']['id']=='d0' and rows(f)[0]['state']=='asr'
    f.locator('#tabs [data-device-id="d1"]').click();assert f.evaluate('window.__voiceDemo.state.target')==1
    start(page,f);end(page,f);assert rows(f)[1]['dest']['id']=='d1'
    f.wait_for_function("window.__voiceR23.rows.length===2 && window.__voiceR23.rows.every(s=>s.state==='sent')",timeout=10000)
    receipts=f.evaluate('window.__voiceDemo.state.deliveries');assert len(receipts)==2 and {r['deviceId'] for r in receipts}=={'d0','d1'} and len({r['id'] for r in receipts})==2
    a=snap(f,True);f.locator('#foldTop').click();f.locator('#tabs').wait_for(state='hidden');f.locator('#foldTop').click();assert f.locator('#tabs').is_visible();assert snap(f)['same'] and len(rows(f))==2
    assert not errors,errors;print('PASS delayed ASR / next-device selection / distinct receipts / fold identity',flush=True)
    results.append({'case':'delayed-asr-switch-target-fold','receipts':receipts,'rows':[{k:r[k] for k in ('id','dest','state')} for r in rows(f)]});page.close()
    # AI repair is delayed independently of recording; a new capture can start on another target.
    page,f,errors=load(browser,390,844,seed={'processing':{'profile':'clean','autoApply':False}})
    scroll(f);a=snap(f,True);f.evaluate("window.__voiceR23.setNext({repair:2200,send:100})");start(page,f);end(page,f)
    assert rows(f)[0]['state']=='repair' and rows(f)[0]['dest']['id']=='d0';assert not snap(f)['locked']
    f.locator('#tabs [data-device-id="d2"]').click();assert f.evaluate('window.__voiceDemo.state.target')==2
    a=snap(f,True);f.evaluate("window.__voiceR23.setNext({repair:3500,send:100})");start(page,f);compare(a,snap(f));end(page,f);compare(a,snap(f))
    assert rows(f)[1]['dest']['id']=='d2'
    f.wait_for_function("window.__voiceR23.rows[0].state==='review'",timeout=10000);compare(a,snap(f));assert not snap(f)['locked']
    for i in (0,1):
        f.evaluate('(id)=>window.__voiceR23.open(id)',rows(f)[i]['id']);f.locator('#r23Dialog').get_by_role('button',name='采用原文',exact=True).click();f.locator('#r23Dialog').get_by_role('button',name='关闭语音段').click()
    f.wait_for_function("window.__voiceR23.rows.every(s=>s.state==='sent')",timeout=10000)
    page.wait_for_timeout(3600);receipts=f.evaluate('window.__voiceDemo.state.deliveries');assert len(receipts)==2 and {r['deviceId'] for r in receipts}=={'d0','d2'} and len({r['id'] for r in receipts})==2
    compare(a,snap(f));assert not errors,errors
    results.append({'case':'delayed-ai-switch-target','receipts':receipts,'rows':[{k:r[k] for k in ('id','dest','state')} for r in rows(f)]});print('PASS delayed AI / independent next capture / late result / no duplicate delivery',flush=True);page.close();browser.close()
(OUT/'measurements.json').write_text(json.dumps(results,ensure_ascii=False,indent=2));print('PASS all',sum(r.get('cycles',0) for r in results),'cycles plus target and fold checks',flush=True)
