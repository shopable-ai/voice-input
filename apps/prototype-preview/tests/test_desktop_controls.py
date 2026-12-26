"""Exercise settings and the right-side controls in the single-file preview."""
import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

PREVIEW = Path(__file__).resolve().parents[1] / 'voice-input.html'
EVIDENCE = os.environ.get('VOICE_EVIDENCE')
SEED = {
    'md': '# 设置验收\n原稿保持', 'target': 0, 'sound': False, 'haptic': False,
    'devices': [
        {'id': 'a', 'name': 'Mac A', 'addr': '192.168.1.101:8088', 'online': True},
        {'id': 'b', 'name': 'Mac B', 'addr': '192.168.1.102:8088', 'online': False},
    ],
}


def snapshot(page, filename):
    if EVIDENCE:
        folder = Path(EVIDENCE)
        folder.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=folder / filename, animations='disabled')


def check_home(page, tab, shift_tab):
    before = page.evaluate('window.__voiceDemo.state')
    fold = page.locator('#foldTop')
    expect(fold).to_have_accessible_name('收起右侧设备')
    fold.click()
    expect(fold).to_have_attribute('aria-expanded', 'false')
    expect(fold).to_have_accessible_name('展开右侧设备')
    expect(page.locator('#tabs .add')).to_be_hidden()
    expect(fold).to_be_focused()
    snapshot(page, 'desktop-folded.png')
    page.keyboard.press('Space')
    expect(fold).to_have_attribute('aria-expanded', 'true')
    expect(page.locator('#tabs .add')).to_be_visible()
    expect(page.locator('#tabs [data-device-id=a]')).to_have_attribute('aria-selected', 'true')

    more = page.get_by_role('button', name='更多操作')
    more.press('Enter')
    expect(more).to_have_attribute('aria-expanded', 'true')
    items = page.locator('#menu button:visible:enabled').all()
    assert items
    for item in items:
        page.keyboard.press(tab)
        expect(item).to_be_focused()
    snapshot(page, 'desktop-menu-keyboard.png')
    for item in reversed(items[:-1]):
        page.keyboard.press(shift_tab)
        expect(item).to_be_focused()
    page.keyboard.press('Escape')
    expect(more).to_have_attribute('aria-expanded', 'false')
    expect(more).to_be_focused()
    page.keyboard.press('Enter')
    for item in page.locator('#menu button:visible:enabled').all():
        page.keyboard.press(tab)
        if item.get_attribute('id') == 'openDevices':
            expect(item).to_be_focused()
            break
    page.keyboard.press('Enter')
    expect(page.locator('#closeDevices')).to_be_focused()
    page.keyboard.press('Escape')
    expect(more).to_be_focused()
    assert page.evaluate('window.__voiceDemo.state') == before


def check_layout(page, sidebar):
    sheet = '#settings .sheet' if sidebar else '#deviceSettings .sheet'
    edges = page.locator(sheet).evaluate('''sheet => {
        const last = sheet.querySelector('#deviceList .device-row:last-child');
        const scroll = sheet.querySelector('.settings-scroll') || sheet;
        const close = sheet.querySelector('.sheet-head button');
        const initialScroll = scroll.scrollTop;
        const initialCloseTop = close.getBoundingClientRect().top;
        scroll.scrollTop = scroll.scrollHeight;
        const frame = sheet.closest('#settingsDrawer') || sheet;
        const shell = document.querySelector('#shell').getBoundingClientRect();
        const bounds = frame.getBoundingClientRect();
        const edges = {
            top: bounds.top - shell.top, bottom: shell.bottom - bounds.bottom,
            tail: sheet.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom,
            overflow: sheet.scrollWidth - sheet.clientWidth,
            scroll: scroll.scrollTop,
            closeDelta: close.getBoundingClientRect().top - initialCloseTop,
            leftBottomInFrame: frame.contains(document.elementFromPoint(bounds.left + 2, bounds.bottom - 2)),
        };
        scroll.scrollTop = initialScroll;
        return edges;
    }''')
    assert abs(edges['bottom']) <= 1 and edges['overflow'] <= 1, edges
    assert abs(edges['closeDelta']) <= 1, edges
    if sidebar:
        assert abs(edges['top']) <= 1 and 0 <= edges['tail'] <= 14 and edges['leftBottomInFrame'], edges
    else:
        assert abs(edges['tail'] - 12) <= 1, edges
    return edges


