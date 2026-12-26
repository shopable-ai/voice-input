"""Capture the locked HTML and Expo Web export with Chromium, Pillow and NumPy.

From apps/voice-input-mobile:
    evidence=$(mktemp -d /tmp/voice-web-parity.XXXXXX)
    cp ../prototype-preview/voice-input.html "$evidence/reference.html"
    ./node_modules/.bin/expo export --platform web --output-dir "$evidence/export"
    python3 tests/web-preview-parity.py "$evidence/run" --web "$evidence/export" \
        --html "$evidence/reference.html" --html-sha256 LOCKED_SHA256

Install/import Playwright, Pillow and NumPy in the test Python environment. Chrome
is the default browser channel. All responses and audio inputs are test fixtures.
"""

import argparse
import hashlib
import json
import math
import signal
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

import numpy as np
from PIL import Image
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[3]
APP = ROOT / 'apps/voice-input-mobile'
DRAFT = '## 语音输入\n\n- 不依赖电脑输入法\n- 边说边排版'
ASR = 'https://comparison-asr.example.test/recognize'
STREAM = 'wss://comparison-asr.example.test/online'
MODEL_URL = 'https://model.example.test/v1/chat/completions'
TRIAL_TEXT = '容器使用库伯内提斯 2 次，不修改 /tmp/sample。'
FINAL_TEXT = '支持多台电脑快速切换'
NEXT_TEXT = '操作区域足够大'
VIEWPORTS = ['390x844', '320x568', '844x390']
TABS = {'voice': ('语音服务', '#serviceSheet'), 'computers': ('电脑连接', '#settingsDevices'),
        'preferences': ('偏好设置', '#settingsPreferences'), 'refinement': ('文字整理', '#pipelineSheet')}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def source_identity():
    files = [*APP.joinpath('src').rglob('*'), *APP.joinpath('assets').rglob('*'),
             *APP.joinpath('locales').rglob('*'), *APP.joinpath('modules').rglob('*'),
             *ROOT.joinpath('packages/voice-input-core').glob('*'), APP / 'index.ts',
             APP / 'app.json', APP / 'package-lock.json', APP / 'metro.config.js']
    hashes = {str(path.relative_to(ROOT)): sha(path.read_bytes()) for path in sorted(files)
              if path.is_file() and not {'build', 'node_modules', '.gradle'}.intersection(path.parts)}
    return {'sha256': sha(json.dumps(hashes, sort_keys=True).encode()), 'files': hashes}


class EvidenceServer(SimpleHTTPRequestHandler):
    def __init__(self, *args, directory, reference, **kwargs):
        self.reference = reference
        super().__init__(*args, directory=directory, **kwargs)

    def do_GET(self):
        if self.path == '/__parity_reference.html':
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.end_headers()
            self.wfile.write(self.reference)
            return
        if urlparse(self.path).path.startswith('/__voice-input/'):
            self.send_error(404)
            return
        super().do_GET()

    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, *_args):
        pass


