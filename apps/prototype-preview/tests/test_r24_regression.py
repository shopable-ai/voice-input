"""Supplemental UI exploration and legacy state invariants; real Chromium, mock services."""
from playwright.sync_api import sync_playwright, expect
from pathlib import Path
import sys,time,json,os
html=Path(sys.argv[1]).read_text();out=Path(sys.argv[2]);out.mkdir(exist_ok=True,parents=True)
res=[]
def report(n,fn):
 try: v=fn();res.append({'test':n,'result':'PASS','detail':v});print('PASS',n,v,flush=True)
 except Exception as e:res.append({'test':n,'result':'FAIL','detail':str(e)});print('FAIL',n,str(e),flush=True)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox']);errors=[]
 def page(dev=False,w=390,h=844):
  p=b.new_page(viewport={'width':w,'height':h});p.set_default_timeout(2500);p.on('pageerror',lambda e:errors.append(str(e)));p.set_content(html.replace('<head>','<head><script>window.__VOICE_DEV__=true</script>',1) if dev else html);p.wait_for_function('!!window.__voiceDemo');return p
 def state(p):return p.evaluate('window.__voiceDemo.state')
 def rows(p):return p.evaluate('window.__voiceR23.rows')
 def gesture(p,dx=0,dy=0):
  r=p.locator('#thumbDisc').bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2;p.mouse.move(x,y);p.mouse.down();p.mouse.move(x+dx,y+dy,steps=5);p.mouse.up()
 def explore():
  p=page();t=time.monotonic();p.screenshot(path=str(out/'explore-first-view.png'))
  # Coordinates selected from the rendered 390×844 screenshot, not programmatic control IDs.
  p.mouse.move(195,622);p.mouse.down();p.wait_for_timeout(120);p.mouse.up();assert '支持多台电脑快速切换' in state(p)['md'];p.mouse.click(314,29);expect(p.get_by_role('button',name='语音识别',exact=False)).to_be_visible();p.mouse.click(356,29);p.mouse.click(254,29);expect(p.get_by_text('独立体验',exact=True)).to_be_visible();p.screenshot(path=str(out/'explore-example.png'))
  f=p.frame_locator('iframe');f.get_by_role('button',name='输入一段',exact=False).click();expect(f.locator('#textView')).to_contain_text('这是一次语音输入示例。');p.get_by_role('button',name='退出体验').click();assert '这是一次语音输入示例' not in state(p)['md'];p.close();return f'visual-coordinate exploration; {time.monotonic()-t:.2f}s machine elapsed; NOT participant study'
 report('simulated first-user exploration',explore)
 def formats():
  p=page();gesture(p,-95,0);assert state(p)['md'].startswith('# '),state(p)['md'];gesture(p,90,0);assert '#### ' in state(p)['md'];before=p.locator('#toucharea').bounding_box()['height'];r=p.locator('#splitter').bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2;p.mouse.move(x,y);p.mouse.down();p.mouse.move(x,y-50,steps=6);p.mouse.up();after=p.locator('#toucharea').bounding_box()['height'];assert after>before+20,(before,after);p.close();return {'gesture_before':before,'gesture_after_split':after,'left_far':'H1','right_far':'H4'}
 report('direction gestures and splitter',formats)
 def order():
  p=page(True);p.evaluate('window.__voiceR23.scenario()');p.wait_for_function('window.__voiceR23.rows.length===6 && window.__voiceR23.rows.every(x=>x.state==="review")',timeout=6500);rs=rows(p);md0=state(p)['md'];p.evaluate('(id)=>window.__voiceR23.open(id)',rs[1]['id']);p.get_by_role('button',name='采用 AI 建议').click();assert rows(p)[1]['state']=='ready' and state(p)['md']==md0; p.locator('#r23Back').click();p.locator('.r23-row').filter(has_text='#1 ·').click();p.get_by_role('button',name='采用 AI 建议').click();assert [r['state'] for r in rows(p)[:2]]==['local','local'];
  for r in rows(p)[2:]:
   p.evaluate('(id)=>window.__voiceR23.open(id)',r['id']);p.get_by_role('button',name='采用原文',exact=True).click();
  rs=rows(p);assert all(x['state']=='local' for x in rs);assert all(x['rawText'] for x in rs);assert all(x['anchor'] for x in rs);assert [x['anchor']['start'] for x in rs]==sorted(x['anchor']['start'] for x in rs);assert len({x['id'] for x in rs})==6; p.screenshot(path=str(out/'ordered-six.png'));p.close();return '6 IDs; later segment waits; all 6 original texts retained; ordered document anchors'
 report('six overlapping segments and ordered adoption',order)
 def receipt():
  p=page(True);p.get_by_role('tab',name='Mac A（模拟在线）').click();p.evaluate('window.__voiceR23.setNext({deliveryFail:true})');gesture(p);gesture(p);p.wait_for_function('window.__voiceR23.rows[0]?.state==="deliveryFailed"');rs=rows(p);assert rs[1]['state']=='ready';assert not state(p)['deliveries'];p.get_by_role('tab',name='Mac B（模拟在线）').click();gesture(p);p.wait_for_function('window.__voiceR23.rows[2]?.state==="sent"');p.evaluate('(id)=>window.__voiceR23.open(id)',rs[0]['id']);p.get_by_role('button',name='重试原目标').click();p.wait_for_function('window.__voiceR23.rows.every(x=>x.state==="sent")');ds=state(p)['deliveries'];assert len(ds)==3 and len({r['id'] for r in ds})==3; assert [d['id'] for d in ds if d['name']=='Mac A']==[r['id'] for r in rs];p.close();return '3 unique mock receipts, original target preserved, independent B, A order maintained'
 report('failed delivery target/order/dedup',receipt)
 def documents():
  p=page();gesture(p);p.locator('#more').click();p.locator('#openDocMenu').click();p.locator('#openDraftSend').click();expect(p.locator('#deliverySheet')).to_be_visible();p.locator('#r24Back-deliverySheet').click();expect(p.locator('#docMenu')).to_be_visible();p.locator('#closeDocMenu').click();p.locator('#more').click();p.locator('#r23Menu').click();p.get_by_role('button',name='主动全文优化…').click();expect(p.get_by_text('全文优化',exact=True)).to_be_visible();p.locator('#r23Back').click();expect(p.get_by_text('语音段',exact=True)).to_be_visible();p.locator('#r23Dialog .r23-close').click();p.close();return 'delivery subpage back, document management, full-text preview back/close'
 report('document and full-text navigation',documents)
 b.close();res.append({'test':'supplemental page errors','result':'PASS' if not errors else 'FAIL','detail':errors})
(out/'regression.json').write_text(json.dumps(res,ensure_ascii=False,indent=2));print('total',sum(r['result']=='PASS' for r in res),sum(r['result']=='FAIL' for r in res),flush=True)
if any(r['result']=='FAIL' for r in res):sys.exit(1)
