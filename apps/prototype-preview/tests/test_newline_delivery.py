"""Exercise both newline gestures and read back the preview's delivery ledger."""

import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from preview_fixture import seed_recording_preview


PRODUCT = (Path(__file__).resolve().parents[1] / 'voice-input.html').as_uri()


def state(page):
    return page.evaluate('__voiceDemo.state')


def handle_center(page):
    box = page.locator('#thumbDisc').bounding_box()
    return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2


def touch_gesture(page, cdp, y_at_release, label, *, origin=None, via_far=None, screenshot=None):
    x, y = origin or handle_center(page)
    height = page.evaluate('visualViewport.height')
    assert 0 < y < height and 0 < y_at_release < height

    def touch(event, at=None):
        points = [] if at is None else [{'id': 1, 'x': x, 'y': at}]
        cdp.send('Input.dispatchTouchEvent', {'type': event, 'touchPoints': points})

    before = state(page)
    touch('touchStart', y)
    transcript = page.locator('#tempText').text_content()
    assert before['nextSilent'] or transcript
    if via_far is not None:
        assert via_far < height
        touch('touchMove', via_far)
        expect(page.locator('#candidate')).to_have_text('双换行')
    touch('touchMove', y_at_release)
    expect(page.locator('#candidate')).to_have_text(label)
    assert state(page)['md'] == before['md']
    assert state(page)['deliveries'] == before['deliveries']
    if screenshot:
        page.screenshot(path=screenshot, animations='disabled')
    touch('touchEnd')
    expect(page.locator('#gestureState')).to_be_hidden()
    return transcript


def check_computer(browser, url, shots):
    page = browser.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2,
                            is_mobile=True, has_touch=True)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    try:
        seed_recording_preview(page)
        page.goto(url)
        page.locator('#more').tap()
        page.locator('#openDevices').tap()
        page.locator('#newDevice').tap()
        page.locator('#deviceAddr').fill('192.0.2.10:8088')
        page.locator('#deviceName').fill('验收 Mac')
        page.locator('#saveDevice').tap()
        page.locator('#closeDevices').tap()
        draft = state(page)['md']
        assert state(page)['mode'] == 'remote'
        cdp = page.context.new_cdp_session(page)

        def record(origin, distance, label, format_name, suffix, via_far=None):
            count = len(state(page)['deliveries'])
            transcript = touch_gesture(page, cdp, origin[1] + distance, label,
                                       origin=origin, via_far=via_far)
            page.wait_for_function('count => __voiceDemo.state.deliveries.length === count', arg=count + 1)
            delivery = state(page)['deliveries'][-1]
            assert (delivery['text'], delivery['format'], delivery['kind'], delivery['name'], delivery['status']) == (
                transcript + suffix, format_name, 'segment', '验收 Mac', 'sent'), delivery
            assert state(page)['md'] == draft
            return delivery

        origin = handle_center(page)
        single = record(origin, 50, '换行', 'nl', '\n')
        double = record(origin, 112, '双换行', 'nn', '\n\n')
        retreated = record(origin, 50, '换行', 'nl', '\n', via_far=origin[1] + 112)
        lower_origin = (origin[0], 750)
        near_bottom = record(lower_origin, 90, '双换行', 'nn', '\n\n')
        deliveries = [single, double, retreated, near_bottom]
        assert len({row['id'] for row in deliveries}) == 4

        origin = handle_center(page)
        touch_gesture(page, cdp, origin[1] - 52, '取消本段', origin=origin)
        expect(page.locator('#voiceHint')).to_have_text('已取消本段')
        assert state(page)['deliveries'] == deliveries

        page.goto(url + '?dev=1')
        assert state(page)['deliveries'] == deliveries

        def open_debug():
            page.locator('#settingsButton').tap()
            page.locator('#openPreferences').tap()
            details = page.locator('.demo-details')
            if details.get_attribute('open') is None:
                details.locator('summary').tap()

        open_debug()
        page.locator('#simulateSilence').tap()
        origin = handle_center(page)
        touch_gesture(page, cdp, origin[1] + 112, '双换行', origin=origin)
        assert page.evaluate('__voiceR23.rows.at(-1).state') == 'asrFailed'
        assert state(page)['deliveries'] == deliveries

        open_debug()
        page.locator('#devDeliveries').tap()
        expect(page.locator('#deliveryTitle')).to_have_text('模拟投递日志')
        cards = page.locator('.delivery-text')
        expect(cards).to_have_count(4)
        for index, delivery in enumerate(reversed(deliveries)):
            card = cards.nth(index)
            assert card.text_content() == delivery['text']
            extra, line_height = card.evaluate('''element => {
                const copy = element.cloneNode();
                copy.textContent = element.textContent.trimEnd();
                element.after(copy);
                const extra = element.scrollHeight - copy.scrollHeight;
                copy.remove();
                return [extra, parseFloat(getComputedStyle(element).lineHeight)];
            }''')
            breaks = 2 if delivery['format'] == 'nn' else 1
            assert abs(extra - breaks * line_height) < 1, (delivery, extra, line_height)
        if shots:
            page.screenshot(path=shots / 'preview-deliveries.png', animations='disabled')
        assert not errors, errors
        print('PASS computer preview: 1/2 LF, return to near, lower touch origin, cancellation, reload, and rendered line boxes')
    finally:
        page.close()


def check_local(browser, url, width, height, screenshot=None):
    page = browser.new_page(viewport={'width': width, 'height': height}, device_scale_factor=2,
                            is_mobile=True, has_touch=True)
    try:
        seed_recording_preview(page)
        page.goto(url)
        page.get_by_role('tab', name='本地文稿').tap()
        origin = handle_center(page)
        cdp = page.context.new_cdp_session(page)
        draft = state(page)['md']
        first = touch_gesture(page, cdp, origin[1] + 50, '换行', origin=origin)
        assert state(page)['md'] == draft + first + '\n'
        release = min(height - 2, origin[1] + 112)
        second = touch_gesture(page, cdp, release, '双换行', origin=origin, screenshot=screenshot)
        assert state(page)['md'] == draft + first + '\n' + second + '\n\n'
        assert not state(page)['deliveries']
        print(f'PASS local preview {width} × {height}: near/far releases stay on-screen, far y={origin[1]:.1f} → {release:.1f}')
    finally:
        page.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', default=PRODUCT)
    parser.add_argument('--shots', type=Path)
    options = parser.parse_args()
    if options.shots:
        options.shots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            print(f'Chromium {browser.version}')
            check_computer(browser, options.url, options.shots)
            check_local(browser, options.url, 320, 568)
            screenshot = options.shots / 'landscape-double-newline.png' if options.shots else None
            check_local(browser, options.url, 844, 390, screenshot)
        finally:
            browser.close()
