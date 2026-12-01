from playwright.sync_api import sync_playwright
from pathlib import Path
root = Path(__file__).resolve().parents[1]
s=(root/'voice-input.html').read_text().replace('<script>','<script>window.__VOICE_DEV__=true;</script><script>',1)
with sync_playwright() as p:
 b=p.chromium.launch()
 page=b.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(s,wait_until='load')
 state=lambda:page.evaluate('__voiceDemo.state')
 def settings():
  page.click('#more');page.click('#openSettings')
 def pipeline():
  settings();page.click('#openPipeline')
 def save():
  page.click('#savePipeline')
 def set_sample(t):
  if not page.locator('#settings').is_visible():settings()
  page.locator('.demo-details summary').click() if not page.locator('.demo-details').get_attribute('open')=='' else None
  # open attr can be empty; robust via JS only when necessary
  if not page.locator('#sample').is_visible():page.locator('.demo-details summary').click()
  page.fill('#sample',t);page.click('#done')
 def gesture(dx=0,dy=0):
  r=page.locator('#toucharea').bounding_box();x=r['x']+r['width']*.40;y=r['y']+r['height']*.48
  page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+dx,y+dy);page.mouse.up()
 pipeline();assert page.locator('#processProfile').input_value()=='raw';page.select_option('#processProfile','rules');page.fill('#testInput','嗯，马克当。');page.click('#tryPipeline');assert '嗯，Markdown。' in page.locator('#processResult').inner_text();save();set_sample('马克当');gesture(-45,0);a=state();assert a['deliveries'][-1]['text']=='## Markdown\n' and a['lastProcess']['raw']=='马克当',a
 print('Personal dictionary runs before formatting and remote auto-delivery; raw preserved PASS')
 pipeline();page.select_option('#processProfile','clean');page.fill('#testInput','嗯，文档格式是马克 当。');page.click('#tryPipeline');t=page.locator('#processResult').inner_text();assert '最终采用：嗯，文档格式是马克 当。' in t and 'AI 模拟建议：文档格式是 Markdown。' in t,t;page.check('#aiConsent');page.click('#tryPipeline');t=page.locator('#processResult').inner_text();assert '最终采用：文档格式是 Markdown。' in t,t;save();set_sample('嗯，文档格式是马克 当。');gesture();a=state();assert a['deliveries'][-1]['text']=='文档格式是 Markdown。' and a['lastProcess']['status']=='simulated-applied',a
 print('One mock AI stage, default no auto-adoption, explicit opt-in before delivery PASS')
 pipeline();page.check('#simulateFailure');page.fill('#testInput','马克当');page.click('#tryPipeline');assert '模拟 AI 处理失败' in page.locator('#processResult').inner_text();save();set_sample('马克当');gesture();a=state();assert a['deliveries'][-1]['text']=='Markdown' and a['lastProcess']['status']=='fallback';print('Mock AI failure falls back to deterministic local result; one delivery PASS')
 pipeline();page.uncheck('#simulateFailure');page.fill('#testInput','访问 https://马克当.com 123');page.click('#tryPipeline');assert '最终采用：访问 https://马克当.com 123' in page.locator('#processResult').inner_text() and '保护内容' in page.locator('#processResult').inner_text();page.fill('#wordRules','bad');page.click('#savePipeline');assert page.locator('#pipelineSheet').is_visible();assert '格式无效' in page.locator('#processResult').inner_text();page.fill('#wordRules','马克当 => Markdown\n马克当 => Markdown2');page.click('#savePipeline');assert '重复' in page.locator('#processResult').inner_text();page.fill('#wordRules','马克当 => Markdown');save();set_sample('嗯，文档格式是马克 当。');n=len(state()['deliveries']);gesture(0,-45);assert len(state()['deliveries'])==n;print('Protected content, invalid/duplicate rule rejection, cancellation no processing delivery PASS')
 # Verify no more than one write; local mode uses same processing and copy unsaved text via clipboard test double.
 page.locator('#tabs .tab').first.click();settings();set_sample('嗯，文档格式是马克 当。');n=len(state()['deliveries']);gesture();a=state();assert '文档格式是 Markdown。' in a['md'] and len(a['deliveries'])==n
 page.click('#edit');page.fill('#editor','尚未保存的编辑内容');page.evaluate("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>window.__copied=t}})");assert page.locator('#copy').is_enabled();page.click('#copy');assert page.evaluate('window.__copied')=='尚未保存的编辑内容';assert state()['md']!='尚未保存的编辑内容';page.click('#edit');assert state()['md']=='尚未保存的编辑内容';print('Local processing and unsaved editor copy payload (clipboard stub) PASS')
 page.click('#more');assert page.locator('#send').is_hidden();page.click('#openSettings');page.locator('.demo-details summary').click() if not page.locator('#devDeliveries').is_visible() else None;page.click('#devDeliveries');assert page.locator('#deliveryTitle').inner_text()=='模拟投递日志';assert page.locator('.delivery-row').count()==n;page.click('#closeDelivery');print('Successful delivery logs developer-only, not main menu PASS')
 assert not errors,errors;print('ALL PIPELINE TESTS PASS; JS errors:',errors);b.close()
