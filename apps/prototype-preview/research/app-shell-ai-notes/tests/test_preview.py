from pathlib import Path
from playwright.sync_api import sync_playwright
import threading,http.server,socketserver,json,time
ROOT=Path(__file__).resolve().parent
if ROOT.name=='tests': ROOT=ROOT.parent
class Handler(http.server.SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(ROOT),**kw)
 def log_message(self,*a):pass
# Browser navigation blocked by policy: use authored in-memory HTML and injected storage adapter.
url='https://voice-notes.test/'
results=[];errors=[]
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);ctx=browser.new_context(viewport={'width':390,'height':844},reduced_motion='reduce');m=ctx.new_page();m.on('pageerror',lambda e:errors.append(str(e)))
 shared={}
 def mount(p,mode):
  # Simulated storage adapter uses one Python dictionary across both pages. The browser localStorage implementation is NOT under test.
  if not getattr(p,'_bridge_set',False):
   p.expose_binding('readBridge',lambda src:dict(shared));p._bridge_set=True
  # Use a synchronous in-page storage shim; flush page snapshots to the shared test fixture before changing clients.
  import re
  html=(ROOT/(mode+'-preview.html')).read_text();data=json.dumps(shared,ensure_ascii=False).replace('<','\\u003c')
  shim='<script>var __fixture='+data+';Object.defineProperty(window,"localStorage",{configurable:true,value:{getItem:k=>Object.prototype.hasOwnProperty.call(__fixture,k)?__fixture[k]:null,setItem:(k,v)=>{__fixture[k]=String(v)},removeItem:k=>delete __fixture[k]}});</script>'
  p.set_content(html.replace('<script>\n\'use strict\';',shim+'<script>\n\'use strict\';'))
 def collect(p):shared.update(p.evaluate('window.__fixture'))
 def sync_fixture(p):p.evaluate('(data)=>Object.assign(window.__fixture,data)',shared)
 mount(m,'mobile')
 for w in [320,360,390,430,480]:
  m.set_viewport_size({'width':w,'height':844});m.get_by_role('button',name='打开主导航').click();m.wait_for_timeout(100)
  a=m.locator('#app').bounding_box();d=m.locator('.drawer').bounding_box();inner=m.locator('#app').evaluate('(e)=>e.clientWidth');assert abs(d['width']-min(inner*.74,320))<1.1,(w,d,inner);assert m.evaluate('document.documentElement.scrollWidth<=innerWidth');m.screenshot(path=str(ROOT/f'mobile-drawer-{w}.png'));m.keyboard.press('Escape');m.wait_for_timeout(100);assert m.locator('#overlay').is_hidden();assert m.get_by_role('button',name='打开主导航').evaluate('e=>e===document.activeElement');results.append({'test':f'drawer-{w}','width':round(d['width'],2),'pass':True})
 m.set_viewport_size({'width':390,'height':844});m.screenshot(path=str(ROOT/'mobile-voice.png'))
 # simulate pending voice A; navigate B before result
 board=m.locator('#voiceboard');box=board.bounding_box();m.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2);m.mouse.down();assert m.get_by_role('button',name='打开主导航').is_disabled();m.mouse.up();m.get_by_role('button',name='打开主导航').click();m.get_by_role('button',name='产品讨论纪要',exact=True).click();m.wait_for_timeout(100);m.wait_for_timeout(1900);assert '模拟修复' not in m.get_by_label('Markdown 正文').input_value();assert m.evaluate("JSON.parse(localStorage.getItem('voice-notes-r3-demo-mobile')).docs.find(d=>d.id==='local-draft').body.includes('模拟修复')");results.append({'test':'voice-bound-to-original-document','pass':True});m.screenshot(path=str(ROOT/'mobile-editor.png'))
 m.get_by_role('button',name='‹ 文档列表').click();m.get_by_role('button',name='＋ 文档').click();m.get_by_label('文档标题').fill('验收笔记');m.get_by_label('Markdown 正文').fill('# 验收\n马克当');m.get_by_role('button',name='保存',exact=True).click();m.get_by_role('button',name='☆ 收藏').click();m.get_by_role('button',name='预览',exact=True).click();assert m.locator('.editor h2').inner_text()=='验收';m.get_by_role('button',name='版本',exact=True).click();assert m.get_by_role('button',name='恢复',exact=True).count()>0;m.get_by_role('button',name='源文',exact=True).click();m.get_by_role('button',name='删除',exact=True).click();m.get_by_role('button',name='确认移至回收站').click();m.wait_for_timeout(80);m.locator('.doc').filter(has_text='验收笔记').click();m.get_by_role('button',name='恢复文档').click();assert m.get_by_label('文档标题').input_value()=='验收笔记';results.append({'test':'create-edit-star-preview-history-trash-restore','pass':True})
 m.get_by_role('button',name='‹ 文档列表').click();m.get_by_label('搜索文档').fill('验收笔记');assert m.locator('.doc').count()==1;m.screenshot(path=str(ROOT/'mobile-docs.png'));m.locator('.doc').click();
 def setup(p,is_mobile):
  if is_mobile:p.get_by_role('button',name='打开主导航').click();p.get_by_role('button',name='设置',exact=False).last.click()
  else:p.get_by_role('button',name='设置',exact=True).click()
  p.get_by_label('启用模拟同步（无上传）').check();p.get_by_role('button',name='关闭窗口').click();p.wait_for_timeout(100)
 setup(m,True);m.get_by_role('button',name='同步',exact=True).click();assert '模拟同步成功' in m.locator('#status').inner_text()
 w=ctx.new_page();w.on('pageerror',lambda e:errors.append(str(e)));w.set_viewport_size({'width':1440,'height':900});collect(m);mount(w,'web');setup(w,False);w.get_by_role('button',name='同步',exact=True).click();w.get_by_label('搜索文档').fill('验收笔记');w.locator('.doc').click();assert w.get_by_label('Markdown 正文').input_value()=='# 验收\n马克当';w.get_by_role('button',name='AI 修复（模拟）').click();w.get_by_role('button',name='采用候选').click();assert 'Markdown' in w.get_by_label('Markdown 正文').input_value();w.get_by_role('button',name='同步',exact=True).click();collect(w);sync_fixture(m);m.get_by_role('button',name='同步',exact=True).click();assert 'Markdown' in m.get_by_label('Markdown 正文').input_value();results.append({'test':'two-client-mock-sync-and-AI-candidate','pass':True});w.screenshot(path=str(ROOT/'web-editor.png'))
 # conflict: local write offline, other client changes then sync
 m.get_by_role('button',name='打开主导航').click();m.get_by_role('button',name='⚙  设置').click();m.get_by_label('模拟在线').uncheck();m.get_by_role('button',name='关闭窗口').click();m.wait_for_timeout(100);m.get_by_label('Markdown 正文').fill('本地离线修改');m.get_by_role('button',name='保存',exact=True).click();m.get_by_role('button',name='同步',exact=True).click();assert '离线' in m.locator('#status').inner_text();w.get_by_label('Markdown 正文').fill('网页新版本');w.get_by_role('button',name='保存',exact=True).click();w.get_by_role('button',name='同步',exact=True).click();collect(w);sync_fixture(m);m.get_by_role('button',name='打开主导航').click();m.get_by_role('button',name='⚙  设置').click();m.get_by_label('模拟在线').check();m.get_by_role('button',name='关闭窗口').click();m.wait_for_timeout(100);m.get_by_role('button',name='同步',exact=True).click();assert '冲突' in m.locator('#status').inner_text();m.screenshot(path=str(ROOT/'mobile-conflict.png'));m.get_by_role('button',name='保留本地为副本，并获取远端').click();assert m.get_by_label('Markdown 正文').input_value()=='本地离线修改';assert m.evaluate("JSON.parse(localStorage.getItem('voice-notes-r3-demo-mobile')).docs.some(d=>d.body==='网页新版本')");results.append({'test':'offline-conflict-preserves-both','pass':True})
 # forced save failure retains text and retry
 m.get_by_role('button',name='打开主导航').click();m.get_by_role('button',name='⚙  设置').click();m.get_by_role('button',name='下一次本地写入失败').click();m.wait_for_timeout(100);m.get_by_label('Markdown 正文').fill('保存失败仍保留');m.wait_for_timeout(550);assert '保存失败' in m.locator('#status').inner_text();assert m.get_by_label('Markdown 正文').input_value()=='保存失败仍保留';m.get_by_role('button',name='保存',exact=True).click();collect(m);m.close();m=ctx.new_page();m.set_viewport_size({'width':390,'height':844});m.on('pageerror',lambda e:errors.append(str(e)));mount(m,'mobile');m.get_by_role('button',name='打开主导航').click();m.locator('.drawer').get_by_role('button',name='我的文档',exact=True).click();m.wait_for_timeout(100);m.locator('.doc').filter(has_text='冲突副本').click();assert m.get_by_label('Markdown 正文').input_value()=='保存失败仍保留';results.append({'test':'write-failure-retry-refresh','pass':True})
 for width in [1280,1024,768,390]:
  w.set_viewport_size({'width':width,'height':900});assert w.evaluate('document.documentElement.scrollWidth<=innerWidth');results.append({'test':f'web-no-overflow-{width}','pass':True})
 assert not errors,errors
 browser.close()
(ROOT/'results.json').write_text(json.dumps({'results':results,'pageErrors':errors,'boundary':'set_content + in-memory storage adapter, no real browser navigation or localStorage persistence'},ensure_ascii=False,indent=2));print(json.dumps(results,ensure_ascii=False))
