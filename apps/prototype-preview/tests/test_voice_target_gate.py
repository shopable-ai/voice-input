"""Verify the preview and Interaction Lab using real browser input."""

import argparse
import json
from functools import partial
from hashlib import sha256
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from test_feedback_audition import DIGESTS, TRACE_AUDIO

ROOT = Path(__file__).resolve().parents[1]
PRODUCT = (ROOT / 'voice-input.html').as_uri()
LAB = (ROOT / 'tests/interaction-lab/voice-input-interaction-lab.html').as_uri()


def point(scope):
    handle = scope.locator('#thumbDisc')
    handle.scroll_into_view_if_needed()
    box = handle.bounding_box()
    return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2


def press(page, scope):
    page.mouse.move(*point(scope))
    page.mouse.down()


def open_unpaired(page):
    page.add_init_script("""(() => {
        if (window.top !== window) return;
        const key = 'voice-gesture-demo-r2';
        if (!localStorage.getItem(key)) {
            localStorage.setItem(key, JSON.stringify({devices: [], deviceListInitialized: true}));
        }
    })()""")
    page.goto(PRODUCT)


def check_touch(page, shot):
    page.add_init_script(TRACE_AUDIO)
    open_unpaired(page)
    cdp = page.context.new_cdp_session(page)
    x, y = point(page)
    touch_point = {'id': 1, 'x': x, 'y': y}
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [touch_point]})
    page.wait_for_function('digest => audioTrace.plays[0]?.digest === digest && audioTrace.peak > 0.001', arg=DIGESTS['error'])
    held = page.evaluate('({feedback:__voiceDemo.feedback, plays:audioTrace.plays, peak:audioTrace.peak, vibration:audioTrace.vibrations})')
    assert len(held['feedback']) == len(held['plays']) == 1 and held['vibration'] == [[120, 65, 120]]
    assert not page.evaluate('__voiceDemo.state.active') and not held['plays'][0]['held']
    shot('13-touch-before-release-320')
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [touch_point, {'id': 2, 'x': x + 18, 'y': y}]})
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': [touch_point]})
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    page.locator('#toucharea').dispatch_event('pointerup', {'pointerId': 1, 'isPrimary': True})
    page.wait_for_function('audioTrace.plays[0]?.ended')
    assert page.evaluate('__voiceDemo.feedback.length === 1 && audioTrace.plays.length === 1')
    return held


def check_address_change(page, shot):
    page.add_init_script("""(() => {
      const key = 'voice-gesture-demo-r2';
      if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify({
        asr:{url:'wss://asr.example.test/'},
        target:0,devices:[{id:'old-address',name:'Mac A',addr:'192.168.1.101:8088',online:true}],
      }));
    })()""")
    page.goto(PRODUCT + '?dev=1')
    page.evaluate('__voiceR23.setNext({asr:2400})')
    x, y = point(page)
    press(page, page)
    page.mouse.move(x - 55, y)
    page.mouse.up()
    page.locator('#more').click()
    page.locator('#openDevices').click()
    page.get_by_role('button', name='编辑 Mac A').click()
    page.locator('#deviceAddr').fill('192.168.1.109:8088')
    page.locator('#saveDevice').click()
    page.locator('#closeDevices').click()
    expect(page.locator('#gestureAnnouncement')).to_contain_text('电脑连接地址已变化')
    evidence = page.evaluate('({row:__voiceR23.rows[0], ledger:__voiceDemo.state.deliveries, devices:__voiceDemo.state.devices})')
    assert evidence['row']['rawText'] and evidence['row']['state'] == 'deliveryFailed' and not evidence['ledger']
    assert evidence['devices'][0]['addr'] == '192.168.1.109:8088' and evidence['row']['dest']['id'] == 'old-address'
    shot('14-address-change-original')
    page.evaluate("""() => Object.defineProperty(navigator, 'clipboard', {value: {
        writeText(text) { window.copiedMarkdown = text; return Promise.resolve(); }
    }})""")
    page.evaluate('__voiceR23.open(__voiceR23.rows[0].id)')
    page.get_by_role('button', name='复制本段 Markdown').click()
    evidence['copiedMarkdown'] = page.evaluate('window.copiedMarkdown')
    assert evidence['copiedMarkdown'] == evidence['row']['renderedText']
    assert evidence['copiedMarkdown'].lstrip().startswith('## ')
    return evidence


