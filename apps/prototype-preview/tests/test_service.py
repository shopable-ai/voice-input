import json
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


PREVIEW = (Path(__file__).resolve().parents[1] / 'voice-input.html').as_uri()
DEV_PREVIEW = PREVIEW + '?dev=1'
KEY = 'voice-gesture-demo-r2'
LOCAL = 'ws://192.168.1.101:8000/asr'
REMOTE = 'https://asr.example.com/v1'
STORAGE_AND_MEDIA = """
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
        if (this === window.localStorage && window.__mockWriteFails) {
            throw new Error('test storage failure');
        }
        return setItem.call(this, key, value);
    };
    Object.defineProperty(navigator, 'mediaDevices', {value: {
        getUserMedia() {
            sessionStorage.mockCaptureCalls = Number(sessionStorage.mockCaptureCalls || 0) + 1;
            throw new Error('The prototype must not request a microphone');
        },
    }});
"""


def load(page, saved):
    page.evaluate('([key, saved]) => localStorage.setItem(key, JSON.stringify(saved))', [KEY, saved])
    page.reload()


def stored(page):
    return page.evaluate('key => JSON.parse(localStorage.getItem(key))', KEY)


def state(page):
    return page.evaluate('__voiceDemo.state')


def open_settings(page):
    page.locator('#settingsButton').click()
    expect(page.locator('#closeSettings')).to_be_focused()


def check_close(page):
    open_settings(page)
    categories = page.get_by_role('navigation', name='设置分类').get_by_role('button')
    expect(categories).to_have_text(['语音服务', '电脑连接', '偏好设置', '文字整理'])
    expect(categories.first).to_have_attribute('aria-pressed', 'true')
    page.keyboard.press('Tab')
    expect(categories.first).to_be_focused()
    page.keyboard.press('Tab')
    expect(categories.nth(1)).to_be_focused()
    page.keyboard.press('Enter')
    expect(categories.nth(1)).to_have_attribute('aria-pressed', 'true')
    expect(page.locator('#settingsDevices #deviceList')).to_be_visible()
    expect(page.locator('#serviceSheet')).to_be_hidden()
    page.locator('#openPreferences').click()
    expect(page.locator('#settingsPreferences')).to_be_visible()
    expect(page.get_by_role('button', name='手动选择格式')).to_have_count(0)
    page.locator('#closeSettings').click()
    expect(page.locator('#settings')).to_be_hidden()
    open_settings(page)
    page.locator('#openPreferences').click()
    page.locator('#done').click()
    expect(page.locator('#settings')).to_be_hidden()
    open_settings(page)
    page.keyboard.press('Escape')
    expect(page.locator('#settings')).to_be_hidden()
    open_settings(page)
    page.locator('#openPipeline').click()
    page.locator('#savePipeline').click()
    expect(page.locator('#pipelineSaveStatus')).to_have_text('已保存配置。')
    expect(page.locator('#settings')).to_be_visible()
    expect(categories.last).to_have_attribute('aria-pressed', 'true')
    page.locator('#closeSettings').click()
    expect(page.locator('#settings')).to_be_hidden()
    print('Settings order, keyboard navigation, no manual format, save in place, close and Escape PASS', flush=True)