class Flow:
    def __init__(self, page, output, html, report):
        self.page, self.output, self.html, self.report = page, output, html, report
        self.observed = report['cases']
        output.mkdir(parents=True)

    def loc(self, html, web):
        return self.page.locator(html if self.html else web)

    def button(self, name, scope=None):
        return (scope or self.page).get_by_role('button', name=name, exact=True)

    def click(self, html, web, scope=None):
        (self.page.locator(html) if self.html else self.button(web, scope)).click()

    def text(self, html, web):
        return (self.page.locator(html) if self.html else
                self.page.get_by_role('textbox', name=web, exact=True))

    @property
    def drawer(self):
        return self.loc('#settingsDrawer', '[data-testid="settings-drawer"]')

    @property
    def scroll(self):
        return self.loc('#settingsScroll', '[data-testid="sheet-content"]')

    @property
    def source(self):
        return self.text('#editor', 'Markdown 源文')

    @property
    def draft(self):
        return self.loc('#textView', '[data-testid="draft-content"]')

    def run(self, name, expected, action):
        row = {'expected': expected}
        self.observed[name] = row
        try:
            row['observed'] = action()
            row['status'] = 'pass'
        except Exception as error:
            row['status'] = 'fail'
            row['detail'] = str(error)[:1600]
            try:
                path = f'failed-{name}.png'
                self.page.screenshot(path=self.output / path, timeout=1500)
                row['screenshot'] = path
            except Exception:
                pass
        return row['status'] == 'pass'

    def settle(self):
        self.page.evaluate('async () => {await document.fonts.ready; '
                           'await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));}')

    def snap(self, name, section=None, content=None, comparable=True):
        self.settle()
        geometry = self.geometry(section, content)
        path = self.output / f'{name}.png'
        self.page.screenshot(path=path, scale='css', animations='disabled', caret='hide')
        geometry.update(path=str(path), sha256=sha(path.read_bytes()), comparable=comparable)
        self.report['captures'][name] = geometry
        return geometry

    def geometry(self, section, content):
        if section in TABS:
            selectors = (
                {'frame': '#settingsDrawer', 'surface': '.settings-surface', 'scroll': '#settingsScroll',
                 'header': '#settingsDrawer .sheet-head', 'nav': '.settings-nav', 'close': '#closeSettings',
                 'last': TABS[section][1] + ' > :last-child'} if self.html else
                {'frame': '[data-testid="settings-drawer"]', 'surface': '[data-testid="settings-drawer-surface"]',
                 'scroll': '[data-testid="sheet-content"]', 'header': '[data-testid="overlay-panel-header"]',
                 'nav': '[data-testid="settings-navigation"]', 'close': '[data-testid="overlay-panel-header"] [role="button"]',
                 'last': '[data-testid="sheet-content"] > div > :last-child'})
        elif section in ('sheet', 'review'):
            selectors = (
                {'frame': '#deviceSettings .sheet', 'surface': '#deviceSettings .sheet', 'scroll': '#deviceContent',
                 'header': '#deviceSettings .sheet-head', 'close': '#closeDevices', 'last': '#deviceContent > :last-child'}
                if self.html and section == 'sheet' else
                {'frame': '#r23Dialog', 'surface': '#r23Dialog', 'scroll': '#r23Dialog', 'header': '#r23Dialog header',
                 'close': '#r23Dialog button[aria-label="关闭语音段"]'} if self.html else
                {'frame': '[data-testid="floating-sheet"]', 'surface': '[data-testid="floating-sheet"]',
                 'scroll': '[data-testid="sheet-content"]', 'header': '[data-testid="overlay-panel-header"]',
                 'close': '[data-testid="overlay-panel-header"] [role="button"]',
                 'last': '[data-testid="sheet-content"] > div > :last-child'})
        else:
            selectors = ({'content': '.doc' if section == 'draft' else '.voice', 'toolbar': 'main header',
                          'draft': '#textView', 'voice': '.voice', 'handle': '#thumbDisc'} if self.html else
                         {'content': '[data-testid="draft-pane"]' if section == 'draft' else '[data-testid="voice-pane"]',
                          'toolbar': '[data-testid="app-toolbar"]', 'draft': '[data-testid="draft-content"]',
                          'voice': '[data-testid="voice-pane"]', 'handle': '[data-testid="gesture-handle"]'})
        if content:
            selectors['task'] = content
        return self.page.evaluate('''selectors => {
          const bounds = el => {
            if (!el || !el.getClientRects().length) return null;
            const {left,top,right,bottom} = el.getBoundingClientRect();
            return [left,top,right,bottom];
          };
          const nodes = Object.fromEntries(Object.entries(selectors).map(([key,selector]) => [key,document.querySelector(selector)]));
          const result = Object.fromEntries(Object.entries(nodes).map(([key,node]) => [key,bounds(node)]));
          const scroller = nodes.scroll, nav = result.nav, surface = result.surface, header = result.header;
          const focus = document.activeElement;
          result.focus = {id:focus?.id, label:focus?.getAttribute('aria-label'), role:focus?.getAttribute('role')};
          result.viewport = [innerWidth, innerHeight, devicePixelRatio, visualViewport?.width, visualViewport?.height];
          result.pageScroll = [scrollX,scrollY];
          if (scroller) result.scrollState = {y:scroller.scrollTop, max:scroller.scrollHeight-scroller.clientHeight,
            horizontalOverflow:scroller.scrollWidth-scroller.clientWidth};
          if (surface) {
            const [left,top,right,bottom] = surface;
            result.content = [left,Math.max(top,header?.[3]??top,nav?.[3]??top,result.scroll?.[1]??top),right,bottom];
            if (result.last) result.tail = bottom-result.last[3];
            if (result.task) {
              const [l,t,r,b] = result.task;
              result.content = [Math.max(left,l),Math.max(result.content[1],t),Math.min(right,r),Math.min(bottom,b)];
            }
          }
          return result;
        }''', selectors)

    def move_scroll(self, y):
        self.scroll.evaluate('(node,y) => {node.scrollTop = y}', y)
        self.settle()

    def snap_at_offsets(self, name, section, offsets, content=None):
        initial = self.geometry(section, content)['scrollState']
        for offset in offsets:
            if initial['max'] >= offset:
                self.move_scroll(offset)
                actual = self.geometry(section, content)['scrollState']['y']
                assert actual == offset, (name, offset, actual)
                self.snap(f'{name}-offset-{offset}', section, content)
        self.move_scroll(initial['y'])

    def open_settings(self):
        self.click('#settingsButton', '打开设置')
        self.drawer.wait_for()

    def close_settings(self):
        self.click('#closeSettings', '关闭', self.drawer)
        self.drawer.wait_for(state='hidden')

    def tab(self, key):
        self.move_scroll(0)
        tab = self.button(TABS[key][0], self.drawer)
        tab.click()
        expect(tab).to_have_attribute('aria-pressed', 'true')
        self.move_scroll(0)

    def initial(self):
        if not self.html:
            self.button('编辑文稿').click(trial=True)
        self.snap('first-run', 'draft', comparable=False)
        self.click('#edit', '编辑文稿')
        self.source.fill(DRAFT)
        self.click('#edit', '保存文稿')
        expect(self.draft).to_contain_text('不依赖电脑输入法')
        self.snap('unpaired', 'draft')
        if self.html:
            fold = self.page.locator('#foldTop')
            if fold.get_attribute('aria-expanded') == 'false':
                fold.click()
            self.page.get_by_role('tab', name='本地文稿', exact=True).click()
            if fold.get_attribute('aria-expanded') == 'true':
                fold.click()
        else:
            self.button('展开右侧设备').click()
            self.button('本地文稿', self.page.get_by_test_id('device-rail')).click()
            collapse = self.button('收起右侧设备')
            if collapse.is_visible():
                collapse.click()
        self.open_settings()
        self.snap('voice-unconfigured', 'voice')
        self.close_settings()
        return DRAFT

    def with_asr(self):
        self.open_settings()
        if not self.html:
            self.button('更改地址', self.drawer).click()
        address = self.text('#asrUrl', '识别服务地址')
        address.fill('https://comparison-asr.example.test:0/recognize')
        self.click('#saveService', '应用地址', self.drawer)
        expect(address).to_have_attribute('aria-invalid', 'true')
        self.snap('voice-address-error', 'voice')
        address.fill(ASR)
        self.click('#saveService', '应用地址', self.drawer)
        if self.html:
            expect(address).to_have_value(ASR)
            microphone = self.page.locator('#microphonePermission')
            if not microphone.is_checked():
                microphone.check()
        else:
            expect(self.page.get_by_test_id('active-asr-address')).to_have_text(ASR)
            authorize = self.drawer.get_by_role('switch', name='授权此识别服务')
            expect(authorize).not_to_be_checked()
            authorize.click()
            expect(authorize).to_be_checked()
            grant = self.button('授权', self.drawer)
            if grant.is_visible():
                grant.click()
            expect(self.button('检查麦克风', self.drawer)).to_be_visible()
        self.close_settings()
        return {'address': ASR, 'ASR': 'HTML simulated' if self.html else 'authorized in RN',
                'microphone': 'HTML simulated' if self.html else 'Chrome fake device'}

    def home(self):
        # Compare idle chrome after clearing the previous edit's on-screen receipt.
        self.page.reload(wait_until='domcontentloaded')
        expect(self.draft).to_contain_text('不依赖电脑输入法', timeout=15000)
        if self.html:
            expect(self.page.locator('#state')).to_have_text('本地文稿')
        else:
            expect(self.page.get_by_role('heading', name='本地文稿', exact=True)).to_be_visible()
            expect(self.page.get_by_text('拖动可练习手势 · 未录音', exact=True)).to_be_hidden()
        expect(self.loc('#voiceTargetHint', '[data-testid="voice-transcript-caption"]')).to_contain_text('按住说话')
        self.snap('home', 'draft')
        self.click('#foldTop', '展开右侧设备')
        self.loc('#deviceTabList', '[data-testid="device-rail"]').wait_for()
        self.snap('device-rail', 'draft')
        self.click('#foldTop', '收起右侧设备')
        self.click('#full', '全屏语音')
        expect(self.draft).to_be_hidden()
        self.snap('full', 'voice-region')
        self.click('#full', '显示文稿')
        expect(self.draft).to_be_visible()
        self.click('#edit', '编辑文稿')
        exact = self.source.input_value()
        assert exact.rstrip('\n') == DRAFT, repr(exact)
        self.snap('editor', 'draft')
        self.click('#edit', '保存文稿')
        return {'Markdown': exact}

    def gestures(self):
        # The HTML's HTTPS simulation is a separate confirmation flow. Use the
        # streaming transport on both sides for comparable automatic commits.
        self.open_settings()
        if not self.html:
            self.button('更改地址', self.drawer).click()
        self.text('#asrUrl', '识别服务地址').fill(STREAM)
        self.click('#saveService', '应用地址', self.drawer)
        if self.html:
            expect(self.page.locator('#asrUrl')).to_have_value(STREAM)
        else:
            expect(self.page.get_by_test_id('active-asr-address')).to_have_text(STREAM)
            self.drawer.get_by_role('switch', name='授权此识别服务').click()
        self.close_settings()
        knob = self.loc('#thumbDisc', '[data-testid="gesture-handle"]')
        selected = self.loc('#candidate', '[data-testid="gesture-candidate"]')
        before = self.draft.inner_text()
        for dx, dy, name, label in ((-48, 0, 'hold-h2', 'H2'), (0, -90, 'cancel', '取消本段')):
            box = knob.bounding_box()
            x, y = box['x'] + box['width']/2, box['y'] + box['height']/2
            self.page.mouse.move(x, y)
            self.page.mouse.down()
            try:
                expect(selected).to_be_visible()
                caption = self.loc('#tempText', '[data-testid="voice-transcript-caption"]')
                expect(caption).to_contain_text(FINAL_TEXT if name == 'hold-h2' else NEXT_TEXT)
                self.page.mouse.move(x+dx, y+dy)
                expect(selected).to_contain_text(label)
                actual = self.draft.inner_text()
                assert actual == before, repr(actual)
                self.snap(name, 'voice-region')
            finally:
                self.page.mouse.up()
            expect(selected).to_be_hidden()
            if name == 'cancel':
                assert self.draft.inner_text() == before
            else:
                expect(self.draft.get_by_text(FINAL_TEXT, exact=True)).to_have_count(1)
                self.snap('committed', 'draft')
                before = self.draft.inner_text()
        return {'draftAfterCommitAndCancel': before, 'finals': 1, 'recognitionEndpoint': STREAM}

    def settings(self):
        self.open_settings()
        order = ['语音服务', '电脑连接', '偏好设置', '文字整理']
        assert self.loc('.settings-nav', '[data-testid="settings-navigation"]').get_by_role('button').all_text_contents() == order
        for key in TABS:
            self.tab(key)
            top = self.snap(f'{key}-top', key)
            if top['scrollState']['max']:
                self.snap_at_offsets(key, key, (40, 190))
                self.move_scroll(100000)
                end = self.snap(f'{key}-end', key)
                assert end['scrollState']['y'] == end['scrollState']['max']
                assert end['close'] == top['close'], (top['close'], end['close'])
            assert top['scrollState']['horizontalOverflow'] <= 1, (key, top['scrollState'])
        self.tab('voice')
        assert self.geometry('voice', None)['scrollState']['y'] == 0
        self.close_settings()
        return {'navigationOrder': order}

    def focus_and_backdrop(self):
        self.open_settings()
        self.tab('computers')
        top = self.geometry('computers', None)
        left, y, right, bottom = top['frame']
        assert abs(y) <= 1 and abs(bottom - self.page.viewport_size['height']) <= 1, top['frame']
        self.page.mouse.click(left + 2, bottom - 2)
        expect(self.drawer).to_be_visible()
        focus = []
        self.click_focus_close()
        for key in ['Tab'] * 8 + ['Shift+Tab'] * 8:
            self.page.keyboard.press(key)
            value = self.drawer.evaluate('el => [el.contains(document.activeElement), '
                'document.activeElement.getAttribute("aria-label") || document.activeElement.textContent.trim()]')
            focus.append(value)
        assert all(inside for inside, _ in focus), focus
        self.page.keyboard.press('Escape')
        expect(self.drawer).to_be_hidden()
        expect(self.button('打开设置')).to_be_focused()
        self.open_settings()
        self.page.mouse.click((right + self.page.viewport_size['width']) / 2, bottom - 2)
        expect(self.drawer).to_be_hidden()
        expect(self.button('打开设置')).to_be_focused()
        return {'tab': focus, 'escapeAndBackdropReturn': '打开设置', 'frame': top['frame'], 'tail': top.get('tail')}

    def click_focus_close(self):
        close = self.page.locator('#closeSettings') if self.html else self.button('关闭', self.drawer)
        close.focus()

    def sheet(self):
        self.click('#more', '更多操作')
        self.click('#openDevices', '电脑连接')
        sheet = self.loc('#deviceSettings .sheet', '[data-testid="floating-sheet"]')
        sheet.wait_for()
        self.snap('computer-sheet', 'sheet')
        self.click('#newDevice', '手动添加', sheet)
        self.snap('computer-sheet-manual', 'sheet')
        self.click('#cancelDevice', '取消', sheet)
        self.page.keyboard.press('Escape')
        expect(sheet).to_be_hidden()
        expect(self.button('更多操作')).to_be_focused()
        return {'afterCancel': 'sheet', 'escapedTo': '更多操作'}

    def model_choice(self):
        return (self.page.locator('#aiServiceMode') if self.html else
                self.drawer.get_by_role('combobox', name='模型服务', exact=True))

    def save_model(self):
        if self.html:
            self.page.locator('#savePipeline').click()
        else:
            save = self.button('保存整理设置', self.drawer).or_(self.button('保存配置草稿', self.drawer))
            save.click()

    def to_model(self):
        self.open_settings()
        self.click('#asrToTextModel', '去配置文字整理模型', self.drawer)
        expect(self.model_choice()).to_be_focused()
        expect(self.button('文字整理', self.drawer)).to_have_attribute('aria-pressed', 'true')
        slot = '#aiServiceConfig' if self.html else '[data-testid="refinement-model-settings"]'
        self.snap('model-unconfigured', 'refinement', slot)
        return slot

    def configuration(self):
        slot = self.to_model()
        chooser = self.model_choice()
        chooser.select_option('mac96')
        expect(self.drawer.get_by_text('qwen2.5:1.5b', exact=True)).to_be_visible()
        expect(self.drawer.get_by_text('chat-completions-json-edits-v1', exact=True)).to_be_visible()
        self.snap('model-mac96', 'refinement', slot)
        self.snap_at_offsets('model-mac96', 'refinement', (190, 290), slot)
        chooser.select_option('custom')
        model_address = self.text('#aiServiceUrl', '模型接口地址')
        model_id = self.text('#aiModelId', '模型 ID')
        model_address.fill('https://model.example.test/invalid')
        model_id.fill('fixture-qwen')
        self.save_model()
        expect(model_address).to_be_focused()
        self.snap('model-invalid-address', 'refinement', slot)
        model_address.fill(MODEL_URL)
        auth = self.loc('#aiAuthMode', 'select[aria-label="认证方式"]')
        auth.select_option('bearer')
        self.snap('model-custom-bearer', 'refinement', slot)
        self.snap_at_offsets('model-custom-bearer', 'refinement', (190, 290), slot)
        if self.html:
            self.page.locator('#toggleAiDemoToken').click()
            example = self.page.locator('#aiDemoToken')
            assert example.input_value() and example.get_attribute('type') == 'password'
        self.save_model()
        self.snap('model-saved', 'refinement', slot)
        self.close_settings()
        self.page.reload(wait_until='domcontentloaded')
        expect(self.draft).to_contain_text('不依赖电脑输入法', timeout=10000)
        self.open_settings()
        asr = self.loc('#asrUrl', '[data-testid="active-asr-address"]')
        if self.html:
            expect(asr).to_have_value(ASR)
        else:
            expect(asr).to_have_text(ASR)
            expect(self.drawer.get_by_role('switch', name='授权此识别服务')).to_be_checked()
        self.click('#asrToTextModel', '去配置文字整理模型', self.drawer)
        expect(self.model_choice()).to_have_value('custom')
        expect(model_address).to_have_value(MODEL_URL)
        expect(model_id).to_have_value('fixture-qwen')
        expect(auth).to_have_value('bearer')
        if self.html:
            expect(example).to_have_value('')
        self.snap('model-reloaded', 'refinement', slot)
        self.close_settings()
        return {'endpoint': MODEL_URL, 'modelId': 'fixture-qwen', 'asrEndpoint': ASR,
                'asrAuthorizationPreserved': True, 'htmlExampleTokenPersisted': False if self.html else None}

    def trial(self):
        self.open_settings()
        self.tab('refinement')
        before = self.draft.inner_text()
        field = self.text('#testInput', '待修复文字')
        field.fill(TRIAL_TEXT)
        self.snap('trial-input', 'refinement', '#pipelineTrial' if self.html else '[data-testid="refinement-trial"]')
        self.click('#tryPipeline', '本地试运行', self.drawer)
        result = self.loc('#processResult', '[data-testid="refinement-result"]')
        expect(result).to_contain_text(TRIAL_TEXT)
        result.scroll_into_view_if_needed()
        slot = '#processResult' if self.html else '[data-testid="refinement-result"]'
        self.snap('trial-result', 'refinement', slot)
        self.snap_at_offsets('trial-result', 'refinement', (190, 290), slot)
        readback = result.inner_text()
        assert readback.count(TRIAL_TEXT) >= 2, readback
        self.close_settings()
        assert self.draft.inner_text() == before
        return {'trialInput': TRIAL_TEXT, 'trialResult': readback, 'draftUnchanged': True}

    def review(self):
        self.open_settings()
        self.tab('refinement')
        self.click('#openTextReview', '段落审阅', self.drawer)
        dialog = self.loc('#r23Dialog', '[data-testid="settings-drawer"]')
        expect(dialog).to_be_visible()
        if not self.html:
            expect(self.button('返回文字整理', dialog)).to_be_visible()
        section = 'review' if self.html else 'refinement'
        self.snap('review-list', section)
        row = dialog.get_by_role('button').filter(has_text=FINAL_TEXT).first
        found = bool(row.count())
        if found:
            row.click()
            expect(dialog).to_contain_text(FINAL_TEXT)
            self.snap('review-detail', section)
        elif self.html:
            self.button('审阅合成示例', dialog).click()
            self.snap('review-example', section, comparable=False)
        return {'observed': dialog.inner_text(), 'targetSegmentFound': found}