def check_large_text(page, shot):
    open_unpaired(page)
    page.evaluate("document.documentElement.style.fontSize = '200%'")
    preview = page.locator('#voicePreview')
    handle = page.locator('#thumbDisc')
    idle_bounds = [preview.bounding_box(), handle.bounding_box()]
    expect(page.locator('#voiceHint')).to_be_hidden()
    visited = []
    for _ in range(24):
        page.keyboard.press('Tab')
        target = page.evaluate('document.activeElement.id')
        visited.append(target)
        if target == 'toucharea':
            break
    assert visited[-1] == 'toucharea', visited
    assert 'settingsButton' in visited, visited
    page.keyboard.press('Space')
    expect(page.locator('#gestureAnnouncement')).to_contain_text('未开始录音')
    expect(page.locator('#voiceHint')).to_have_text('请在设置中配对电脑')
    assert [preview.bounding_box(), handle.bounding_box()] == idle_bounds
    assert preview.bounding_box()['height'] == 42
    gear = page.locator('#settingsButton').bounding_box()
    assert gear['width'] == gear['height'] == 44
    assert 310 <= gear['x'] + gear['width'] <= 320
    result = page.locator('#voiceHint')
    assert result.evaluate('e => getComputedStyle(e).fontSize') == '24px'
    assert result.evaluate('e => e.scrollWidth <= e.clientWidth')
    shot('17-large-text-320')
    return {'keyboard': visited, 'bounds': {'preview': idle_bounds[0], 'handle': idle_bounds[1], 'settings': gear}}


