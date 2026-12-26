from playwright.sync_api import sync_playwright, expect
from pathlib import Path
import json
root = Path(__file__).resolve().parents[1]
s=(root/'voice-input.html').read_text()


def open_preview(browser, html, errors, dev=False, devices=None, viewport=None):
    page = browser.new_page(viewport=viewport or {'width': 390, 'height': 844})
    page.on('pageerror', lambda error: errors.append(str(error)))
    url = 'https://voice-preview.test/voice-input.html' + ('?dev=1' if dev else '')
    if devices is not None:
        seed = json.dumps({'devices': devices}, ensure_ascii=False)
        page.add_init_script(f'localStorage.setItem("voice-gesture-demo-r2", JSON.stringify({seed}))')

    # Navigate to an isolated origin so the preview can save to localStorage.
    def serve_preview(route):
        if route.request.url == url:
            route.fulfill(content_type='text/html', body=html)
        else:
            route.abort()

    page.route('**/*', serve_preview)
    page.goto(url, wait_until='load')
    return page


def release_gesture(page, dx, dy, expected_format):
    area = page.locator('#toucharea').bounding_box()
    x = area['x'] + area['width'] * .40
    y = area['y'] + area['height'] * .47
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + dx, y + dy)
    actual_format = page.evaluate('__voiceDemo.state.format')
    assert actual_format == expected_format, (expected_format, actual_format)
    assert page.locator('.guide').evaluate('(e) => getComputedStyle(e).visibility') == 'visible'
    transcript = page.locator('#tempText').inner_text()
    page.mouse.up()
    return transcript


def check_local_releases(page):
    page.get_by_role('tab', name='本地文稿').click()
    assert page.evaluate('__voiceDemo.state.mode') == 'local'
    page.click('#full')
    gestures = [
        (0, 0, 'plain'), (45, 0, 'h3'), (90, 0, 'h4'), (-45, 0, 'h2'),
        (-90, 0, 'h1'), (0, -45, 'cancel'), (-40, -40, 'list'), (40, -40, 'todo'),
        (-40, 40, 'quote'), (40, 40, 'bold'), (0, 50, 'nl'), (0, 110, 'nn'),
    ]
    for dx, dy, format_name in gestures:
        before = page.evaluate('__voiceDemo.state.md')
        transcript = release_gesture(page, dx, dy, format_name)
        after = page.evaluate('__voiceDemo.state')
        assert (before == after['md']) == (format_name == 'cancel'), format_name
        assert not after['deliveries'], format_name
        if format_name == 'plain':
            assert transcript and after['md'] == before + transcript
    print('All 12 local pointer release actions, visible static guide, and cancel preservation PASS')


def check_remote_release(page):
    page.get_by_role('tab', name='Mac A（模拟在线）').click()
    before = page.evaluate('__voiceDemo.state')
    assert before['mode'] == 'remote' and not before['deliveries']
    transcript = release_gesture(page, 0, 0, 'plain')

    page.wait_for_function(
        "() => __voiceDemo.state.deliveries.some(delivery => delivery.status === 'sent')",
        timeout=5000,
    )
    after = page.evaluate('__voiceDemo.state')
    assert after['md'] == before['md']
    assert len(after['deliveries']) == 1, after['deliveries']
    delivery = after['deliveries'][0]
    assert delivery['deviceId'] == before['devices'][before['target']]['id'], delivery
    assert delivery['kind'] == 'segment' and delivery['format'] == 'plain', delivery
    assert transcript and delivery['text'] == transcript, delivery
    assert delivery['status'] == 'sent', delivery
    print('Remote pointer release sends one simulated segment and preserves local Markdown PASS')