def run_flow(browser, origin, output, variant, dimensions):
    width, height = map(int, dimensions.split('x'))
    html = variant == 'html'
    report = {'cases': {}, 'captures': {}, 'requests': [], 'errors': []}
    context = browser.new_context(viewport={'width': width, 'height': height}, locale='zh-CN',
                                  device_scale_factor=1, reduced_motion='reduce', service_workers='block',
                                  permissions=['microphone'])
    try:
        def route_asset(route):
            url = route.request.url
            if url == ASR:
                method = route.request.method
                report['requests'].append({'kind': 'synthetic ASR', 'method': method})
                headers = {'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST',
                           'access-control-allow-headers': route.request.headers.get('access-control-request-headers', ''),
                           'cross-origin-resource-policy': 'cross-origin'}
                if method == 'OPTIONS':
                    route.fulfill(status=204, headers=headers)
                else:
                    route.fulfill(json={'text': FINAL_TEXT, 'lang': 'zh', 'is_final': True}, headers=headers)
            elif url == origin + '/voice-input/receiver/binding':
                report['requests'].append({'kind': 'unpaired receiver fixture', 'method': route.request.method})
                route.fulfill(body='null', content_type='application/json')
            elif url.startswith((origin + '/__voice_refinement/', origin + '/voice-input/')):
                report['requests'].append({'kind': 'disabled service bridge', 'method': route.request.method,
                                           'path': urlparse(url).path})
                route.fulfill(status=404, json={'error': 'disabled for isolated screenshot evidence'})
            elif url.startswith(origin + '/'):
                route.continue_()
            else:
                report['requests'].append({'kind': 'blocked external request', 'method': route.request.method,
                                           'host': urlparse(url).hostname})
                route.abort()

        def route_stream(socket):
            stream = {'kind': 'synthetic WSS ASR', 'starts': 0, 'pcmBytes': 0, 'stops': 0}
            text = NEXT_TEXT if any(r.get('kind') == stream['kind'] for r in report['requests']) else FINAL_TEXT
            report['requests'].append(stream)
            def reply(final):
                # The wire's text is a delta. Finalize the partial without duplicating it.
                socket.send(json.dumps({'mode': 'online', 'wav_name': stream['id'],
                                        'text': '' if final else text, 'is_final': final}))
            def on_message(message):
                if isinstance(message, bytes):
                    before = stream['pcmBytes']
                    stream['pcmBytes'] += len(message)
                    if before <= 640 < stream['pcmBytes'] and stream.get('id'):
                        reply(False)
                    return
                control = json.loads(message)
                if control.get('is_speaking') is True:
                    stream['starts'] += 1
                    stream['id'] = control.get('wav_name')
                elif control.get('is_speaking') is False:
                    stream['stops'] += 1
                    if stream['pcmBytes'] > 640 and stream.get('id'):
                        reply(True)
            socket.on_message(on_message)

        context.route('**/*', route_asset)
        context.route_web_socket(STREAM, route_stream)
        if html:
            # Remove the preview's default offline sample computer for the unpaired counterpart.
            context.add_init_script('''if (!localStorage.getItem('voice-gesture-demo-r2')) {
                localStorage.setItem('voice-gesture-demo-r2', JSON.stringify({deviceListInitialized:true, devices:[]}));
            }''')
        page = context.new_page()
        page.set_default_timeout(3500)
        page.on('pageerror', lambda error: report['errors'].append(str(error)[:350]))
        page.goto(origin + ('/__parity_reference.html' if html else '/'), wait_until='domcontentloaded', timeout=20000)
        flow = Flow(page, output, html, report)
        if not flow.run('bootstrap', 'Use editor and device rail to set identical fixture draft and local target.', flow.initial):
            return report
        ready = flow.run('asr-configuration', 'Reject invalid address, apply valid fixture, grant only the separate ASR and microphone scopes.', flow.with_asr)
        if not ready:
            page.reload(wait_until='domcontentloaded')
        for name, expected, operation in (
            ('home', 'Draft source remains exact across rail, full-screen, and editor.', flow.home),
            ('settings', 'Four tabs, same offset and true end where applicable, no horizontal overflow, close fixed.', flow.settings),
            ('focus', 'Left bottom stays open, right closes, Tab stays in drawer, Escape and backdrop restore focus.', flow.focus_and_backdrop),
            ('independent-sheet', 'More actions opens separate sheet; manual form cancels; Escape restores More actions.', flow.sheet),
            ('model-configuration', 'Cross-entry focuses model; Mac96, invalid URL, custom Bearer, save and reload preserve separate ASR.', flow.configuration),
            ('local-trial', 'Original and local result are read back without altering the manuscript.', flow.trial),
            ('gestures', 'Draft unchanged during hold and cancel; valid release commits exactly once.', flow.gestures),
            ('segment-review', 'Open the review list through refinement and open the fixture segment when available.', flow.review),
        ):
            if not flow.run(name, expected, operation):
                page.reload(wait_until='domcontentloaded')
        return report
    finally:
        context.close()