def check_service(page):
    baseline = state(page)
    open_settings(page)
    service = page.get_by_role('region', name='语音识别服务', exact=True)
    address = service.locator('#asrUrl')
    address_label = service.locator('#asrAddressLabel')
    status = service.locator('#asrStatus')
    apply = service.locator('#saveService')
    cancel = service.locator('#cancelAsr')
    advanced = service.locator('#asrAdvanced summary')
    model = service.locator('#asrModel')
    language = service.get_by_role('combobox', name='识别语言', exact=True)
    reset = service.locator('#resetAsr')
    remove = service.locator('#confirmResetAsr')
    remove_error = service.locator('#asrRestoreError')
    expect(service).to_be_visible()
    expect(address_label).to_have_text('服务器地址')
    expect(address_label).to_have_attribute('for', 'asrUrl')
    expect(service.get_by_role('textbox', name='服务器地址', exact=True)).to_have_count(1)
    expect(address).to_have_accessible_name('服务器地址')
    expect(address).to_be_visible()
    expect(address).to_be_editable()
    expect(address).to_have_value('')
    expect(address).to_have_accessible_description(re.compile('支持 WSS、HTTPS'))
    expect(service.locator('#editAsr, #asrCurrentUrl, #asrCurrentDetail, .asr-state')).to_have_count(0)
    expect(service.locator('#asrRemoval, #cancelResetAsr')).to_have_count(0)
    expect(service.get_by_role('checkbox', include_hidden=True)).to_have_count(0)
    expect(service).not_to_contain_text(re.compile('允许向此地址发送录音|待授权|已授权'))
    expect(model).to_be_hidden()
    expect(status).to_be_empty()
    expect(reset).to_be_visible()
    expect(reset).to_be_disabled()
    expect(remove).to_be_hidden()
    expect(apply).to_be_hidden()
    expect(cancel).to_be_hidden()
    address.press('Enter')
    expect(status).to_be_empty()
    assert state(page)['asr'] is stored(page)['asr'] is None
    address.fill(LOCAL)
    expect(reset).to_be_visible()
    expect(reset).to_have_role('button')
    expect(reset).to_have_accessible_name('清除服务器地址')
    expect(reset).to_be_enabled()
    expect(apply).to_be_visible()
    expect(cancel).to_be_visible()
    reset.click()
    expect(address).to_have_value('')
    expect(address).to_be_focused()
    expect(reset).to_be_visible()
    expect(reset).to_be_disabled()
    expect(apply).to_be_hidden()
    expect(cancel).to_be_hidden()
    expect(remove).to_be_hidden()
    assert state(page)['asr'] is stored(page)['asr'] is None

    advanced.click()
    model.fill('model-without-address')
    expect(apply).to_be_visible()
    apply.click()
    expect(status).to_contain_text('请填写服务地址')
    expect(address).to_have_attribute('aria-invalid', 'true')
    expect(address).to_have_accessible_description(re.compile('请填写服务地址'))
    expect(address).to_be_focused()
    assert state(page)['asr'] is stored(page)['asr'] is None
    cancel.click()
    expect(status).to_be_empty()
    expect(address).not_to_have_attribute('aria-invalid', 'true')
    expect(model).to_have_value('')
    if model.is_visible():
        advanced.click()

    invalid_addresses = [('https:asr.example.com', '请输入以 WSS'),
                         ('ws://public.example.com/asr', '公网地址须用 HTTPS 或 WSS'),
                         ('http://127.0.0.1:1/recognize', '指向手机自身'),
                         ('https://asr.example.com:0/asr', '主机名和端口'),
                         ('https://-asr.example.com/asr', '主机名和端口'),
                         ('https://.example.com/asr', '主机名和端口'),
                         ('https://user:pass@asr.example.com/v1', '请移除'),
                         ('https://asr.example.com/v1?token=example', '请移除')]
    for value, message in invalid_addresses:
        address.fill(value)
        apply.click()
        expect(status).to_contain_text(message)
        expect(address).to_have_attribute('aria-invalid', 'true')
        expect(address).to_have_accessible_description(re.compile(message))
        expect(address).to_be_focused()
        assert state(page)['asr'] is stored(page)['asr'] is None
    for value, transport in [('http://192.168.1.101:8000/asr', 'HTTP 整段转写'),
                             (REMOTE, 'HTTP 整段转写'),
                             ('wss://asr.example.com/v1', 'WebSocket 实时转写'),
                             (LOCAL, 'WebSocket 实时转写')]:
        address.fill(value)
        expect(page.locator('#asrTransport')).to_have_text(transport)
        expect(status).to_be_empty()
        expect(address).not_to_have_attribute('aria-invalid', 'true')
    advanced.click()
    expect(service.locator('#asrAddressHelp')).to_contain_text('本页为模拟转写。支持 WSS、HTTPS')
    expect(service.locator('#asrAddressHelp')).to_be_visible()
    expect(service.get_by_role('combobox')).to_have_count(1)
    expect(service).not_to_contain_text(re.compile('认证方式|登录会话'))
    model.fill('custom-model')
    language.select_option('zh')
    address.press('Enter')
    expect(address).to_be_visible()
    expect(address).to_have_value(LOCAL)
    expect(address).to_be_focused()
    expect(apply).to_be_hidden()
    expect(cancel).to_be_hidden()
    expect(reset).to_be_visible()
    expect(remove).to_be_hidden()
    expect(service.get_by_role('checkbox', include_hidden=True)).to_have_count(0)
    expected = {'url': LOCAL, 'model': 'custom-model', 'language': 'zh'}
    assert state(page)['asr'] == stored(page)['asr'] == expected
    print('Persistent address field, accessible validation and configuration in one keyboard action PASS', flush=True)

    page.reload()
    open_settings(page)
    expect(address).to_be_visible()
    expect(address).to_be_editable()
    expect(address).to_have_value(LOCAL)
    expect(model).to_be_hidden()
    advanced.click()
    expect(model).to_have_value('custom-model')
    expect(language).to_have_value('zh')
    expect(apply).to_be_hidden()
    expect(cancel).to_be_hidden()
    language.select_option('en')
    expect(apply).to_have_text('保存设置')
    cancel.click()
    expect(language).to_have_value('zh')
    language.select_option('ja')
    apply.click()
    expect(service.locator('#asrFeedback')).to_have_text('语音设置已保存')
    expect(service.locator('#asrFeedback')).to_be_visible()
    assert state(page)['asr'] == stored(page)['asr'] == {**expected, 'language': 'ja'}
    language.select_option('zh')
    apply.click()
    assert state(page)['asr'] == stored(page)['asr'] == expected
    model.fill('discarded-model')
    expect(apply).to_be_visible()
    expect(cancel).to_be_visible()
    model.fill('custom-model')
    expect(apply).to_be_hidden()
    expect(cancel).to_be_hidden()
    model.fill('discarded-model')
    cancel.click()
    expect(address_label).to_be_focused()
    expect(model).to_have_value('custom-model')
    expect(apply).to_be_hidden()
    expect(cancel).to_be_hidden()
    assert state(page)['asr'] == stored(page)['asr'] == expected

    address.clear()
    expect(reset).to_be_visible()
    expect(reset).to_be_disabled()
    expect(apply).to_be_hidden()
    expect(remove).to_be_visible()
    expect(remove).to_have_accessible_name('移除地址')
    expect(remove).to_have_accessible_description(re.compile('识别模型 ID.*自动识别'))
    expect(cancel).to_be_visible()
    address.press('Enter')
    expect(address).to_have_value('')
    expect(address).to_be_focused()
    expect(remove).to_be_visible()
    expect(status).to_be_empty()
    assert state(page)['asr'] == stored(page)['asr'] == expected
    cancel.click()
    expect(address_label).to_be_focused()
    expect(address).to_have_value(LOCAL)
    expect(reset).to_be_visible()
    expect(remove).to_be_hidden()

    for leave in ('#openPreferences', '#closeSettings'):
        address.fill(REMOTE)
        expect(apply).to_be_visible()
        page.locator(leave).click()
        if leave == '#openPreferences':
            expect(page.locator('#settingsSaveStatus')).to_have_text('未保存的语音设置已放弃。')
            page.locator('#openService').click()
        else:
            expect(page.locator('#notice')).to_contain_text('未保存的语音设置已放弃。')
            open_settings(page)
        expect(address).to_be_visible()
        expect(address).to_have_value(LOCAL)
        expect(apply).to_be_hidden()
        expect(cancel).to_be_hidden()
        assert state(page)['asr'] == stored(page)['asr'] == expected

    address.click()
    expect(address).to_be_focused()
    address.fill(REMOTE)
    page.evaluate('window.__mockWriteFails = true')
    apply.click()
    expect(page.locator('#asrSaveError')).to_have_text('无法保存地址，请重试。')
    expect(address).to_have_value(REMOTE)
    expect(apply).to_be_visible()
    expect(cancel).to_be_visible()
    assert state(page)['asr'] == stored(page)['asr'] == expected
    page.evaluate('window.__mockWriteFails = false')
    apply.click()
    expect(address_label).to_be_focused()
    expect(address).to_be_visible()
    expect(address).to_have_value(REMOTE)
    expect(apply).to_be_hidden()
    expect(cancel).to_be_hidden()
    expect(page.locator('#asrSaveError')).to_be_empty()
    expected = {**expected, 'url': REMOTE}
    assert state(page)['asr'] == stored(page)['asr'] == expected
    page.reload()
    open_settings(page)
    expect(address).to_be_visible()
    expect(address).to_have_value(REMOTE)
    expect(service).not_to_contain_text(re.compile('允许向此地址发送录音|待授权|已授权'))
    reset.click()
    expect(address).to_have_value('')
    expect(address).to_be_focused()
    expect(reset).to_be_visible()
    expect(reset).to_be_disabled()
    expect(apply).to_be_hidden()
    expect(remove).to_be_visible()
    expect(remove).to_have_text('移除地址')
    expect(cancel).to_be_visible()
    assert state(page)['asr'] == stored(page)['asr'] == expected
    cancel.click()
    expect(address_label).to_be_focused()
    expect(remove).to_be_hidden()
    expect(address).to_have_value(REMOTE)
    expect(reset).to_be_visible()
    assert state(page)['asr'] == stored(page)['asr'] == expected
    reset.click()
    page.evaluate('window.__mockWriteFails = true')
    remove.click()
    expect(remove_error).to_have_text('无法移除服务器地址，请重试。')
    expect(remove).to_be_visible()
    expect(cancel).to_be_visible()
    expect(address).to_have_value('')
    assert state(page)['asr'] == stored(page)['asr'] == expected
    page.evaluate('window.__mockWriteFails = false')
    remove.click()
    expect(address).to_be_visible()
    expect(address).to_have_value('')
    expect(address_label).to_be_focused()
    expect(reset).to_be_visible()
    expect(reset).to_be_disabled()
    expect(remove).to_be_hidden()
    expect(remove_error).to_be_empty()
    expect(apply).to_be_hidden()
    expect(cancel).to_be_hidden()
    assert state(page)['asr'] is stored(page)['asr'] is None
    page.reload()
    open_settings(page)
    expect(address).to_be_visible()
    expect(address).to_have_value('')
    expect(reset).to_be_visible()
    expect(reset).to_be_disabled()
    for key in ('md', 'target', 'devices', 'deliveries'):
        assert state(page)[key] == baseline[key], key
    assert stored(page)['microphoneAuthorized'] is False
    assert stored(page)['processing']['cloudConsent'] is False
    page.locator('#closeSettings').click()
    print('Inline clear, explicit removal, discard, reload, and storage failure recovery PASS', flush=True)