def check_product(page, shot):
    page.add_init_script(TRACE_AUDIO)
    open_unpaired(page)
    state = lambda: page.evaluate('__voiceDemo.state')
    stored_rows = "JSON.parse(localStorage.getItem('voice-gesture-demo-r2')).r23Segments"
    draft = state()['md']
    assert state()['targetProblem'] == 'unpaired' and not state()['devices']
    voice = page.get_by_role('button', name='模拟录音', exact=True)
    announcement = page.locator('#gestureAnnouncement')
    expect(page.get_by_role('tab', name='本地文稿')).to_have_attribute('aria-selected', 'false')
    expect(voice).to_have_accessible_description('按住说话，拖动选格式')
    expect(page.locator('#voicePreview button')).to_have_count(0)
    expect(page.locator('#voiceHint')).to_be_hidden()
    shot('00-unpaired-idle-320')

    press(page, page)
    expect(announcement).to_have_text('未开始录音 · 请在设置中配对电脑')
    expect(page.locator('#voiceHint')).to_have_text('请在设置中配对电脑')
    expect(announcement).to_have_attribute('role', 'status')
    expect(page.locator('#recordStatus')).to_be_hidden()
    expect(page.locator('#tempText')).to_be_empty()
    page.wait_for_function('digest => audioTrace.plays.at(-1)?.digest === digest && audioTrace.peak > 0.001', arg=DIGESTS['error'])
    held = page.evaluate('({events:__voiceDemo.feedback, plays:audioTrace.plays, vibration:audioTrace.vibrations, peak:audioTrace.peak, mic:audioTrace.mic})')
    assert len(held['events']) == len(held['plays']) == 1
    assert held['events'][0]['stage'] == 'captureBlocked' and held['events'][0]['reasonCode'] == 'unpaired'
    assert held['plays'][0]['held'] is False and held['vibration'] == [[120, 65, 120]] and held['mic'] == 0
    assert not state()['active'] and page.evaluate(stored_rows) == []
    shot('01-unpaired-held-320')
    page.mouse.up()
    page.wait_for_function('audioTrace.plays[0]?.ended')
    assert page.evaluate('__voiceDemo.feedback.length') == 1
    assert state()['md'] == draft and not state()['deliveries']

    voice.focus()
    voice.press('Space')
    expect(announcement).to_contain_text('未开始录音')
    settings = page.get_by_role('button', name='打开设置')
    settings.press('Enter')
    expect(page.get_by_role('dialog', name='设置')).to_be_visible()
    page.locator('#settingsComputer').press('Enter')
    expect(page.locator('#scanLAN')).to_be_visible()
    expect(page.locator('#newDevice')).to_be_visible()
    shot('02-pairing-in-settings-320')
    page.locator('#closeSettings').focus()
    page.keyboard.press('Shift+Tab')
    assert page.evaluate('!!document.activeElement.closest("#settingsDrawer")')
    page.keyboard.press('Tab')
    expect(page.locator('#closeSettings')).to_be_focused()
    page.keyboard.press('Escape')
    expect(settings).to_be_focused()

    page.wait_for_function('audioTrace.plays.length === 2 && audioTrace.plays[1].ended')
    page.mouse.dblclick(*point(page))
    assert page.evaluate('__voiceDemo.feedback.slice(-2).every(e => e.stage === "captureBlocked")')
    page.wait_for_function('audioTrace.plays.length === 4 && audioTrace.plays[3].ended')
    double = page.evaluate('''({plays: audioTrace.plays.slice(-2),
      vibrations: audioTrace.vibrationTimes.filter(e => Array.isArray(e.pattern)).slice(-2)})''')
    first, second = double['plays']
    assert first['ended'] and second['ended'] and second['startedAt'] >= first['endedAt']
    assert first['endedAt'] - first['startedAt'] >= first['duration'] * 1000 - 35
    first, second = double['vibrations']
    assert first['pattern'] == second['pattern'] == [120, 65, 120] and second['at'] - first['at'] >= 305

    page.locator('#settingsButton').click()
    page.locator('#openPreferences').click()
    page.locator('#soundToggle').uncheck()
    page.locator('#hapticToggle').uncheck()
    page.locator('#done').click()
    played = page.evaluate('audioTrace.plays.length')
    page.mouse.dblclick(*point(page))
    muted = page.evaluate('__voiceDemo.feedback.slice(-2)')
    assert all(e['stage'] == 'captureBlocked' and e['soundStatus'] == e['hapticStatus'] == 'disabled' for e in muted)
    assert muted[0]['eventId'] != muted[1]['eventId'] and page.evaluate('audioTrace.plays.length') == played
    assert page.evaluate(stored_rows) == [] and state()['md'] == draft
    shot('03-muted-double-320')

    local = page.get_by_role('tab', name='本地文稿')
    local.press('Enter')
    expect(local).to_have_attribute('aria-selected', 'true')
    expect(page.locator('#voiceHint')).to_be_hidden()
    page.locator('#settingsButton').click()
    page.locator('#openPreferences').click()
    page.locator('#soundToggle').check()
    page.locator('#done').click()
    expect(page.locator('#notice')).to_be_hidden()
    press(page, page)
    expect(announcement).to_have_text('未开始录音 · 请在设置中配置语音服务')
    expect(page.locator('#recordStatus')).to_be_hidden()
    expect(page.locator('#tempText')).to_be_empty()
    page.wait_for_function('digest => audioTrace.plays.length === 5 && audioTrace.plays[4].digest === digest && audioTrace.plays[4].ended', arg=DIGESTS['error'])
    page.wait_for_timeout(650)
    asr_rejected = page.evaluate('__voiceDemo.feedback.at(-1)')
    assert asr_rejected['reasonCode'] == 'asr-unconfigured' and asr_rejected['stage'] == 'captureBlocked'
    assert not state()['active'] and page.evaluate(stored_rows) == [] and state()['md'] == draft
    shot('18-asr-unconfigured-held-320')
    page.mouse.up()
    assert page.evaluate('__voiceDemo.feedback.at(-1).eventId') == asr_rejected['eventId']
    voice.press('Enter')
    assert page.evaluate('__voiceDemo.feedback.slice(-2).every(e => e.reasonCode === "asr-unconfigured")')
    assert not state()['active'] and page.evaluate(stored_rows) == []
    page.locator('#settingsButton').click()
    page.locator('#asrUrl').fill('wss://asr.example.test/')
    page.locator('#saveService').click()
    page.locator('#closeSettings').click()
    expect(page.locator('#voiceHint')).to_be_hidden()
    assert not state()['active'] and page.evaluate(stored_rows) == []
    voice.press('Enter')
    expect(page.get_by_role('button', name='停止模拟录音')).to_be_focused()
    expect(page.locator('#gestureAnnouncement')).to_contain_text('再次激活停止录音')
    expect(page.locator('#tempText')).not_to_be_empty()
    page.keyboard.press('Enter')
    expect(announcement).to_have_text('已写入本地文稿')
    row = page.evaluate(stored_rows)[0]
    local_doc = state()['md']
    assert local_doc == draft + row['renderedText'] and row['state'] == 'local' and not state()['deliveries']
    shot('04-explicit-local-320')
    page.reload()
    assert state()['inputMode'] == 'local' and state()['md'] == local_doc

    page.set_viewport_size({'width': 390, 'height': 844})
    page.locator('#more').click()
    page.locator('#openDevices').click()
    expect(page.get_by_role('dialog', name='电脑连接')).to_be_visible()
    shot('02-independent-computer-sheet-390')
    page.locator('#scanLAN').click()
    page.locator('#scanResults button').first.click()
    page.locator('#deviceCode').fill('654321')
    page.locator('#saveDevice').click()
    page.locator('#closeDevices').click()
    expect(page.locator('#more')).to_be_focused()
    page.locator('#settingsButton').click()
    page.locator('#openService').click()
    address = page.locator('#asrUrl')
    apply = page.locator('#saveService')
    url = 'http://192.168.1.100:8000/asr'
    address.fill(url)
    apply.click()
    expect(address).to_be_editable()
    expect(address).to_have_value(url)
    expect(apply).to_be_hidden()
    assert state()['asr']['url'] == url
    page.locator('#closeSettings').click()
    assert state()['inputMode'] == 'computer' and not state()['targetProblem']
    press(page, page)
    expect(page.locator('#recordStatus')).to_be_visible()
    assert len(page.evaluate(stored_rows)) == 1 and not state()['deliveries']
    shot('05-paired-held-390')
    page.mouse.up()
    expect(announcement).to_contain_text('模拟已送达')
    paired = {'row': page.evaluate(stored_rows)[1], 'ledger': state()['deliveries'], 'control': state()['md']}
    assert paired['row']['state'] == 'sent' and len(paired['ledger']) == 1 and paired['control'] == local_doc
    receipt = paired['ledger'][0]
    assert receipt['id'] == paired['row']['id'] and receipt['text'] == paired['row']['renderedText']
    assert receipt['deviceId'] == paired['row']['dest']['id'] and receipt['status'] == 'sent'
    shot('06-paired-receipt-390')

    page.goto(PRODUCT + '?dev=1')
    page.locator('#settingsButton').click()
    page.locator('#openPreferences').click()
    page.locator('.demo-details summary').click()
    page.locator('#openDocMenu').click()
    page.locator('#openDraftSend').click()
    page.locator('#draftTarget').select_option(receipt['deviceId'])
    page.locator('#confirmDraftSend').click()
    fixed = state()['deliveries'][-1]
    assert fixed['kind'] == 'draft' and fixed['text'] == local_doc and fixed['status'] == 'sent'
    assert fixed['deviceId'] == receipt['deviceId'] and state()['md'] == local_doc
    shot('12-explicit-fixed-draft')
    page.locator('#closeDelivery').click()
    page.evaluate('__voiceR23.setNext({asr:700, asrFail:true})')
    press(page, page)
    page.mouse.up()
    press(page, page)
    page.wait_for_function('__voiceR23.rows[2]?.state === "asrFailed"')
    expect(announcement).to_contain_text('录音中')
    page.evaluate("window.dispatchEvent(new Event('pagehide'))")
    page.mouse.up()
    assert page.evaluate('__voiceR23.rows.length') == 3 and not state()['active']
    assert len(state()['deliveries']) == 2 and state()['md'] == local_doc
    assert page.evaluate('__voiceDemo.feedback.filter(e=>e.stage==="captureInterrupted").length') == 1
    page.locator('#settingsButton').click()
    page.locator('#openService').click()
    page.locator('#openPendingSegments').click()
    page.locator('#r23Dialog [data-segment]').first.click()
    expect(page.get_by_text('模拟临时文字（未确认）', exact=True)).to_be_visible()
    expect(page.get_by_role('button', name='复制临时文字')).to_be_visible()
    shot('07-asr-recovery-390')
    page.get_by_role('button', name='关闭语音段').click()
    page.evaluate('__voiceR23.setNext({asr:650})')
    press(page, page)
    page.mouse.up()
    page.wait_for_function('__voiceR23.rows[3]?.state === "asr"')
    page.evaluate('''() => {
      Object.defineProperty(document, 'hidden', {value:true,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
    }''')
    page.wait_for_timeout(750)
    interrupted = page.evaluate('__voiceR23.rows[3]')
    assert interrupted['state'] == 'asrFailed' and interrupted['partial'] and interrupted['rawText'] is None
    assert len(state()['deliveries']) == 2 and state()['md'] == local_doc
    page.evaluate('''() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    }''')
    expect(announcement).to_contain_text('本段已中断')
    shot('14-interrupted-finalization-390')
    return {'held': held, 'double': double, 'muted': muted, 'asrRejected': asr_rejected, 'draftBefore': draft, 'draftAfterLocal': local_doc,
            'paired': paired, 'fixedDraft': fixed, 'lateFailure': page.evaluate('__voiceR23.rows[2]'),
            'interrupted': interrupted}


