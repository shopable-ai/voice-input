from pathlib import Path
from playwright.sync_api import sync_playwright
import json
root = Path(__file__).resolve().parents[1]
s=(root/'voice-input.html').read_text()
def html(store={}):
 return '<script>window.__mockStore='+json.dumps(store,ensure_ascii=False)+';Object.defineProperty(window,"localStorage",{value:{getItem:k=>__mockStore[k]||null,setItem:(k,v)=>__mockStore[k]=v},configurable:true});</script>'+s
with sync_playwright() as p:
 b=p.chromium.launch()
 page=b.new_page(viewport={'width':390,'height':844},has_touch=True,device_scale_factor=1)
 errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(html());state=lambda:page.evaluate('__voiceDemo.state')
 split=page.locator('#splitter');doc=page.locator('.doc');voice=page.locator('.voice');body=page.locator('.body-wrap')
 def sizes():return [e.bounding_box()['height'] for e in [doc,voice,split,body]]
 def drag(delta):
  r=split.bounding_box();x=r['x']+r['width']*.5;y=r['y']+r['height']/2
  page.mouse.move(x,y);page.mouse.down();assert state()['splitResizing'] and not state()['active'];page.mouse.move(x,y+delta,steps=8);page.mouse.up();assert not state()['splitResizing']
 def select(i):page.locator('#tabs .tab').nth(i).click()
 assert split.is_hidden();select(0);d,v,h,total=sizes();assert h==24 and abs(d/(total-h)-.4)<.002 and abs(d+v+h-total)<1
 md=state()['md'];sent=len(state()['deliveries']);feedback=page.evaluate('__voiceDemo.feedback.length')
 drag(-150);a=sizes();assert a[0]<d-100 and a[1]>v+100
 drag(300);a=sizes();assert a[0]>d+100 and a[1]>=280
 ratio=state()['docRatio'];assert state()['md']==md and len(state()['deliveries'])==sent and page.evaluate('__voiceDemo.feedback.length')==feedback
 page.click('#full');assert split.is_hidden();page.click('#full');assert abs(state()['docRatio']-ratio)<1e-8 and abs(sizes()[0]-a[0])<1
 select(1);assert split.is_hidden() and state()['full'];page.click('#full');assert split.is_hidden();select(0);assert abs(sizes()[0]-a[0])<1
 store=page.evaluate('window.__mockStore');page.set_content(html(store));assert abs(state()['docRatio']-ratio)<1e-8 and abs(sizes()[0]-a[0])<1
 print('Mouse resize, default ratio, no recording/delivery, local/full/remote and reload persistence PASS',flush=True)
 # Touch drag uses actual CDP touch events and pointer capture.
 cdp=page.context.new_cdp_session(page);r=split.bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2
 cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y,'id':1}]});assert state()['splitResizing']
 cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':y-140,'id':1}]});cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});assert not state()['splitResizing'] and sizes()[0]<a[0]-100 and not state()['active']
 print('Real Chromium touch event drag and release PASS',flush=True)
 # Editing preserves unsaved content and selection; divider not part of recorder.
 page.click('#edit');page.fill('#editor','编辑中未保存的内容');drag(65);assert page.locator('#editor').input_value()=='编辑中未保存的内容' and page.locator('#editor').is_visible();page.click('#edit');assert state()['md']=='编辑中未保存的内容'
 prev=state()['docRatio'];r=split.bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2
 page.mouse.move(x,y);page.mouse.down();page.mouse.move(x,y-60,steps=4);page.keyboard.press('Escape');page.mouse.up();assert abs(state()['docRatio']-prev)<1e-8 and not state()['splitResizing']
 split.focus();page.keyboard.press('Home');assert sizes()[0]>=119;page.keyboard.press('End');assert sizes()[1]>=279;page.keyboard.press('Enter');assert state()['docRatio']==.4
 split.dblclick();assert state()['docRatio']==.4
 # During recording the splitter cannot adjust ratio or start separate recording.
 rr=page.locator('#toucharea').bounding_box();x=rr['x']+rr['width']*.3;y=rr['y']+rr['height']*.4;page.mouse.move(x,y);page.mouse.down();assert state()['active'] and split.get_attribute('aria-disabled')=='true';split.evaluate("e=>e.dispatchEvent(new PointerEvent('pointerdown',{pointerId:998,button:0,bubbles:true}))");assert not state()['splitResizing'];page.keyboard.press('Escape');page.mouse.up();assert not state()['active'] and split.get_attribute('aria-disabled')=='false'
 print('Editing retention, cancel rollback, keyboard/reset and recording lock PASS',flush=True)
 for w,h in [(320,568),(360,640),(390,844),(844,390)]:
  page.set_viewport_size({'width':w,'height':h});page.wait_for_timeout(80);split.focus();page.keyboard.press('Home');d,v,sh,total=sizes();assert d>0 and v>0 and abs(d+v+sh-total)<1 and page.locator('#svg').is_visible();page.keyboard.press('End');d,v,sh,total=sizes();assert v>=min(280,round((total-sh)*.58))-1 and d>0 and abs(d+v+sh-total)<1;assert page.locator('.shell').evaluate('(e)=>e.scrollWidth<=e.clientWidth');page.keyboard.press('Enter');assert state()['docRatio']==.4;print(f'{w}x{h}: min/max clamp and no pane overflow PASS',flush=True)
 assert not errors,errors;print('ALL SPLITTER TESTS PASS; JS errors:',errors,flush=True);b.close()