def mean11(image):
    integral = np.pad(image, ((1, 0), (1, 0), (0, 0))).cumsum(0).cumsum(1)
    return (integral[11:, 11:] - integral[:-11, 11:] - integral[11:, :-11] + integral[:-11, :-11]) / 121


def ssim(a, b):
    if a.size != b.size or min(a.size) < 11:
        return None
    x, y = (np.asarray(img.convert('RGB'), dtype=np.float64) for img in (a, b))
    mx, my = mean11(x), mean11(y)
    vx, vy = mean11(x*x)-mx*mx, mean11(y*y)-my*my
    cov = mean11(x*y)-mx*my
    c1, c2 = (0.01*255)**2, (0.03*255)**2
    return round(float(np.mean((2*mx*my+c1)*(2*cov+c2) / ((mx*mx+my*my+c1)*(vx+vy+c2))))*100, 3)


def area(rect):
    l, t, r, b = rect
    return max(0, r-l) * max(0, b-t)


def overlap(a, b):
    return [max(a[0],b[0]),max(a[1],b[1]),min(a[2],b[2]),min(a[3],b[3])]


def region(a, b, rect_a, rect_b):
    if not rect_a or not rect_b:
        return None
    viewport = [0, 0, a.width, a.height]
    p, q = overlap(rect_a, viewport), overlap(rect_b, viewport)
    rect = overlap(p, q)
    clip = [math.ceil(rect[0]), math.ceil(rect[1]), math.floor(rect[2]), math.floor(rect[3])]
    union = area(p) + area(q) - area(rect)
    return {'ssim': ssim(a.crop(clip), b.crop(clip)) if area(clip) else None, 'rect': clip,
            'unshared_area_pct': round(100 * (1-area(rect)/union), 3) if union else None,
            'masked_pct': 0, 'html_rect': p, 'rn_rect': q}


