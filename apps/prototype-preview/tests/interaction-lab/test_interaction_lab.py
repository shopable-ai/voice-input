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
 def case(name):
  p.locator('#scenesTab').click()
  if not p.locator('#labLegacy').evaluate('e=>e.open'):p.locator('#labLegacy summary').click()
  group={'one':0,'normal':0,'live':0,'async':1,'six':1,'review':2,'auto':2,'uncertain':2,'repairFail':2,'send':3,'asrFail':3,'deliveryFail':3}[name]
  p.locator('#groups button').nth(group).click()
  p.locator(f'[data-case={name}]').click()
  p.locator('#run').click()
  wait_text('#runState','运行：')
 def frame():return p.locator('#phone').element_handle().content_frame()
 def boxes():return frame().eval_on_selector_all('#tabs .tab,#tabs .add','a=>a.map(e=>{let r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})')
 def hold():
  phone.locator('#thumbDisc').scroll_into_view_if_needed();q=phone.locator('#thumbDisc').bounding_box();p.mouse.move(q['x']+q['width']/2,q['y']+q['height']/2);p.mouse.down();p.wait_for_timeout(350)
 def release():p.mouse.up();p.wait_for_timeout(350)
 def boundary():
  wait_text('#target','本地文稿');assert frame().evaluate('typeof window.__voiceR23')=='undefined';assert frame().evaluate('document.querySelectorAll("#r24Demo,#r24Examples,.r24-demo-dialog").length')==0
  # Opaque sandbox cannot read or write the parent origin storage.
  assert frame().evaluate('(()=>{try{localStorage.getItem("voice-gesture-demo-r2");return false}catch(e){return e.name==="SecurityError"}})()');return 'sandbox storage denied; no product test buttons'
 check('boundary',boundary)
 p.screenshot(path=str(out/'lab-home.png'))
 def motion(mode):
  reset();p.locator('#policyTab').click();p.locator(f'[name=policy][value={mode}]').check();p.locator('#device').click();wait_text('#target','Mac A');p.wait_for_timeout(300)
  before=boxes();frame().evaluate("window.__labNodes=Array.from(document.querySelectorAll('#tabs .tab,#tabs .add'))")
  hold();during=boxes();assert before==during,(before,during);wait_text('#status','录音中')
  expect(phone.locator('#state')).to_have_text('Mac A')
  if mode!='current':wait_text('#status','已淡出');assert frame().eval_on_selector('#tabs .tab','e=>Number(getComputedStyle(e).opacity)')<.01
  if mode=='focus':p.screenshot(path=str(out/'lab-recording.png'))
  release();after=boxes();assert before==after,(before,after)
  if mode=='focus':
   wait_text('#status','已淡出');assert phone.locator('#foldTop').get_attribute('aria-expanded')=='false';phone.locator('#foldTop').click();wait_text('#status','正常显示');assert before==boxes();p.screenshot(path=str(out/'lab-expanded.png'))
  else:wait_text('#status','正常显示')
  # Repeat the same gesture after the first release (and explicit C expansion).
  hold();wait_text('#status','录音中');assert boxes()==before
  if mode!='current':wait_text('#status','已淡出')
  release();assert boxes()==before
  wait_text('#status','已淡出' if mode=='focus' else '正常显示')
  expect(phone.locator('#state')).to_have_text('Mac A')
  assert frame().evaluate("Array.from(document.querySelectorAll('#tabs .tab,#tabs .add')).every((e,i)=>e===window.__labNodes[i])")
  return 'two gestures: rectangles, node identity and target unchanged; '+mode
 for mode in ['focus','restore','current']:check('motion '+mode,lambda m=mode:motion(m))
 def cancel_motion(mode):
  reset();p.locator('#policyTab').click();p.locator(f'[name=policy][value={mode}]').check();p.locator('#device').click();wait_text('#target','Mac A')
  before=boxes();frame().evaluate("document.querySelector('#toucharea').addEventListener('pointerdown',e=>window.__labPointer=e.pointerId,{capture:true,once:true})")
  hold();wait_text('#status','录音中')
  frame().evaluate("document.querySelector('#toucharea').dispatchEvent(new PointerEvent('pointercancel',{pointerId:window.__labPointer,bubbles:true,isPrimary:true}))")
  release();wait_text('#status','未录音');wait_text('#counts','语音段 0');assert boxes()==before
  wait_text('#status','已淡出' if mode=='focus' else '正常显示');expect(phone.locator('#state')).to_have_text('Mac A')
  return 'pointercancel: no segment, same rectangles and target'
 for mode in ['current','restore','focus']:check('cancel '+mode,lambda m=mode:cancel_motion(m))
 def folded():
  reset();p.locator('#policyTab').click();p.locator('[name=policy][value=restore]').check();p.locator('#device').click();wait_text('#target','Mac A')
  phone.locator('#foldTop').click();wait_text('#status','已收起');hold();release();wait_text('#status','已收起')
  expect(phone.locator('#foldTop')).to_have_attribute('aria-expanded','false');return 'B restores previously folded state'
 check('restore folded state',folded)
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
 def asrfail():
  case('asrFail');wait_text('#counts','识别失败 1');expect(phone.locator('#r23Dialog')).to_contain_text('识别失败')
  assert '模拟识别失败' not in phone.locator('#textView').inner_text()
  p.once('dialog',lambda d:d.accept());phone.get_by_role('button',name='取消该段').click();wait_text('#counts','已取消 1')
  phone.get_by_role('button',name='关闭语音段').click();hold();release();wait_text('#counts','已写入 1')
  return 'failure writes no empty text; cancel and record again'
 check('asr failure',asrfail)
 def deliveryfail():case('deliveryFail');wait_text('#counts','投递失败 1');phone.get_by_role('button',name='重试原目标').click();wait_text('#counts','模拟送达 1');return 'retry original target'
 check('delivery failure',deliveryfail)
 def normal():
  case('normal');wait_text('#counts','已写入 3')
  t=phone.locator('#textView').inner_text()
  assert t.index('先连接手机')<t.index('然后打开语音输入')<t.index('最后检查文稿')
  return 'three normal segments in order'
 check('normal sequence',normal)
 def async_order():
  case('async');wait_text('#counts','等待前段 1')
  assert '第二段' not in phone.locator('#textView').inner_text()
  wait_text('#counts','已写入 2');t=phone.locator('#textView').inner_text()
  assert t.index('第一段')<t.index('第二段')
  return 'later row ready first, commits in sequence'
 check('async order',async_order)
 def live():
  case('live');wait_text('#counts','修复中 1')
  hold();wait_text('#status','录音中');release()
  wait_text('#counts','语音段 2')
  return 'new gesture accepted during prior repair'
 check('live input',live)
 def uncertain():
  case('uncertain');wait_text('#counts','待审阅 1')
  assert '已写入 1' not in p.locator('#counts').inner_text()
  expect(phone.locator('#r23Dialog')).to_contain_text('三峡')
  return 'ambiguity not auto applied'
 check('uncertain',uncertain)
 def repair_fail():
  case('repairFail');wait_text('#counts','待审阅 1')
  phone.get_by_role('button',name='采用原文',exact=True).click();wait_text('#counts','已写入 1')
  expect(phone.locator('#r23Dialog')).to_contain_text('先先检查语音服务')
  return 'original survives simulated AI failure'
 check('repair failure',repair_fail)
 def selection():
  reset();p.locator('#scenesTab').click()
  if not p.locator('#labLegacy').evaluate('e=>e.open'):p.locator('#labLegacy summary').click()
  p.locator('#groups button').nth(2).click()
  p.locator('[data-case=review]').click()
  assert p.locator('[data-case=review]').evaluate('e=>document.activeElement===e')
  wait_text('#caseTitle','术语');wait_text('#expected','Kubernetis')
  wait_text('#counts','语音段 0');return 'selection is non-mutating, instructions before run'
 check('scenario guidance',selection)
 def embedded():
  p.set_viewport_size({'width':350,'height':760});p.locator('#size').select_option('430x932')
  assert p.locator('#phone').evaluate('e=>e.clientWidth')==430
  assert p.locator('.frameWrap').evaluate('e=>e.scrollWidth>e.clientWidth')
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
  p.screenshot(path=str(out/'lab-narrow.png'))
  p.set_viewport_size({'width':1240,'height':1000});p.locator('#size').select_option('390x844')
  return 'fixed phone viewport, narrow wrapper scroll only'
 check('embedded narrow width',embedded)
 check('page errors',lambda: 'none' if not errors else (_ for _ in ()).throw(AssertionError(errors)))
 b.close()
(out/'results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2));sys.exit(any(x['result']=='FAIL' for x in results))
