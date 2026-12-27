#!/usr/bin/env python3
"""Real receiver process and Chromium. Pairing is driven by the Go test sender.
Requires Python 3, cryptography, playwright and installed Chromium.
Set RECEIVER_UI_EVIDENCE to save screenshots. Set CHROMIUM_PATH for Chrome.
Set RECEIVER_UI_REAL_EXPIRY=1 to also wait through a real 120-second matching code.
Usage: python3 tests/browser_smoke.py /path/to/desktop-receiver /path/to/pair-sender
"""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import uuid

from playwright.sync_api import expect, sync_playwright

from process_smoke import call, pinned_context


SAMPLE = "\n\n## 输入测试\n- 中文 / English 🎙️\n"
PHONE = "研发会议 Pixel 5 · English 中文 👩🏽‍💻 · " + "跨语言设备连接" * 3
PARTS = ["# 语音笔记\n\n", "- [ ] Hello 中文 🕊\n", "> **甲乙甲**\n"]


def pair(pair_sender, endpoint, device, code, sender, name, succeeds=True):
    result = subprocess.run([pair_sender, endpoint, device, "-", sender, name], input=code + "\n", capture_output=True, text=True, timeout=18)
    if not succeeds:
        assert result.returncode != 0, "unexpected PAKE success"
        return
    if result.returncode:
        raise AssertionError("Go test sender did not complete pairing")
    return json.loads(result.stdout)