def check_text_review(page):
    page.get_by_role('tab', name='本地文稿').click()
    release_gesture(page, 0, 0, 'plain')
    baseline = page.evaluate('__voiceDemo.state.md')
    page.click('#settingsButton')
    page.click('#openPipeline')
    page.select_option('#processProfile', 'ai')
    page.select_option('#aiServiceMode', 'mac96')
    page.click('#savePipeline')
    page.click('#closeSettings')

    transcript = release_gesture(page, 0, 0, 'plain')
    expect(page.locator('#voiceHint')).to_contain_text('已写入本地文稿')
    expected = baseline + ' ' + transcript
    assert page.evaluate('__voiceDemo.state.md') == expected
    page.click('#settingsButton')
    expect(page.locator('#openPendingSegments')).to_be_hidden()
    page.click('#openPipeline')
    page.click('#openTextReview')
    dialog = page.get_by_role('dialog', name='文字修复')
    dialog.get_by_role('button', name='文稿语音段 2', exact=False).click()
    dialog.get_by_role('button', name='授权本段并模拟修复', exact=True).click()
    dialog.get_by_role('button', name='保留转录原文', exact=True).click()
    assert page.evaluate('__voiceDemo.state.md') == expected
    dialog.get_by_role('button', name='关闭文字修复').click()
    page.click('#closeSettings')
    print('AI configuration keeps ordinary local capture immediate; review is opt-in from text refinement PASS')


def check_pending_delivery(page):
    baseline = page.evaluate('__voiceDemo.state')
    offline = next(device for device in baseline['devices'] if not device['online'])
    page.click('#settingsButton')
    page.click('#openPreferences')
    page.click('#settingsPreferences .demo-details > summary')
    page.click('#openDocMenu')
    page.click('#openDraftSend')
    page.select_option('#draftTarget', offline['id'])
    page.click('#confirmDraftSend')
    page.click('#closeDelivery')

    page.click('#more')
    assert page.locator('#menu button:visible').all_text_contents() == ['发送到电脑', '电脑连接', '待发送内容1', '设置']
    page.click('#send')
    assert page.locator('.delivery-row.pending .delivery-text').text_content() == baseline['md']
    assert page.evaluate('__voiceDemo.state.target') == baseline['target']
    page.click('#closeDelivery')
    print('Pending delivery menu remains conditional and opens the original draft on its original target PASS')


with sync_playwright() as p:
 b=p.chromium.launch()
 errors=[]
 page=open_preview(b,s,errors)
 check_local_releases(page)
 page.click('#more')
 assert page.locator('#menu button:visible').all_text_contents() == ['发送到电脑', '电脑连接', '设置']
 assert page.locator('#sendDraftToComputer').is_disabled()
 page.keyboard.press('Escape')
 assert page.locator('#menu').is_hidden()
 print('Default menu entries and Escape dismissal PASS')
 page.click('#full');page.click('#edit');assert page.locator('#edit').get_attribute('aria-label')=='保存编辑';page.fill('#editor','测试编辑');page.click('#edit');assert page.evaluate('__voiceDemo.state.md')=='测试编辑';assert page.locator('#edit').get_attribute('aria-label')=='编辑文稿';print('Icon editor save toggle PASS')
 page.close()
 page=open_preview(b,s,errors,devices=[{'name': 'Mac A', 'online': True}])
 check_remote_release(page)
 page.close()
 page=open_preview(b,s,errors)
 check_text_review(page)
 page.close()
 page=open_preview(b,s,errors,dev=True,devices=[{'name': 'Windows', 'online': False}])
 check_pending_delivery(page)
 page.close()
 # Synthetic 18 device list in otherwise unmodified demo (for scroll verification only).
 many=[dict(name='电脑 '+str(i+1)+' · 测试长设备名称',online=i%2==0) for i in range(18)]
 page=open_preview(b,s,errors,devices=many,viewport={'width':320,'height':568})
 assert page.locator('#tabs .tab').count()==19
 assert page.locator('#deviceTabList').evaluate('(e)=>e.scrollHeight>e.clientHeight')
 page.locator('#deviceTabList').evaluate('(e)=>e.scrollTop=e.scrollHeight');page.locator('#tabs .tab').last.click();assert page.evaluate('__voiceDemo.state.target')==17
 page.click('#foldTop');page.locator('#tabs').wait_for(state='hidden');page.click('#foldTop');assert page.locator('#tabs .add').is_visible();print('18-device long-name list, scroll, target selection, fold PASS')
 assert not errors,errors;b.close()