def check_legacy(page):
    address = page.get_by_role('textbox', name='服务器地址', exact=True)
    reset = page.locator('#resetAsr')
    apply = page.locator('#saveService')
    expected = {'url': REMOTE, 'model': 'old-model', 'language': 'en'}
    for old_fields in ({'remoteConsent': True, 'auth': 'bearer'},
                       {'remoteConsent': False, 'auth': 'session'}, {}):
        load(page, {'asr': {**expected, 'transport': 'http', **old_fields}})
        open_settings(page)
        expect(address).to_be_visible()
        expect(address).to_be_editable()
        expect(address).to_have_value(REMOTE)
        expect(reset).to_be_visible()
        expect(apply).to_be_hidden()
        assert state(page)['asr'] == stored(page)['asr'] == expected, old_fields

    profiles = {'local': {'url': LOCAL, 'transport': 'ws', 'model': 'local-model'},
                'company': {'url': REMOTE, 'transport': 'http', 'auth': 'bearer', 'remoteConsent': True}}
    for mode, expected in (
        ('local', {'url': LOCAL, 'model': 'local-model', 'language': 'auto'}),
        ('company', {'url': REMOTE, 'model': '', 'language': 'auto'}),
    ):
        load(page, {'asr': {'mode': mode, 'profiles': profiles}})
        open_settings(page)
        expect(address).to_be_visible()
        expect(address).to_have_value(expected['url'])
        expect(reset).to_be_visible()
        expect(apply).to_be_hidden()
        assert state(page)['asr'] == stored(page)['asr'] == expected, mode

    for invalid in (
        {'mode': 'none', 'profiles': profiles},
        {'mode': 'company', 'profiles': {'local': profiles['local']}},
        {'mode': 'company', 'profiles': {**profiles, 'company': {'url': 'http://public.example.com/asr'}}},
        {'url': 'https://asr.example.com/v1?token=example', 'remoteConsent': True},
        {'url': 1},
        REMOTE,
    ):
        load(page, {'asr': invalid})
        open_settings(page)
        expect(address).to_be_visible()
        expect(address).to_have_value('')
        expect(reset).to_be_visible()
        expect(reset).to_be_disabled()
        expect(apply).to_be_hidden()
        assert state(page)['asr'] is stored(page)['asr'] is None, invalid
    print('Legacy flat and profile settings keep valid endpoints, models and languages without obsolete authentication flags PASS', flush=True)


