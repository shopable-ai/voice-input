import sys, os, json, time
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
html=Path(sys.argv[1]).read_text();out=Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True)
errors=[];results=[]
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 p=b.new_page(viewport={'width':1240,'height':1000});p.on('pageerror',lambda e:errors.append(str(e)))
 p.set_content(html,wait_until='load');phone=p.frame_locator('#phone')
 def check(name,fn):
  try: detail=fn();results.append({'name':name,'result':'PASS','detail':detail});print('PASS',name,detail,flush=True)
  except Exception as e: results.append({'name':name,'result':'FAIL','detail':str(e)});print('FAIL',name,e,flush=True)
 def wait_text(id,pattern):expect(p.locator(id)).to_contain_text(pattern,timeout=7000)
 def reset():
  p.locator('#reset').click();wait_text('#target','本地文稿');expect(phone.locator('#thumbDisc')).to_be_visible(timeout=6000)
 def case(name):reset();p.locator(f'[data-case={name}]').click()
 def frame():return p.locator('#phone').element_handle().content_frame()
 def boxes():return frame().eval_on_selector_all('#tabs .tab,#tabs .add','a=>a.map(e=>{let r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})')
 def hold():
  q=phone.locator('#thumbDisc').bounding_box();p.mouse.move(q['x']+q['width']/2,q['y']+q['height']/2);p.mouse.down();p.wait_for_timeout(350)
 def release():p.mouse.up();p.wait_for_timeout(350)
 def boundary():
  wait_text('#target','本地文稿');assert frame().evaluate('typeof window.__voiceR23')=='undefined';assert frame().evaluate('document.querySelectorAll("#r24Demo,#r24Examples,.r24-demo-dialog").length')==0
  # Opaque sandbox cannot read or write the parent origin storage.
  assert frame().evaluate('(()=>{try{localStorage.getItem("voice-gesture-demo-r2");return false}catch(e){return e.name==="SecurityError"}})()');return 'sandbox storage denied; no product test buttons'
 check('boundary',boundary)
 p.screenshot(path=str(out/'lab-home.png'))
 def motion(mode):
  reset();p.locator(f'[name=policy][value={mode}]').check();p.locator('#device').click();wait_text('#target','Mac A');p.wait_for_timeout(300)
  before=boxes();hold();during=boxes();assert before==during,(before,during); wait_text('#status','录音中');
  if mode!='current':wait_text('#status','已淡出');assert frame().eval_on_selector('#tabs .tab','e=>Number(getComputedStyle(e).opacity)')<.01
  if mode=='focus':p.screenshot(path=str(out/'lab-recording.png'))
  release();after=boxes();assert before==after,(before,after)
  if mode=='focus':
   wait_text('#status','已淡出');assert phone.locator('#foldTop').get_attribute('aria-expanded')=='false';phone.locator('#foldTop').click();wait_text('#status','正常显示');assert before==boxes();p.screenshot(path=str(out/'lab-expanded.png'))
  else:wait_text('#status','正常显示')
  return 'all device rectangles unchanged; '+mode
 for mode in ['focus','restore','current']:check('motion '+mode,lambda m=mode:motion(m))
 for size in ['320x480','360x640','430x932']:
  p.locator('#size').select_option(size);check('motion focus '+size,lambda:motion('focus'))
 p.locator('#size').select_option('390x844')
 def one():case('one');wait_text('#counts','已写入 1');expect(phone.locator('#textView')).to_contain_text('这是一次语音输入示例。');return 'local draft'
 check('one',one)
 def six():case('six');wait_text('#counts','待审阅 6');expect(phone.locator('#r23Dialog')).to_be_visible();p.screenshot(path=str(out/'lab-six.png'));return 'six review rows'
 check('six',six)
 def review():case('review');wait_text('#counts','待审阅 1');expect(phone.get_by_role('button',name='采用 AI 建议')).to_be_visible();p.screenshot(path=str(out/'lab-review.png'));phone.get_by_role('button',name='采用 AI 建议').click();wait_text('#counts','已写入 1');return 'manual adoption'
 check('review',review)
 def auto():case('auto');wait_text('#counts','已写入 1');expect(phone.get_by_role('button',name='恢复文稿中的原文',exact=False)).to_be_visible();phone.get_by_role('button',name='恢复文稿中的原文',exact=False).click();expect(phone.locator('#r23Dialog')).to_contain_text('当前文稿已恢复原文');return 'auto adoption + restore'
 check('auto',auto)
 def send():case('send');wait_text('#counts','模拟送达 1');wait_text('#counts','已送达 1');return 'simulated receipt'
 check('send',send)
 def asrfail():case('asrFail');wait_text('#counts','识别失败 1');expect(phone.locator('#r23Dialog')).to_contain_text('识别失败');return 'no empty document'
 check('asr failure',asrfail)
 def deliveryfail():case('deliveryFail');wait_text('#counts','投递失败 1');phone.get_by_role('button',name='重试原目标').click();wait_text('#counts','模拟送达 1');return 'retry original target'
 check('delivery failure',deliveryfail)
 check('page errors',lambda: 'none' if not errors else (_ for _ in ()).throw(AssertionError(errors)))
 b.close()
(out/'results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2));sys.exit(any(x['result']=='FAIL' for x in results))