def check_lab(page, shot):
    page.goto(LAB)
    phone = page.frame_locator('#phone')
    lab = lambda: page.evaluate('window.__labR3State')

    def environment(option, problem):
        page.locator('#labEnv').select_option(option)
        page.wait_for_function('problem => window.__labR3State?.targetProblem === problem', arg=problem)

    page.wait_for_function('window.__labR3State?.targetProblem === "unpaired"')
    blocked_at_press = []
    for count, (option, hint) in enumerate((('unpaired', '请在设置中配对电脑'), ('offline', '电脑未连接'), ('focus', '可编辑文本框')), 1):
        if count > 1:
            environment(option, option)
            page.locator('#size').select_option('320x568' if option == 'focus' else '390x844')
        press(page, phone)
        expect(phone.locator('#gestureAnnouncement')).to_contain_text(hint)
        page.wait_for_function('count => window.__labR3State.feedback.length === count && window.__labR3State.feedback.at(-1).soundStatus === "simulated"', arg=count)
        assert lab()['feedback'][-1]['reasonCode'] == option and not lab()['traces']
        blocked_at_press.append(lab()['feedback'][-1])
        if count > 1:
            shot(f'0{count + 6}-lab-{option}-held')
        page.mouse.up()
    blocked = lab()
    assert not blocked['rows'] and not blocked['applied'] and not blocked['local']

    page.locator('#size').select_option('390x844')
    environment('paired', None)
    page.locator('#labCondition').select_option('focusLost')
    page.wait_for_function('window.__labR3State.condition === "focusLost"')
    press(page, phone)
    expect(phone.locator('#tempText')).not_to_be_empty()
    page.mouse.up()
    page.wait_for_function('window.__labR3State.rows[0]?.state === "deliveryFailed"')
    expect(phone.locator('#gestureAnnouncement')).to_contain_text('电脑输入框已变化')
    failed = lab()
    row = failed['rows'][0]
    assert row['raw'] and row['final'] and row['destId'] == failed['targetId']
    assert not failed['applied'] and not failed['local']
    page.locator('#labExceptions button').click()
    expect(phone.get_by_role('button', name='复制原文')).to_be_visible()
    expect(phone.get_by_role('button', name='重试原目标')).to_have_count(0)
    shot('10-lab-focus-recovery')
    phone.get_by_role('button', name='关闭语音段').click()

    environment('offline', 'offline')
    environment('paired', None)
    page.locator('#labCondition').select_option('offline')
    page.wait_for_function('window.__labR3State.condition === "offline"')
    press(page, phone)
    page.mouse.up()
    page.wait_for_function('window.__labR3State.rows[1]?.state === "deliveryFailed"')
    offline = lab()
    assert offline['rows'][1]['error'] == '原电脑未连接' and not offline['applied']
    environment('paired', None)
    assert not lab()['applied']
    page.locator('#labExceptions button').nth(1).click()
    phone.get_by_role('button', name='重试原目标').click()
    page.wait_for_function('window.__labR3State.rows[1]?.state === "sent"')
    retried = lab()
    assert [r['id'] for r in retried['applied']] == [offline['rows'][1]['id']]
    assert retried['applied'][0]['destId'] == offline['rows'][1]['destId'] and retried['rows'][1]['attempt'] == 2
    shot('11-lab-retry-original')
    phone.get_by_role('button', name='关闭语音段').click()

    page.locator('#labCondition').select_option('late')
    page.wait_for_function('window.__labR3State.condition === "late"')
    press(page, phone)
    page.mouse.up()
    environment('focus', 'focus')
    environment('paired', None)
    page.locator('#labCondition').select_option('normal')
    page.wait_for_function('window.__labR3State.condition === "normal"')
    press(page, phone)
    page.mouse.up()
    page.wait_for_function('window.__labR3State.rows[3]?.state === "ready"')
    page.wait_for_function('window.__labR3State.rows[3]?.state === "sent"')
    continued = lab()
    assert continued['rows'][2]['state'] == 'deliveryFailed' and continued['rows'][2]['error'] == '电脑输入框已变化'
    assert [r['id'] for r in continued['applied']] == [continued['rows'][i]['id'] for i in (1, 3)]
    shot('15-lab-new-focus-continues')
    return {'blocked': blocked, 'blockedAtPress': blocked_at_press, 'focusLost': failed, 'offline': offline, 'retried': retried, 'continued': continued}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path, help='Output directory for the results.')
    parser.add_argument('--no-screenshots', action='store_true', help='Write results.json without screenshots.')
    args = parser.parse_args()
    out = args.out
    out.mkdir(parents=True, exist_ok=True)
    errors = []

    def screenshot(page, name, *, animations='allow'):
        if not args.no_screenshots:
            page.screenshot(path=out / (name + '.png'), animations=animations)

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(ignore_default_args=['--mute-audio'])
        try:
            page = browser.new_page(viewport={'width': 320, 'height': 568}, reduced_motion='reduce')
            page.on('pageerror', lambda error: errors.append(str(error)))
            shot = partial(screenshot, page, animations='disabled')
            results = {'chromium': browser.version, 'product': check_product(page, shot)}
            page.set_viewport_size({'width': 1240, 'height': 1000})
            results['lab'] = check_lab(page, shot)
            touch = browser.new_page(viewport={'width': 320, 'height': 568}, has_touch=True, is_mobile=True)
            touch.on('pageerror', lambda error: errors.append(str(error)))
            results['touch'] = check_touch(touch, partial(screenshot, touch))
            address = browser.new_page(viewport={'width': 390, 'height': 844})
            address.on('pageerror', lambda error: errors.append(str(error)))
            results['addressChange'] = check_address_change(address, partial(screenshot, address))
            large = browser.new_page(viewport={'width': 320, 'height': 568})
            large.on('pageerror', lambda error: errors.append(str(error)))
            results['largeText'] = check_large_text(large, partial(screenshot, large))
            files = [ROOT / 'voice-input.html', ROOT / 'tests/interaction-lab/voice-input-interaction-lab.html', Path(__file__)]
            results['sha256'] = {path.name: sha256(path.read_bytes()).hexdigest() for path in files}
            assert not errors, errors
            (out / 'results.json').write_text(json.dumps(results, ensure_ascii=False, indent=2) + '\n')
        finally:
            browser.close()
    print('PASS voice target gate, audio, recovery and Interaction Lab', out)
