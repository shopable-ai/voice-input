"""Offline smoke tests for the single-file product site. Pass --shots DIR to save PNGs."""
import argparse
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


SITE_FILE = Path(__file__).resolve().parents[1] / 'website' / 'index.html'
SITE = SITE_FILE.as_uri()
SIZES = [(1440, 940), (1024, 768), (768, 900), (390, 844), (320, 568)]


def verify(browser, engine, width, height, shots, alternate_motion=False):
    phone = width < 761
    reduced = (width not in (1440, 390)) != alternate_motion
    page = browser.new_page(viewport={'width': width, 'height': height},
                            has_touch=phone, is_mobile=phone,
                            reduced_motion='reduce' if reduced else 'no-preference')
    page.set_default_timeout(6000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('request', lambda request: errors.append(request.url) if request.url != SITE else None)
    page.context.set_offline(True)
    # Never touch a user's system clipboard or microphone, even if the page regresses.
    page.add_init_script('''
        window.recorded = {mic: 0, copies: []};
        Object.defineProperty(navigator, 'mediaDevices', {value: {
          getUserMedia() {recorded.mic++; throw Error('unexpected microphone request')}
        }});
        Object.defineProperty(navigator, 'clipboard', {value: {
          async writeText(text) {if(window.deny)throw Error('denied'); recorded.copies.push(text)}
        }});
    ''')
    at = page.locator

    def activate(selector):
        if phone:
            at(selector).tap()
        else:
            at(selector).click()

    def shot(name, selector=None):
        if shots and (engine == 'chromium' or (phone and name in ('home', 'compare', 'choices', 'local-raw'))):
            prefix = '' if engine == 'chromium' else f'{engine}-'
            output = shots / f'{prefix}{name}-{width}.png'
            page.evaluate('''() => Promise.all(document.getAnimations()
                .filter(a => a instanceof CSSTransition).map(a => a.finished.catch(()=>{})))''')
            if selector:
                at(selector).screenshot(path=str(output))
            else:
                page.screenshot(path=str(output))

    def fits():
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'horizontal scroll'

    def check_comparison():
        page.wait_for_url('**#compare-title')
        expect(at('#compare-title')).to_be_focused()
        expect(at('[data-scene="code"]')).to_have_attribute('aria-pressed', 'true')
        expect(at('.copy')).to_have_text('复制示例')
        assert at('.original').text_content() == initial
        assert at('.rewritten').text_content() == panel
        assert at('.original mark').text_content() == '先别改文件'
        assert at('.rewritten mark').text_content() == '先别改文件'
        for selector in ['.original', '.rewritten']:
            assert at(selector).evaluate('el => parseFloat(getComputedStyle(el).fontSize) >= 16')
        # Check the actual landing viewport before any screenshot or click can scroll it.
        page.wait_for_function('''() => {
          const top = document.querySelector('#compare-title').getBoundingClientRect().top;
          return top >= 0 && top < 65 && document.querySelector('.copy').getBoundingClientRect().bottom <= innerHeight;
        }''')
        expect(at('.examples')).to_be_in_viewport(ratio=1)
        fits()

    def check_guide(mode):
        expect(at('#guide .hint')).to_contain_text('暂未开放下载')
        expect(at('[data-mode="local"]')).to_contain_text('麦克风')
        expect(at('[data-mode="local"]')).not_to_contain_text('Android 12')
        expect(at('[data-mode="mac"]')).to_contain_text('Android 12 及以上，同一局域网')
        for selector in ['#guide .hint', '[data-mode="local"]', '[data-mode="mac"]']:
            expect(at(selector)).to_be_in_viewport(ratio=1)
        expect(at(f'[data-mode="{mode}"]')).to_have_attribute('aria-pressed', 'true')
        expect(at(f'#{mode}Guide')).to_be_visible()
        assert at('#guide').evaluate('(el)=> el.scrollWidth <= el.clientWidth && el.scrollTop === 0')

    try:
        page.goto(SITE)
        fits()
        expect(page).to_have_title('话就绪 · 给电脑发文字，对手机说就行')
        for brand in at('.brand').all():
            expect(brand).to_have_text('话就绪')
        assert page.evaluate('''() => [...document.querySelectorAll('a[href^="#"],svg use')]
          .every(a=>!!document.getElementById(a.getAttribute('href').slice(1)))''')
        assert page.evaluate('''() => document.querySelector('.spoken').getBoundingClientRect().bottom <
            document.querySelector('.wave').getBoundingClientRect().top'''), 'phone text overlaps waveform'
        expect(at('.hero-kicker')).to_contain_text('Android 测试版 · 暂未开放下载')
        expect(at('.hero .mini')).to_contain_text('不会录音。应用默认原样输入。')
        expect(at('.hero .mini')).to_be_in_viewport(ratio=1)
        expect(at('header [data-guide]')).to_have_text('上手指南')
        assert at('.hero .intro').evaluate('el => el.clientHeight <= 2 * parseFloat(getComputedStyle(el).lineHeight) + 1'), 'intro wraps'
        expect(at('.stage')).to_have_attribute('data-story', 'code')
        if reduced:
            expect(at('#autoplay')).to_have_attribute('aria-label', '下一幕')
        else:
            expect(at('.stage')).to_have_attribute('data-phase', 'speaking')
            expect(at('#autoplay')).to_have_attribute('aria-label', '暂停演示')
            assert at('.stage .wave i').first.evaluate('el => el.getAnimations().length > 0')
        initial = '帮我看这次改动，哪些问题会影响上线？先别改文件。'
        panel = '\n'.join('　'.join(row.locator('strong, span').all_text_contents()) for row in at('.task-line').all())
        for selector in ['.demo-options', '.mic', '.actions button', '.task-links']:
            assert at(selector).evaluate('''el => {
              const r = el.getBoundingClientRect();
              return r.left >= 0 && r.right <= innerWidth;
            }'''), f'off viewport: {selector}'
        for choice in at('.demo-options button').all():
            assert choice.evaluate('el => el.getBoundingClientRect().height >= 44')
        expect(at('#demo')).to_have_count(0)
        expect(at('.hero')).not_to_contain_text('重播')
        expect(at('.actions button.primary')).to_have_text('如何连接 Mac')
        expect(at('.actions a')).to_be_hidden()
        expect(at('.hero')).not_to_contain_text('看口述对比')
        if reduced:
            activate('.mic')
            expect(at('.stage')).to_have_attribute('data-story', 'format')
            activate('[data-story-nav="code"]')
            page.evaluate('window.scrollTo(0,0)')
            expect(at('.stage')).to_have_attribute('data-phase', 'ready')
            expect(at('.demo-phase')).to_have_text('示例整理 → Mac 面板')
            assert at('.stage').evaluate('el => !el.getAnimations({subtree:true}).length')
        else:
            expect(at('.stage')).to_have_attribute('data-phase', 'speaking')
            expect(at('.sheet-note')).to_contain_text('模拟口述中')
            expect(at('.spoken')).not_to_have_text(initial)
            expect(at('.task-line.pending')).to_have_count(3)
            if width == 1440:
                shot('play')
            expect(at('.stage')).to_have_attribute('data-phase', 'processing')
            expect(at('.spoken')).to_have_text(initial)
            if width == 1440:
                shot('writing')
        expect(at('.stage')).to_have_attribute('data-phase', 'ready', timeout=9000)
        expect(at('.sheet-note')).to_contain_text('示例整理 → Mac 面板')
        shot('home')
        expect(at('.spoken')).to_have_text(initial)
        expect(at('.task-line').last).to_contain_text('先别改文件')
        assert not at('.pending').count()
        expect(at('.task-links [aria-current="page"]')).to_have_text('检查代码')
        if width == 320:
            shot('result', '.showcase')
        activate('[data-writing="raw"]')
        expect(at('.raw-output')).to_have_text(initial)
        expect(at('.task-line:visible')).to_have_count(0)
        expect(at('.titlebar b')).to_have_text('Mac · 接收面板')
        if phone:
            expect(at('.mobile-result p')).to_have_text(initial)
            assert at('.mobile-result p').evaluate('el => parseFloat(getComputedStyle(el).fontSize) >= 16')
        activate('.mic')
        expect(at('.stage')).to_have_attribute('data-story', 'format')
        activate('[data-story-nav="code"]')
        activate('[data-writing="raw"]')
        activate('[data-destination="local"]')
        expect(at('.stage')).to_have_attribute('data-phase', 'ready')
        expect(at('.stage')).to_have_attribute('data-target', 'local')
        expect(at('.titlebar b')).to_have_text('手机 · 本地文稿预览')
        expect(at('.device-target')).to_have_text('本地文稿')
        expect(at('.demo-phase')).to_have_text('原样输入 → 手机文稿')
        expect(at('.raw-output')).to_be_visible()
        if width == 390:
            if shots:
                at('.mobile-result').evaluate("el => el.scrollIntoView({block:'end', behavior:'instant'})")
                shot('local-raw')
        activate('[data-writing="clean"]')
        expect(at('.demo-phase')).to_have_text('示例整理 → 手机文稿')
        expect(at('.raw-output')).to_be_hidden()
        expect(at('.task-line:visible')).to_have_count(3)
        activate('[data-destination="mac"]')
        if width == 320:
            shot('choices', '.showcase')
        for format_name, tag, prefix in [('heading', 'h3', '## '), ('list', 'li', '- '), ('paragraph', 'p', '')]:
            activate(f'[data-format="{format_name}"]')
            expect(at(f'[data-format="{format_name}"]')).to_have_attribute('aria-pressed', 'true')
            expect(at(f'#format-out {tag}')).to_have_text('列出影响上线的问题')
            expect(at('#format-source')).to_have_text(prefix + '列出影响上线的问题')
            if width == (1440 if format_name == 'heading' else 390) and format_name != 'paragraph':
                shot('format-' + format_name, '.format-lab')
            fits()
        # The comparison is part of the page. Scrolling to it needs no call to action.
        at('#compare-title').evaluate("el => el.scrollIntoView({behavior:'instant'})")
        expect(at('.examples')).to_be_in_viewport(ratio=1)
        expect(at('.rewritten mark')).to_have_text('先别改文件')
        assert not page.url.endswith('#compare-title')
        activate('[data-story-nav="code"]')
        activate('.sheet-note a')
        check_comparison()
        if width in (320, 390):
            shot('compare')
        # macOS WebKit uses Option+Tab to include buttons in keyboard navigation.
        page.keyboard.press('Alt+Tab' if engine == 'webkit' and sys.platform == 'darwin' else 'Tab')
        expect(at('[data-scene="code"]')).to_be_focused()
        at('[data-scene="message"]').click()
        activate('[data-story-nav="code"]')
        expect(at('.stage')).to_have_attribute('data-phase', 'ready' if reduced else 'speaking')
        assert not at('dialog[open]').count()
        # The large panel and its text link both restore the demo after a scene change.
        activate('.window')
        check_comparison()
        at('[data-scene="idea"]').click()
        activate('[data-story-nav="code"]')
        if not reduced:
            expect(at('.stage')).to_have_attribute('data-phase', 'speaking')
        activate('.sheet-note a')
        check_comparison()
        expect(at('.stage')).to_have_attribute('data-phase', 'ready')
        expect(at('.spoken')).to_have_text(initial)
        at('[data-scene="message"]').click()
        if phone:
            activate('.menu')
            expect(at('#mainNav')).to_be_visible()
            expect(at('#mainNav a').first).to_be_focused()
            if width == 320:
                shot('nav')
            page.keyboard.press('Escape')
            expect(at('#mainNav')).to_be_hidden()
            expect(at('.menu')).to_be_focused()
            activate('.menu')
        activate('#mainNav a[href="#scenarios"]')
        page.wait_for_url('**#scenarios')
        expect(at('[data-scene="message"]')).to_have_attribute('aria-pressed', 'true')
        if phone:
            expect(at('#mainNav')).to_be_hidden()
        for scene, phrase in [('message', '周五下午三点'), ('idea', '两块电池'), ('code', '先别改文件')]:
            btn = at(f'[data-scene="{scene}"]')
            btn.click()
            expect(btn).to_have_attribute('aria-pressed', 'true')
            expect(at('.rewritten')).to_contain_text(phrase)
            if scene == 'message':
                expect(at('.rewritten')).not_to_contain_text('周四')
            if scene != 'code':
                for mark in ['.original mark', '.rewritten mark']:
                    expect(at(mark)).to_have_text(phrase)
            if width == (1440 if scene == 'code' else 390):
                shot(scene, '#scenarios')
            activate('.copy')
            expect(at('.copy')).to_have_text('已复制')
            assert page.evaluate('recorded.copies.at(-1)') == at('.rewritten').text_content()
            fits()
        page.evaluate('window.deny=true')
        activate('.copy')
        expect(at('.copy')).to_contain_text('请手动复制')
        assert page.evaluate('getSelection().toString()') == panel
        if width == 320:
            shot('denied', '#scenarios')
        for route, phrase in [('cloud', '网关可能转交云端'), ('model', '授权范围内的文字'),
                              ('mac', '面板正文'), ('local', '离线记录')]:
            activate(f'[data-route="{route}"]')
            expect(at('.privacy-copy')).to_contain_text(phrase)
            expect(at('.privacy-copy')).to_be_in_viewport(ratio=1)
            if route != 'model' and width == (1440 if route == 'cloud' else 390):
                shot('privacy-' + route, '#privacy')
            fits()
        activate('#scenarios .hint a')
        page.wait_for_url('**#model')
        expect(at('#model')).to_have_attribute('aria-pressed', 'true')
        expect(at('.privacy-copy')).to_contain_text('核验模型并单独授权')
        expect(at('.privacy-copy')).to_be_in_viewport(ratio=1)
        if width == 320:
            shot('privacy-model')
        expect(at('summary')).to_have_count(10)
        expect(at('#faq')).to_contain_text('不会增加其他服务的额度')
        expect(at('#faq')).to_contain_text('童声识别效果尚未验证')
        expect(at('#faq')).to_contain_text('保留一台生效')
        for question in at('summary').all():
            question.click()
            expect(question.locator('..').locator('p')).to_be_visible()
            fits()
        if width == 1440:
            shot('questions', '#faq')
        expect(at('#faq')).to_contain_text('结果未确认时请勿重复发送')
        expect(at('#faq')).to_contain_text('配对 Mac 不会开启自动整理')
        at('[data-route="mac"]').click()
        at('#faq a[href="#model"]').click()
        expect(at('#model')).to_have_attribute('aria-pressed', 'true')
        at('details [data-guide="mac"]').click()
        check_guide('mac')
        if width == 390:
            shot('connect')
        page.keyboard.press('Escape')
        expect(at('#guide')).to_be_hidden()
        expect(at('details [data-guide="mac"]')).to_be_focused()
        activate('header [data-guide]')
        check_guide('mac')
        activate('[data-mode="local"]')
        check_guide('local')
        expect(at('#localGuide')).to_contain_text('下一段文字去向')
        if width == 320:
            shot('start')
            at('#guide a').scroll_into_view_if_needed()
            expect(at('.close')).to_be_in_viewport()
            expect(at('#guide a')).to_be_in_viewport()
            shot('start-end')
            at('#guide').evaluate('el => el.scrollTop=0')
        activate('[data-mode="mac"]')
        check_guide('mac')
        expect(at('#macGuide')).to_contain_text('六位')
        expect(at('#macGuide')).to_contain_text('下一段文字去向')
        expect(at('#localGuide')).to_be_hidden()
        if width == 320:
            at('#guide a').scroll_into_view_if_needed()
            shot('connect-end')
        activate('.close')
        expect(at('header [data-guide]')).to_be_focused()
        at('[data-scene="idea"]').click()
        at('.closer [data-guide]').click()
        check_guide('mac')
        activate('#guide a')
        expect(at('#guide')).to_be_hidden()
        check_comparison()
        assert page.evaluate('recorded.mic') == 0
        assert not errors, errors
        print(f'PASS {engine} {width}x{height} | {"reduced" if reduced else "standard"} motion'
              f' | {page.evaluate("recorded.copies.length")} sample copies'
              ' | no mic calls, extra requests or page errors', flush=True)
    finally:
        page.context.close()


def verify_stories(browser, engine, width, height, shots):
    """Exercise anonymous entry links, the reel and the format wheel offline."""
    mobile = width < 761
    page = browser.new_page(viewport={'width': width, 'height': height}, has_touch=mobile,
                            is_mobile=mobile, reduced_motion='reduce')
    page.set_default_timeout(5500)
    page.context.set_offline(True)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('request', lambda req: errors.append(req.url) if req.url.split('?')[0] != SITE else None)
    page.add_init_script('''
        window.copies = [];
        Object.defineProperty(navigator, 'clipboard', {value: {
          async writeText(text) {copies.push(text)}
        }});
        Object.defineProperty(navigator, 'mediaDevices', {value: {
          getUserMedia() {throw Error('unexpected microphone request')}
        }});
    ''')
    at = page.locator

    def check_story(name):
        expect(at('.stage')).to_have_attribute('data-story', name)
        expect(at('[data-story-nav][aria-pressed=true]')).to_have_attribute('data-story-nav', name)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert page.evaluate('''() => {
          const r = s => document.querySelector(s).getBoundingClientRect();
          const intro = document.querySelector('.hero .intro');
          return r('.spoken').bottom < r('.wave').top && r('.task-line:last-child').bottom < r('.sheet-note').top &&
            intro.clientHeight <= 2 * parseFloat(getComputedStyle(intro).lineHeight) + 1 &&
            Array.from(document.querySelectorAll('.stage-tools button, .fact, #autoplay')).every(b => {
              const rect = b.getBoundingClientRect();
              return !rect.height || (rect.height >= 44 && rect.left >= 0 && rect.right <= innerWidth);
            });
        }'''), f'overlap, wrapping or small target in {name}'

    def shot(name):
        if shots and ((engine == 'chromium' and width in (390, 1440)) or
                      (engine == 'webkit' and width == 320 and name in ('format', 'devices'))):
            prefix = '' if engine == 'chromium' else 'webkit-'
            page.screenshot(path=str(shots / f'{prefix}entry-{name}-{width}.png'))

    def check_title(scene):
        titles = {
            'code': '给电脑发文字，对手机说就行', 'product': '说出需求，和 AI 做产品。',
            'family': '孩子出主意，一起编游戏。', 'idea': '灵感来了，随口记下来。',
            'devices': '换台电脑，接着说。', 'format': '一边说话，一边排版。',
        }
        expect(page).to_have_title('话就绪 · ' + titles[scene])

    def press(selector):
        if mobile:
            at(selector).tap()
        else:
            at(selector).click()

    try:
        for param in ('unknown', 'code&scene=idea', 'constructor', 'family&scene=product'):
            page.goto(SITE + '?scene=' + param)
            check_story('code')
            check_title('code')
            expect(at('#headline')).to_contain_text('给电脑发文字')
        # Follow the links in sequence, without reopening the home page between them.
        page.goto(SITE)
        for name, heading, first, second in [('product', '和 AI 做产品', '先别收钱', '明天的空位'),
                                              ('family', '孩子出主意', '三颗星星', '送给小熊')]:
            press(f'.task-links a[href="?scene={name}"]')
            page.wait_for_url(SITE + '?scene=' + name)
            check_story('code')
            expect(at('.task-links a:visible')).to_have_count(3)
            expect(at('.task-links [aria-current="page"]')).to_have_attribute('href', '?scene=' + name)
            for link in at('.task-links a').all():
                expect(link).to_be_in_viewport(ratio=1)
                assert link.bounding_box()['height'] >= 44
            expect(at('.actions a')).to_be_hidden()
            check_title(name)
            expect(at('#headline')).to_contain_text(heading)
            expect(at('header [data-guide]')).to_have_attribute('data-guide', 'mac')
            expect(at('.hero .intro')).to_contain_text('Mac 面板')
            press('.actions button')
            expect(at('[data-mode="mac"]')).to_have_attribute('aria-pressed', 'true')
            press('.close')
            expect(at('.task-line').filter(has_text=first)).to_have_count(1)
            shot(name)
            spoken = at('.spoken').text_content()
            panel = '\n'.join('　'.join(row.locator('strong, span').all_text_contents()) for row in at('.task-line').all())
            press('[data-writing="raw"]')
            expect(at('.raw-output')).to_have_text(spoken)
            at('#compare-title').evaluate("el => el.scrollIntoView({behavior:'instant'})")
            expect(at('[data-scene][aria-pressed=true]')).to_have_attribute('data-scene', name)
            assert at('.original').text_content() == spoken and at('.rewritten').text_content() == panel
            expect(at('.examples')).to_be_in_viewport(ratio=1)
            assert at('#scenes').evaluate('''el => [...el.children].every(button => {
              const r = button.getBoundingClientRect();
              return r.height >= 44 && r.top === el.firstElementChild.getBoundingClientRect().top;
            })''')
            for index, phrase in enumerate((first, second)):
                expect(at('.original mark')).to_have_text(phrase)
                expect(at('.rewritten mark')).to_have_text(phrase)
                if name == 'product' and not index:
                    expect(at('.rewritten')).to_contain_text('每天最多三单')
                if name == 'family' and index:
                    expect(at('.rewritten')).to_contain_text('也能回家')
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                expect(at('.copy')).to_have_text('复制示例')
                if shots and ((engine == 'chromium' and width in (390, 1440)) or
                              (engine == 'webkit' and width == 320 and index)):
                    at('#scenarios').screenshot(path=str(shots / f'{engine}-{name}-{index+1}-{width}.png'))
                press('.copy')
                expect(at('.copy')).to_have_text('已复制')
                assert page.evaluate('copies.at(-1)') == at('.rewritten').text_content()
                press('.follow-up button')
            expect(at('.rewritten mark')).to_have_text(first)
            press('.follow-up button')
            press('[data-scene="code"]')
            expect(at('.follow-up')).to_be_hidden()
            expect(at('.rewritten mark')).to_have_text('先别改文件')
            press(f'[data-scene="{name}"]')
            expect(at('.rewritten mark')).to_have_text(first)
        for name, title in [('product', '预约页需求'), ('code', '上线前检查'), ('family', '小兔子回家')]:
            at(f'.task-links a[href="?scene={name}"]').press('Enter')
            page.wait_for_url(SITE + '?scene=' + name)
            expect(at('.sheet-name h3')).to_have_text(title)
            expect(at('[data-scene][aria-pressed=true]')).to_have_attribute('data-scene', name)
        page.reload()
        expect(at('.sheet-name h3')).to_have_text('小兔子回家')
        for name, phrase, guide in [('code', '给电脑发文字', 'mac'), ('idea', '灵感来了', 'local'),
                                    ('devices', '换台电脑', 'mac'), ('format', '一边说话', 'local')]:
            page.goto(SITE + '?scene=' + name + '&utm_source=sample')
            check_story(name)
            check_title(name)
            expect(at('#headline')).to_contain_text(phrase)
            expect(at('.stage')).to_have_attribute('data-phase', 'ready')
            assert page.evaluate('document.getAnimations().length === 0 && !document.querySelector("video,audio,iframe")')
            if name != 'code':
                shot(name)
            press('header [data-guide]')
            expect(at('#guide .hint')).to_contain_text('暂未开放下载')
            expect(at(f'[data-mode="{guide}"]')).to_have_attribute('aria-pressed', 'true')
            press('.close')
            if name == 'idea':
                expect(at('.stage')).to_have_attribute('data-target', 'local')
                expect(at('.actions a')).to_be_hidden()
                press('.sheet-note a')
                expect(at('[data-scene="idea"]')).to_have_attribute('aria-pressed', 'true')
                expect(at('.rewritten')).to_contain_text('两块电池')
            if name == 'devices':
                expect(at('.titlebar b')).to_contain_text('规划预览')
                expect(at('.mac-picker')).to_contain_text('规划预览')
                for mac, chosen, copy in [('home', '家里的 Mac', '周末记得带两块电池。'),
                                          ('office', '办公室 Mac', '评审改到周五下午三点。')]:
                    press(f'[data-mac="{mac}"]')
                    expect(at('[data-mac][aria-pressed=true]')).to_have_text(chosen)
                    expect(at('.device-target')).to_have_text(chosen)
                    expect(at('.spoken')).to_have_text(copy)
                    expect(at('.chosen span')).to_have_text(copy)
                    expect(at('.task-line:not(.chosen) span').first).to_have_text('原稿不变')
                    if mac == 'home':
                        shot('home-mac')
                press('.sheet-note a')
                expect(at('#multiple p')).to_be_visible()
            assert page.evaluate('localStorage.length === 0 && sessionStorage.length === 0')
        press('.actions a')
        expect(at('#format-title')).to_be_focused()
        text = '列出影响上线的问题'
        for key, before, after in [('h1', '# ', ''), ('heading', '## ', ''), ('h3', '### ', ''), ('h4', '#### ', ''),
                                   ('list', '- ', ''), ('todo', '- [ ] ', ''), ('quote', '> ', ''), ('bold', '**', '**'),
                                   ('nl', '', '↵'), ('nn', '', '↵↵'), ('paragraph', '', '')]:
            press(f'[data-format="{key}"]')
            if key != 'paragraph':
                selected = at(f'[data-format="{key}"]')
                if not mobile:
                    selected.hover()
                expect(selected).to_have_css('color', 'rgb(255, 255, 255)')
                assert selected.evaluate('el => getComputedStyle(el).color !== getComputedStyle(el).backgroundColor')
            expect(at('#format-source')).to_have_text(before + text + after)
            expect(at('#format-out')).to_contain_text(text)
        if width in (1440, 390):
            at('.wheel').scroll_into_view_if_needed()
            wheel = at('.wheel').bounding_box()
            x, y, r = wheel['x'] + wheel['width']/2, wheel['y'] + wheel['height']/2, wheel['width']
            for dx, dy, key in [(-.40, 0, 'h1'), (-.21, 0, 'heading'), (.21, 0, 'h3'), (.40, 0, 'h4'),
                                (-.22, -.22, 'list'), (.22, -.22, 'todo'), (-.22, .22, 'quote'),
                                (.22, .22, 'bold'), (0, .21, 'nl'), (0, .40, 'nn'), (0, 0, 'paragraph')]:
                page.mouse.move(x, y)
                page.mouse.down()
                page.mouse.move(x - .37*r, y)
                page.mouse.move(x + dx*r, y + dy*r)
                page.mouse.up()
                expect(at('[data-format][aria-pressed=true]')).to_have_attribute('data-format', key)
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x, y - .4*r)
            page.mouse.up()
            expect(at('#format-label')).to_contain_text('已取消')
            expect(at('#format-source')).to_have_text(text)
        press('#autoplay')
        check_story('devices')
        press('[data-story-nav="idea"]')
        check_story('idea')
        at('[data-story-nav="code"]').press('Enter')
        check_story('code')
        expect(at('#headline')).to_contain_text('一边说话')
        if width == 390:
            page.emulate_media(reduced_motion='no-preference')
            page.clock.install()
            page.goto(SITE + '?scene=family')
            press('[data-writing="raw"]')
            expect(at('.raw-output')).to_contain_text('三颗星星')
            for name in ('format', 'devices', 'idea', 'code'):
                page.clock.fast_forward(9000)
                check_story(name)
            expect(at('.sheet-name h3')).to_have_text('小兔子回家')
        if width == 1440:
            page.emulate_media(reduced_motion='no-preference')
            page.clock.install()
            page.goto(SITE)
            expect(at('.stage')).to_have_attribute('data-phase', 'speaking')
            shot('autoplay')
            press('#autoplay')
            expect(at('#autoplay')).to_have_attribute('aria-label', '继续演示')
            frozen = at('.stage').inner_text()
            page.clock.fast_forward(10000)
            assert at('.stage').inner_text() == frozen
            press('#autoplay')
            for name in ('format', 'devices', 'idea', 'code'):
                page.clock.fast_forward(9000)
                check_story(name)
            page.evaluate("document.querySelector('#faq').scrollIntoView({behavior:'instant'})")
            expect(at('.stage')).to_have_attribute('data-frozen', '')
            page.clock.fast_forward(10000)
            check_story('code')
            page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
            expect(at('.stage')).not_to_have_attribute('data-frozen', '')
            press('header [data-guide]')
            page.clock.fast_forward(10000)
            check_story('code')
            press('.close')
            press('[data-story-nav="format"]')
            expect(at('.stage')).to_have_attribute('data-phase', 'speaking')
            page.clock.fast_forward(2000)
            expect(at('.demo-phase')).to_contain_text('左上滑')
            page.wait_for_function('''() => !document.querySelector('.mic').getAnimations()
                .some(a => a instanceof CSSTransition)''')
            shot('slide')
            press('[data-story-nav="devices"]')
            page.clock.fast_forward(6400)
            expect(at('.chosen')).to_contain_text('周五下午三点')
            expect(at('.task-line[aria-hidden=true]')).to_have_count(0)
            # A manual selection, including a destination change, must not end the loop.
            page.clock.fast_forward(3000)
            check_story('idea')
            press('[data-destination="mac"]')
            expect(at('.stage')).to_have_attribute('data-phase', 'ready')
            page.clock.fast_forward(9000)
            check_story('code')
            press('[data-writing="raw"]')
            expect(at('.raw-output')).to_be_visible()
            page.clock.fast_forward(9000)
            check_story('format')
            press('.mic')
            check_story('devices')
            press('[data-mac="home"]')
            expect(at('.chosen')).to_contain_text('带两块电池')
            page.clock.fast_forward(9000)
            check_story('idea')
            press('#autoplay')
            press('[data-story-nav="code"]')
            page.clock.fast_forward(9000)
            check_story('code')
            press('#autoplay')
            page.clock.fast_forward(9000)
            check_story('format')
            page.emulate_media(reduced_motion='reduce')
            expect(at('#autoplay')).to_have_attribute('aria-label', '下一幕')
            expect(at('.stage')).to_have_attribute('data-phase', 'ready')
            assert page.evaluate('!document.getAnimations().length')
        assert not errors, errors
        print(f'PASS {engine} {width}x{height} | entries, product & family follow-ups, 4 copies, targets, formats, keyboard'
              + (' | pause, loop after manual selection, motion change' if width == 1440 else '')
              + (' | touch selection, family loop' if width == 390 else ''), flush=True)
    finally:
        page.context.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--shots', type=Path)
    parser.add_argument('--both-motion', action='store_true', help='Run both motion preferences at every size')
    args = parser.parse_args()
    if args.shots:
        args.shots.mkdir(parents=True, exist_ok=True)
    assert SITE_FILE.stat().st_size <= 100 * 1024, 'Single HTML larger than 100 KiB'
    with sync_playwright() as playwright:
        for engine in ['chromium', 'webkit']:
            browser = getattr(playwright, engine).launch()
            try:
                print(f'{engine} {browser.version}', flush=True)
                for width, height in SIZES:
                    print(f'Checking {engine} {width}x{height}', flush=True)
                    verify_stories(browser, engine, width, height, args.shots)
                    verify(browser, engine, width, height, args.shots)
                    if args.both_motion:
                        verify(browser, engine, width, height, None, alternate_motion=True)
            finally:
                browser.close()


if __name__ == '__main__':
    main()
