"""Offline R3.2.1 preview smoke. No real device, ASR, desktop or Codex calls."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect

source=(Path(__file__).resolve().parents[3]/"prototype-preview"/"desktop-receiver-preview.html").read_text(encoding="utf-8")
with sync_playwright() as p:
    opts={"headless":True}
    if os.environ.get("CHROMIUM_PATH"): opts["executable_path"]=os.environ["CHROMIUM_PATH"]
    browser=p.chromium.launch(**opts)
    for width in (360,768,1440):
        page=browser.new_page(viewport={"width":width,"height":900})
        errors=[]
        page.on("pageerror",lambda err:errors.append(str(err)))
        page.set_content(source)
        page.locator("#layout").click()
        page.locator("#manageToggle").click()
        page.locator("#add").click()
        page.locator('#invite button[value=approve]').click()
        page.locator("#vcEntry").click()
        rows=page.locator(".vc-rule")
        expect(rows).to_have_count(4)
        for i in (1,3):
            rows.nth(i).get_by_role("button",name="启用",exact=True).click()
            rows.nth(i).get_by_role("button",name="授权手机",exact=True).click()
        page.locator("#vcDialog details").filter(has=page.locator("#vcSpeech")).locator("summary").click()
        def say(text):
            page.locator("#vcSpeech").fill(text)
            page.locator("#vcRecord").click()
        say("电脑指令，Codex 新对话")
        expect(page.locator("#vcConfirm")).to_be_enabled()
        page.locator("#vcConfirm").click()
        expect(page.locator("#vcSim")).to_contain_text("新对话输入界面")
        expect(page.locator("#vcDesktop")).to_have_text("暂无文字")
        for i,text in enumerate(("打开 Codex","第一段","提交任务"),1):
            say(text)
            expect(page.locator("#vcSim")).to_contain_text("第 "+str(i)+" 段")
        expect(page.locator("#vcDesktop")).to_have_text("打开 Codex\n第一段\n提交任务",use_inner_text=True)
        say("电脑指令，Codex 新对话")
        page.locator("#vcConfirm").click()
        expect(page.locator("#vcSim")).to_contain_text("拒绝新对话")
        expect(page.locator("#vcDesktop")).to_have_text("打开 Codex\n第一段\n提交任务",use_inner_text=True)
        say("电脑指令，打开 Codex")
        page.locator("#vcAsText").click()
        expect(page.locator("#vcDesktop")).to_contain_text("电脑指令，打开 Codex")
        say("电脑指令，打开 Codex")
        page.locator("#vcOutcome").select_option("unknown")
        page.locator("#vcConfirm").click()
        expect(page.locator("#vcSim")).to_contain_text("禁止重试")
        expect(page.locator("#vcConfirm")).to_be_disabled()
        say("不应写入")
        expect(page.locator("#vcDesktop")).not_to_contain_text("不应写入")
        assert page.locator("#vcDialog").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        page.keyboard.press("Escape")
        expect(page.locator("#vcDialog")).not_to_be_visible()
        assert not errors,errors
        page.close()
        print(width,"PASS")
    browser.close()
