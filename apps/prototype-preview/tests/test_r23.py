"""R2.3 browser regression, runs the canonical HTML, never live ASR/model/receiver.
python apps/prototype-preview/tests/test_r23.py
"""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from preview_fixture import seed_recording_preview
import json, os
EVIDENCE=Path(os.environ.get('R23_EVIDENCE','/tmp/voice-input-r23-evidence'))
EVIDENCE.mkdir(parents=True,exist_ok=True)
ROOT = Path(__file__).resolve().parents[1]
URL = (ROOT / 'voice-input.html').as_uri() + '?dev=1'
def gesture(page, dx=0, dy=0):
    r = page.locator('#toucharea').bounding_box()
    x = r['x'] + r['width'] * .40
    y = r['y'] + r['height'] * .48
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x+dx,y+dy)
    page.mouse.up()
def queue(page): return page.evaluate('window.__voiceR23.rows')
def state(page): return page.evaluate('window.__voiceDemo.state')
def wait_state(page, seq, name):
    page.wait_for_function('([seq,name])=>window.__voiceR23.rows.some(s=>s.seq===seq&&s.state===name)',arg=[seq,name],timeout=10000)
def open_queue(page):
    if not page.locator('#r23Dialog').is_visible():
        page.locator('#settingsButton').click()
        page.locator('#openPreferences').click()
        details=page.locator('#settingsPreferences .demo-details')
        if details.get_attribute('open') is None:
            details.locator('summary').click()
        page.locator('#r23Menu').click()
def row(page, seq):
    item=next(s for s in queue(page) if s['seq']==seq)
    page.locator('#r23Dialog [data-segment="'+item['id']+'"]').click()
def button(page, text):
    return page.locator('#r23Dialog').get_by_role('button',name=text,exact=True)
def back(page): button(page,'‹ 所有语音段').click()
def close(page): page.locator('#r23Dialog').get_by_role('button',name='关闭语音段').click()
def configure(page, profile, auto=False):
    page.locator('#settingsButton').click();page.locator('#openPipeline').click()
    page.select_option('#processProfile',profile)
    if auto:
        if not page.locator('#aiServiceMode').is_visible():page.locator('#aiServiceConfig summary').click()
        page.select_option('#aiServiceMode','custom')
        page.fill('#aiServiceUrl','https://model.example.test/v1/chat/completions')
        page.fill('#aiModelId','simulated-test')
        if not page.locator('#cloudConsent').is_visible():page.locator('#pipelineDetails > summary').click()
        page.check('#cloudConsent');page.check('#autoApply')
    elif profile in ('clean', 'ai'):
        if not page.locator('#autoApply').is_visible():page.locator('#pipelineDetails > summary').click()
        if page.locator('#autoApply').is_visible():page.uncheck('#autoApply')
    page.locator('#savePipeline').click()
    page.locator('#closeSettings').click()
def sample(page, text):
    page.locator('#settingsButton').click();page.locator('#openPreferences').click()
    if not page.locator('#sample').is_visible():page.locator('.demo-details summary').click()
    page.fill('#sample',text);page.locator('#done').click()
def start_fixture(page, scenario):
    page.evaluate('(x)=>window.__voiceR23.setNext(x)',scenario)
def select_target(page,index):
    if page.locator('#deviceTabList').is_hidden():page.locator('#foldTop').click()
    page.locator('#deviceTabList .tab').nth(index).click()