def check_permissions(page):
    open_settings(page)
    mic = page.get_by_role('switch', name='麦克风权限')
    expect(mic).not_to_be_checked()
    mic.check()
    baseline_storage = stored(page)
    page.locator('#openPipeline').click()
    profile = page.locator('#processProfile')
    config = page.locator('#aiServiceConfig')
    mode = page.locator('#aiServiceMode')
    fields = page.locator('#aiServiceFields')
    url = page.get_by_role('textbox', name='模型接口地址', exact=True)
    model = page.get_by_role('textbox', name='模型 ID', exact=True)
    expect(config).to_be_visible()
    expect(mode).to_be_hidden()
    profile.select_option('ai')
    expect(mode).to_be_hidden()
    config.locator('summary').click()
    expect(mode).to_be_visible()
    expect(mode).to_have_value('none')
    assert mode.locator('option').evaluate_all('options => options.map(option => option.value)') == [
        'none', 'mac96', 'custom',
    ]
    expect(fields).to_be_hidden()
    mode.select_option('mac96')
    expect(page.locator('#aiPresetUrl')).to_have_text('https://mac96.example.test:19443/v1/chat/completions')
    expect(page.locator('#aiPresetModel')).to_have_text('qwen2.5:1.5b')
    expect(page.locator('#aiCustomFields')).to_be_hidden()
    expect(page.locator('#aiPresetValues')).to_contain_text('Bearer（正式接入时由应用托管）')

    mode.select_option('custom')
    model_endpoint = 'https://model.example.test/v1/chat/completions'
    url.fill(model_endpoint)
    model.fill('example-model')
    expect(config.get_by_role('combobox')).to_have_count(2)
    expect(config.get_by_label('认证方式', exact=True)).to_have_value('none')
    expect(page.locator('#aiTokenDemo')).to_be_hidden()
    expect(page.locator('#aiServiceStatus')).to_have_text('配置格式有效 · 模拟预览，服务尚未验证')
    page.locator('#pipelineDetails > summary').click()
    for selector in ('#cloudConsent', '#autoApply', '#simulateFailure'):
        expect(page.locator(selector)).to_be_hidden()

    protected = '不要改 30s 和 /tmp/sample，保留代码 `timeout=30s`。'
    raw = '先把它放在首页，不对，放到设置里面。\n' + protected
    suggestion = '把它放到设置里面。\n' + protected
    page.locator('#testInput').fill(raw)
    page.locator('#tryPipeline').click()
    expect(page.locator('#resultRaw')).to_have_text(raw)
    expect(page.locator('#resultLocal')).to_have_text(raw)
    expect(page.locator('#resultSuggestion')).to_have_text(suggestion)
    expect(page.locator('#resultCallMeta')).to_contain_text('实际模型请求 0 次')
    page.locator('#useSuggestion').click()
    expect(page.locator('#resultFinal')).to_have_text(suggestion)
    page.locator('#keepRaw').click()
    expect(page.locator('#resultFinal')).to_have_text(raw)
    assert stored(page) == baseline_storage

    page.locator('#savePipeline').click()
    expect(page.locator('#pipelineSaveStatus')).to_have_text('已保存配置。段落审阅仍需逐段确认。')
    expect(page.locator('#settings')).to_be_visible()
    page.locator('#closeSettings').click()
    expect(page.locator('#settings')).to_be_hidden()
    page.reload()
    open_settings(page)
    expect(mic).to_be_checked()
    saved = stored(page)
    assert saved['microphoneAuthorized'] is True
    assert saved['processing']['cloudConsent'] is saved['processing']['autoApply'] is False
    assert saved['processing']['aiService'] == {
        'mode': 'custom', 'url': model_endpoint, 'model': 'example-model', 'auth': 'none',
    }
    assert saved == {**baseline_storage, 'processing': saved['processing']}
    page.locator('#openPipeline').click()
    expect(profile).to_have_value('ai')
    config.locator('summary').click()
    expect(mode).to_have_value('custom')
    expect(url).to_have_value(model_endpoint)
    expect(model).to_have_value('example-model')

    review_entry = page.locator('#openTextReview')
    review = page.get_by_role('dialog', name='文字修复')
    authorize = review.get_by_role('button', name='授权本段并模拟修复')
    for should_authorize in (False, True):
        review_entry.click()
        review.get_by_role('button', name='审阅合成示例').click()
        expect(review).to_contain_text(model_endpoint)
        expect(review).to_contain_text('模型 ID · example-model')
        expect(review).to_contain_text('模型请求与电脑投递均为 0 次')
        expect(review.get_by_role('button', name='保留转录原文')).to_have_count(0)
        if should_authorize:
            authorize.click()
            review.get_by_role('button', name='保留转录原文').click()
            expect(review).to_contain_text('已保留转录原文。')
        review.get_by_role('button', name='关闭文字修复').click()
        expect(review_entry).to_be_focused()
        assert stored(page) == saved

    page.locator('#closeSettings').click()
    print('Model configuration, independent offline trial, per-paragraph authorization and microphone isolation PASS', flush=True)


