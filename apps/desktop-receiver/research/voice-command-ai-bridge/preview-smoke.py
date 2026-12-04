"""R3.2 offline HTML smoke; not a production receiver or Codex test."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect

HTML = Path(__file__).resolve().parents[3] / "prototype-preview" / "desktop-receiver-preview.html"
source = HTML.read_text(encoding="utf-8")

with sync_playwright() as p:
    options = {"headless": True}
    if os.environ.get("CHROMIUM_PATH"):
        options["executable_path"] = os.environ["CHROMIUM_PATH"]
    browser = p.chromium.launch(**options)
    errors = []
    def page(width, height):
        pg = browser.new_page(viewport={"width": width, "height": height})
        pg.set_default_timeout(5000)
        pg.on("pageerror", lambda error: errors.append(str(error)))
        pg.on("dialog", lambda dialog: dialog.accept())
        pg.set_content(source)
        pg.locator("#layout").click()
        return pg

    pg = page(1440, 900)
    pg.locator("#manageToggle").click()
    pg.locator("#add").click()
    pg.locator('#invite button[value=approve]').click()
    pg.locator("#vcEntry").click()
    expect(pg.locator("#vcDialog")).to_be_visible()
    rows = pg.locator(".vc-rule")
    expect(rows).to_have_count(4)
    for i in (1, 3):
        rows.nth(i).get_by_role("button", name="启用", exact=True).click()
        rows.nth(i).get_by_role("button", name="授权手机", exact=True).click()
    pg.locator("#vcDialog details").filter(has=pg.locator("#vcMode")).locator("summary").click()
    pg.locator("#vcSpeech").fill("打开 Codex")
    pg.locator("#vcRecord").click()
    expect(pg.locator("#vcSim")).to_contain_text("0 动作")
    pg.locator("#vcMode").select_option("command")
    pg.locator("#vcRecord").click()
    expect(pg.locator("#vcConfirm")).to_be_enabled()
    pg.locator("#vcConfirm").click()
    expect(pg.locator("#vcSim")).to_contain_text("模拟已执行一次")
    expect(pg.locator("#vcConfirm")).to_be_disabled()
    pg.locator("#vcMode").select_option("draft")
    pg.locator("#vcPreset").select_option("4")
    for text in ("第一段", "第二段 提交任务"):
        pg.locator("#vcSpeech").fill(text)
        pg.locator("#vcRecord").click()
    expect(pg.locator("#vcDraft")).to_have_text("第一段\n第二段 提交任务", use_inner_text=True)
    expect(pg.locator("#vcSim")).to_contain_text("未启动任务")
    pg.locator("#vcUndo").click()
    expect(pg.locator("#vcDraft")).to_have_text("第一段")
    pg.locator("#vcFreeze").click()
    expect(pg.locator("#vcFreeze")).to_be_disabled()
    pg.locator("#vcOutcome").select_option("unknown")
    pg.locator("#vcResolve").click()
    expect(pg.locator("#vcSim")).to_contain_text("禁止重试")
    expect(pg.locator("#vcSim")).to_have_attribute("data-state", "unknown")
    expect(pg.locator("#vcResolve")).to_be_disabled()
    pg.locator("#vcClose").click()
    expect(pg.locator("#vcDialog")).not_to_be_visible()
    pg.locator("#vcEntry").click()
    pg.keyboard.press("Escape")
    expect(pg.locator("#vcDialog")).not_to_be_visible()
    pg.close()

    for width in (360, 768, 1440):
        pg = page(width, 800 if width == 360 else 900)
        pg.locator("#vcEntry").click()
        box = pg.locator("#vcDialog").evaluate("""e => ({
            width:e.clientWidth, scroll:e.scrollWidth,
            left:e.getBoundingClientRect().left, right:e.getBoundingClientRect().right,
            doc:document.documentElement.scrollWidth
        })""")
        assert box["scroll"] <= box["width"] + 1 and box["right"] <= width + 1
        assert box["left"] >= -1 and box["doc"] <= width + 1
        if width == 360:
            row = pg.locator(".vc-rule").first
            row.locator("summary").click()
            row.get_by_role("button", name="测试", exact=True).click()
            expect(pg.locator("#vcMessage")).to_contain_text("没有执行")
            row.get_by_role("button", name="编辑", exact=True).click()
            expect(pg.locator("#vcEditor")).to_be_visible()
            pg.locator("#vcPhrase").fill("打开 Codex")
            pg.locator('#vcEditor button[type=submit]').click()
            expect(pg.locator("#vcMessage")).to_contain_text("冲突")
            pg.locator("#vcCancelEdit").click()
            pg.locator("#vcAdd").click()
            pg.locator("#vcPhrase").fill("搜索论文")
            pg.locator('#vcEditor button[type=submit]').click()
            expect(pg.locator(".vc-rule")).to_have_count(5)
            row = pg.locator(".vc-rule").last
            row.locator("summary").click()
            row.get_by_role("button", name="删除", exact=True).click()
            expect(pg.locator(".vc-rule")).to_have_count(4)
            assert pg.locator("#vcDialog").evaluate("e => e.scrollWidth === e.clientWidth")
        print("width", width, box)
        pg.close()
    assert not errors, errors
    print("R3.2 simulated browser smoke PASS; physical-device gates NOT_RUN")
    browser.close()
