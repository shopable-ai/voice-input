from playwright.sync_api import sync_playwright
from pathlib import Path
root = Path(__file__).resolve().parents[1]
s=(root/'voice-input.html').read_text()
with sync_playwright() as p:
 b=p.chromium.launch()
 page=b.new_page(viewport={'width':390,'height':844},device_scale_factor=1)
 errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
 page.set_content(s,wait_until='load')
 def state():return page.evaluate('__voiceDemo.state')
 def tab(i):page.locator('#tabs .tab').nth(i).click()
 def gesture(dx=0,dy=0):
  r=page.locator('#toucharea').bounding_box();x=r['x']+r['width']*.40;y=r['y']+r['height']*.48
  page.mouse.move(x,y);page.mouse.down();assert state()['active'];page.mouse.move(x+dx,y+dy);page.mouse.up();assert not state()['active']
 def inspect():return page.evaluate('''()=>{const r=e=>{const a=e.getBoundingClientRect();return {x:a.x,y:a.y,w:a.width,h:a.height}};const t=document.querySelector('#toucharea'),bar=document.querySelector('#voiceStatus'),preview=document.querySelector('#voicePreview'),rail=document.querySelector('#tabs'),pad=document.querySelector('#pad'),body=document.querySelector('.body-wrap');return {touch:r(t),bar:r(bar),preview:r(preview),rail:r(rail),pad:r(pad),body:r(body),bg:getComputedStyle(rail).backgroundColor,selectedBg:getComputedStyle(rail.querySelector('[aria-selected=true]')).backgroundColor}}''')
 def verify(mode,full):
  a=state();assert a['mode']==mode and a['full']==full,a;assert page.locator('.doc').is_hidden()==full
  i=inspect();assert i['touch']['w']==i['bar']['w'],i;assert i['bg']=='rgba(0, 0, 0, 0)' and i['selectedBg']!='rgba(0, 0, 0, 0)',i;assert page.locator('.body-wrap').evaluate('(e)=>getComputedStyle(e).flexDirection')=='column';assert page.locator('header').evaluate('(e)=>e.scrollWidth<=e.clientWidth')
  assert abs(i['bar']['y']+i['bar']['h']-i['body']['y']-i['body']['h'])<1,i
  short_split=not full and page.evaluate("matchMedia('(orientation:landscape) and (max-height:460px) and (min-width:480px)').matches")
  pad_bottom=i['bar']['y']+i['bar']['h'] if short_split else i['bar']['y']
  assert abs(pad_bottom-i['pad']['y']-i['pad']['h'])<1,i
  assert i['rail']['y']+i['rail']['h']<=i['bar']['y'],i
  assert i['preview']['x']==i['touch']['x']+12 and i['preview']['w']==i['touch']['w']-24,i
  assert i['rail']['y']+i['rail']['h']<=i['preview']['y'] or i['preview']['y']+i['preview']['h']<=i['rail']['y'],i
  assert i['preview']['y']+i['preview']['h']<i['bar']['y'],i
  if full: assert i['touch']['h']>=i['body']['h']-3,i
  return i
 verify('remote',True);assert state()['target']==0 and len(state()['deliveries'])==0
 assert page.locator('#send').is_hidden();assert page.locator('.doc-tools').is_hidden();assert page.locator('#recordStatus').is_hidden();md0=state()['md'];gesture();a=state();assert a['md']==md0 and len(a['deliveries'])==1 and a['deliveries'][0]['name']=='Mac A' and a['deliveries'][0]['status']=='sent';assert page.locator('#voiceHint').inner_text()=='模拟已发送至 Mac A';print('remote automatic sends segment only PASS',flush=True)
 tab(2);verify('remote',True);gesture(-40,-40);a=state();assert a['deliveries'][-1]['name']=='Mac B' and a['deliveries'][-1]['text'].startswith('- ');assert a['md']==md0
 n=len(a['deliveries']);gesture(0,-50);assert len(state()['deliveries'])==n;print('target switch, format, cancel PASS',flush=True)
 tab(0);i=verify('local',False);assert .59<i['touch']['h']/(i['body']['h']-page.locator('#splitter').bounding_box()['height'])<.61,i
 assert page.locator('header #undo svg').is_visible() and page.locator('header #edit svg').is_visible() and page.locator('header #copy svg').is_visible();assert page.locator('.doc-head').count()==0;gesture();a=state();assert a['md']!=md0 and len(a['deliveries'])==n;localmd=a['md']
 page.click('#full');verify('local',True);gesture();assert len(state()['deliveries'])==n;localmd=state()['md'];page.click('#full');verify('local',False);print('local split/full and no send PASS',flush=True)
 page.click('#edit');page.fill('#editor','我的本地文稿');tab(1);verify('remote',True);assert state()['md']=='我的本地文稿' and len(state()['deliveries'])==n
 tab(3);verify('remote',True);gesture();a=state();r=a['deliveries'][-1];assert r['name']=='Windows' and r['status']=='pending';assert a['md']=='我的本地文稿';rid=r['id'];n=len(a['deliveries']);tab(2);assert state()['deliveries'][-1]['status']=='pending';page.click('#more');page.click('#send');assert page.locator('.delivery-row.pending').count()==1;page.click('.delivery-row.pending button');assert state()['deliveries'][-1]['status']=='pending';page.click('#closeDelivery');print('offline retention, no retarget and draft editor save PASS',flush=True)
 # Check wrapping with the offline demo target before reconnecting it.
 page.set_viewport_size({'width':320,'height':568});tab(3)
 page.evaluate("document.documentElement.style.fontSize='200%'")
 enlarged=inspect();r=enlarged['pad'];x=r['x']+r['w']/2;y=r['y']+r['h']/2
 page.mouse.move(x,y);page.mouse.down();page.mouse.move(x-90,y)
 assert page.locator('#releaseAction').inner_text()=='松手保留待发送'
 assert page.locator('.gesture-summary').evaluate('e=>e.scrollWidth<=e.clientWidth')
 assert enlarged['bar']==inspect()['bar'] and enlarged['pad']==inspect()['pad']
 page.keyboard.press('Escape');page.mouse.up();page.evaluate("document.documentElement.style.fontSize=''")
 page.set_viewport_size({'width':390,'height':844});tab(2)
 print('200% text wraps the offline release action without moving the gesture area PASS',flush=True)
 # Make Windows mock online without changing the selected input target.
 page.click('#more');page.click('#openDevices');page.locator('#deviceList .device-row button').nth(2).click();page.fill('#deviceAddr','192.168.1.120:8088');page.locator('#demoOnline').evaluate('e=>e.checked=true');page.click('#saveDevice');page.click('#closeDevices');assert state()['target']==1;page.click('#more');page.click('#send');page.click('.delivery-row.pending button');a=state();assert len(a['deliveries'])==n and a['deliveries'][-1]['id']==rid and a['deliveries'][-1]['status']=='sent';page.click('#closeDelivery');print('retry same ID same target PASS',flush=True)
 # Explicit send whole local document, no change to current selection.
 page.click('#more');page.click('#openDocMenu');page.click('#openDraftSend');page.select_option('#draftTarget',state()['devices'][0]['id']);page.click('#confirmDraftSend');a=state();assert a['deliveries'][-1]['kind']=='draft' and a['deliveries'][-1]['text']==a['md'] and a['target']==1;page.click('#closeDelivery');print('explicit full draft send PASS',flush=True)
 for w,h in [(390,844),(360,640),(320,568),(844,390)]:
  page.set_viewport_size({'width':w,'height':h});tab(0);i=verify('local',False);tab(1);i=verify('remote',True)
  # The upper transcript and lower format toast stay distinct throughout the gesture.
  touch=i['touch'];x=touch['x']+touch['w']/2;y=touch['y']+touch['h']/2
  prior_state=state();page.mouse.move(x,y);page.mouse.down()
  assert state()['active'] and page.locator('#voicePreview #recordStatus').is_visible()
  transcript=page.locator('#voicePreview #tempText')
  original_text=transcript.inner_text()
  assert original_text and page.locator('#gestureState').is_visible()
  assert page.locator('#voiceStatus #releaseAction').inner_text()=='松手发送本段'
  assert page.locator('#voicePreview #candidate, #voiceStatus #tempText, .doc #candidate').count()==0
  assert page.locator('#openFormats').is_hidden()
  page.mouse.move(x+90,y)
  assert page.locator('#candidate').inner_text()=='四级标题 H4'
  assert page.locator('#gestureDirection').inner_text()=='→'
  assert page.locator('#gestureTier').inner_text()=='远档'
  assert transcript.inner_text()==original_text and state()['md']==prior_state['md']
  assert page.locator('.gesture-summary').evaluate('e=>e.scrollWidth<=e.clientWidth')
  assert inspect()['touch']==touch and inspect()['bar']==i['bar'] and inspect()['preview']==i['preview']
  assert page.locator('#tabs .tab:disabled').count()==4
  page.keyboard.press('Escape');page.mouse.up()
  assert not state()['active'] and state()['deliveries']==prior_state['deliveries']
  assert page.locator('#voiceHint').inner_text()=='已取消本段' and transcript.is_hidden()
  assert page.locator('#gestureState').is_hidden()
  assert page.locator('#openFormats').is_visible() and inspect()['bar']==i['bar']
  print('upper transcript and separate bottom gesture toast',w,h,'PASS',flush=True)
 for w,h in [(667,375),(844,390)]:
  page.set_viewport_size({'width':w,'height':h});tab(0)
  page.evaluate("document.documentElement.style.fontSize='200%'")
  verify('local',False)
  size=page.locator('.direction-labels text').first.evaluate("e=>parseFloat(getComputedStyle(e).fontSize)*e.getScreenCTM().a")
  assert size>=11, (w,h,size)
  r=page.locator('#pad').bounding_box();x=r['x']+r['width']/2;y=r['y']+r['height']/2
  page.mouse.move(x,y);page.mouse.down();page.mouse.move(x-90,y)
  assert page.locator('#candidate').inner_text()=='一级标题 H1'
  action=page.locator('#releaseAction').bounding_box();toast_box=page.locator('#gestureState').bounding_box()
  assert action['y']+action['height']<=toast_box['y']+toast_box['height']<=h-8, (w,h,action,toast_box)
  page.keyboard.press('Escape');page.mouse.up()
  page.evaluate("document.documentElement.style.fontSize=''")
 page.set_viewport_size({'width':390,'height':844});tab(1);page.click('#foldTop');assert page.locator('#tabs .tab:visible').count()==0;page.click('#foldTop');assert page.locator('#layout').count()==0;verify('remote',True);print('collapse/fixed vertical layout PASS',flush=True)
 # Remove all mock devices using visible settings, including final one. 
 page.click('#more');page.click('#openDevices');
 for _ in range(3):page.locator('#deviceList .device-row button').first.click();page.click('#deleteDevice')
 page.click('#closeDevices');a=state();assert len(a['devices'])==0 and a['target']==-1;verify('local',False);page.click('#full');verify('local',True);gesture();assert state()['md']!='我的本地文稿';print('zero paired devices, local full gesture PASS',flush=True)
 # Actual joystick pointer tracking and cancel without insertion.
 r=page.locator('#toucharea').bounding_box();x=r['x']+r['width']*.35;y=r['y']+r['height']*.45;before=state()['md'];page.mouse.move(x,y);page.mouse.down();assert page.locator('#tracking').is_hidden();origin=page.locator('#thumb').get_attribute('transform');page.mouse.move(x+55,y+12);after=page.locator('#thumb').get_attribute('transform');assert origin!=after;assert page.locator('.guide').evaluate('(e)=>getComputedStyle(e).visibility')=='visible';assert page.locator('.guide').evaluate('(e)=>getComputedStyle(e).opacity')=='1';page.keyboard.press('Escape');page.mouse.up();assert state()['md']==before and page.locator('#tracking').is_hidden();print('physical joystick moves with real pointer, cancels safely PASS',flush=True)
 # Original direction map, near/far feedback, manual format
 for dx,dy,f in [(0,0,'plain'),(45,0,'h3'),(90,0,'h4'),(-45,0,'h2'),(-90,0,'h1'),(0,-45,'cancel'),(-40,-40,'list'),(40,-40,'todo'),(-40,40,'quote'),(40,40,'bold'),(0,50,'nl'),(0,110,'nn')]:assert page.evaluate('([x,y])=>__voiceDemo.classify(x,y)',[dx,dy])==f
 assert page.evaluate("__voiceDemo.classify(70,0,'h4')")=='h4' and page.evaluate("__voiceDemo.classify(65,0,'h4')")=='h3'
 assert page.locator('.stick-knob').is_visible() and page.locator('#svg text').count()==11 and page.locator('#candidate').is_hidden()
 page.click('#openFormats');page.locator('#manualFormat-h2').check();page.click('#apply');assert '## ' in state()['md'];print('12 gesture directions, hysteresis, manual format PASS',flush=True)
 # Holding or cancelling while reading a long draft preserves the current reading position.
 page.click('#full');page.click('#edit')
 long_draft='\n'.join(f'测试段落 {i}' for i in range(70));page.fill('#editor',long_draft);page.click('#edit')
 text_view=page.locator('#textView');text_view.evaluate('e=>{e.scrollTop=120}')
 r=page.locator('#pad').bounding_box();page.mouse.move(r['x']+r['width']/2,r['y']+r['height']/2);page.mouse.down()
 assert state()['active'] and text_view.evaluate('e=>e.scrollTop')==120
 page.keyboard.press('Escape');page.mouse.up()
 assert state()['md']==long_draft and text_view.evaluate('e=>e.scrollTop')==120
 print('long draft keeps scroll position during hold and cancellation PASS',flush=True)
 # Simulated discovery and explicit use from zero devices.
 page.click('#tabs .add');page.click('#scanLAN');assert page.locator('#scanResults .scan-result').count()==4;page.locator('#scanResults .scan-result button').first.click();page.click('#saveDevice');page.click('#closeDevices');verify('remote',True);assert len(state()['devices'])==1 and state()['devices'][0]['name']=='Mac 主控机';print('LAN discovery and explicit selection PASS',flush=True)
 assert not errors,errors;print('ALL PASS; JS errors:',errors,flush=True);b.close()