def check_inline_clear(address, reset, cancel):
    expect(address).to_be_in_viewport(ratio=1)
    expect(reset).to_be_in_viewport(ratio=1)
    field, button = address.bounding_box(), reset.bounding_box()
    assert field and button, (field, button)
    tolerance = 0.5
    assert abs(button['width'] - 44) <= tolerance, button
    assert abs(button['height'] - 44) <= tolerance, button
    for start, size in (('x', 'width'), ('y', 'height')):
        assert button[start] >= field[start] - tolerance, (field, button)
        assert button[start] + button[size] <= field[start] + field[size] + tolerance, (field, button)
    direction, padding, border = address.evaluate('''e => {
        const style = getComputedStyle(e);
        return [style.direction, parseFloat(style.paddingInlineEnd), parseFloat(style.borderInlineEndWidth)];
    }''')
    if direction == 'rtl':
        end_gap = button['x'] - field['x']
    else:
        end_gap = field['x'] + field['width'] - button['x'] - button['width']
    assert end_gap <= button['width'] / 2, (direction, field, button)
    assert padding >= end_gap + button['width'] - border - tolerance, (padding, field, button)

    reset.click()
    expect(address).to_have_value('')
    expect(reset).to_be_visible()
    expect(reset).to_be_disabled()
    empty_padding = address.evaluate('e => parseFloat(getComputedStyle(e).paddingInlineEnd)')
    assert empty_padding == padding, (empty_padding, padding)
    assert reset.bounding_box() == button
    cancel.click()