def check_connection(page, sidebar, capture_name):
    launcher = '#settingsButton' if sidebar else '#more'
    page.click(launcher)
    page.click('#settingsComputer' if sidebar else '#openDevices')
    region = page.locator('#settingsDevices' if sidebar else '#deviceSettings')
    refresh = region.get_by_role('button', name='刷新状态')
    status = region.locator('#deviceRefreshStatus')
    expect(status).to_be_empty()
    expect(status).to_have_role('status')
    hit_area = refresh.bounding_box()
    assert hit_area['width'] >= 44 and hit_area['height'] >= 44, hit_area
    rows = region.locator('.device-row')
    before = page.evaluate('window.__voiceDemo.state')
    expect(rows.locator('.device-status')).to_have_text(['可连接', '不可连接'])
    pointer_activate = refresh.tap if page.viewport_size['width'] != 1280 else refresh.click
    for activate in (pointer_activate, lambda: refresh.press('Enter')):
        activate()
        expect(status).to_have_text('模拟状态已刷新 · 1 台可连接，1 台不可连接')
        expect(status).to_be_in_viewport(ratio=1)
        assert status.evaluate('''e => {
            const r = e.getBoundingClientRect();
            return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }''')
        assert page.evaluate('window.__voiceDemo.state') == before
    expect(refresh).to_be_focused()
    if capture_name:
        snapshot(page, capture_name)
    edges = check_layout(page, sidebar)
    if capture_name and EVIDENCE and edges['scroll']:
        scroll = page.locator('#settingsScroll') if sidebar else region.locator('.sheet')
        scroll.evaluate('e => e.scrollTop = e.scrollHeight')
        snapshot(page, f'{Path(capture_name).stem}-end.png')
        scroll.evaluate('e => e.scrollTop = 0')

    pencil = region.get_by_role('button', name='编辑 Mac A')
    pencil.click()
    expect(region.locator('#deviceAddr')).to_have_value(SEED['devices'][0]['addr'])
    expect(region.locator('#deviceAddr')).to_be_focused()
    region.locator('#deviceAddr').fill('unsaved.local:8088')
    region.locator('#cancelDevice').click()
    expect(pencil).to_be_focused()
    region.locator('#scanLAN').click()
    expect(page.locator('#closeScan')).to_be_focused()
    page.locator('#rescan').press('Enter')
    expect(page.locator('#rescan')).to_be_focused()
    expect(page.locator('#scanCount')).to_have_text('已重新查找 · 模拟发现 4 台')
    candidate = page.get_by_role('button', name='选择，Windows 工作站，192.168.1.120:8088', exact=True)
    expect(candidate.locator('.scan-details > *')).to_have_text(['Windows 工作站', '192.168.1.120:8088'])
    if capture_name == 'desktop-sidebar-refresh.png':
        snapshot(page, 'desktop-rescan.png')
    page.keyboard.press('Escape')
    expect(page.locator('#scanDrawer')).to_be_hidden()
    expect(region.locator('#scanLAN')).to_be_focused()
    expect(region).to_be_visible()
    page.keyboard.press('Escape')
    expect(page.locator(launcher)).to_be_focused()
    assert page.evaluate('window.__voiceDemo.state') == before
    return edges


def check_empty(page):
    for launch, pick, close in (('#settingsButton', '#settingsComputer', '#closeSettings'),
                                ('#more', '#openDevices', '#closeDevices')):
        page.click(launch)
        page.click(pick)
        expect(page.locator('#refreshDeviceStates')).to_be_hidden()
        expect(page.locator('#deviceRefreshStatus')).to_be_empty()
        expect(page.locator('#deviceList .empty-devices')).to_be_visible()
        page.click(close)


