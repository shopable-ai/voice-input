"""W10–W12. Run directly beside test_website.py, offline or against the local preview."""
import argparse
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from test_website import SITE_FILE, SIZES


FIRST = '昨天放学，我赶到图书馆时它已经关门了。能不能晚点关？'
SECOND = '能不能周三延长半小时，先试两周？'


def check(browser, engine, width, height, motion, port, shots):
    base = f'http://127.0.0.1:{port}/' if port else SITE_FILE.parent.as_uri() + '/'
    index = base + 'index.html'
    sample = base + 'library.html'
    mobile = width < 761
    page = browser.new_page(viewport={'width': width, 'height': height}, is_mobile=mobile,
                            has_touch=mobile, reduced_motion=motion)
    errors = []
    at = page.locator

    def allowed(request):
        url = urlsplit(request.url)._replace(query='', fragment='').geturl()
        return request.method == 'GET' and request.resource_type == 'document' and url in (base, index, sample)

    def guard(route):
        if allowed(route.request):
            route.continue_()
        else:
            errors.append(route.request.url)
            route.abort()

    def press(selector):
        if mobile:
            at(selector).tap()
        else:
            at(selector).click()

    def fits():
        assert page.evaluate('''() => document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('button, a, select, summary, label')].every(el => {
            const r = el.getBoundingClientRect();
            return !r.height || (r.height >= 44 && r.left >= 0 && r.right <= innerWidth);
          })'''), 'overflow or small target'
        assert page.evaluate('''() => !document.querySelector('audio,video,iframe,form,textarea,[contenteditable]') &&
          !document.getAnimations().length && !localStorage.length && !sessionStorage.length''')

    def shot(name, cases):
        fits()
        if shots and motion == 'reduce' and (engine, width) in cases:
            page.screenshot(path=str(shots / f'{engine}-library-{name}-{width}.png'), full_page=True)

    try:
        page.set_default_timeout(5000)
        page.context.set_offline(not port)
        page.context.route('**/*', guard)
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.on('request', lambda req: None if allowed(req) else errors.append(req.url))
        page.on('websocket', lambda ws: errors.append(ws.url))
        page.on('console', lambda msg: errors.append(msg.text) if msg.text == 'forbidden call' else None)
        page.add_init_script('''
          const forbidden = () => {console.error('forbidden call'); throw Error('forbidden call')};
          Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:forbidden}});
          Object.defineProperty(navigator,'clipboard',{value:{writeText:forbidden}});
          Storage.prototype.setItem = forbidden;
        ''')
        page.goto(base if port else index)
        for scene in ('product', 'family'):
            press(f'.task-links a[href="?scene={scene}"]')
            expect(at('.task-links [aria-current=page]')).to_have_attribute('href', '?scene=' + scene)
        expect(at('#practice')).to_contain_text('规划示例 · 尚未上线')
        link = at('#practice a')
        assert link.bounding_box()['height'] >= 44
        press('#practice a')
        page.wait_for_url(sample + '?scene=family')
        expect(page).to_have_title('给图书馆的建议 · 规划示例 · 话就绪')
        expect(at('header strong')).to_have_text('话就绪')
        expect(at('.caption')).to_have_text('规划示例 · 尚未上线')
        expect(at('.caption')).to_be_in_viewport(ratio=1)
        expect(at('.title')).to_contain_text('不录音、不提交')
        expect(at('#first')).to_have_text(FIRST)
        expect(at('#first mark')).to_have_text('晚点')
        expect(at('#question')).to_have_text('哪一天，延长多久？')
        expect(at('#why')).to_contain_text('安排值班')
        expect(at('#teacher')).to_be_hidden()
        shot('first', [('chromium', 1440), ('webkit', 390)])
        press('#trial')
        expect(at('#response')).to_contain_text('两周是试行期')
        press('[data-role=writing]')
        expect(at('#score')).to_have_text('二稿 · 1 分')
        expect(at('#basis')).to_contain_text('试行期不能代替')
        shot('trial', [('chromium', 390)])
        press('#day')
        expect(at('#score')).to_have_text('二稿 · 1 分')
        expect(at('#basis')).to_contain_text('缺延长时长')
        press('#duration')
        expect(at('#draft')).to_have_text(SECOND)
        assert at('#draft mark').all_text_contents() == ['周三', '延长半小时', '先试两周']
        expect(at('#first')).to_have_text(FIRST)
        expect(at('#role')).to_have_text('作文老师')
        expect(at('#why')).to_contain_text('个人经历')
        expect(at('#scores section').first).to_contain_text('首稿 · 1 分')
        expect(at('#score')).to_have_text('二稿 · 2 分')
        expect(at('#basis')).to_have_text('「' + SECOND + '」说清了周三和半小时。')
        expect(at('#scale')).to_contain_text('0 分没有请求，1 分缺日期或时长，2 分两者都说清')
        expect(at('#goal')).to_contain_text('征得同意')
        shot('score', [('chromium', 1024), ('webkit', 320)])
        press('[data-role=speech]')
        expect(at('#draft')).to_have_text(SECOND)
        expect(at('#response')).to_contain_text('试行两周是你新加的提议')
        shot('second', [('chromium', 390), ('webkit', 1440)])
        press('[data-role=english]')
        expect(at('#first')).to_have_text('Could the library stay open a little longer?')
        expect(at('#first mark')).to_have_text('a little longer')
        expect(at('#draft')).to_have_text('Could the library stay open for an extra half hour on Wednesdays?')
        expect(at('#draft')).to_have_attribute('lang', 'en')
        expect(at('#why')).to_contain_text('不评发音')
        expect(at('#trial')).to_be_hidden()
        expect(at('#teacher')).to_be_hidden()
        shot('english', [('chromium', 768), ('webkit', 320)])
        press('#day')
        expect(at('#draft')).to_have_text('Could the library stay open for an extra half hour?')
        press('[data-role=writing]')
        expect(at('#first')).to_have_text(FIRST)
        expect(at('#score')).to_have_text('二稿 · 1 分')
        expect(at('#basis')).to_contain_text('缺日期')
        press('#day')
        press('summary')
        press('#two')
        expect(at('#book')).to_contain_text('12 月 26 日 · 二稿 · 2 分')
        expect(at('#book')).to_contain_text(SECOND)
        expect(at('#book')).not_to_contain_text('首稿')
        expect(at('#book')).not_to_contain_text('晚点')
        shot('selected', [('chromium', 390)])
        press('#one')
        press('#review')
        for part in ('12 月 25 日 · 首稿', FIRST, '12 月 26 日 · 二稿', '论据初评', '教师改判', '下次写清'):
            expect(at('#book')).to_contain_text(part)
        expect(at('.scope')).to_contain_text('不跨体系排名')
        shot('review', [('webkit', 768)])
        press('#review')
        expect(at('#book')).not_to_contain_text('教师改判')
        press('#trial')
        expect(at('#book')).to_have_text('还未选择版本。')
        expect(at('#score')).to_have_text('二稿 · 2 分')
        for reason, help_text in [('missing', '没有收到稿件'), ('uncertain', '核对日期和时长')]:
            at('#evidence').select_option(reason)
            expect(at('#verdict')).to_be_hidden()
            assert not re.search(r'd+s*分', at('body').inner_text())
            expect(at('#hold')).to_contain_text('暂不能判断')
            expect(at('#hold')).to_contain_text(help_text)
            shot(reason, [('chromium', 320)] if reason == 'missing' else [('webkit', 390)])
        at('#evidence').select_option('clear')
        expect(at('#score')).to_have_text('二稿 · 2 分')
        press('#reset')
        expect(at('#first')).to_have_text(FIRST)
        expect(at('#draft')).to_be_empty()
        expect(at('#score')).to_have_text('二稿 · 待补充')
        expect(at('.choices [aria-pressed=true]')).to_have_count(0)
        fits()
        at('[data-role=speech]').focus()
        # macOS WebKit uses Option-Tab to include buttons with default keyboard settings.
        page.keyboard.press('Alt+Tab' if engine == 'webkit' and sys.platform == 'darwin' else 'Tab')
        expect(at('[data-role=english]')).to_be_focused()
        assert at('[data-role=english]').evaluate("el => getComputedStyle(el).outlineStyle !== 'none'")
        shot('keyboard', [('webkit', 390)])
        page.keyboard.press('Enter')
        expect(at('[data-role=english]')).to_have_attribute('aria-pressed', 'true')
        at('#day').press('Space')
        expect(at('#day')).to_be_focused()
        expect(at('#draft')).to_have_text('Could the library stay open a little longer on Wednesdays?')
        page.reload()
        expect(at('#first')).to_have_text(FIRST)
        expect(at('#draft')).to_be_empty()
        expect(at('#one')).not_to_be_checked()
        expect(at('#two')).not_to_be_checked()
        at('#back').press('Enter')
        page.wait_for_url(index + '?scene=family#practice')
        expect(link).to_be_in_viewport(ratio=1)
        expect(at('.task-links [aria-current=page]')).to_have_text('陪孩子编游戏')
        link.press('Enter')
        page.wait_for_url(sample + '?scene=family')
        expect(at('#first')).to_have_text(FIRST)
        if width == 1440 and motion == 'reduce':
            for parameter in ('', '?scene=unknown', '?scene=family&scene=idea'):
                page.goto(sample + parameter)
                expect(at('#back')).to_have_attribute('href', 'index.html#practice')
            press('#back')
            expect(link).to_be_in_viewport(ratio=1)
        assert not errors, errors
        print(f'PASS {engine} {width}x{height} {motion} {"loopback" if port else "file"} | '
              'two entries, round trip, roles, edits, score, scope, revision, refusal, reset, keyboard, reload, no side effects', flush=True)
    finally:
        page.context.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--shots', type=Path)
    parser.add_argument('--port', type=int, help='Use a preview already bound to 127.0.0.1')
    args = parser.parse_args()
    if args.shots:
        args.shots.mkdir(parents=True, exist_ok=True)
    assert SITE_FILE.with_name('library.html').stat().st_size <= 100 * 1024
    with sync_playwright() as playwright:
        for engine in ('chromium', 'webkit'):
            browser = getattr(playwright, engine).launch()
            try:
                print(f'{engine} {browser.version}', flush=True)
                for width, height in SIZES:
                    for motion in ('reduce', 'no-preference'):
                        check(browser, engine, width, height, motion, args.port, args.shots)
            finally:
                browser.close()


if __name__ == '__main__':
    main()