def check_layout(page):
    labels = page.locator('#svg .direction-labels text')
    assert labels.count() == 11
    assert all('远' not in label for label in labels.all_text_contents())
    offsets = labels.evaluate_all('''labels => {
      const ring = document.querySelector('#svg .guide circle.outer');
      return Object.fromEntries(labels.map(text => {
        const label = text.parentElement;
        const {e, f} = label.transform.baseVal.getItem(0).matrix;
        const radius = Math.hypot(e - ring.cx.baseVal.value, f - ring.cy.baseVal.value);
        return [label.dataset.f, radius - ring.r.baseVal.value];
      }));
    }''')
    assert all(offsets[key] < 0 for key in ('h2', 'h3', 'nl')), offsets
    assert all(offsets[key] > 0 for key in ('h1', 'h4', 'nn')), offsets
    address_value = REMOTE + '/recognition' * 12
    load(page, {'md': chr(10).join(f'文稿第 {i} 行' for i in range(100)), 'asr': {'url': address_value}})
    address = page.get_by_role('textbox', name='服务器地址', exact=True)
    reset = page.get_by_role('button', name='清除服务器地址', exact=True)
    cancel = page.locator('#cancelAsr')
    apply = page.locator('#saveService')
    for width, height in [(390, 844), (360, 640), (320, 568), (320, 420), (844, 390)]:
        page.set_viewport_size({'width': width, 'height': height})
        draft = page.locator('#textView')
        assert draft.evaluate('e => (e.scrollTop = 16, e.scrollTop)') == 16
        open_settings(page)
        assert draft.evaluate('e => e.scrollTop') == 16
        expect(address).to_have_value(address_value)
        check_inline_clear(address, reset, cancel)
        expect(address).to_have_value(address_value)
        if width == 320:
            service = page.locator('#serviceSheet')
            service.evaluate("e => e.setAttribute('dir', 'rtl')")
            try:
                expect(address).to_have_css('direction', 'rtl')
                check_inline_clear(address, reset, cancel)
            finally:
                service.evaluate("e => e.removeAttribute('dir')")
        page.locator('#asrAdvanced summary').click()
        expect(apply).to_be_hidden()
        rows = page.locator('.asr-option').evaluate_all('''rows => rows.map(row => {
            const label = row.querySelector('label').getBoundingClientRect();
            const field = row.querySelector('input, select').getBoundingClientRect();
            return { left: field.left, right: field.right, height: field.height,
                     inline: label.right <= field.left && label.top === field.top };
        })''')
        assert len(rows) == 2 and all(row['inline'] and row['height'] >= 44 for row in rows), rows
        assert all(row['left'] == rows[0]['left'] and row['right'] == rows[0]['right'] for row in rows), rows
        page.locator('#asrModel').fill('layout-draft')
        apply.scroll_into_view_if_needed()
        expect(apply).to_be_in_viewport(ratio=1)
        expect(page.locator('#closeSettings')).to_be_in_viewport(ratio=1)
        scroll = page.locator('#settingsScroll').evaluate('''e => ({
            width: e.clientWidth, scrollWidth: e.scrollWidth, top: e.scrollTop,
        })''')
        assert scroll['scrollWidth'] == scroll['width'], (width, height, scroll)
        if height <= 420:
            assert scroll['top'] > 0, (width, height, scroll)
        page.locator('#closeSettings').click()
        expect(page.locator('#settings')).to_be_hidden()
        expect(page.locator('#settingsButton')).to_be_focused()
        assert draft.evaluate('e => e.scrollTop') == 16
    print('Two-ring labels and five settings layouts with aligned advanced fields and a 44px clear target PASS', flush=True)