def verify(binary, pair_sender, browser, width, height, custom_name=None):
    args = [binary, "-dev-loopback", "-enable-vscode-candidate"]
    if custom_name:
        args.extend(["-name", custom_name])
    process = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    context = browser.new_context(viewport={"width": width, "height": height}, locale="zh-CN")
    page = context.new_page()
    out = os.environ.get("RECEIVER_UI_EVIDENCE")

    def stage(name, view=page):
        # Use only disposable loopback codes, and never record the admin URL.
        assert view.evaluate("document.documentElement.scrollWidth === window.innerWidth")
        assert view.evaluate("window.innerWidth") == width
        assert view.evaluate("window.innerHeight") == height
        if out:
            Path(out).mkdir(parents=True, exist_ok=True)
            view.screenshot(path=Path(out) / f"{width}x{height}-{name}.png", animations="disabled")

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def contrast(selector, foreground="color"):
        return page.locator(selector).evaluate(r"""(el, prop) => {
          const channel = n => (n /= 255) <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4;
          const light = value => value.match(/\d+(?:\.\d+)?/g).slice(0, 3).map(Number).map(channel)
              .reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
          let background = el;
          if (prop === 'outlineColor') background = el.parentElement;
          while (getComputedStyle(background).backgroundColor === 'rgba(0, 0, 0, 0)') background = background.parentElement;
          const colors = [light(getComputedStyle(el)[prop]), light(getComputedStyle(background).backgroundColor)].sort((a, b) => b - a);
          return (colors[0] + .05) / (colors[1] + .05);
        }""", foreground)

    try:
        endpoint = process.stdout.readline().strip().split(": ", 1)[1]
        admin = process.stdout.readline().strip().split(": ", 1)[1]
        assert "DEVELOPMENT" in process.stdout.readline()
        admin_url, admin_token = admin.split("/#")

        def local_state():
            return call(admin_url + "/state", token=admin_token)

        try:
            page.goto(admin)
        except Exception as error:
            if "ERR_BLOCKED_BY_ADMINISTRATOR" in str(error):
                raise RuntimeError("browser administrator policy denied the loopback management page") from None
            raise RuntimeError("browser navigation failed; management capability redacted") from None
        device_label = (custom_name or "Yulian Receiver") + " · " + local_state()["deviceId"][:8]
        management = context.new_page()
        try:
            try:
                management.goto(admin_url + "/manage#" + admin_token)
            except Exception:
                raise RuntimeError("management page navigation failed (capability redacted)") from None
            expect(management).to_have_title("语链 · 桌面接收器")
            expect(management.get_by_role("heading", name="语链 桌面接收器", exact=True)).to_be_visible()
            expect(management.locator("#device")).to_have_text(device_label)
            management.locator("#vscode summary").click()
            expect(management.locator("#vscode b")).to_have_text("Yulian: Bind Current Editor")
            stage("00-management", management)
        finally:
            management.close()
        expect(page).to_have_title("语链 · 桌面接收器（旧版开发页）")
        expect(page.locator(".mark")).to_have_text("语")
        expect(page.locator("#device")).to_have_text(device_label)
        expect(page.get_by_role("status").filter(has_text="接收已暂停")).to_be_visible()
        expect(page.get_by_role("textbox", name="接收文稿内容")).to_be_visible()
        assert not page.get_by_label("授权手机").is_visible()
        tree = page.locator("body").aria_snapshot()
        assert 'heading "语链 桌面接收器"' in tree
        assert 'textbox "接收文稿内容"' in tree
        assert min(contrast(id) for id in ['#device', '#pair-help', '#new-code', '#status', '#input-test']) >= 4.5
        stage("01-initial")
        page.keyboard.press("Tab")
        expect(button("启用接收")).to_be_focused()
        assert button("启用接收").evaluate("el => getComputedStyle(el).outlineWidth === '3px' && el.matches(':focus-visible')")
        page.keyboard.press("Tab")
        expect(button("显示匹配码")).to_be_focused()
        page.keyboard.press("Shift+Tab")
        expect(button("启用接收")).to_be_focused()
        assert contrast('#power', 'outlineColor') >= 3.0
        stage("01b-keyboard-focus")
        page.keyboard.press("Enter")
        expect(button("暂停接收")).to_be_visible()

        button("输入测试").click()
        expect(page.locator("#feedback")).to_contain_text("输入测试未写入")
        expect(page.locator("#feedback")).to_contain_text("请先用匹配码连接手机")
        assert contrast('#feedback') >= 4.5
        assert local_state()["document"]["text"] == ""
        stage("02-input-failed")
        button("显示匹配码").click()
        expect(page.get_by_label("匹配码")).to_be_visible()
        matching_code = page.locator("#pair-code").inner_text()
        assert len(matching_code) == 6 and matching_code.isascii() and matching_code.isdigit()
        page.get_by_text("手动连接地址", exact=True).click()
        expect(page.locator("#endpoint")).to_have_text(endpoint)
        stage("03-matching-code")
        page.get_by_text("手动连接地址", exact=True).click()
        device = local_state()["deviceId"]
        sender = str(uuid.uuid4())
        wrong_code = f"{(int(matching_code) + 1) % 1000000:06}"
        pair(pair_sender, endpoint, device, wrong_code, sender, PHONE, succeeds=False)
        assert not local_state()["peers"]
        button("取消").click()
        expect(page.locator("#pair-state")).to_contain_text("匹配码已取消")
        expect(button("显示匹配码")).to_be_focused()
        pair(pair_sender, endpoint, device, matching_code, sender, PHONE, succeeds=False)
        stage("04-cancelled")

        button("显示匹配码").click()
        expect(page.locator("#pair-code")).to_be_visible()
        code = page.locator("#pair-code").inner_text()
        active = pair(pair_sender, endpoint, "-", code, sender, PHONE)
        epoch = active["pairingEpoch"]
        token = active["clientToken"]
        expect(page.locator("#pair-state")).to_have_text("手机已连接。")
        expect(page.locator("#feedback")).not_to_contain_text("请先用匹配码连接手机")
        expect(page.locator("#pair-code")).to_be_hidden()
        expect(button("绑定本文稿")).to_be_enabled()
        assert not page.get_by_role("button", name="批准此手机").count()
        pair(pair_sender, endpoint, device, code, str(uuid.uuid4()), PHONE, succeeds=False)
        try:
            pinned_context({"endpoint": endpoint, "pin": "0" * 64})
        except AssertionError as error:
            assert "wrong SPKI" in str(error)
        else:
            raise AssertionError("wrong pin accepted")
        ctx = pinned_context({"endpoint": endpoint, "pin": active["pin"]})
        delivery_url = endpoint + "/v1/voice-input/segments"
        health = endpoint + "/v1/health"
        assert not call(health, token=token, epoch=epoch, ctx=ctx)["applyReady"]
        page.locator("#device-summary").click()
        expect(page.locator("#peer-name")).to_contain_text(PHONE)
        expect(page.locator("#vscode b")).to_have_text("Yulian: Bind Current Editor")
        expect(page.get_by_role("combobox", name="授权手机")).to_be_hidden()
        stage("05-paired")
        page.locator("#device-summary").click()

        def delivery(seq, text, **fields):
            record = {"version": 1, "deliveryId": str(uuid.uuid4()), "segmentId": str(uuid.uuid4()), "senderId": sender, "targetDeviceId": device, "pairingEpoch": epoch, "sequence": seq, "kind": "segment", "formatVersion": 1, "payload": text, "payloadHash": hashlib.sha256(text.encode()).hexdigest()}
            record.update(fields)
            return record

        wrong_device = delivery(1, "错误目标", targetDeviceId=str(uuid.uuid4()))
        call(delivery_url, "POST", wrong_device, token, epoch, ctx, 403)
        held = delivery(1, "目标未绑定时保留为接收记录")
        assert call(delivery_url, "POST", held, token, epoch, ctx, 202)["state"] == "RECEIVED"
        assert local_state()["document"]["text"] == ""
        button("绑定本文稿").click()
        expect(page.locator("#binding")).to_have_text("已绑定文稿")
        bound = call(health, token=token, epoch=epoch, ctx=ctx)
        assert bound["applyReady"]
        assert bound["target"]["kind"] == "controlled-editor"
        assert bound["target"]["label"] == "Yulian Receiver"
        expect(button("输入测试")).to_be_focused()

        # Drop the first acknowledgement after the real process commits the input test.
        attempts = []

        def drop_ack(route):
            attempts.append(route.request.post_data_json)
            if len(attempts) == 1:
                response = route.fetch()
                assert response.ok
                route.abort()
            else:
                route.continue_()

        page.route("**/input-test", drop_ack)
        page.keyboard.press("Enter")
        expect(page.locator("#feedback")).to_contain_text("输入测试未确认")
        expect(page.locator("#connection")).to_contain_text("已重新连接")
        page.keyboard.press("Enter")
        expect(page.locator("#feedback")).to_contain_text("输入测试成功")
        assert min(contrast(id) for id in ['#feedback', '#connection']) >= 4.5
        recent = page.get_by_text("最近接收内容", exact=True).bounding_box()
        assert recent["y"] + recent["height"] <= height, recent
        assert attempts[0] == attempts[1]
        assert local_state()["document"]["text"] == SAMPLE
        expect(page.get_by_role("textbox", name="接收文稿内容")).to_have_value(SAMPLE)
        stage("06-input-success")
        page.unroute("**/input-test", drop_ack)

        records, receipts = [], []
        for seq, payload in enumerate(PARTS, 2):
            record = delivery(seq, payload)
            receipt = call(delivery_url, "POST", record, token, epoch, ctx, 202)
            assert receipt["state"] == "APPLIED"
            records.append(record)
            receipts.append(receipt)
            expect(page.locator("#doc")).to_have_value(SAMPLE + "".join(PARTS[:seq - 1]))
        assert call(delivery_url, "POST", records[-1], token, epoch, ctx) == receipts[-1]
        assert local_state()["document"]["text"] == SAMPLE + "".join(PARTS)
        assert call(delivery_url, "POST", held, token, epoch, ctx)["state"] == "RECEIVED"
        stage("07-three-segments")

        receipt = receipts[-1]
        undo = {"version": 1, "operationId": str(uuid.uuid4()), "deliveryId": receipt["deliveryId"], "targetDeviceId": device, "pairingEpoch": epoch, "expectedReceiptRevision": receipt["revision"], "payloadHash": receipt["payloadHash"], "appliedAnchor": receipt["appliedAnchor"]}
        undo_url = delivery_url + "/" + receipt["deliveryId"] + "/undo"
        result = call(undo_url, "POST", undo, token, epoch, ctx)
        assert result["state"] == "UNDONE"
        expect(page.locator("#doc")).to_have_value(SAMPLE + "".join(PARTS[:2]))
        assert call(undo_url, "POST", undo, token, epoch, ctx) == result
        page.locator("#device-summary").click()
        button("解除绑定").click()
        page.locator("#device-summary").click()
        expect(page.locator("#doc")).to_be_editable()
        draft = page.locator("#doc").input_value() + "\n用户修改 / Draft 💬\n"
        page.locator("#doc").fill(draft)
        context.set_offline(True)
        expect(page.locator("#connection")).to_contain_text("连接已中断")
        expect(button("保存本地编辑")).to_be_disabled()
        expect(page.locator("#doc")).to_have_value(draft)
        assert local_state()["document"]["text"] != draft
        stage("08-offline-draft")
        context.set_offline(False)
        expect(page.locator("#connection")).to_contain_text("已重新连接")
        expect(page.locator("#doc")).to_have_value(draft)
        stage("09-reconnected-draft")
        button("保存本地编辑").click()
        expect(page.locator("#feedback")).to_have_text("文稿已保存。")
        assert local_state()["document"]["text"] == draft
        button("绑定本文稿").click()
        expect(page.locator("#binding")).to_have_text("已绑定文稿")
        receipt = receipts[1]
        undo.update(operationId=str(uuid.uuid4()), deliveryId=receipt["deliveryId"], expectedReceiptRevision=receipt["revision"], appliedAnchor=receipt["appliedAnchor"], payloadHash=receipt["payloadHash"])
        call(delivery_url + "/" + receipt["deliveryId"] + "/undo", "POST", undo, token, epoch, ctx, 409)
        expect(page.locator("#doc")).to_have_value(draft)

        page.locator("#device-summary").click()
        button("撤销授权").click()
        expect(page.get_by_role("dialog", name="撤销手机授权")).to_be_visible()
        expect(button("取消")).to_be_focused()
        page.keyboard.press("Tab")
        expect(button("确认撤销")).to_be_focused()
        page.keyboard.press("Enter")
        expect(page.locator("#feedback")).to_contain_text("授权已撤销")
        expect(page.locator("#pair-state")).not_to_contain_text("手机已连接")
        assert call(health, token=token, epoch=epoch, ctx=ctx, expected=403)["error"]["code"] == "EPOCH_REVOKED"
        call(delivery_url, "POST", delivery(5, "撤销后不能写入"), token, epoch, ctx, 403)
        assert local_state()["document"]["text"] == draft
        stage("10-revoked")
        page.goto(admin_url)
        expect(page.locator("#connection")).to_contain_text("管理权限已失效")
        expect(page.locator("#device")).to_have_text("管理权限已失效")
        expect(button("显示匹配码")).to_be_disabled()
        stage("11-management-permission")
        print(f"PASS {width}x{height}: keyboard/focus, 6-digit PAKE pairing without approval, wrong/cancelled/used code refused, exact input-test retry, three deliveries, offline draft, revocation, permission", flush=True)
    finally:
        context.close()
        process.terminate()
        process.wait(timeout=10)
        assert process.returncode == 0, "receiver did not exit cleanly"


