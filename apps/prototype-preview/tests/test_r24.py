"""R2.4 browser gate. Run: python test_r24.py candidate.html output_dir
Real Chromium; keyboard-height simulation, not native keyboard or human user test.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import json, sys, time, os
HTML=Path(sys.argv[1]).read_text(); OUT=Path(sys.argv[2]);OUT.mkdir(parents=True,exist_ok=True)
checks=[];errors=[];failures=[]
def check(name,fn):
 try:
  v=fn();checks.append({'test':name,'result':'PASS','detail':v});print('PASS',name,v or '',flush=True)
 except Exception as e:
  failures.append(name);checks.append({'test':name,'result':'FAIL','detail':str(e)[:900]});print('FAIL',name,str(e)[:400],flush=True)
def c(p,s):p.locator(s).click(timeout=1800)
def shot(p,name):p.screenshot(path=str(OUT/(name+'.png')))
def load(b,w,h,**kwargs):
 p=b.new_page(viewport={'width':w,'height':h},**kwargs);p.set_default_timeout(1800);p.on('pageerror',lambda e:errors.append(str(e)));p.set_content(HTML);p.wait_for_function('!!window.__voiceDemo');return p
def state(p):return p.evaluate('window.__voiceDemo.state')
def hold(p):
 box=p.locator('#thumbDisc').bounding_box();assert box, 'mic unavailable';x=box['x']+box['width']/2;y=box['y']+box['height']/2
 p.mouse.move(x,y);p.mouse.down();p.wait_for_timeout(90);p.mouse.up()
def hit(p,sel,click=False):
 el=p.locator(sel);d=el.evaluate('''e=>{const r=e.getBoundingClientRect(),v=visualViewport;const x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);return {x,y,left:r.left,top:r.top,right:r.right,bottom:r.bottom,w:r.width,h:r.height,viewport:{left:v.offsetLeft,top:v.offsetTop,right:v.offsetLeft+v.width,bottom:v.offsetTop+v.height},hit:!!hit&&e.contains(hit)}}''');v=d['viewport'];assert d['w']>=40 and d['h']>=40 and d['left']>=v['left']-1 and d['top']>=v['top']-1 and d['right']<=v['right']+1 and d['bottom']<=v['bottom']+1 and d['hit'],(sel,d)
 if click:
  # ElementFromPoint already established the hit target; use coordinates, no auto-scroll.
  el.click(position={'x':d['w']/2,'y':d['h']/2},timeout=1500)
 return round(d['h'])
def close(p,id):hit(p,id,True)
def panel(p,root,closeid,scroll=True):
 r=p.locator(root);assert r.is_visible();hit(p,closeid)
 if scroll:
  body=r.locator('.r24-body');info=body.evaluate('''e=>{const a=e.clientHeight,b=e.scrollHeight;e.scrollTop=(b-a)/2;return [a,b,e.scrollTop]}''');hit(p,closeid);body.evaluate('e=>e.scrollTop=e.scrollHeight');hit(p,closeid)
 else:info=[]
 close(p,closeid);expect(r).not_to_be_visible();return info

def layout(p,tag):
 shell=p.locator('#shell').evaluate('''e=>{let r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,h:r.height,viewport:visualViewport.height,width:visualViewport.width,scroll:document.documentElement.scrollHeight,inner:innerHeight}}''');assert shell['h']<=shell['viewport']+1 and shell['bottom']<=shell['viewport']+1 and shell['scroll']<=shell['inner']+1,shell
 touch=p.locator('#toucharea').bounding_box();assert touch and touch['height']>=180,(tag,touch);return {'shell':round(shell['h']),'gesture':round(touch['height'])}

def settings_matrix(p,tag):
 result={};c(p,'#r24Settings');result['home']=panel(p,'#settings','#closeSettings');
 c(p,'#r24Settings');c(p,'#openService');c(p,'#asrMode');p.locator('#asrMode').select_option('company');p.locator('#asrUrl').fill('https://test.invalid/asr');result['ASR']=panel(p,'#serviceSheet','#closeService');
 c(p,'#r24Settings');c(p,'#openPipeline');p.locator('#processProfile').select_option('clean');p.locator('#aiPanel > details > summary').click();result['AI']=panel(p,'#pipelineSheet','#closePipeline');
 c(p,'#r24Settings');c(p,'#r24Lex');p.locator('#wordRules').fill('测试 => Test');p.locator('#processContext').fill('软件开发');result['lexicon']=panel(p,'#pipelineSheet','#closePipeline');
 c(p,'#r24Settings');c(p,'#r24Gesture');p.locator('.gesture-help summary').click();result['gesture']=panel(p,'#settings','#closeSettings');
 c(p,'#r24Settings');c(p,'#r24Devices');c(p,'#newDevice');result['devices']=panel(p,'#deviceSettings','#closeDevices');
 c(p,'#r24Settings');c(p,'#r24Devices');c(p,'#scanLAN');result['scan']=panel(p,'#scanDrawer','#closeScan');expect(p.locator('#deviceSettings')).not_to_be_visible();
 c(p,'#r24Settings');c(p,'#r24Advanced');c(p,'#openManual');hit(p,'#closeManual',True);expect(p.locator('#manual')).not_to_be_visible();
 c(p,'#more');c(p,'#openDocMenu');result['doc']=panel(p,'#docMenu','#closeDocMenu');
 c(p,'#more');c(p,'#r23Menu');hit(p,'#r23Dialog .r23-close',True);expect(p.locator('#r23Dialog')).not_to_be_visible();
 return result

def nav_test(p):
 c(p,'#r24Settings');c(p,'#openService');c(p,'#r24Back-serviceSheet');expect(p.locator('#settings')).to_be_visible();c(p,'#openPipeline');c(p,'#savePipeline');expect(p.locator('#settings')).to_be_visible();c(p,'#r24Devices');c(p,'#scanLAN');c(p,'#r24Back-scanDrawer');expect(p.locator('#deviceSettings')).to_be_visible();c(p,'#r24Back-deviceSettings');expect(p.locator('#settings')).to_be_visible();c(p,'#r24Gesture');c(p,'#r24SettingsBack');expect(p.locator('#openService')).to_be_visible();close(p,'#closeSettings');
 c(p,'#r24Settings');c(p,'#openService');p.locator('#asrMode').select_option('company');c(p,'#saveService');expect(p.locator('#serviceSheet .r24-validation')).to_be_visible();close(p,'#closeService');return 'back chain + validation error + direct close'

def keyboard_test(p):
 c(p,'#r24Settings');c(p,'#openService');p.locator('#asrMode').select_option('company');p.locator('#asrUrl').focus();p.set_viewport_size({'width':320,'height':250});p.wait_for_timeout(100);hit(p,'#closeService');hit(p,'#saveService');shot(p,'keyboard-short');close(p,'#closeService');p.set_viewport_size({'width':390,'height':844});return 'focused input; height reduced to 250px; close/save hit-tested'

def demo_flow(p):
 before=state(p);c(p,'#r24Demo');expect(p.locator('iframe')).to_be_visible();f=p.frame_locator('iframe');expect(f.locator('#r24One')).to_be_visible();shot(p,'demo-menu');c(f,'#r24One');expect(f.locator('#textView')).to_contain_text('这是一次语音输入示例。');shot(p,'demo-input');c(f,'#r24Demo');c(f,'#r24Review');expect(f.locator('#r23Dialog')).to_contain_text('待审阅');shot(p,'review');f.get_by_role('button',name='采用 AI 建议').click();expect(f.locator('#r23Dialog')).to_contain_text('已采用的文字');f.get_by_role('button',name='恢复文稿中的原文').click();expect(f.locator('#r23Dialog')).to_contain_text('当前文稿已恢复原文');f.get_by_role('button',name='恢复已采用结果').click();expect(f.locator('#r23Dialog')).to_contain_text('已采用的文字');
 c(f,'#r23Dialog .r23-close');c(f,'#r24Demo');c(f,'#r24Auto');expect(f.locator('#r23Dialog')).to_contain_text('已采用的文字');c(f,'#r23Dialog .r23-close');c(f,'#r24Demo');c(f,'#r24Send');expect(f.locator('#r23Dialog')).to_contain_text('模拟已送达');c(f,'#r23Dialog .r23-close');c(f,'#r24Demo');c(f,'#r24AsrFail');expect(f.locator('#r23Dialog')).to_contain_text('识别失败');c(f,'#r23Dialog .r23-close');c(f,'#r24Demo');c(f,'#r24DeliveryFail');expect(f.locator('#r23Dialog')).to_contain_text('待重试');f.get_by_role('button',name='重试原目标').click();expect(f.locator('#r23Dialog')).to_contain_text('模拟已送达');shot(p,'delivery-retried');c(p,'#r24Exit');assert state(p)==before,'normal data mutated by demo';
 c(p,'#r24Demo');expect(f.locator('#r24One')).to_be_visible();c(f,'#r24Six');expect(f.locator('.r23-row')).to_have_count(6,timeout=5000);shot(p,'six-segments');c(f,'#r23Dialog .r23-close');c(p,'#r24Restart');expect(f.locator('#r24One')).to_be_visible();c(p,'#r24Exit');assert state(p)==before;return 'one, review/apply/restore, auto, send, ASR fail, delivery retry, 6 segments, restart, exit, normal state unchanged'

with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for w,h in [(320,480),(320,568),(360,640),(390,844),(430,932),(480,760)]:
  tag=f'{w}x{h}';p=load(b,w,h);check('layout '+tag,lambda:layout(p,tag));shot(p,'home-'+tag)
  def first():
   t=time.monotonic();hold(p);assert state(p)['md'];return f'actual pointer input; automated elapsed {(time.monotonic()-t):.2f}s (not human time)'
  check('first input '+tag,first);shot(p,'input-'+tag)
  check('all sheets and close '+tag,lambda:settings_matrix(p,tag));
  if w==320 and h==480:
   c(p,'#r24Settings');shot(p,'settings-320x480');c(p,'#openPipeline');p.locator('#processProfile').select_option('clean');p.locator('#aiPanel > details > summary').click();p.locator('#pipelineSheet .r24-body').evaluate('e=>e.scrollTop=e.scrollHeight');shot(p,'ai-scroll-320x480');close(p,'#closePipeline')
  if w==390:
   check('navigation and visible errors',lambda:nav_test(p));check('keyboard-height approximation',lambda:keyboard_test(p))
   def six():
    before=state(p)['undoDepth'];[hold(p) for _ in range(5)];assert state(p)['undoDepth']==before+5;return '5 additional actual pointer recordings, original order'
   check('continuous pointer recording',six);check('isolated demo and failure recovery',lambda:demo_flow(p));
   def targets():
    p.get_by_role('tab',name='Mac A（模拟在线）').click();assert state(p)['target']==0;hold(p);p.wait_for_timeout(450);assert state(p)['deliveries'][-1]['status']=='sent';p.get_by_role('tab',name='本地文稿').click();assert state(p)['target']==-1;return 'remote mock receipt and return to local'
   check('target switch',targets)
  p.close()
 p=load(b,390,844);p.evaluate("document.documentElement.style.fontSize='22px'");check('large root font',lambda:settings_matrix(p,'large-font'));p.close()
 p=load(b,390,844,is_mobile=True,has_touch=True,device_scale_factor=2);check('touch settings',lambda:(p.locator('#r24Settings').tap(),hit(p,'#closeSettings'),p.locator('#closeSettings').tap()));
 def zoom():
  cd=p.context.new_cdp_session(p);cd.send('Emulation.setPageScaleFactor',{'pageScaleFactor':1.25});p.wait_for_timeout(120);p.locator('#r24Settings').tap();hit(p,'#closeSettings');hit(p,'#done');shot(p,'zoom-125');p.locator('#closeSettings').tap();return p.evaluate('({scale:visualViewport.scale,width:visualViewport.width,height:visualViewport.height})')
 check('mobile pinch scale 125%',zoom);p.close()
 p=b.new_page(viewport={'width':900,'height':700});p.on('pageerror',lambda e:errors.append(str(e)));p.set_content('<body style="margin:0;background:#ddd"><iframe id="host" style="position:absolute;left:500px;top:20px;width:320px;height:480px;border:0"></iframe></body>');p.locator('#host').evaluate('(e,s)=>e.srcdoc=s',HTML);f=p.frame_locator('#host');expect(f.locator('#r24Settings')).to_be_visible();
 def embed():
  c(f,'#r24Settings');hit(f,'#closeSettings');c(f,'#openPipeline');hit(f,'#closePipeline');shot(p,'embedded');close(f,'#closePipeline');expect(f.locator('#pipelineSheet')).not_to_be_visible();return '320×480 srcdoc within 900×700 host (not ChatGPT host)'
 check('embedded iframe',embed);p.close();b.close()
checks.append({'test':'JS page errors','result':'PASS' if not errors else 'FAIL','detail':errors});print('PAGE ERRORS',errors,flush=True)
result={'passed':sum(x['result']=='PASS' for x in checks),'failed':sum(x['result']=='FAIL' for x in checks),'results':checks};(OUT/'results.json').write_text(json.dumps(result,ensure_ascii=False,indent=2));print(result['passed'],result['failed'],flush=True)
if result['failed']:sys.exit(1)