def check_default_discovery(page):
    open_settings(page)
    find = page.locator('#findAsrServices')
    label = page.locator('#asrAddressLabel')
    address = page.locator('#asrUrl')
    status = page.locator('#asrDiscoveryStatus')
    results = page.locator('#asrDiscoveryResults')
    baseline_state, baseline_storage = state(page), stored(page)
    expect(find).to_have_accessible_name('自动查找')
    expect(find).to_have_text('')
    expect(find.locator('svg[aria-hidden="true"]')).to_be_visible()
    expect(find.locator('svg path')).to_have_count(1)
    expect(status).to_have_role('status')
    expect(address).to_have_value('')
    expect(results).to_be_hidden()

    expect(find).to_be_in_viewport(ratio=1)
    button, title, field = find.bounding_box(), label.bounding_box(), address.bounding_box()
    assert button and title and field, (button, title, field)
    assert button['width'] == button['height'] == 44, button
    assert button['x'] >= title['x'] + title['width'], (button, title)
    assert button['y'] < title['y'] + title['height'] and title['y'] < button['y'] + button['height'], (button, title)
    assert abs(button['x'] + button['width'] - field['x'] - field['width']) <= 1, (button, field)
    assert button['y'] + button['height'] <= field['y'], (button, field)
    assert page.locator('#settingsScroll').evaluate('e => e.scrollWidth === e.clientWidth')
    page.touchscreen.tap(button['x'] + button['width'] - 3, button['y'] + button['height'] / 2)
    expect(find).to_have_accessible_name('取消查找')
    expect(find).to_have_text('')
    expect(find.locator('svg rect')).to_be_visible()
    expect(status).to_contain_text('查找')
    expect(address).to_have_value('')

    page.clock.run_for(300)
    expect(find).to_have_accessible_name('取消查找')
    expect(address).to_have_value('')
    find.press('Tab')
    expect(address).to_be_focused()
    expect(find).to_have_accessible_name('取消查找')
    page.clock.run_for(200)
    expect(find).to_have_accessible_name('自动查找')
    expect(status).to_contain_text(re.compile('已填入.*保存'))
    expect(results).to_be_hidden()
    expect(address).to_have_value('wss://asr-main.local/ws')
    clear = page.get_by_role('button', name='清除服务器地址', exact=True)
    expect(clear).to_be_visible()
    expect(clear).to_be_enabled()
    expect(page.locator('#saveService')).to_be_visible()
    assert state(page) == baseline_state
    assert stored(page) == baseline_storage
    print('Formal entry: single simulated service fills a draft via the right-hand touch target PASS', flush=True)


def check_discovery_choices(page):
    page.set_viewport_size({'width': 320, 'height': 480})
    page.add_style_tag(content='html { font-size: 200%; }')
    open_settings(page)
    find = page.locator('#findAsrServices')
    address = page.locator('#asrUrl')
    results = page.locator('#asrDiscoveryResults')
    options = results.get_by_role('button')
    baseline_state, baseline_storage = state(page), stored(page)
    find.click()
    expect(find).to_have_accessible_name('取消查找')
    page.clock.run_for(700)
    expect(results).to_be_visible()
    expect(options).to_have_count(12)
    expect(address).to_have_value(REMOTE)
    expect(options.filter(has_text='桌面电脑')).to_be_visible()
    portable = options.filter(has_text='便携电脑')
    portable.scroll_into_view_if_needed()
    expect(find).not_to_be_in_viewport()
    portable.press('Enter')
    expect(address).to_have_value('wss://portable-asr.local/ws')
    expect(find).to_be_focused()
    expect(find).to_be_in_viewport(ratio=1)
    expect(page.locator('#saveService')).to_be_visible()
    assert stored(page) == baseline_storage
    assert state(page) == baseline_state
    page.locator('#cancelAsr').click()
    expect(address).to_have_value(REMOTE)

    for interruption, expected_address in (('cancel', REMOTE), ('typing', LOCAL), ('tab', REMOTE), ('close', REMOTE)):
        find.click()
        expect(find).to_have_accessible_name('取消查找')
        if interruption == 'cancel':
            find.click()
        elif interruption == 'typing':
            address.fill(LOCAL)
        elif interruption == 'tab':
            page.locator('#openPreferences').click()
            expect(page.locator('#serviceSheet')).to_be_hidden()
            page.locator('#openService').click()
        else:
            page.locator('#closeSettings').click()
            open_settings(page)
        expect(find).to_have_accessible_name('自动查找')
        page.clock.run_for(700)
        expect(find).to_have_accessible_name('自动查找')
        expect(results).to_be_hidden()
        expect(address).to_have_value(expected_address)
        assert stored(page) == baseline_storage, interruption
        assert state(page) == baseline_state, interruption
    print('Validated, deduplicated candidates and stale results after cancel, typing, changing tabs or closing settings PASS', flush=True)