with sync_playwright() as p:
    b=p.chromium.launch()
    # Actual browser widths + real pointer gestures; keyboard resize is simulated, not native IME.
    for w,h in [(320,568),(360,640),(390,844),(430,932)]:
        ctx=b.new_context(viewport={'width':w,'height':h},has_touch=True,is_mobile=True)
        page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        seed_recording_preview(page)
        page.goto(URL)
        page.get_by_role('tab',name='本地文稿').click()
        original=page.locator('#toucharea').bounding_box()
        page.screenshot(path=EVIDENCE/f'home-{w}.png')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),w
        gesture(page)
        assert len(queue(page))==1 and queue(page)[0]['state']=='local',(w,queue(page))
        open_queue(page);row(page,1)
        expect(page.get_by_text('原始转写',exact=True)).to_be_visible()
        assert page.locator('#r23Dialog').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
        page.screenshot(path=EVIDENCE/f'review-{w}.png')
        close(page)
        # A delayed final stays in the voice status area without resizing the gesture surface.
        start_fixture(page,{'asr':3500});gesture(page)
        expect(page.locator('#voiceHint')).to_contain_text('模拟转写中')
        assert page.locator('#toucharea').bounding_box()==original
        open_queue(page);expect(page.locator('#r23Dialog')).to_be_visible()
        page.keyboard.press('Escape');expect(page.locator('#r23Dialog')).to_be_hidden()
        page.screenshot(path=EVIDENCE/f'pending-{w}.png')
        assert not errors,(w,errors)
        ctx.close();print('PASS responsive canonical HTML / raw gesture / review / unchanged gesture area',w,h)
    ctx=b.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True)
    page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('dialog',lambda d:d.accept())
    seed_recording_preview(page, devices=[{'name': name, 'online': True} for name in ('Mac A', 'Mac B', 'Windows')])
    page.goto(URL);page.get_by_role('tab',name='本地文稿').click();before=state(page)['md']
    open_queue(page);page.locator('#r23Dialog .r23-dev summary').click()
    button(page,'连续 6 段 · 乱序/失败/审阅').click()
    wait_state(page,2,'review')
    page.screenshot(path=EVIDENCE/'queue-multiple.png')
    row(page,2);page.screenshot(path=EVIDENCE/'review-diff.png');button(page,'采用 AI 建议').click();wait_state(page,2,'ready')
    assert state(page)['md']==before
    back(page);wait_state(page,1,'review');row(page,1);button(page,'采用原文').click()
    wait_state(page,1,'local');wait_state(page,2,'local')
    assert state(page)['md'].index(queue(page)[0]['rawText'])<state(page)['md'].index(queue(page)[1]['finalText'])
    back(page);row(page,3);expect(page.locator('#r23Dialog').get_by_text('模拟 AI 处理失败',exact=False)).to_be_visible();button(page,'采用词库').click()
    back(page);row(page,4);expect(page.get_by_text('需确认「三峡」',exact=False)).to_be_visible()
    page.locator('#r23Edit').fill('这里的专业术语暂时保留原文。');button(page,'确认手动编辑').click()
    back(page);row(page,5);button(page,'采用原文').click()
    back(page);row(page,6);button(page,'采用原文').click()
    assert all(s['state']=='local' for s in queue(page)),queue(page)
    back(page);row(page,2);frozen=queue(page)[1]['finalText'];button(page,'恢复文稿中的原文').click()
    assert queue(page)[1]['finalText']==frozen and queue(page)[1]['rawText'] in state(page)['md']
    button(page,'恢复已采用结果').click();assert frozen in state(page)['md'] and queue(page)[1]['restoration'] is None
    close(page);print('PASS six segments / out-of-order / explicit review / ambiguity / original restoration')
    # Delayed final / cancel current gesture / late AI after early raw commit.
    configure(page,'clean');sample(page,'嗯，先先检查 Markdown。')
    start_fixture(page,{'asr':1500,'repair':1600});gesture(page)
    assert queue(page)[-1]['state']=='asr'
    gesture(page,0,-55);assert len(queue(page))==7
    wait_state(page,7,'repair');open_queue(page);row(page,7);button(page,'采用原文').click();close(page)
    page.wait_for_timeout(1800);assert queue(page)[-1]['state']=='local' and queue(page)[-1]['choice']=='raw'
    print('PASS ASR late, late AI cannot overwrite, cancel current')
    # Authorization, long text and keyboard viewport simulation.
    configure(page,'clean',True);sample(page,'嗯，先先检查 React Native。');gesture(page);wait_state(page,8,'local')
    assert queue(page)[-1]['choice']=='ai'
    configure(page,'clean',False);sample(page,'需要保留 API v2 的 timeout=30s。'+'中文技术术语。'*80);gesture(page);wait_state(page,9,'review')
    open_queue(page);row(page,9)
    page.locator('#r23Edit').focus();page.set_viewport_size({'width':390,'height':470})
    page.screenshot(path=EVIDENCE/'review-short-viewport.png')
    assert page.locator('#r23Dialog').evaluate('(e)=>e.getBoundingClientRect().bottom<=innerHeight+1')
    page.locator('#r23Edit').fill('保留原文');button(page,'采用原文').click();close(page)
    page.set_viewport_size({'width':390,'height':844});print('PASS independent auto-adopt / disabled review / long text / keyboard-like viewport')
    # Remote failure and retry, target freeze, no repeated receipt.
    configure(page,'raw');select_target(page,1);sample(page,'第一段电脑消息')
    start_fixture(page,{'deliveryFail':True,'send':400});gesture(page);gesture(page)
    wait_state(page,10,'deliveryFailed');assert queue(page)[-1]['state']=='ready'
    select_target(page,2);assert queue(page)[-2]['dest']['id']!=state(page)['devices'][state(page)['target']]['id']
    open_queue(page);row(page,10);button(page,'重试原目标').click();wait_state(page,10,'sent');wait_state(page,11,'sent')
    assert len([r for r in state(page)['deliveries'] if r['id'] in [s['id'] for s in queue(page)[-2:]]])==2
    close(page)
    select_target(page,3);start_fixture(page,{'asr':3500});gesture(page)
    open_queue(page)
    dev=page.locator('#r23Dialog .r23-dev')
    if dev.get_attribute('open') is None:dev.locator('summary').click()
    button(page,'切换当前电脑模拟在线').click();wait_state(page,12,'deliveryFailed')
    row(page,12)
    expect(page.get_by_text('已保留本段文字 · 原电脑未连接',exact=True)).to_be_visible()
    expect(button(page,'重试原目标')).to_have_count(0)
    button(page,'取消该段').click();close(page)
    print('PASS remote failure / offline / stable target retry / exactly one simulated receipt each')
    select_target(page,0);page.locator('#edit').click();page.fill('#editor','嗯，先先检查 Markdown。');page.locator('#edit').click()
    n=len(state(page)['deliveries']);open_queue(page);button(page,'主动全文优化…').click();button(page,'采用到本地文稿').click()
    assert state(page)['md']=='先检查 Markdown。' and len(state(page)['deliveries'])==n
    close(page);page.reload();assert len(state(page)['deliveries'])==n
    assert not errors,errors
    print('PASS explicit whole-draft adoption / no new delivery / reload / zero page errors')
    # ASR confirmation is separate from AI adoption; a failed recognition lets the next segment proceed.
    configure(page,'clean');sample(page,'嗯，先先验证 React Native。')
    start_fixture(page,{'confirmRaw':True});gesture(page);wait_state(page,13,'asrConfirm')
    gesture(page);wait_state(page,14,'review')
    open_queue(page);row(page,13)
    assert not button(page,'采用原文').count()
    page.locator('#r23Dialog .r23-stage-details summary').click()
    expect(page.locator('#r23Dialog').get_by_text('等待确认',exact=True)).to_be_visible()
    page.screenshot(path=EVIDENCE/'asr-confirm-stages.png')
    button(page,'确认识别原文').click();wait_state(page,13,'review')
    button(page,'采用原文').click();back(page);row(page,14);button(page,'采用原文').click();close(page)
    wait_state(page,13,'local');wait_state(page,14,'local')
    start_fixture(page,{'asrFail':True});gesture(page);wait_state(page,15,'asrFailed')
    gesture(page);wait_state(page,16,'review')
    open_queue(page);row(page,16);button(page,'采用原文').click();wait_state(page,16,'ready')
    back(page);row(page,15);button(page,'取消该段').click();wait_state(page,15,'cancelled');wait_state(page,16,'local');close(page)
    assert not errors,errors
    print('PASS independent ASR confirmation, per-segment stages, ASR failure skip, further input')
    ctx.close();b.close()
