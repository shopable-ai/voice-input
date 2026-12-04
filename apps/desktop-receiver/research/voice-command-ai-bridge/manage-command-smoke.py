"""Actual receiver management page + isolated dev process, no desktop actions.
Usage: CHROMIUM_PATH=/usr/bin/chromium python manage-command-smoke.py /path/to/receiver
Requires Playwright. No phone, ASR, Codex or system launch is tested.
"""
import os
import subprocess
import sys
from playwright.sync_api import sync_playwright, expect

binary = sys.argv[1]
process = subprocess.Popen([binary, "-dev-loopback"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
try:
    process.stdout.readline()
    local = process.stdout.readline().strip().split(": ", 1)[1]
    admin_url, token = local.split("/#")
    assert "DEVELOPMENT" in process.stdout.readline()
    with sync_playwright() as p:
        opts = {"headless": True}
        if os.environ.get("CHROMIUM_PATH"):
            opts["executable_path"] = os.environ["CHROMIUM_PATH"]
        browser = p.chromium.launch(**opts)
        for width in (360, 768, 1440):
            page = browser.new_page(viewport={"width": width, "height": 900})
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("dialog", lambda dialog: dialog.accept())
            page.goto(admin_url + "/manage#" + token)
            expect(page.locator("#new-code")).to_be_enabled()
            page.locator("#commands summary").click()
            expect(page.locator("#cmd-list option")).to_have_count(12)
            page.locator("#cmd-list").select_option("legacy-google")
            page.locator("#cmd-test-text").fill("电脑指令，谷歌搜索中文 & x=1")
            page.locator("#cmd-test").click()
            expect(page.locator("#cmd-result")).to_contain_text("仅预览，没有执行")
            expect(page.locator("#cmd-grant")).to_be_disabled()
            page.locator("#cmd-list").select_option("codex-new")
            expect(page.locator("#cmd-enabled")).to_be_disabled()
            if width == 360:
                page.locator("#cmd-add").click()
                page.locator("#cmd-kind").select_option("open_directory")
                page.locator("#cmd-phrase").fill("打开临时测试目录")
                page.locator("#cmd-target").fill("/tmp/voice-input-test")
                page.locator("#cmd-save").click()
                expect(page.locator("#cmd-result")).to_contain_text("本机配置已保存")
                expect(page.locator("#cmd-list option")).to_have_count(13)
                page.locator("#cmd-delete").click()
                expect(page.locator("#cmd-list option")).to_have_count(12)
            assert page.locator("body").evaluate("e=>e.scrollWidth<=document.documentElement.clientWidth+1")
            assert not errors, errors
            page.close()
            print(width, "PASS: real local management UI; no desktop effect")
        browser.close()
finally:
    process.terminate()
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()