def check_empty_discovery(page):
    open_settings(page)
    find = page.locator('#findAsrServices')
    address = page.locator('#asrUrl')
    baseline_state, baseline_storage = state(page), stored(page)
    find.click()
    expect(find).to_have_accessible_name('取消查找')
    page.clock.run_for(700)
    expect(find).to_have_accessible_name('自动查找')
    expect(page.locator('#asrDiscoveryStatus')).to_contain_text(re.compile('未找到.*手动填写'))
    expect(page.locator('#asrDiscoveryResults')).to_be_hidden()
    expect(address).to_have_value(REMOTE)
    address.fill(LOCAL)
    expect(address).to_have_value(LOCAL)
    expect(page.locator('#saveService')).to_be_visible()
    assert stored(page) == baseline_storage
    assert state(page) == baseline_state
    print('Empty discovery leaves the address editable with a manual-entry hint PASS', flush=True)


def monitor_page(page, entry, errors, requests, sockets):
    page.on('pageerror', lambda error: errors.append(str(error)))

    def record_request(request):
        if request.url != entry or not request.is_navigation_request():
            requests.append(request.url)

    def block_websocket(socket):
        sockets.append(socket.url)
        socket.close()

    page.on('request', record_request)
    page.route(re.compile(r'^https?://'), lambda route: route.abort())
    page.route_web_socket('**/*', block_websocket)
    page.add_init_script(STORAGE_AND_MEDIA)


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            page = browser.new_page(viewport={'width': 390, 'height': 844})
            errors, requests, sockets = [], [], []
            monitor_page(page, PREVIEW, errors, requests, sockets)
            page.goto(PREVIEW)
            settings_data = {'md': '# 设置验收', 'target': 0, 'devices': [{'name': 'Mac A', 'online': True}]}
            load(page, settings_data)
            check_close(page)
            check_service(page)
            check_permissions(page)
            check_legacy(page)
            check_layout(page)
            assert page.evaluate('Number(sessionStorage.mockCaptureCalls || 0)') == 0
            page.close()

            services = [
                {'name': '桌面电脑', 'endpoint': 'wss://desktop-asr.local/ws'},
                {'name': '重复服务', 'endpoint': 'wss://desktop-asr.local/ws'},
                {'name': '公网明文服务', 'endpoint': 'http://public.example.com/asr'},
                {'name': '回环地址', 'endpoint': 'ws://127.0.0.1:8000/asr'},
                *({'name': f'测试电脑 {i}', 'endpoint': f'wss://asr-{i}.local/ws'} for i in range(1, 11)),
                {'name': '便携电脑', 'endpoint': 'wss://portable-asr.local/ws'},
            ]
            configured_data = {**settings_data, 'asr': {'url': REMOTE, 'model': 'saved-model',
                                                        'language': 'zh'}}
            for fixture, check in ((None, check_default_discovery), (services, check_discovery_choices),
                                   ([], check_empty_discovery)):
                entry = PREVIEW if fixture is None else DEV_PREVIEW
                page = browser.new_page(viewport={'width': 320, 'height': 568}, has_touch=True)
                monitor_page(page, entry, errors, requests, sockets)
                if fixture is not None:
                    fixture_json = json.dumps({'services': fixture, 'delayMs': 350})
                    page.add_init_script(f'window.__VOICE_ASR_DISCOVERY_FIXTURE__ = {fixture_json};')
                page.clock.install(time='2020-01-01T00:00:00Z')
                page.goto(entry)
                load(page, settings_data if fixture is None else configured_data)
                page.clock.pause_at('2020-01-01T00:01:00Z')
                check(page)
                assert page.evaluate('Number(sessionStorage.mockCaptureCalls || 0)') == 0
                page.close()

            assert not requests and not sockets, (requests, sockets)
            assert not errors, errors
            print('Zero network requests, WebSocket attempts, microphone calls and JavaScript errors PASS', flush=True)
        finally:
            browser.close()