def verify_expiry(binary, pair_sender, browser):
    process = subprocess.Popen([binary, "-dev-loopback"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    contexts = []
    try:
        endpoint = process.stdout.readline().strip().split(": ", 1)[1]
        admin = process.stdout.readline().strip().split(": ", 1)[1]
        assert "DEVELOPMENT" in process.stdout.readline()
        admin_url, admin_token = admin.split("/#")
        pages = []
        for width, height in [(1440, 900), (1024, 768)]:
            context = browser.new_context(viewport={"width": width, "height": height}, locale="zh-CN")
            contexts.append(context)
            page = context.new_page()
            page.goto(admin)
            expect(page.locator("#new-code")).to_be_enabled()
            pages.append((page, width, height))
        pages[0][0].locator("#new-code").click()
        expect(pages[0][0].locator("#pair-code")).to_be_visible()
        code = pages[0][0].locator("#pair-code").inner_text()
        device = call(admin_url + "/state", token=admin_token)["deviceId"]
        for page, width, height in pages:
            expect(page.locator("#pair-state")).to_have_text("匹配码已过期，请显示新码。", timeout=125_000)
            expect(page.locator("#pair-code")).to_be_hidden()
            expect(page.get_by_role("button", name="显示匹配码")).to_be_enabled()
            out = os.environ.get("RECEIVER_UI_EVIDENCE")
            if out:
                Path(out).mkdir(parents=True, exist_ok=True)
                page.screenshot(path=Path(out) / f"{width}x{height}-12-expired.png")
        pair(pair_sender, endpoint, device, code, str(uuid.uuid4()), PHONE, succeeds=False)
        print("PASS real 120-second expiry, code removed in both viewports, expired request rejected", flush=True)
    finally:
        for context in contexts:
            context.close()
        process.terminate()
        process.wait(timeout=10)
        assert process.returncode == 0, "receiver did not exit cleanly"


def run(binary, pair_sender):
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), headless=True)
        print(f"Chromium {browser.version}", flush=True)
        try:
            verify(binary, pair_sender, browser, 1440, 900)
            verify(binary, pair_sender, browser, 1024, 768, "录入工作站 · Studio Mac")
            if os.environ.get("RECEIVER_UI_REAL_EXPIRY") == "1":
                verify_expiry(binary, pair_sender, browser)
        finally:
            browser.close()


if __name__ == "__main__":
    run(sys.argv[1], sys.argv[2])
