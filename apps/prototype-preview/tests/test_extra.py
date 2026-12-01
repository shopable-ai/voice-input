from playwright.sync_api import sync_playwright
from pathlib import Path
import json
root = Path(__file__).resolve().parents[1]
s=(root/'voice-input.html').read_text()
with sync_playwright() as p:
 b=p.chromium.launch()
 page=b.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(s,wait_until='load');page.locator('#tabs .tab').first.click();page.click('#full')
 for dx,dy,f in [(0,0,'plain'),(45,0,'h3'),(90,0,'h4'),(-45,0,'h2'),(-90,0,'h1'),(0,-45,'cancel'),(-40,-40,'list'),(40,-40,'todo'),(-40,40,'quote'),(40,40,'bold'),(0,50,'nl'),(0,110,'nn')]:
  r=page.locator('#toucharea').bounding_box();x=r['x']+r['width']*.40;y=r['y']+r['height']*.47;before=page.evaluate('__voiceDemo.state.md');page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+dx,y+dy);assert page.evaluate('__voiceDemo.state.format')==f,(f,page.evaluate('__voiceDemo.state.format'));assert page.locator('.guide').evaluate('(e)=>getComputedStyle(e).visibility')=='visible';page.mouse.up();after=page.evaluate('__voiceDemo.state.md');assert (before==after)==(f=='cancel'),f
 print('All 12 actual pointer release actions, visible static guide, and cancel preservation PASS')
 page.click('#more');assert page.locator('#menu button:visible').count()==3;page.keyboard.press('Escape');assert page.locator('#menu').is_hidden();print('Three-entry menu and Escape dismissal PASS')
 page.click('#full');page.click('#edit');assert page.locator('#edit').get_attribute('aria-label')=='保存编辑';page.fill('#editor','测试编辑');page.click('#edit');assert page.evaluate('__voiceDemo.state.md')=='测试编辑';assert page.locator('#edit').get_attribute('aria-label')=='编辑文稿';print('Icon editor save toggle PASS')
 # Synthetic 18 device list in otherwise unmodified demo (for scroll verification only).
 sample="[{name:'Mac A',online:true},{name:'Mac B',online:true},{name:'Windows',online:false}]"
 many=json.dumps([dict(name='电脑 '+str(i+1)+' · 测试长设备名称',online=i%2==0) for i in range(18)],ensure_ascii=False)
 assert sample in s
 page=b.new_page(viewport={'width':320,'height':568});page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(s.replace(sample,many,1),wait_until='load')
 assert page.locator('#tabs .tab').count()==19
 assert page.locator('#deviceTabList').evaluate('(e)=>e.scrollHeight>e.clientHeight')
 page.locator('#deviceTabList').evaluate('(e)=>e.scrollTop=e.scrollHeight');page.locator('#tabs .tab').last.click();assert page.evaluate('__voiceDemo.state.target')==17
 page.click('#foldTop');assert page.locator('#tabs .tab:visible').count()==0;page.click('#foldTop');assert page.locator('#tabs .add').is_visible();print('18-device long-name list, scroll, target selection, fold PASS')
 assert not errors,errors;b.close()
