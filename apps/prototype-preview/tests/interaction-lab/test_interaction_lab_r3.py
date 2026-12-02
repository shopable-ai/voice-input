"""R3 browser acceptance: actual pointer events; no actual ASR, model, or computer."""
import os, sys, json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
path=Path(sys.argv[1]).resolve();out=Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True)
results=[];errors=[];requests=[]
with sync_playwright() as pw:
    opts={'args':['--no-sandbox']}
    if os.environ.get('CHROMIUM'):opts['executable_path']=os.environ['CHROMIUM']
    b=pw.chromium.launch(**opts);p=b.new_page(viewport={'width':1240,'height':1000})
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('request',lambda r:requests.append(r.url) if r.url.startswith(('http:','https:')) else None)
    p.goto(path.as_uri(),wait_until='load');phone=p.frame_locator('#phone')
    def wait(expr,arg=None,timeout=10000):return p.wait_for_function(expr,arg=arg,timeout=timeout)
    def state():return p.evaluate('window.__labR3State')
    def rows():return state()['rows']
    def frame():return p.locator('#phone').element_handle().content_frame()
    def reset():
        p.locator('#reset').click();wait("()=>!!window.__labR3State && window.__labR3State.rows.length===0 && window.__labR3State.targetId==='local'")
        expect(phone.locator('#thumbDisc')).to_be_visible();p.locator('#scenesTab').click()
    def setmode(pipe='raw',cond='normal',env='local'):
        if env!='local':
            p.locator('#labEnv').select_option(env);wait("()=>window.__labR3State.targetId!=='local'")
        p.locator('#labPipeline').select_option(pipe);wait('(v)=>window.__labR3State.pipeline===v',pipe)
        p.locator('#labCondition').select_option(cond);wait('(v)=>window.__labR3State.condition===v',cond)
    def hold():
        thumb=phone.locator('#thumbDisc');thumb.scroll_into_view_if_needed();q=thumb.bounding_box()
        x=q['x']+q['width']/2;y=q['y']+q['height']/2
        p.mouse.move(x,y);p.mouse.down();wait("()=>window.__labR3State.traces.some(t=>t.state==='recording')")
        return x,y
    def release():
        p.mouse.up();wait("()=>!window.__labR3State.traces.some(t=>t.state==='recording')")
    def gesture(dx=0,dy=0):
        x,y=hold()
        if dx or dy:p.mouse.move(x+dx,y+dy,steps=5)
        p.wait_for_timeout(80);release()
    def allstate(s,n):wait("([s,n])=>window.__labR3State.rows.length===n&&window.__labR3State.rows.every(r=>r.state===s)",[s,n],18000)
    def shot(n):p.screenshot(path=str(out/(n+'.png')))
    def check(id,name,fn):
        try:
            detail=fn();results.append(dict(id=id,name=name,result='PASS',detail=detail));print('PASS',id,name,detail,flush=True)
        except Exception as e:
            p.mouse.up();results.append(dict(id=id,name=name,result='FAIL',detail=str(e)));print('FAIL',id,name,e,flush=True);shot('failure-'+str(len(results)))
    def ordered():
        reset();shot('01-home');gesture();gesture(-48,-48);gesture();allstate('local',3)
        r=rows();t=state()['traces'];assert len({x['id'] for x in r})==3
        assert all(x['source']=='gesture' and x['end']>=x['start'] for x in t)
        assert [x['seq'] for x in r]==[1,2,3] and r[1]['format']=='list'
        assert state()['local'].find(r[0]['raw'])<state()['local'].find(r[1]['raw'])<state()['local'].find(r[2]['raw'])
        shot('02-local-complete');return 'three pointer cycles; unique IDs and ordered Markdown'
    check('MP-01','three identical gestures',ordered)
    def stagger():
        reset();setmode('auto','stagger','paired');gesture();gesture(-48,-48);hold()
        wait("()=>window.__labR3State.rows.length===2&&window.__labR3State.rows[1].state==='ready'")
        assert rows()[0]['state'] in ('asr','repair') and not state()['applied'];shot('03-recording-and-waiting')
        release();allstate('sent',3);r=rows();s=state()
        assert [a['id'] for a in s['applied']]==[a['id'] for a in r] and len({a['id'] for a in s['applied']})==3
        assert r[0]['raw']!=r[0]['final'] and 'Markdown' in r[0]['local'] and '先先' not in r[0]['final']
        assert r[1]['format']=='list' and r[1]['markdown'].startswith('- ')
        assert all(a['actualCalls']==0 and a['logicalCalls']==1 for a in r)
        t={x['id']:{e['state']:e['at'] for e in x['events']} for x in s['traces']}
        assert t[r[1]['id']]['ready']<t[r[0]['id']]['ready']
        assert t[r[1]['id']]['sending']>=t[r[0]['id']]['sent']
        shot('04-ordered-delivery');p.locator('#rowDetails summary').click();shot('05-repair-detail')
        return 'actual gestures; later ready first; original/rules/AI/format; one mock application each'
    check('MP-02/05/06','parallel repair and ordered delivery',stagger)
    def switching():
        reset();setmode('auto','stagger','paired');gesture();phone.locator('#tabs .tab').filter(has_text='Mac B').click()
        wait("()=>window.__labR3State.targetId!==window.__labR3State.rows[0].destId")
        gesture();allstate('sent',2);r=rows()
        assert [x['dest'] for x in r]==['Mac A','Mac B']
        assert [x['id'] for x in state()['applied']]==[r[1]['id'],r[0]['id']]
        return 'target frozen and distinct target independent'
    check('MP-03','target switch',switching)
    def first():
        reset();p.locator('#labEnv').select_option('first');wait('()=>window.__labR3State.deviceCount===0')
        expect(phone.locator('#deviceSettings')).to_be_visible();phone.locator('#scanLAN').click();expect(phone.locator('#scanDrawer')).to_be_visible();shot('06-first-discovery')
        phone.locator('#scanResults .scan-result').first.get_by_role('button',name='选择').click()
        phone.locator('#saveDevice').click();wait('()=>window.__labR3State.deviceCount===1')
        phone.locator('#closeDevices').click();gesture();allstate('sent',1)
        return 'actual simulated discovery and device save; NOT real pairing'
    check('MP-03/09','first discovery vs first recording',first)
    def cancel():
        reset();setmode(cond='late')
        frame().evaluate("document.querySelector('#toucharea').addEventListener('pointerdown',e=>window.__testPointer=e.pointerId,{capture:true,once:true})")
        hold();frame().evaluate("document.querySelector('#toucharea').dispatchEvent(new PointerEvent('pointercancel',{pointerId:window.__testPointer,bubbles:true,isPrimary:true}))")
        p.mouse.up();wait("()=>window.__labR3State.traces.some(t=>t.state==='cancelled')");assert not rows()
        gesture();wait("()=>window.__labR3State.rows[0]?.state==='asr'")
        p.on('dialog',lambda d:d.accept())
        phone.locator('#r23Chip').click();phone.locator('[data-segment]').first.click();phone.get_by_role('button',name='取消该段').click()
        wait("()=>window.__labR3State.rows[0]?.state==='cancelled'");p.wait_for_timeout(3500);assert not state()['local'] and not state()['applied']
        phone.get_by_role('button',name='关闭语音段').click();p.locator('#labCondition').select_option('normal');wait("()=>window.__labR3State.condition==='normal'");gesture()
        wait("()=>window.__labR3State.rows[1]?.state==='local'")
        return 'interruption and late final ignored; new capture succeeds'
    check('MP-04','cancel and late final',cancel)
    def fail(cond,expected,pipe='raw',env='local'):
        reset();setmode(pipe,cond,env);gesture();allstate(expected,1);r=rows()[0]
        assert not state()['applied'] and not state()['local']
        if expected=='review':
            assert r['raw'] and r['final'] is None
            if cond=='protected':assert '30s' in r['raw'] and '60s' in r['suggestion'] and r['safe'] is False
        if expected=='asrFailed':assert r['final'] is None
        assert not any(e['segmentId']==r['id'] and e['kind'] in ('commit','send') for e in state()['feedback'])
        return r
    for c in ['asrFail','timeout','empty']:check('MP-04/07',c,lambda c=c:fail(c,'asrFailed')['state'])
    for c in ['aiFail','uncertain','protected']:
        def review(c=c):
            r=fail(c,'review','auto');p.locator('#labExceptions button').click()
            if c=='protected':expect(phone.get_by_role('button',name='采用 AI 建议')).to_be_disabled()
            phone.get_by_role('button',name='采用原文',exact=True).click();allstate('local',1);assert rows()[0]['final']==r['raw']
            return 'original preserved and explicit adoption; no automatic unsafe commit'
        check('MP-05',c,review)
    def retry(cond,env,initial,button,final):
        r=fail(cond,initial,env=env);p.locator('#labExceptions button').click();phone.get_by_role('button',name=button).click();allstate(final,1)
        rr=rows()[0];assert rr['id']==r['id'] and rr['destId']==r['destId'] and rr['markdown']==r['markdown'] and rr['attempt']==2
        if final=='sent':assert len(state()['applied'])==1 and state()['applied'][0]['id']==r['id']
        return 'same identity and snapshot; one successful simulated commit'
    check('MP-06','save retry',lambda:retry('localFail','local','localFailed','重试保存','local'))
    check('MP-06','delivery retry',lambda:retry('deliveryFail','paired','deliveryFailed','重试原目标','sent'))
    def unknown():
        r=fail('unknown','deliveryUnknown',env='paired');shot('07-unknown');p.locator('#labExceptions button').click()
        expect(phone.get_by_role('button',name='重试原目标')).to_have_count(0)
        assert any(e['kind']=='pending' and e['segmentId']==r['id'] and e['evidenceLevel']=='SIMULATED' for e in state()['feedback'])
        return 'unknown is not success or retryable'
    check('MP-06/07','unknown',unknown)
    check('MP-06/07','offline',lambda:fail('offline','deliveryFailed',env='paired')['state'])
    def concurrent():
        reset();setmode(cond='asrFail');gesture()
        p.locator('#labCondition').select_option('normal');wait("()=>window.__labR3State.condition==='normal'")
        hold();wait("()=>window.__labR3State.rows[0]?.state==='asrFailed'");r=rows()[0]
        assert any(e['kind']=='error' and e['segmentId']==r['id'] and e['evidenceLevel']=='SIMULATED' for e in state()['feedback'])
        release();wait("()=>window.__labR3State.rows.length===2 && window.__labR3State.rows[1].state==='ready'");assert not state()['local']
        return 'old failure survives new capture; later same-target row waits'
    check('MP-07','concurrent failure feedback',concurrent)
    def boundary():
        reset();assert frame().evaluate('typeof window.__voiceR23')=='undefined'
        assert frame().evaluate("(()=>{try{localStorage.getItem('voice-gesture-demo-r2');return false}catch(e){return e.name==='SecurityError'}})()")
        p.set_viewport_size({'width':350,'height':760});p.locator('#size').select_option('430x932')
        assert p.locator('#phone').evaluate('e=>e.clientWidth')==430
        assert p.locator('.frameWrap').evaluate('e=>e.scrollWidth>e.clientWidth')
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        shot('08-narrow');p.set_viewport_size({'width':1240,'height':1000});p.locator('#size').select_option('390x844')
        assert not requests;return 'file:// load, sandbox, zero real network, narrow wrapper'
    check('MP-08/09','file and isolation',boundary)
    def motion(mode):
        reset();p.locator('#policyTab').click();p.locator('[name=policy][value='+mode+']').check();p.locator('#device').click()
        wait("()=>window.__labR3State.targetId!=='local'")
        def boxes():return frame().eval_on_selector_all('#tabs .tab,#tabs .add','a=>a.map(e=>{let r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})')
        before=boxes();frame().evaluate("window.__testNodes=Array.from(document.querySelectorAll('#tabs .tab,#tabs .add'))")
        hold();assert boxes()==before
        if mode!='current':expect(p.locator('#status')).to_contain_text('已淡出')
        release();assert boxes()==before
        if mode=='focus':
            expect(p.locator('#status')).to_contain_text('已淡出');phone.locator('#foldTop').click();expect(p.locator('#status')).to_contain_text('正常显示')
        hold();assert boxes()==before;release();assert boxes()==before
        assert frame().evaluate("window.__testNodes.every((e,i)=>e===document.querySelectorAll('#tabs .tab,#tabs .add')[i])")
        return 'two real gestures; stable DOM nodes and rectangles'
    for mode in ['current','restore','focus']:check('MP-09','device policy '+mode,lambda mode=mode:motion(mode))
    check('MP-08','page errors',lambda:'none' if not errors else (_ for _ in ()).throw(AssertionError(errors)))
    b.close()
(out/'results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
sys.exit(any(r['result']=='FAIL' for r in results))