def score(h, r):
    if not h or not r:
        return {'status': 'pending', 'reason': 'missing counterpart capture'}
    scroll = [(side.get('scrollState') or {}).get('y') for side in (h, r)]
    diagnostic = not h['comparable'] or not r['comparable'] or scroll[0] != scroll[1]
    with Image.open(h['path']) as a, Image.open(r['path']) as b:
        if a.size != b.size:
            return {'status': 'pending', 'reason': 'image dimensions differ'}
        return {'status': 'diagnostic' if diagnostic else 'measured',
                'reason': 'different offsets or no equivalent starting state' if diagnostic else None,
                'whole_screen_ssim': ssim(a, b), 'scroll_px': scroll,
                'content': region(a, b, h.get('content'), r.get('content')),
                'white_surface': region(a, b, h.get('surface'), r.get('surface'))}


def write_report(output, report):
    report['ssim'] = {}
    for size, pair in report['runs'].items():
        h = pair.get('html', {}).get('captures', {})
        r = pair.get('rn', {}).get('captures', {})
        report['ssim'][size] = {k: score(h.get(k), r.get(k)) for k in sorted(h.keys() | r.keys())}
    (output / 'results.json').write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('output', type=Path, nargs='?')
    cli.add_argument('--html', type=Path, default=ROOT / 'apps/prototype-preview/voice-input.html')
    cli.add_argument('--html-sha256')
    cli.add_argument('--web', type=Path, help='Immutable Expo Web export; omit only for HTML-only diagnostics.')
    cli.add_argument('--source-manifest', type=Path, help='Optional pre-export manifest from --print-source.')
    cli.add_argument('--print-source', action='store_true')
    cli.add_argument('--viewport', action='append', choices=VIEWPORTS)
    args = cli.parse_args()
    if args.print_source:
        print(json.dumps(source_identity(), indent=2))
        return
    if not args.output:
        cli.error('output is required')
    if args.web and not (args.web / 'index.html').is_file():
        cli.error('Web export is missing index.html')
    source = args.html.read_bytes()
    if args.html_sha256 and args.html_sha256 != sha(source):
        cli.error(f'HTML digest mismatch: {sha(source)}')
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=False)
    web_assets = {str(path.relative_to(args.web)): sha(path.read_bytes()) for path in sorted(args.web.rglob('*'))
                  if path.suffix in {'.js', '.wasm', '.html'}} if args.web else {}
    export_manifest = json.loads(args.source_manifest.read_text()) if args.source_manifest else None
    report = {'html_sha256': sha(source), 'web_assets_sha256': web_assets, 'pre_export_source': export_manifest,
              'source_observed_at_capture_start': source_identity(), 'runs': {}, 'ssim_method': 'RGB 11x11 uniform windows; same coordinates; no masks',
              'protocol': 'zh-CN, CSS pixels, DPR 1, fake microphone and isolated ASR, external requests blocked'}
    handler = partial(EvidenceServer, directory=str(args.web or output), reference=source)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        origin = f'http://127.0.0.1:{server.server_port}'
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(channel='chrome', args=['--use-fake-device-for-media-stream', '--mute-audio'])
                report['browser'] = browser.version
                try:
                    for size in args.viewport or VIEWPORTS:
                        report['runs'][size] = pair = {}
                        for variant in (('html', 'rn') if args.web else ('html',)):
                            pair[variant] = run_flow(browser, origin, output / size / variant, variant, size)
                            print(size, variant, {name: row['status'] for name, row in pair[variant]['cases'].items()}, flush=True)
                finally:
                    browser.close()
        finally:
            server.shutdown()
            thread.join()
            report['source_observed_at_capture_end'] = source_identity()
            write_report(output, report)
    print(output / 'results.json')


if __name__ == '__main__':
    def stop(_sig, _frame):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, stop)
    main()
