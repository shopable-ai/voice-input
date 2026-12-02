"""Focused R2.4 product boundary and integrated device overlay regression."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import json, sys, os
html=Path(sys.argv[1]).read_text();out=Path(sys.argv[2]);out.mkdir(exist_ok=True,parents=True)
assert all(x not in html for x in ('r24Demo','r24Examples','r24Source','__VOICE_R24_DEMO__','体验示例'))
results=[]; errors=[]
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for w,h in [(320,480),(320,568),(390,844),(430,932)]:
  p=b.new_page(viewport={'width':w,'height':h});p.on('pageerror',lambda e:errors.append(str(e)));p.set_content(html);p.wait_for_function('!!window.__voiceDemo');p.set_default_timeout(2000)
  assert p.locator('header button:not([hidden])').evaluate_all('a=>a.map(e=>e.id)')==['edit','copy','full','more','foldTop']
  for full in (False,True):
   if full:p.locator('#full').click()
   # Actual mouse down / up, stable device geometry and DOM identity; no test controls.
   p.evaluate('''()=>{window.tabRefs=[...document.querySelectorAll('#tabs,#tabs button,#foldTop')];window.tabBoxes=()=>window.tabRefs.map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]});window.sameTabs=()=>window.tabRefs.every((e,i)=>e===[...document.querySelectorAll('#tabs,#tabs button,#foldTop')][i]);}''')
   box=p.locator('#thumbDisc').bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']/2
   before=p.evaluate('window.tabBoxes()');p.mouse.move(x,y);p.mouse.down();p.wait_for_timeout(100);assert p.evaluate('window.__voiceDemo.state.active');during=p.evaluate('window.tabBoxes()');assert p.evaluate('window.sameTabs()');assert p.locator('#tabs').evaluate('e=>getComputedStyle(e).zIndex')=='1';p.mouse.up();p.wait_for_timeout(100);after=p.evaluate('window.tabBoxes()');assert p.evaluate('window.sameTabs()');assert before==during==after,(w,h,full,before,during,after)
   results.append({'viewport':[w,h],'full':full,'max_device_rect_delta_css_px':0,'same_device_nodes':True});
  p.locator('#full').click();p.locator('#more').click();expect(p.locator('#openSettings')).to_be_visible();p.locator('#openSettings').click();expect(p.locator('#closeSettings')).to_be_visible();p.locator('#closeSettings').click();expect(p.locator('#settings')).not_to_be_visible();p.close()
 b.close()
assert not errors,errors
(out/'boundary.json').write_text(json.dumps({'passed':len(results),'page_errors':errors,'results':results},ensure_ascii=False,indent=2)+'\n')
print('PASS',len(results),'overlay + product-boundary cases, zero page errors')
