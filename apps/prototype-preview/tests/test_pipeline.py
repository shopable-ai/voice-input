"""Run the ordinary file:// preview on desktop and in portrait and landscape.

Set PIPELINE_EVIDENCE to a directory for DOM, accessibility, and state JSON.
Seed localStorage, inject a concurrent edit, and simulate a real second browser page.
"""

import json
import os
import re
import traceback
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


URL = (Path(__file__).resolve().parents[1] / "voice-input.html").as_uri()
KEY = "voice-gesture-demo-r2"
VIEWPORTS = ((1280, 800), (320, 568), (390, 844), (844, 390))
EVIDENCE = os.environ.get("PIPELINE_EVIDENCE")
CODE = "\x60timeout=30s\x60"
DRAFT_HEADER = f"# 原有文稿\n\n对照字段：不要改 API v2 的 timeout=30s、/tmp/sample 和 {CODE}。\n"
ASR = {"url": "wss://speech.example.test/ws", "model": "speech-fixture", "language": "zh"}
CUSTOM_URL = "https://model.example.test/v1/chat/completions"
CUSTOM_MODEL = "synthetic-repair-fixture"
PRESET_URL = "https://mac96.example.test:19443/v1/chat/completions"
PRESET_MODEL = "qwen2.5:1.5b"
WORD_RULES = "库伯内提斯 => Kubernetes\n０．５ => ５０\nrelease => demo"
REVIEW_SOURCES = (
    f"嗯，先先核对 Kubernetis，不要改 30s、/tmp/sample 和 {CODE}。",
    rf"嗯，先先检查 Kubernetis，不要改 30s、/tmp/sample、C:\release\report.txt、０．５毫克和 {CODE}。",
)
QUOTATIONS = (
    "‘don’t rename Kubernetis 或库伯内提斯’",
    "'don't rename Kubernetis 或库伯内提斯'",
    "‘the developers’ Kubernetis and 库伯内提斯 notes’",
    "'the developers' Kubernetis and 库伯内提斯 notes'",
    "‘the developers’\nKubernetis and 库伯内提斯 notes’",
    "'the developers'\nKubernetis and 库伯内提斯 notes'",
    "“逐字保留 Kubernetis 和库伯内提斯”",
    '"keep Kubernetis and 库伯内提斯\nverbatim"',
    "「保留 Kubernetis 和库伯内提斯\n逐行引用」",
    "『保留 Kubernetis 和库伯内提斯』",
)
QUOTED_PREFIX = "逐字引用 " + "、".join(QUOTATIONS) + "。\n"
UNQUOTED_TAIL = "We're checking Kubernetis, and they’ve checked 库伯内提斯."
SEPARATE_QUOTES = ("'release notes'", "'- Kubernetis and 库伯内提斯 stays'")
SEPARATE_LINE = "\nQuote exactly " + SEPARATE_QUOTES[0] + "\nThen check Kubernetis. Quote " + SEPARATE_QUOTES[1] + "."
QUOTED_SOURCE = QUOTED_PREFIX + UNQUOTED_TAIL + SEPARATE_LINE
QUOTED_LOCAL = QUOTED_PREFIX + "We're checking Kubernetis, and they’ve checked Kubernetes." + SEPARATE_LINE
QUOTED_SUGGESTION = (QUOTED_PREFIX + "We're checking Kubernetes, and they’ve checked Kubernetes."
                     + SEPARATE_LINE.replace("check Kubernetis", "check Kubernetes"))
PROTECTED = ("不要", "30s", "/tmp/sample")
UNVERIFIED = re.compile("尚未|未实际|未连接|未验证|未核验")


def preview_shot(page, name):
    if not EVIDENCE:
        return
    engine = page.context.browser.browser_type.name
    width = page.viewport_size["width"]
    if (engine, width) not in {("chromium", 390), ("webkit", 320), ("chromium", 568)}:
        return
    directory = Path(EVIDENCE)
    directory.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=directory / f"{engine}-{width}-{name}.png", animations="disabled")


def initial_storage():
    markdown = DRAFT_HEADER
    rows = []
    for seq, source in enumerate((*REVIEW_SOURCES, QUOTED_SOURCE), 1):
        suffix = "> " + source + "\n"
        rows.append({
            "id": f"review-fixture-{seq}", "seq": seq, "state": "local", "format": "quote",
            "dest": {"id": "local", "name": "本地文稿"},
            "plan": {"profile": "raw", "stages": {"rules": False, "ai": False, "clean": False}},
            "rawText": source, "localText": source, "suggestionText": None,
            "finalText": source, "renderedText": "> " + source + "\n", "choice": "raw",
            "anchor": {"start": len(markdown), "suffix": suffix}, "fixture": {}, "revision": 1,
        })
        markdown += suffix
    return {
        "md": markdown, "prior": "旧稿对照", "localSelected": True, "asr": ASR,
        "microphoneAuthorized": False, "sound": False, "haptic": False,
        "devices": [{"id": "fixture-receiver", "name": "测试电脑", "online": True,
                     "addr": "192.168.1.88:8088"}],
        "deliveries": [{"id": "prior-receipt", "deviceId": "fixture-receiver", "name": "测试电脑",
                        "text": "既有投递对照", "format": "plain", "kind": "segment", "status": "sent"}],
        "r23Segments": rows,
    }


def observe_and_seed(context):
    requests, network_apis, media_apis, errors = [], [], [], []

    def block(route):
        request = route.request
        if request.url == URL and request.resource_type == "document" and request.is_navigation_request():
            route.continue_()
        else:
            requests.append((request.method, request.resource_type, request.url))
            route.abort()

    def block_socket(socket):
        requests.append(("CONNECT", "websocket", socket.url))
        socket.close()

    context.route("**/*", block)
    context.route_web_socket("**/*", block_socket)
    def record_api(kind, name):
        (network_apis if kind == "network" else media_apis).append(name)

    context.expose_function("__reportPipelineAttempt", record_api)
    fixture = json.dumps(initial_storage(), ensure_ascii=False)
    context.add_init_script(f"""
      (() => {{
        const wrap = (object, name, kind = 'media') => {{
          if (typeof object?.[name] !== 'function') return;
          Object.defineProperty(object, name, {{configurable: true, value: function () {{
            window.__reportPipelineAttempt(kind, name);
            throw new Error('Pipeline regression blocked ' + name);
          }}}});
        }};
        for (const name of ['getUserMedia', 'getDisplayMedia']) wrap(navigator.mediaDevices, name);
        for (const name of ['getUserMedia', 'webkitGetUserMedia', 'mozGetUserMedia']) {{
          wrap(navigator, name);
        }}
        for (const name of ['MediaRecorder', 'SpeechRecognition', 'webkitSpeechRecognition']) wrap(window, name);
        for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'fetch', 'EventSource',
                            'WebSocket', 'WebTransport']) wrap(window, name, 'network');
        wrap(navigator, 'sendBeacon', 'network');
        wrap(XMLHttpRequest.prototype, 'send', 'network');
        const clipboard = window.__pipelineClipboard = {{text: '', denied: false}};
        Object.defineProperty(navigator, 'clipboard', {{configurable: true, value: {{async writeText(text) {{
          if (clipboard.denied) throw new Error('Clipboard denied by test');
          clipboard.text = text;
        }}}}}});
        if (location.href === {json.dumps(URL)} && !localStorage.getItem({json.dumps(KEY)})) {{
          localStorage.setItem({json.dumps(KEY)}, JSON.stringify({fixture}));
        }}
      }})();
    """)
    context.on("page", lambda page: page.on("pageerror", lambda error: errors.append(str(error))))
    page = context.new_page()
    return page, requests, network_apis, media_apis, errors


