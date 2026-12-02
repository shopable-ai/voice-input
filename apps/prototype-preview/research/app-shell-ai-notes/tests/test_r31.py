from pathlib import Path
from playwright.sync_api import sync_playwright
import json, hashlib, os
root=Path(__file__).resolve().parent
if not (root/'mobile-preview.html').is_file(): root=root.parent
output=Path(os.environ.get('VI_R31_EVIDENCE_DIR',str(Path(__file__).resolve().parent/'r31-evidence')))
output.mkdir(parents=True,exist_ok=True)
results=[]
def check(name,fn):
 try: fn(); results.append({'id':name,'result':'PASS'})
 except Exception as e: results.append({'id':name,'result':'FAIL','error':str(e)[:500]})
def eq(a,b): assert a==b,(a,b)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 ctx=browser.new_context(viewport={'width':390,'height':844},reduced_motion='reduce');m=ctx.new_page();errors=[];m.on('pageerror',lambda err:errors.append(str(err)));m.set_default_timeout(2500)
 transport='controlled set_content + shared storage adapter; direct localhost navigation blocked'
 state={}
 def load(page,name):
  page.set_content('<html><body></body></html>')
  page.evaluate('''data=>{const s={...data};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>s[k]??null,setItem:(k,v)=>{s[k]=String(v)},removeItem:k=>delete s[k]}});window.__demoStorage=s}''',state)
  page.set_content((root/name).read_text(),wait_until='domcontentloaded')
 def capture(page):
  state.update(page.evaluate('window.__demoStorage'))
 def reload(page,name):
  capture(page);load(page,name)
 load(m,'mobile-preview.html')
 def screenshot(page,name): page.screenshot(path=str(output/name),timeout=3000)
 def press(page,dx=0,dy=0):
  pad=page.locator('#pad').bounding_box();x=pad['x']+pad['width']/2;y=pad['y']+pad['height']/2
  page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+dx,y+dy);page.mouse.up()
 def drawer():
  m.locator('#menu').click();r=m.locator('dialog').bounding_box();assert abs(r['width']-288.6)<1.5,r;screenshot(m,'drawer.png');m.keyboard.press('Escape');assert not m.locator('dialog').is_visible()
 check('mobile-home-drawer',drawer)
 check('mobile-home-screenshot',lambda:screenshot(m,'mobile.png'))
 def local():
  m.locator('#voiceText').fill('当前文稿');press(m);press(m,-90,0);m.wait_for_timeout(1000);s=m.locator('#voiceText').input_value();assert '第 1 段' in s and '# 第 2 段' in s and s.index('第 1 段')<s.index('第 2 段'),s
  reload(m,'mobile-preview.html');assert '第 2 段' in m.locator('#voiceText').input_value()
 check('local-order-reload',local)
 def computer():
  m.get_by_role('button',name='Mac',exact=True).click();press(m);m.wait_for_timeout(950);assert '模拟投递成功' in m.locator('#feedback').inner_text();assert '第 3 段' in m.locator('#voiceText').input_value();screenshot(m,'computer.png');m.get_by_role('button',name='本地',exact=True).click();assert '第 3 段' not in m.locator('#voiceText').input_value()
 check('computer-no-draft-write',computer)
 def fault(state):
  m.get_by_role('button',name='Mac',exact=True).click();m.locator('#menu').click();m.get_by_role('button',name='⚙  设置').click();m.locator('dialog select').select_option(state);m.get_by_role('button',name='完成',exact=True).click();press(m);m.wait_for_timeout(950);assert m.locator('#recover').is_visible();m.locator('#recover').click();m.get_by_role('button',name='核对结果（模拟已投递）' if state=='unknown' else '重试明确未投递').click();assert not m.locator('#recover').is_visible()
 check('known-failure-retry',lambda:fault('failed'));check('unknown-query-not-retry',lambda:fault('unknown'))
 def targetfreeze():
  m.get_by_role('button',name='Mac',exact=True).click();pad=m.locator('#pad').bounding_box();m.mouse.move(pad['x']+40,pad['y']+50);m.mouse.down();assert m.locator('#menu').is_disabled() and m.get_by_role('button',name='Windows',exact=True).is_disabled();m.mouse.up();m.get_by_role('button',name='Windows',exact=True).click();m.wait_for_timeout(1000);assert 'Mac' in m.locator('#feedback').inner_text()
 check('capture-gate-frozen-target',targetfreeze)
 def promote():
  m.get_by_role('button',name='本地',exact=True).click();m.locator('#draftSave').click();m.get_by_role('button',name='保存副本（模拟）').click();assert '模拟文档已创建' in m.locator('#feedback').inner_text();m.locator('#menu').click();m.get_by_role('button',name='▤  我的文档').click();m.get_by_role('button',name='打开演示文档').click();assert m.get_by_role('button',name='当前文稿',exact=True).is_visible();screenshot(m,'mobile-docs.png')
 check('explicit-doc-promotion',promote)
 w=ctx.new_page();w.on('pageerror',lambda err:errors.append(str(err)));w.set_default_timeout(2500);w.set_viewport_size({'width':1280,'height':800});capture(m);load(w,'web-preview.html')
 def web():
  w.get_by_role('button',name='＋ 新建').click();w.get_by_label('文档标题').fill('测试文档');w.get_by_label('Markdown 正文').fill('# 测试\n\n\n正文  ');w.wait_for_timeout(650);assert '模拟已保存' in w.locator('#docStatus').inner_text();w.get_by_role('button',name='预览',exact=True).click();assert w.locator('.preview h1').inner_text()=='测试';w.get_by_role('button',name='AI 优化').click();assert w.locator('#candidate').is_visible();w.get_by_role('button',name='采用',exact=True).click();w.get_by_role('button',name='编辑',exact=True).click();assert w.get_by_label('Markdown 正文').input_value()=='# 测试\n\n正文';screenshot(w,'web.png');reload(w,'web-preview.html');assert w.get_by_label('文档标题').input_value()=='测试文档'
 check('web-create-autosave-preview-ai-reload',web)
 def websearch():
  w.get_by_label('搜索文档').fill('不存在的');assert w.get_by_text('没有匹配文档').is_visible();w.get_by_label('搜索文档').fill('测试');assert w.get_by_role('button',name='测试文档',exact=True).is_visible();w.get_by_role('button',name='☰').click();assert not w.locator('.sidebar').is_visible();w.get_by_role('button',name='☰').click();assert w.locator('.sidebar').is_visible()
 check('web-search-focus',websearch)
 def dims():
  for width in (320,360,390,430,480):
   m.set_viewport_size({'width':width,'height':740});load(m,'mobile-preview.html');m.locator('#menu').click();r=m.locator('dialog').bounding_box();assert abs(r['width']-min(width*.74,320))<1.5,(width,r);m.keyboard.press('Escape');assert m.evaluate('document.documentElement.scrollWidth<=innerWidth')
  for width in (390,768,1024,1440):
   w.set_viewport_size({'width':width,'height':800});assert w.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
 check('responsive-9-widths',dims)
 check('no-pageerrors',lambda:eq(errors,[]));browser.close()
result={'transport':transport,'results':results,'hashes':{n:hashlib.sha1(b'blob '+str(len((root/n).read_bytes())).encode()+b'\0'+(root/n).read_bytes()).hexdigest() for n in ['mobile-preview.html','web-preview.html']}}
(output/'r31-results.json').write_text(json.dumps(result,ensure_ascii=False,indent=2));print(json.dumps(result,ensure_ascii=False,indent=2))

if any(r['result']!='PASS' for r in results): raise SystemExit(1)
