#!/usr/bin/env python3
"""Real receiver process + real Chromium editor. Test-only desktop sender, not a phone.
Requires Python 3, cryptography and playwright + Chromium; no production Python dependency.
Usage: python3 tests/browser_smoke.py /path/to/desktop-receiver
"""
import base64
import hashlib
import json
import os
import secrets
import subprocess
import sys
import uuid
from playwright.sync_api import sync_playwright


from process_smoke import call, pinned_context


def run(binary):
    process = subprocess.Popen([binary, "-dev-loopback"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    try:
        endpoint = process.stdout.readline().strip().split(": ", 1)[1]
        admin = process.stdout.readline().strip().split(": ", 1)[1]
        assert "DEVELOPMENT" in process.stdout.readline()
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"), headless=True)
            page = browser.new_page()
            try:
                page.goto(admin)
            except Exception as e:
                if "ERR_BLOCKED_BY_ADMINISTRATOR" in str(e):
                    raise RuntimeError("BLOCKED: browser administrator policy denied the loopback management page") from None
                raise RuntimeError("browser navigation failed; management capability redacted") from None
            page.get_by_role("button", name="启用接收").click()
            page.get_by_role("button", name="配对邀请").click()
            page.locator("#invite").wait_for(state="visible")
            invite = json.loads(page.locator("#invite").inner_text())
            assert invite["endpoint"] == endpoint
            bad = dict(invite, pin="0" * 64)
            try:
                pinned_context(bad)
            except AssertionError as e:
                assert "wrong SPKI" in str(e)
            else:
                raise AssertionError("wrong pin accepted")
            ctx = pinned_context(invite)
            print("PASS TLS1.3 / trusted invite SPKI / wrong pin refused before credentials")
            token = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("=")
            sender = str(uuid.uuid4())
            claim = {"version": 1, "inviteId": invite["inviteId"], "inviteSecret": invite["inviteSecret"], "senderId": sender, "senderName": "Chromium test sender", "targetDeviceId": invite["targetDeviceId"], "clientToken": token}
            pending = call(endpoint + "/v1/pairing/claim", "POST", claim, ctx=ctx, expected=202)
            page.get_by_role("button", name="批准此手机").click()
            active = call(endpoint + "/v1/pairing/claims/" + pending["claimId"], token=token, ctx=ctx)
            epoch = active["pairingEpoch"]
            page.locator("#peers option").wait_for(state="attached")
            page.get_by_role("button", name="绑定至本文稿末尾").click()
            page.wait_for_function("document.querySelector('#status').textContent.includes('已绑定文稿')")
            print("PASS local UI invite / approval / explicit document binding")
            parts = ["# 语音笔记\n\n", "- [ ] Hello 中文 🕊\n", "> **甲乙甲**\n"]
            records, receipts = [], []
            for seq, text in enumerate(parts, 1):
                d = {"version": 1, "deliveryId": str(uuid.uuid4()), "segmentId": str(uuid.uuid4()), "senderId": sender, "targetDeviceId": invite["targetDeviceId"], "pairingEpoch": epoch, "sequence": seq, "kind": "segment", "formatVersion": 1, "payload": text, "payloadHash": hashlib.sha256(text.encode()).hexdigest()}
                r = call(endpoint + "/v1/voice-input/segments", "POST", d, token, epoch, ctx, 202)
                assert r["state"] == "APPLIED"
                records.append(d)
                receipts.append(r)
                page.wait_for_function("expected => document.querySelector('#doc').value === expected", arg="".join(parts[:seq]))
            same = call(endpoint + "/v1/voice-input/segments", "POST", records[-1], token, epoch, ctx)
            assert same == receipts[-1]
            assert page.locator("#doc").input_value() == "".join(parts)
            print("PASS real Chromium textarea automatically displays 3 consecutive Markdown segments; retry no duplicate")
            r = receipts[-1]
            undo = {"version": 1, "operationId": str(uuid.uuid4()), "deliveryId": r["deliveryId"], "targetDeviceId": invite["targetDeviceId"], "pairingEpoch": epoch, "expectedReceiptRevision": r["revision"], "payloadHash": r["payloadHash"], "appliedAnchor": r["appliedAnchor"]}
            result = call(endpoint + "/v1/voice-input/segments/" + r["deliveryId"] + "/undo", "POST", undo, token, epoch, ctx)
            assert result["state"] == "UNDONE"
            page.wait_for_function("expected => document.querySelector('#doc').value === expected", arg="".join(parts[:2]))
            assert call(endpoint + "/v1/voice-input/segments/" + r["deliveryId"] + "/undo", "POST", undo, token, epoch, ctx) == result
            print("PASS conditional undo visible in browser; undo retry idempotent")
            page.get_by_role("button", name="解除绑定").click()
            page.wait_for_function("!document.querySelector('#doc').readOnly")
            page.locator("#doc").fill("用户修改\n")
            page.get_by_role("button", name="保存本地编辑").click()
            page.wait_for_timeout(1000)
            assert page.locator("#doc").input_value() == "用户修改\n"
            page.get_by_role("button", name="绑定至本文稿末尾").click()
            page.wait_for_function("document.querySelector('#status').textContent.includes('已绑定文稿')")
            r = receipts[1]
            undo.update(operationId=str(uuid.uuid4()), deliveryId=r["deliveryId"], expectedReceiptRevision=r["revision"], payloadHash=r["payloadHash"], appliedAnchor=r["appliedAnchor"])
            call(endpoint + "/v1/voice-input/segments/" + r["deliveryId"] + "/undo", "POST", undo, token, epoch, ctx, 409)
            assert page.locator("#doc").input_value() == "用户修改\n"
            print("PASS manual edit preserved against stale undo")
            browser.close()
    finally:
        process.terminate()
        process.wait(timeout=10)
        assert process.returncode == 0, "receiver did not exit cleanly"


if __name__ == "__main__":
    run(sys.argv[1])