def saved(page):
    return json.loads(stored_text(page))


def stored_text(page):
    return page.evaluate("key => localStorage.getItem(key)", KEY)


def settings(page, keyboard=False):
    gear = page.get_by_role("button", name="打开设置", exact=True)
    gear.press("Enter") if keyboard else gear.click()
    drawer = page.get_by_role("dialog", name="设置", exact=True)
    expect(drawer).to_be_visible()
    expect(drawer.get_by_role("button", name="关闭设置", exact=True)).to_be_focused()
    expect(page.locator("#openService")).to_have_attribute("aria-pressed", "true")
    return drawer


def pipeline(page):
    page.get_by_role("button", name="文字整理", exact=True).click()
    expect(page.locator("#openPipeline")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#serviceSheet")).to_be_hidden()
    expect(page.locator("#settingsPreferences")).to_be_hidden()
    expect(page.locator("#settingsDevices")).to_be_hidden()
    expect(page.locator("#settingsDrawer [aria-pressed=true][data-settings-panel]")).to_have_count(1)
    expect(page.locator("#settingsScroll")).to_have_js_property("scrollTop", 0)


def open_model(page):
    summary = page.locator("#aiServiceConfig > summary")
    expect(summary).to_be_visible()
    if page.locator("#aiServiceConfig").get_attribute("open") is None:
        summary.press("Enter")
    expect(page.locator("#aiServiceMode")).to_have_accessible_name(re.compile("服务"))
    expect(page.locator("#aiServiceMode")).to_be_visible()


def check_bounds(page, surface):
    document_width = page.evaluate("document.documentElement.scrollWidth")
    width = surface.evaluate("node => [node.scrollWidth, node.clientWidth]")
    assert document_width <= page.viewport_size["width"] + 1
    assert width[0] <= width[1] + 1
    box = surface.bounding_box()
    viewport = page.viewport_size
    assert box and box["x"] >= -1 and box["y"] >= -1, box
    assert box["x"] + box["width"] <= viewport["width"] + 1, box
    assert box["y"] + box["height"] <= viewport["height"] + 1, box
    return {"bounds": box, "documentScrollWidth": document_width, "surfaceWidths": width}


def keyboard_stays_inside(page, dialog, close_name="关闭设置"):
    traces = []
    keys = ("Shift+Tab", "Tab")
    for key in keys:
        dialog.get_by_role("button", name=close_name, exact=True).focus()
        seen = set()
        trace = []
        for _ in range(100):
            page.keyboard.press(key)
            inside, identity, label, visible = dialog.evaluate("""dialog => {
              const focused = document.activeElement;
              const scroll = focused.closest('.settings-scroll,.r23-body');
              const box = focused.getBoundingClientRect(), clip = scroll?.getBoundingClientRect();
              return [dialog.contains(focused), [...dialog.querySelectorAll('*')].indexOf(focused),
                      focused.id || focused.getAttribute('aria-label') || focused.textContent.trim(),
                      Boolean(focused.getClientRects().length) && (!clip ||
                        (box.top >= clip.top - 1 && box.bottom <= clip.bottom + 1 &&
                         box.left >= clip.left - 1 && box.right <= clip.right + 1))];
            }""")
            assert inside and visible, (key, label, "focus escaped or is clipped")
            if identity in seen:
                break
            seen.add(identity)
            trace.append(label)
        assert 3 <= len(seen) < 100, (key, seen)
        traces.append(trace)
    assert traces[0][:-1] == traces[1][-2::-1], traces
    return dict(zip(keys, traces))


def check_asr_and_settings(page):
    drawer = settings(page, keyboard=True)
    keyboard_stays_inside(page, drawer)
    expect(drawer.get_by_role("navigation", name="设置分类").get_by_role("button")).to_have_count(4)
    expect(drawer.locator("[aria-pressed=true][data-settings-panel]")).to_have_count(1)
    mic = page.get_by_role("switch", name="麦克风权限")
    expect(mic).not_to_be_checked()
    expect(mic).to_have_accessible_description("仅预览权限状态")
    expect(drawer.get_by_role("button", name="去配置文字整理模型", exact=True)).to_be_visible()
    expect(drawer.locator("#asrAddressHelp")).to_contain_text("把录音转成文字")
    expect(drawer.locator("#asrTextModelHelp")).to_contain_text("原样输入和个人词库无需文字模型")
    preview_shot(page, "01-speech")
    address = page.get_by_label("服务器地址", exact=True)
    expect(address).to_have_value(ASR["url"])
    address.fill("wss://unsaved-speech.example.test/ws")
    assert saved(page)["asr"] == ASR
    page.locator("#asrAdvanced summary").press("Enter")
    service = page.locator("#serviceSheet")
    expect(service.get_by_label("模型 ID", exact=True)).to_have_value(ASR["model"])
    expect(service.get_by_label("识别语言", exact=True)).to_have_value(ASR["language"])
    expect(page.locator("#serviceSheet")).not_to_contain_text(re.compile("认证方式|登录会话"))
    expect(page.locator("#serviceSheet #aiServiceConfig")).to_have_count(0)
    clear = page.get_by_role("button", name="清除服务器地址", exact=True)
    assert clear.evaluate("node => node.parentElement.querySelector('input')?.id === 'asrUrl'")
    scan = page.get_by_role("button", name="自动查找", exact=True)
    assert scan.bounding_box()["x"] > page.locator("#asrAddressLabel").bounding_box()["x"]
    clear.click()
    expect(page.locator("#asrUrl")).to_be_focused()
    expect(page.locator("#asrUrl")).to_have_value("")
    assert saved(page)["asr"] == ASR
    scan.click()
    expect(page.locator("#asrUrl")).to_have_value(re.compile(r"^wss://.+\.local/"))
    assert saved(page)["asr"] == ASR
    service.get_by_role("button", name="去配置文字整理模型", exact=True).press("Enter")
    expect(page.locator("#openPipeline")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#settingsSaveStatus")).to_contain_text("未保存的语音设置已放弃")
    expect(page.locator("#aiServiceMode")).to_be_focused()
    expect(page.locator("#aiServiceMode")).to_be_in_viewport(ratio=1)
    page.locator("#aiServiceConfig summary").press("Enter")
    drawer.get_by_role("button", name="偏好设置", exact=True).click()
    drawer.get_by_role("button", name="电脑连接", exact=True).click()
    expect(drawer.get_by_text("测试电脑", exact=True)).to_be_visible()
    drawer.get_by_role("button", name="语音服务", exact=True).click()
    expect(page.locator("#asrUrl")).to_have_value(ASR["url"])
    mic.press("Space")
    expect(mic).to_be_checked()
    page.keyboard.press("Escape")
    expect(drawer).to_be_hidden()
    expect(page.get_by_role("button", name="打开设置", exact=True)).to_be_focused()
    assert saved(page)["microphoneAuthorized"] is True


def save_and_close(page):
    page.locator("#savePipeline").press("Enter")
    expect(page.get_by_role("dialog", name="设置", exact=True)).to_be_visible()
    expect(page.locator("#pipelineSaveStatus")).to_have_role("status")
    expect(page.locator("#pipelineSaveStatus")).to_contain_text("已保存")
    expect(page.locator("#pipelineDraftStatus")).not_to_contain_text("有未保存的修改")
    page.click("#closeSettings")
    expect(page.get_by_role("button", name="打开设置", exact=True)).to_be_focused()


def check_default_tasks(page):
    drawer = settings(page, keyboard=True)
    pipeline(page)
    check_bounds(page, drawer)
    profile = page.get_by_label("快速方案", exact=True)
    expect(profile).to_be_in_viewport(ratio=1)
    expect(page.locator("#aiServiceSummary")).to_contain_text("未配置 · 仍可使用样例")
    expect(page.locator("#pipelineIntro")).to_contain_text("原样输入和个人词库无需模型")
    expect(page.locator("#stageRules")).to_be_hidden()
    preview_shot(page, "02-first-use")
    page.locator("#pipelineDetails > summary").press("Enter")
    stage = page.get_by_role("checkbox", name="本地词库纠错")
    stage.check()
    expect(profile).to_have_value("custom")
    stage.uncheck()
    profile.select_option("raw")
    page.locator("#pipelineDetails > summary").press("Enter")
    close_bounds = page.locator("#closeSettings").bounding_box()
    page.locator("#testScenario").focus()
    expect(page.locator("#testScenario")).to_be_focused()
    expect(page.locator("#testScenario")).to_be_in_viewport(ratio=1)
    expect(page.locator("#tryPipeline")).to_be_disabled()
    assert page.locator("#closeSettings").bounding_box() == close_bounds
    page.locator("#openTextReview").press("Enter")
    dialog = page.locator("#r23Dialog")
    expect(dialog).to_contain_text("未启用模型步骤")
    dialog.get_by_role("button", name="去选择整理方案", exact=True).press("Enter")
    expect(page.locator("#processProfile")).to_be_focused()
    page.locator("#openTextReview").press("Enter")
    dialog.get_by_role("button", name="审阅合成示例", exact=True).press("Enter")
    expect(dialog).to_contain_text("模型去向（模拟）")
    dialog.get_by_role("button", name="授权本段并模拟修复", exact=True).press("Enter")
    dialog.get_by_role("button", name="选为示例结果", exact=True).press("Enter")
    expect(dialog).to_contain_text("已采用为示例结果")
    close_review(page, dialog)


def check_word_rules(page):
    settings(page)
    pipeline(page)
    expect(page.locator("#processProfile")).to_have_value("raw")
    assert page.locator("#processProfile option").evaluate_all("nodes => nodes.map(node => node.value)") == [
        "raw", "rules", "ai", "clean", "custom",
    ]
    expect(page.locator("#aiServiceConfig")).to_be_visible()
    expect(page.locator("#aiServiceMode")).to_be_hidden()
    expect(page.locator("#rulePanel summary")).to_be_visible()
    expect(page.locator("#wordRules")).to_be_hidden()
    expect(page.locator("#pipelineDraftStatus")).to_contain_text("已保存方案为「原样输入")
    page.locator("#rulePanel summary").press("Enter")
    expect(page.locator("#wordRuleUsage")).to_be_visible()
    original = saved(page)["processing"]["rules"]
    page.fill("#wordRules", "缺少正确写法")
    page.click("#savePipeline")
    expect(page.locator("#pipelineSaveStatus")).to_contain_text("词条格式无效")
    expect(page.locator("#wordRules")).to_be_focused()
    assert saved(page)["processing"]["rules"] == original
    trial_draft = "退出后仍保留的试运行输入"
    page.fill("#testInput", trial_draft)
    page.fill("#wordRules", WORD_RULES)
    expect(page.locator("#pipelineDraftStatus")).to_contain_text("有未保存的修改")
    page.locator("#openService").press("Enter")
    pipeline(page)
    expect(page.locator("#wordRules")).to_have_value(WORD_RULES)
    page.keyboard.press("Escape")
    expect(page.locator("#settingsButton")).to_be_focused()
    expect(page.locator("#notice")).to_contain_text("修改暂留本页")
    assert saved(page)["processing"]["rules"] == original
    settings(page)
    pipeline(page)
    expect(page.locator("#wordRules")).to_have_value(WORD_RULES)
    expect(page.locator("#testInput")).to_have_value(trial_draft)
    expect(page.locator("#pipelineDraftStatus")).to_contain_text("有未保存的修改")
    for use_backdrop in (False, True):
        if use_backdrop:
            frame = page.locator("#settingsDrawer").bounding_box()
            overlay = page.locator("#settings").bounding_box()
            page.mouse.click((frame["x"] + frame["width"] + overlay["x"] + overlay["width"]) / 2,
                             overlay["y"] + 10)
        else:
            page.locator("#closeSettings").click()
        expect(page.locator("#settingsButton")).to_be_focused()
        expect(page.locator("#notice")).to_contain_text("修改暂留本页")
        settings(page)
        pipeline(page)
        expect(page.locator("#wordRules")).to_have_value(WORD_RULES)
        expect(page.locator("#testInput")).to_have_value(trial_draft)
    page.locator("#wordRules").scroll_into_view_if_needed()
    save_and_close(page)
    assert saved(page)["processing"]["profile"] == "raw"
    assert saved(page)["processing"]["rules"] == WORD_RULES
    settings(page)
    pipeline(page)
    raw = "容器使用库伯内提斯 2 次，不要修改 /tmp/sample。"
    page.fill("#testInput", raw)
    page.click("#tryPipeline")
    expect(page.locator("#resultFinal")).to_have_text(raw)
    page.select_option("#processProfile", "rules")
    expect(page.locator("#pipelineDraftStatus")).to_contain_text("已保存方案为「原样输入")
    expect(page.locator("#aiServiceMode")).to_be_hidden()
    expect(page.locator("#wordRuleUsage")).to_be_hidden()
    assert saved(page)["processing"]["profile"] == "raw"
    page.click("#tryPipeline")
    expect(page.locator("#resultRaw")).to_have_text(raw)
    local = "容器使用 Kubernetes 2 次，不要修改 /tmp/sample。"
    expect(page.locator("#resultLocal")).to_have_text(local)
    expect(page.locator("#resultSuggestion")).to_be_hidden()
    page.locator("#keepRaw").press("Enter")
    expect(page.locator("#resultFinal")).to_have_text(raw)
    page.locator("#useLocal").press("Space")
    expect(page.locator("#resultFinal")).to_have_text(local)
    save_and_close(page)
    page.reload()
    settings(page)
    expect(page.get_by_role("switch", name="麦克风权限")).to_be_checked()
    pipeline(page)
    if not page.locator("#wordRules").is_visible():
        page.locator("#rulePanel summary").press("Enter")
    expect(page.locator("#wordRules")).to_have_value(WORD_RULES)
    expect(page.locator("#processProfile")).to_have_value("rules")


def check_mac_fields(page):
    for selector, value in (("#aiPresetUrl", PRESET_URL), ("#aiPresetModel", PRESET_MODEL)):
        field = page.locator(selector)
        expect(field).to_be_visible()
        expect(field).to_have_text(value)
        assert field.evaluate("node => node.scrollWidth <= node.clientWidth + 1"), value
    expect(page.locator("#aiCustomFields")).to_be_hidden()
    expect(page.locator("#aiServiceStatus")).to_contain_text(UNVERIFIED)


def check_services_and_trial(page):
    page.select_option("#processProfile", "clean")
    expect(page.locator("#aiServiceMode")).to_be_hidden()
    expect(page.locator("#tryPipeline")).to_have_text("模拟 AI 试运行")
    before_trial = stored_text(page)
    page.select_option("#testScenario", "combo")
    page.locator("#tryPipeline").press("Enter")
    expect(page.locator("#resultCallMeta")).to_contain_text("实际模型请求 0 次")
    assert stored_text(page) == before_trial
    open_model(page)
    expect(page.locator("#aiServiceMode")).to_have_value("none")
    page.locator("#savePipeline").press("Enter")
    page.locator("#openTextReview").press("Enter")
    dialog = page.locator("#r23Dialog")
    expect(dialog).to_contain_text("缺少有效的模型配置")
    dialog.get_by_role("button", name=re.compile(r"^文稿语音段 1")).press("Enter")
    expect(dialog).to_contain_text(REVIEW_SOURCES[0])
    missing_model_copy = check_copy_recovery(page, dialog)
    expect(dialog.get_by_role("button", name="授权本段并模拟修复")).to_have_count(0)
    dialog.get_by_role("button", name="返回段落列表").press("Enter")
    dialog.get_by_role("button", name="去配置模型服务").press("Enter")
    expect(page.locator("#aiServiceMode")).to_be_focused()
    page.select_option("#aiServiceMode", "mac96")
    model = page.locator("#aiServiceConfig")
    for term in ("Mac96", "本地千问", "模拟", "Bearer", "chat-completions-json-edits-v1"):
        expect(model).to_contain_text(term)
    expect(model).to_contain_text("示例地址")
    check_mac_fields(page)
    summary = page.locator("#aiServiceConfig > summary")
    summary.press("Enter")
    expect(page.locator("#aiServiceMode")).to_be_hidden()
    expect(page.locator("#aiServiceSummary")).to_contain_text("未验证连接")
    summary.press("Enter")
    check_mac_fields(page)
    page.locator("#aiServiceMode").scroll_into_view_if_needed()
    preview_shot(page, "03-mac96")

    page.select_option("#aiServiceMode", "custom")
    expect(model).to_contain_text(re.compile("认证|凭据|令牌|密钥"))
    expect(page.locator("#aiServiceUrl")).to_be_editable()
    expect(page.locator("#aiModelId")).to_be_editable()
    expect(page.locator("#aiAuthMode")).to_have_value("none")
    expect(page.locator("#aiTokenDemo")).to_be_hidden()
    expect(page.locator("#aiServiceSummary")).to_contain_text("请填写接口地址")
    saved_before_model = stored_text(page)
    page.click("#savePipeline")
    expect(page.locator("#aiServiceUrl")).to_be_focused()
    expect(page.locator("#aiServiceUrlError")).to_contain_text("请填写模型接口地址")
    assert stored_text(page) == saved_before_model
    for value, error in (("http://127.0.0.1:11434/v1/chat/completions", "https://"),
                         ("https://model.example.test/v1", "完整请求路径"),
                         ("https://model.example.test/v1/unused/../chat/completions", "完整请求路径"),
                         ("https://model.example.test:0/v1/chat/completions", "检查主机名"),
                         (CUSTOM_URL + "?token=test-only", "查询参数")):
        page.fill("#aiServiceUrl", value)
        expect(page.locator("#aiServiceUrlError")).to_contain_text(error)
        expect(page.locator("#aiServiceUrl")).to_have_attribute("aria-invalid", "true")
    expect(page.locator("#aiServiceStatus")).not_to_contain_text("格式有效")
    page.click("#savePipeline")
    expect(page.locator("#pipelineSaveStatus")).not_to_contain_text("已保存")
    expect(page.locator("#aiServiceUrl")).to_be_focused()
    assert saved(page)["processing"]["profile"] == "clean"
    page.fill("#aiServiceUrl", CUSTOM_URL)
    page.click("#savePipeline")
    expect(page.locator("#aiModelId")).to_be_focused()
    expect(page.locator("#aiModelId")).to_have_attribute("aria-invalid", "true")
    expect(page.locator("#aiModelIdError")).to_contain_text("请填写模型 ID")
    page.fill("#aiModelId", CUSTOM_MODEL)
    page.select_option("#aiAuthMode", "bearer")
    demo_token = page.locator("#aiDemoToken")
    token_action = page.locator("#toggleAiDemoToken")
    expect(demo_token).to_have_attribute("type", "password")
    expect(demo_token).not_to_be_editable()
    expect(demo_token).to_have_value("")
    token_action.press("Enter")
    expect(demo_token).to_have_value("voice-input-demo-only")
    expect(token_action).to_have_text("清除示例令牌")
    token_action.press("Enter")
    expect(demo_token).to_have_value("")
    token_action.press("Enter")
    page.select_option("#aiServiceMode", "mac96")
    expect(demo_token).to_be_hidden()
    page.select_option("#aiServiceMode", "custom")
    expect(page.locator("#aiAuthMode")).to_have_value("bearer")
    expect(demo_token).to_have_value("")
    expect(page.locator("#aiServiceUrl")).to_have_value(CUSTOM_URL)
    expect(page.locator("#aiModelId")).to_have_value(CUSTOM_MODEL)
    token_action.press("Enter")
    expect(page.locator("#aiServiceStatus")).to_contain_text("格式有效")
    expect(page.locator("#aiServiceStatus")).to_contain_text(UNVERIFIED)
    assert saved(page)["processing"]["profile"] == "clean"

    page.locator("#pipelineDetails > summary").press("Enter")
    expect(page.locator("#pipelineModelUse")).to_contain_text("每段合用一次模型调用")
    expect(page.locator("#stageRules")).to_be_checked()
    expect(page.locator("#stageAi")).to_be_checked()
    expect(page.locator("#stageClean")).to_be_checked()
    context = "软件开发、容器部署和 Markdown 文档"
    page.fill("#processContext", context)
    expect(page.locator("#pipelineDraftStatus")).to_contain_text("有未保存的修改")
    page.locator("#pipelineDetails > summary").evaluate("node => node.scrollIntoView({block:'start'})")
    page.locator("#pipelineDetails > summary").press("Enter")

    scroll = page.locator("#settingsScroll")
    layout = check_bounds(page, page.locator("#settingsDrawer"))
    scroll_before = scroll.evaluate("node => [node.scrollTop, node.scrollHeight, node.clientHeight, node.scrollWidth, node.clientWidth]")
    assert scroll_before[1] > scroll_before[2], "expected internal scroll"
    assert scroll_before[3] <= scroll_before[4] + 1, scroll_before
    assert page.locator("#shell").evaluate("node => node.scrollTop") == 0
    page.select_option("#testScenario", "combo")
    raw = page.locator("#testInput").input_value()
    for token in ("Kubernetis", "嗯", "先先", *PROTECTED):
        assert token in raw, (token, raw)
    code = re.search(r'\x60[^\x60]+\x60', raw)
    assert code, f"combo example must contain literal code: {raw}"
    assert "库伯内提斯" in raw
    page.locator("#tryPipeline").press("Enter")
    expect(page.locator("#trialResultTitle")).to_be_focused()
    expect(page.locator("#resultRaw")).to_have_text(raw)
    local = page.locator("#resultLocal").text_content()
    suggestion = page.locator("#resultSuggestion").text_content()
    assert len({raw, local, suggestion}) == 3, (raw, local, suggestion)
    assert "库伯内提斯" not in local and "Kubernetis" in local, local
    assert "Kubernetis" not in suggestion and "Kubernetes" in suggestion, suggestion
    assert "先先" not in suggestion and "嗯" not in suggestion, suggestion
    assert "先先" in local and "嗯" in local, local
    for token in (*PROTECTED, code.group()):
        assert raw.count(token) == local.count(token) == suggestion.count(token), (token, raw, local, suggestion)
    expect(page.locator("#resultSuggestion")).to_be_visible()
    expect(page.locator("#resultChanges")).to_contain_text("命中已配置的精确词条")
    expect(page.locator("#resultProtected")).to_contain_text("/tmp/sample")
    expect(page.locator("#resultCallMeta")).to_contain_text("实际模型请求 0 次")
    document_scroll = page.evaluate("[scrollX, scrollY, document.getElementById('textView').scrollTop]")
    page.locator("#resultSuggestion").scroll_into_view_if_needed()
    lower_scroll_top = scroll.evaluate("node => node.scrollTop")
    assert lower_scroll_top > 0, "lower controls must scroll inside settings"
    assert page.evaluate("[scrollX, scrollY, document.getElementById('textView').scrollTop]") == document_scroll
    page.locator("#resultRaw").evaluate("node => node.parentElement.scrollIntoView({block:'start'})")
    for button, result in (("#useSuggestion", suggestion), ("#useLocal", local), ("#keepRaw", raw)):
        page.locator(button).press("Enter")
        expect(page.locator("#resultFinal")).to_have_text(result)
    page.locator("#resultProtected").evaluate("node => node.scrollIntoView({block:'start'})")
    drawer = page.locator("#settingsDrawer")
    settings_focus = keyboard_stays_inside(page, drawer)
    assert settings_focus["Shift+Tab"][0] == "savePipeline"
    assert settings_focus["Tab"][0] == "openService"
    settings_tabs = drawer.get_by_role("navigation", name="设置分类").aria_snapshot()
    page.select_option("#testScenario", "ambiguous")
    page.locator("#tryPipeline").press("Enter")
    expect(page.locator("#resultUncertain")).to_contain_text("同音候选缺少足够语境")
    expect(page.locator("#resultSuggestion")).to_have_text(page.locator("#testInput").input_value())
    protected_sample = r"用量０．５毫克，不要改 C:\release\report.txt 或 /tmp/release。"
    page.fill("#testInput", protected_sample)
    page.locator("#tryPipeline").press("Enter")
    expect(page.locator("#resultLocal")).to_have_text(protected_sample)
    expect(page.locator("#resultSuggestion")).to_have_text(protected_sample)
    for token in ("０．５", r"C:\release\report.txt", "/tmp/release"):
        expect(page.locator("#resultProtected")).to_contain_text(token)
    quote = "先把它放在首页，不对，放到设置里面。"
    for literal in (f"“{quote}”", f"‘嗯，先先检查 Kubernetis。’", f'"\n{quote}\n"'):
        quoted = f"请逐字引用{literal}，不要执行。"
        page.fill("#testInput", quoted)
        page.locator("#tryPipeline").press("Enter")
        expect(page.locator("#resultSuggestion")).to_have_text(quoted)
        expect(page.locator("#resultProtected")).to_contain_text(literal)

    page.fill("#aiServiceUrl", "https://MODEL.EXAMPLE.TEST:443/v1/chat/completions")
    expect(page.locator("#aiServiceStatus")).to_contain_text("格式有效")
    page.locator("#aiServiceStatus").scroll_into_view_if_needed()
    preview_shot(page, "04-bearer-unverified")
    save_and_close(page)
    assert saved(page)["processing"]["aiService"] == {
        "mode": "custom", "url": CUSTOM_URL, "model": CUSTOM_MODEL, "auth": "bearer",
    }
    assert "voice-input-demo-only" not in json.dumps(saved(page))
    page.reload()
    settings(page)
    pipeline(page)
    expect(page.locator("#processProfile")).to_have_value("clean")
    expect(page.locator("#pipelineDraftStatus")).not_to_contain_text("有未保存的修改")
    page.locator("#pipelineDetails > summary").press("Enter")
    expect(page.locator("#processContext")).to_have_value(context)
    page.locator("#pipelineDetails > summary").press("Enter")
    open_model(page)
    expect(page.locator("#aiServiceMode")).to_have_value("custom")
    expect(page.locator("#aiServiceUrl")).to_have_value(CUSTOM_URL)
    expect(page.locator("#aiAuthMode")).to_have_value("bearer")
    expect(page.locator("#aiDemoToken")).to_have_value("")
    expect(page.locator("#aiModelId")).to_have_value(CUSTOM_MODEL)
    expect(page.locator("#openTextReview")).to_be_enabled()
    page.fill("#aiModelId", "unsaved-draft-marker")
    page.locator("#openTextReview").press("Enter")
    dialog = page.locator("#r23Dialog")
    expect(dialog).to_contain_text("本次审阅使用已保存的模型和方案")
    dialog.get_by_role("button", name=re.compile(r"^文稿语音段 1")).press("Enter")
    expect(dialog).to_contain_text(CUSTOM_MODEL)
    expect(dialog).not_to_contain_text("unsaved-draft-marker")
    close_review(page, dialog)
    assert saved(page)["processing"]["aiService"]["model"] == CUSTOM_MODEL
    page.reload()
    settings(page)
    pipeline(page)
    open_model(page)
    expect(page.locator("#aiModelId")).to_have_value(CUSTOM_MODEL)
    page.select_option("#aiServiceMode", "mac96")
    expect(page.locator("#openTextReview")).to_be_enabled()
    assert saved(page)["processing"]["aiService"]["mode"] == "custom"
    save_and_close(page)
    page.reload()
    settings(page)
    pipeline(page)
    open_model(page)
    expect(page.locator("#aiServiceMode")).to_have_value("mac96")
    expect(page.locator("#openTextReview")).to_be_enabled()
    check_mac_fields(page)
    page.click("#closeSettings")
    return {"trial": {"raw": raw, "local": local, "suggestion": suggestion}, "settingsFocus": settings_focus,
            "settingsTabs": settings_tabs, "missingModelCopy": missing_model_copy,
            "settingsLayout": {**layout, "scrollSize": scroll_before[1:3], "scrollWidths": scroll_before[3:],
                               "lowerScrollTop": lower_scroll_top, "backgroundScroll": document_scroll}}


def record_with_pointer(page):
    handle = page.locator("#toucharea")
    box = handle.bounding_box()
    page.mouse.move(box["x"] + box["width"] * .4, box["y"] + box["height"] * .48)
    page.mouse.down()
    page.mouse.up()


def open_review(page, entry):
    settings(page)
    pipeline(page)
    page.locator("#openTextReview").press("Enter")
    dialog = page.locator("#r23Dialog")
    expect(dialog).to_have_role("dialog")
    expect(dialog).to_have_accessible_name("文字修复")
    expect(dialog).to_be_visible()
    dialog.get_by_role("button", name=re.compile(entry)).click()
    return dialog


def close_review(page, dialog, *, use_button=False):
    if use_button:
        dialog.get_by_role("button", name="关闭文字修复", exact=True).press("Enter")
    else:
        page.keyboard.press("Escape")
    expect(dialog).to_be_hidden()
    expect(page.locator("#openTextReview")).to_be_focused()
    page.click("#closeSettings")
    expect(page.get_by_role("button", name="打开设置", exact=True)).to_be_focused()


def check_review(page):
    initial = saved(page)
    record_with_pointer(page)
    page.wait_for_function("""({key, before}) => {
      return JSON.parse(localStorage.getItem(key)).md !== before;
    }""", arg={"key": KEY, "before": initial["md"]})
    recorded = saved(page)
    assert len(recorded["r23Segments"]) == len(initial["r23Segments"]) + 1
    segment = recorded["r23Segments"][-1]
    assert segment["state"] == "local"
    assert segment["rawText"] == segment["finalText"] and segment["rawText"]
    assert recorded["md"] == initial["md"] + segment["anchor"]["suffix"]
    assert segment["rawText"] in segment["anchor"]["suffix"]

    dialog = open_review(page, r"^审阅合成示例$")
    expect(dialog).to_contain_text("合成示例")
    dialog.get_by_role("button", name="授权本段并模拟修复", exact=True).press("Enter")
    dialog.get_by_role("button", name="选为示例结果", exact=True).press("Enter")
    expect(dialog).to_contain_text("已采用为示例结果")
    assert saved(page)["md"] == recorded["md"]
    close_review(page, dialog)

    for seq, source in enumerate(REVIEW_SOURCES, 1):
        entry = rf"^文稿语音段 {seq}(?:\s|$)"
        dialog = open_review(page, entry)
        authorize = dialog.get_by_role("button", name="授权本段并模拟修复", exact=True)
        adopt_button = dialog.get_by_role("button", name="采用建议到本地文稿", exact=True)
        expect(authorize).to_be_visible()
        assert not adopt_button.is_visible() or not adopt_button.is_enabled()
        expect(dialog).to_contain_text("Mac96")
        service = recorded["processing"]["aiService"]
        expect(dialog).to_contain_text(service["url"])
        expect(dialog).to_contain_text(service["model"])
        expect(dialog).to_contain_text(source)
        if seq == 2:
            authorize.scroll_into_view_if_needed()
        if seq == 1:
            dialog.get_by_role("button", name="取消授权", exact=True).press("Enter")
            expect(dialog.get_by_role("status")).to_have_text("已取消本段授权。")
            assert saved(page) == recorded
            dialog.get_by_role("button", name=re.compile(entry)).press("Enter")
        authorize.press("Enter")
        expect(adopt_button).to_be_enabled()
        suggestion = dialog.locator("section").filter(
            has=page.get_by_text("模型建议（模拟）", exact=True)
        ).locator(".r23-text")
        expect(suggestion).to_be_visible()
        recommendation = suggestion.text_content()
        assert re.match(r"^先(?:核对|检查) Kubernetes", recommendation), recommendation
        tokens = (*PROTECTED, CODE) if seq == 1 else (*PROTECTED, CODE, "０．５", r"C:\release\report.txt")
        for token in tokens:
            assert source.count(token) == recommendation.count(token), (token, recommendation)
        check_bounds(page, dialog)
        if seq == 2:
            suggestion.scroll_into_view_if_needed()
            preview_shot(page, "05-review")
        assert saved(page)["md"] == recorded["md"], "authorization must not update the draft"
        if seq == 2:
            review_focus = keyboard_stays_inside(page, dialog, "关闭文字修复")
            assert review_focus["Shift+Tab"][0] == "复制转录原文"
            assert review_focus["Tab"][0] == "返回段落列表"
            adopt_button.evaluate("node => node.scrollIntoView({block:'end'})")
            adopt_button.press("Enter")
            expect(dialog).to_contain_text("已采用到本地文稿")
            expected = recorded["md"].replace(source, recommendation, 1)
        else:
            dialog.get_by_role("button", name="保留转录原文", exact=True).press("Enter")
            expected = recorded["md"]
        assert saved(page)["md"] == expected, (expected, saved(page)["md"])
        close_review(page, dialog)

    page.reload()
    page.click("#edit")
    expect(page.get_by_role("textbox", name="Markdown 源文")).to_have_value(expected)
    page.click("#edit")
    assert REVIEW_SOURCES[0] in expected and DRAFT_HEADER in expected
    return expected, review_focus


def check_quoted_text(page, markdown):
    settings(page)
    pipeline(page)
    before = saved(page)
    assert before["md"] == markdown and QUOTED_SOURCE in markdown
    page.locator("#testScenario").focus()
    page.fill("#testInput", QUOTED_SOURCE)
    page.locator("#tryPipeline").press("Enter")
    trial = dict(zip(("raw", "local", "suggestion", "protected"), (
        page.locator("#" + node).text_content()
        for node in ("resultRaw", "resultLocal", "resultSuggestion", "resultProtected")
    )))
    assert trial == {"raw": QUOTED_SOURCE, "local": QUOTED_LOCAL, "suggestion": QUOTED_SUGGESTION,
                     "protected": "原样保留 " + "、".join((*QUOTATIONS, *SEPARATE_QUOTES))}, trial
    page.locator("#useSuggestion").press("Enter")
    assert page.locator("#resultFinal").text_content() == QUOTED_SUGGESTION
    for literal, gap in (("‘release notes’", " "), ("'release notes'", "\n")):
        raw = f"Repeat {literal}{gap}then check Kubernetis."
        page.fill("#testInput", raw)
        page.locator("#tryPipeline").press("Enter")
        assert page.locator("#resultProtected").text_content() == f"原样保留 {literal}"
        assert page.locator("#resultSuggestion").text_content() == raw.replace("Kubernetis", "Kubernetes")
    assert saved(page) == before
    page.get_by_role("button", name="关闭设置", exact=True).press("Enter")

    dialog = open_review(page, r"^文稿语音段 3(?:\s|$)")
    adopt = dialog.get_by_role("button", name="采用建议到本地文稿", exact=True)
    expect(adopt).to_have_count(0)
    dialog.get_by_role("button", name="授权本段并模拟修复").press("Enter")
    comparisons = {}
    for heading in ("转录原文", "本地词库结果", "模型建议（模拟）"):
        section = dialog.locator("section").filter(has=page.get_by_text(heading, exact=True))
        comparisons[heading] = section.locator(".r23-text").text_content()
    assert list(comparisons.values()) == [QUOTED_SOURCE, QUOTED_LOCAL, QUOTED_SUGGESTION], comparisons
    protected = dialog.get_by_text(re.compile(r"^原样保留 ")).text_content()
    assert protected == trial["protected"], protected
    assert saved(page) == before
    adopt.press("Enter")
    status = dialog.get_by_role("status").filter(has_text="已采用到本地文稿")
    expect(status).to_be_visible()
    status_tree = status.aria_snapshot()
    close_review(page, dialog, use_button=True)
    after = saved(page)
    expected = markdown.replace(QUOTED_SOURCE, QUOTED_SUGGESTION, 1)
    assert after["md"] == expected
    assert REVIEW_SOURCES[0] in after["md"] and DRAFT_HEADER in after["md"]
    assert after["r23Segments"][:2] == before["r23Segments"][:2]
    assert after["devices"] == before["devices"] and after["deliveries"] == before["deliveries"]
    assert after["r23Segments"][2]["refinedText"] == QUOTED_SUGGESTION
    page.reload()
    page.click("#edit")
    expect(page.get_by_role("textbox", name="Markdown 源文")).to_have_value(expected)
    page.click("#edit")
    return expected, {"trial": trial, "review": comparisons, "reviewProtected": protected,
                      "adoptionStatus": status_tree, "beforeMarkdown": markdown, "afterMarkdown": expected}


def check_simulated_delivery(page, markdown):
    before = saved(page)
    device = page.get_by_role("tab", name=re.compile("测试电脑"))
    device.click()
    expect(device).to_have_attribute("aria-selected", "true")
    record_with_pointer(page)
    expect(page.locator("#voiceHint")).to_contain_text("模拟已送达")
    received = saved(page)
    assert received["md"] == markdown
    assert received["deliveries"][:-1] == before["deliveries"]
    assert len(received["deliveries"]) == len(before["deliveries"]) + 1
    receipt = received["deliveries"][-1]
    segment = received["r23Segments"][-1]
    assert receipt["status"] == segment["state"] == "sent"
    assert receipt["id"] == segment["id"] and receipt["deviceId"] == "fixture-receiver"
    assert receipt["text"] == segment["rawText"] == segment["finalText"]
    page.get_by_role("tab", name="本地文稿", exact=True).click()
    page.reload()
    assert saved(page)["deliveries"] == received["deliveries"]
    assert saved(page)["md"] == markdown
    assert saved(page)["asr"] == ASR


def check_copy_recovery(page, dialog, *, check_denied=False):
    before = stored_text(page)
    page.evaluate("window.__pipelineClipboard.text = ''")
    copy = dialog.get_by_role("button", name="复制转录原文", exact=True)
    status = dialog.get_by_role("status")
    copy.press("Enter")
    expect(status).to_have_text("已复制转录原文。")
    payload = page.evaluate("window.__pipelineClipboard.text")
    assert payload == REVIEW_SOURCES[0]
    evidence = {"payload": payload, "status": status.aria_snapshot()}
    if check_denied:
        page.evaluate("window.__pipelineClipboard.denied = true")
        try:
            copy.press("Enter")
            expect(status).to_contain_text("手动复制")
            expect(dialog).to_contain_text(REVIEW_SOURCES[0])
            evidence["deniedStatus"] = status.aria_snapshot()
        finally:
            page.evaluate("window.__pipelineClipboard.denied = false")
    assert stored_text(page) == before
    return evidence


def check_removed_review_anchor(page, markdown):
    page.click("#edit")
    editor = page.get_by_role("textbox", name="Markdown 源文")
    changed = markdown.replace(REVIEW_SOURCES[0], "这段已手动编辑。", 1)
    editor.fill(changed)
    page.click("#edit")
    before = saved(page)
    assert before["md"] == changed
    dialog = open_review(page, r"^文稿语音段 1(?:\s|$)")
    expect(dialog).to_contain_text("位置已失效")
    expect(dialog).to_contain_text(REVIEW_SOURCES[0])
    detached_copy = check_copy_recovery(page, dialog, check_denied=True)
    expect(dialog.get_by_role("button", name="授权本段并模拟修复", exact=True)).to_have_count(0)
    close_review(page, dialog)
    after = saved(page)
    for key in ("md", "deliveries", "asr"):
        assert before[key] == after[key], key
    return changed, detached_copy


def check_stale_draft(page):
    dialog = open_review(page, r"^文稿语音段 1(?:\s|$)")
    dialog.get_by_role("button", name="授权本段并模拟修复").press("Enter")
    adopt = dialog.get_by_role("button", name="采用建议到本地文稿")
    expect(adopt).to_be_enabled()
    before = saved(page)
    changed = before["md"].replace("# 原有文稿", "# 外部文稿", 1)
    page.evaluate("""({key, changed}) => {
      const current = JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify({...current, md: changed}));
    }""", {"key": KEY, "changed": changed})
    adopt.press("Enter")
    expect(dialog).to_contain_text("无法定位原段")
    expect(adopt).to_be_disabled()
    copy = dialog.get_by_role("button", name="复制转录原文", exact=True)
    expect(copy).to_be_visible()
    assert saved(page) == {**before, "md": changed}
    close_review(page, dialog)
    assert saved(page) == {**before, "md": changed}
    page.reload()
    return changed


def check_parallel_delivery(page):
    dialog = open_review(page, r"^文稿语音段 1(?:\s|$)")
    dialog.get_by_role("button", name="授权本段并模拟修复").press("Enter")
    adopt = dialog.get_by_role("button", name="采用建议到本地文稿")
    expect(adopt).to_be_enabled()
    before = saved(page)
    other = page.context.new_page()
    try:
        other.goto(URL)
        other.get_by_role("tab", name=re.compile("测试电脑")).click()
        record_with_pointer(other)
        expect(other.locator("#voiceHint")).to_contain_text("模拟已送达")
        received = saved(other)
        assert received["md"] == before["md"]
        assert received["deliveries"][:-1] == before["deliveries"]
        assert received["target"] != before["target"]
        adopt.press("Enter")
        expect(adopt).to_be_disabled()
        expect(dialog).to_contain_text("文稿或投递状态已变化")
        close_review(page, dialog)
        settings(page)
        pipeline(page)
        page.select_option("#processProfile", "raw")
        page.locator("#savePipeline").press("Enter")
        expect(page.locator("#pipelineSaveStatus")).to_contain_text("此预览已在别处更新")
        assert saved(page) == received
    finally:
        other.close()
    page.reload()
    page.get_by_role("tab", name="本地文稿", exact=True).click()
    return {"beforeTarget": before["target"], "afterTarget": received["target"],
            "newReceipt": received["deliveries"][-1], "markdown": received["md"]}


def check_parallel_preferences(page):
    drawer = settings(page, keyboard=True)
    preferences = drawer.get_by_role("button", name="偏好设置", exact=True)
    guide = drawer.get_by_role("checkbox", name="显示手势方向文字与刻度")
    status = drawer.locator("#settingsSaveStatus")
    notice = page.locator("#notice")
    preferences.press("Enter")
    before_edit = saved(page)
    guide.press("Space")
    assert saved(page) == before_edit, "preference only saves on leaving its panel"
    pipeline(page)
    expect(status).to_have_role("status")
    expect(status).to_contain_text("偏好设置已保存")
    saved_status = status.aria_snapshot()
    expected_guide = not before_edit["showGuide"]
    assert saved(page) == {**before_edit, "showGuide": expected_guide}
    page.reload()
    drawer = settings(page, keyboard=True)
    preferences.press("Enter")
    expect(guide).to_be_checked(checked=expected_guide)
    drawer.get_by_role("button", name="语音服务", exact=True).press("Enter")
    before = saved(page)

    with page.context.new_page() as closing_tab, page.context.new_page() as other:
        closing_tab.goto(URL)
        settings(closing_tab)
        closing_tab.get_by_role("button", name="偏好设置", exact=True).click()
        other.goto(URL)
        target = other.get_by_role("tab", name=re.compile("测试电脑"))
        target.click()
        expect(target).to_have_attribute("aria-selected", "true")
        record_with_pointer(other)
        expect(other.locator("#voiceHint")).to_contain_text("模拟已送达")
        disk = stored_text(other)
        received = json.loads(disk)
        assert received["deliveries"][:-1] == before["deliveries"]
        assert len(received["deliveries"]) == len(before["deliveries"]) + 1
        assert received["target"] != before["target"] and received["md"] == before["md"]

        closing_tab.locator("#guideToggle").press("Space")
        closing_tab.close()
        assert stored_text(other) == disk, "closing a stale browser tab changed storage"
        preferences.press("Enter")
        pipeline(page)
        assert stored_text(page) == disk, "leaving untouched preferences changed storage"
        expect(status).to_have_text("")
        preferences.press("Enter")
        page.keyboard.press("Escape")
        expect(drawer).to_be_hidden()
        expect(page.get_by_role("button", name="打开设置", exact=True)).to_be_focused()
        assert stored_text(page) == disk, "Escape from untouched preferences changed storage"
        settings(page, keyboard=True)
        preferences.press("Enter")
        drawer.get_by_role("button", name="关闭设置", exact=True).press("Enter")
        expect(page.get_by_role("button", name="打开设置", exact=True)).to_be_focused()
        assert stored_text(page) == disk, "closing untouched preferences changed storage"

        settings(page, keyboard=True)
        preferences.press("Enter")
        guide.press("Space")
        pipeline(page)
        expect(status).to_have_role("status")
        expect(status).to_contain_text("偏好设置未保存")
        expect(status).to_contain_text("刷新")
        overlap_tree = status.aria_snapshot()
        assert stored_text(page) == disk, "leaving edited stale preferences changed storage"
        preferences.press("Enter")
        expect(guide).to_be_checked(checked=expected_guide)
        guide.press("Space")
        drawer.get_by_role("button", name="保存并关闭", exact=True).press("Enter")
        expect(drawer).to_be_hidden()
        expect(page.get_by_role("button", name="打开设置", exact=True)).to_be_focused()
        expect(notice).to_have_role("status")
        expect(notice).to_contain_text("偏好设置未保存")
        assert stored_text(page) == stored_text(other) == disk
        closed_tree = notice.aria_snapshot()

        settings(page, keyboard=True)
        mic = drawer.get_by_role("switch", name="麦克风权限", exact=True)
        expect(mic).to_be_checked(checked=received["microphoneAuthorized"])
        mic.press("Space")
        expect(mic).to_be_checked(checked=received["microphoneAuthorized"])
        expect(status).to_contain_text("请刷新")
        voice_service_status = status.aria_snapshot()
        assert stored_text(page) == disk, "stale microphone setting changed storage"
        drawer.get_by_label("服务器地址", exact=True).fill("wss://stale-speech.example.test/ws")
        drawer.get_by_role("button", name="保存地址", exact=True).press("Enter")
        asr_error = drawer.locator("#asrSaveError")
        expect(asr_error).to_have_role("alert")
        expect(asr_error).to_contain_text("请刷新")
        asr_status = asr_error.aria_snapshot()
        assert stored_text(page) == disk, "stale ASR setting changed storage"

        drawer.get_by_role("button", name="电脑连接", exact=True).press("Enter")
        select = drawer.get_by_role("button", name=re.compile("^选择 测试电脑"))
        expect(select).to_have_attribute("aria-pressed", "false")
        select.press("Enter")
        expect(select).to_have_attribute("aria-pressed", "false")
        expect(status).to_contain_text("请刷新")
        target_status = status.aria_snapshot()
        assert stored_text(page) == disk, "stale target selection changed storage"
        drawer.get_by_role("button", name="编辑 测试电脑", exact=True).press("Enter")
        drawer.locator("#deviceName").fill("旧页电脑改名")
        drawer.get_by_role("button", name="保存修改", exact=True).press("Enter")
        device_error = drawer.locator("#deviceError")
        expect(device_error).to_contain_text("请刷新")
        device_status = device_error.aria_snapshot()
        assert stored_text(page) == disk, "stale device edit changed storage"

        saved_after_actions = saved(page)
        page.reload()
        expect(page.get_by_role("tab", name=re.compile("测试电脑"))).to_have_attribute("aria-selected", "true")
        assert saved(page) == received
        expect(target).to_have_attribute("aria-selected", "true")
    page.get_by_role("tab", name="本地文稿", exact=True).click()
    return {"beforeDelivery": before, "afterDelivery": received, "afterOldPageActions": saved_after_actions,
            "savedPreference": saved_status, "staleTabStatus": overlap_tree, "staleCloseStatus": closed_tree,
            "staleMicrophoneStatus": voice_service_status, "staleAsrStatus": asr_status,
            "staleTargetStatus": target_status, "staleDeviceStatus": device_status}


def assert_unchanged(page, markdown, mic=True):
    before = initial_storage()
    after = saved(page)
    assert after["md"] == markdown
    for key in ("asr", "deliveries", "prior", "devices"):
        assert after[key] == before[key], (key, after[key], before[key])
    assert after["microphoneAuthorized"] is mic
    assert after["localSelected"] is True


def run_viewport(browser, engine, width, height):
    name = f"{engine} {width}×{height}"
    mobile = width != 1280
    with browser.new_context(viewport={"width": width, "height": height}, is_mobile=mobile,
                             has_touch=mobile, service_workers="block", reduced_motion="reduce") as context:
        page, requests, network_apis, media_apis, errors = observe_and_seed(context)
        page.set_default_timeout(4000)
        expect.set_options(timeout=4000)
        try:
            page.goto(URL)
            assert not errors, errors
            assert page.url == URL and page.evaluate("innerWidth") == width
            assert page.evaluate("typeof window.__voiceR23 === 'undefined'")
            assert_unchanged(page, initial_storage()["md"], mic=False)
            check_asr_and_settings(page)
            print(f"{name} PASS ASR and settings keyboard, discovery draft", flush=True)
            check_default_tasks(page)
            check_word_rules(page)
            assert_unchanged(page, initial_storage()["md"])
            observations = check_services_and_trial(page)
            assert_unchanged(page, initial_storage()["md"])
            print(f"{name} PASS service drafts, local rules, trial choices, and protected fields", flush=True)
            markdown, review_focus = check_review(page)
            markdown, quotations = check_quoted_text(page, markdown)
            assert_unchanged(page, markdown)
            print(f"{name} PASS recording, per-segment authorization, keep, adopt, and full Markdown", flush=True)
            print(f"{name} PASS multilingual quotations, contractions, and unquoted corrections", flush=True)
            preferences = check_parallel_preferences(page)
            print(f"{name} PASS cross-tab preferences, navigation, closing, target, and receipts", flush=True)
            check_simulated_delivery(page, markdown)
            print(f"{name} PASS one normal simulated receipt and unchanged local Markdown", flush=True)
            delivered = saved(page)
            stale = check_stale_draft(page)
            concurrent = check_parallel_delivery(page)
            edited, detached_copy = check_removed_review_anchor(page, stale)
            print(f"{name} PASS externally and locally edited segments retain read-only recovery", flush=True)
            if EVIDENCE:
                readback = {**observations, "reviewFocus": review_focus, "baseline": initial_storage(),
                            "markdownAfterReview": markdown, "markdownAfterStaleAttempt": stale,
                            "parallelDelivery": concurrent, "parallelPreferences": preferences, "quotations": quotations,
                            "markdownAfterLocalEdit": edited, "detachedCopy": detached_copy,
                            "config": delivered["processing"],
                            "targetAfterDelivery": delivered["devices"][0], "receipts": delivered["deliveries"],
                            "requests": requests, "networkApis": network_apis, "mediaApis": media_apis, "errors": errors}
                directory = Path(EVIDENCE)
                directory.mkdir(parents=True, exist_ok=True)
                path = directory / f"{engine}-{width}-readback.json"
                path.write_text(json.dumps(readback, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        finally:
            print(f"{name} requests={requests} network APIs={network_apis} media APIs={media_apis} page errors={errors}",
                  flush=True)
        assert not (requests or network_apis or media_apis or errors)


def check_short_asr_receipt(browser):
    with browser.new_context(viewport={"width": 568, "height": 300}) as context:
        page = context.new_page()
        page.goto(URL)
        settings(page)
        address = page.locator("#asrUrl")
        address.fill(ASR["url"])
        address.press("Enter")
        feedback = page.locator("#asrFeedback")
        expect(feedback).to_have_text("服务器地址已保存")
        expect(feedback).to_be_in_viewport(ratio=1)
        assert feedback.evaluate("element => element.getBoundingClientRect().top >= document.getElementById('settingsScroll').getBoundingClientRect().top")
        expect(address).to_be_focused()
        preview_shot(page, "06-enter-receipt")
        page.keyboard.press("Escape")
        expect(page.locator("#settingsButton")).to_be_focused()
        page.reload()
        settings(page)
        expect(address).to_have_value(ASR["url"])
    print(f"{browser.browser_type.name} 568×300 PASS Enter receipt in viewport, focus, refresh", flush=True)


def main():
    failed = []
    with sync_playwright() as playwright:
        for engine in (playwright.chromium, playwright.webkit):
            with engine.launch() as browser:
                for width, height in VIEWPORTS:
                    try:
                        run_viewport(browser, engine.name, width, height)
                    except Exception:
                        failed.append(f"{engine.name} {width}×{height}")
                        traceback.print_exc()
                check_short_asr_receipt(browser)
    if failed:
        raise SystemExit("FAIL " + ", ".join(failed))
    print("PASS ordinary file:// preview regression on all eight viewport/engine combinations")


if __name__ == "__main__":
    main()