def check_default_computer(page, screenshot_prefix='default-mac'):
    for launch, pick, close, surface in (('#settingsButton', '#settingsComputer', '#closeSettings', 'sidebar'),
                                          ('#more', '#openDevices', '#closeDevices', 'bottom-sheet')):
        page.click(launch)
        page.click(pick)
        expect(page.locator('#deviceCount')).to_have_text('1 台')
        row = page.locator('#deviceList .device-row')
        expect(row).to_have_count(1)
        expect(row.get_by_role('button', name='选择 Mac，192.168.28.244:50189，不可连接')).to_be_visible()
        expect(row.locator('.device-select > svg')).to_be_visible()
        expect(row.locator('.device-select > svg path').last).to_have_attribute('d', 'm9.5 7.5 5 5m0-5-5 5')
        page.locator('#refreshDeviceStates').click()
        expect(page.locator('#deviceRefreshStatus')).to_have_text('模拟状态已刷新 · 0 台可连接，1 台不可连接')
        snapshot(page, f'{screenshot_prefix}-{surface}.png')
        page.click(close)


def check_legacy_empty(page, draft):
    check_default_computer(page, 'legacy-empty-mac')
    page.reload()
    state = page.evaluate('window.__voiceDemo.state')
    assert state['target'] == -1 and state['md'] == draft
    assert [device['id'] for device in state['devices']] == ['demo-mac']
    page.click('#more')
    page.click('#openDevices')
    page.get_by_role('button', name='编辑 Mac', exact=True).click()
    page.once('dialog', lambda dialog: dialog.accept())
    page.locator('#deleteDevice').click()
    expect(page.locator('#deviceCount')).to_have_text('0 台')
    page.reload()
    check_empty(page)
    assert page.evaluate('window.__voiceDemo.state.md') == draft


def main():
    engine = os.environ.get('VOICE_BROWSER', 'chromium')
    tab, shift_tab = ('Alt+Tab', 'Alt+Shift+Tab') if engine == 'webkit' else ('Tab', 'Shift+Tab')
    with sync_playwright() as playwright, getattr(playwright, engine).launch() as browser:
        print(f'{engine} {browser.version}', flush=True)
        legacy_empty = {'devices': [], 'md': '# 已保存的预览文稿', 'target': 0}
        for width, height, seed in ((1280, 800, SEED), (320, 568, SEED), (844, 390, SEED),
                                    (390, 844, None), (390, 844, legacy_empty)):
            desktop = width == 1280
            with browser.new_context(viewport={'width': width, 'height': height}, has_touch=not desktop) as context:
                if seed is legacy_empty:
                    context.add_init_script(f"""(() => {{
                        const key = 'voice-gesture-demo-r2';
                        if (!localStorage.getItem(key)) localStorage.setItem(key, {json.dumps(json.dumps(seed))});
                    }})()""")
                elif seed is not None:
                    context.add_init_script(f'window.__VOICE_LAB_STORAGE__ = {{value: {json.dumps(json.dumps(seed))}, '
                                            'getItem() { return this.value; }, setItem(key, value) { this.value = value; }};')
                page = context.new_page()
                page.set_default_timeout(3500)
                errors, requests = [], []
                page.on('pageerror', lambda error: errors.append(error.stack))
                page.on('request', lambda request: requests.append(request.url) if request.url.startswith('http') else None)
                page.on('websocket', lambda socket: requests.append(socket.url))
                page.goto(PREVIEW.as_uri())
                assert not errors, errors
                assert page.evaluate('!!window.__voiceDemo'), 'Preview did not initialize'
                if seed is None:
                    check_default_computer(page)
                    print('A clean preview displays one simulated unavailable Mac in both settings surfaces PASS', flush=True)
                elif seed is legacy_empty:
                    check_legacy_empty(page, seed['md'])
                    print('An older saved empty list gains one example, and deletion survives reload PASS', flush=True)
                elif desktop:
                    check_home(page, tab, shift_tab)
                elif width == 320:
                    page.evaluate("document.documentElement.style.fontSize='200%'")
                for sidebar in ((True, False) if seed and seed['devices'] else ()):
                    surface = 'sidebar' if sidebar else 'bottom-sheet'
                    prefix = 'desktop' if desktop else f'{width}x{height}'
                    image = f'{prefix}-{surface}-refresh.png'
                    edges = check_connection(page, sidebar, image)
                    print(f'{width}×{height} {surface} PASS {edges}', flush=True)
                assert not errors and not requests, (errors, requests)


if __name__ == '__main__':
    main()
