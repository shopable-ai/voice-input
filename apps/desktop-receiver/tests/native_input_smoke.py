#!/usr/bin/env python3
"""macOS smoke test with two disposable, visible AppKit text windows.

Build the CGO receiver and tests/pair-sender, then run:
  python3 -B tests/native_input_smoke.py /path/to/desktop-receiver /path/to/pair-sender

Needs swiftc, the browser smoke Python dependencies and Chromium (or CHROMIUM_PATH),
an active Mac desktop, and Accessibility permission for the receiver. The run briefly
focuses the fixture windows. It opens no user documents. Exit 77 means AX is blocked.
"""
import hashlib
import json
import os
import queue
import re
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

from browser_smoke import pair
from process_smoke import call, pinned_context


APP_NAME = "Voice Input Smoke"
TARGET = APP_NAME + " — Target"
OTHER = APP_NAME + " — Other Window"
PREFIX = "Existing text 🪴: "
SUFFIX = "(leave this suffix untouched)"
OTHER_TEXT = "Unrelated text in the second window."
PARTS = ["# 语音笔记\n\n", "- [ ] 中文 / Hello 👩🏽‍💻\n", "> **第三段**\n"]
RETRY_TEXT = "恢复后重试 ✓\n"

FIXTURE = r"""
import AppKit
import ApplicationServices
import CoreGraphics

let app = NSApplication.shared
app.setActivationPolicy(.regular)

func makeWindow(_ title: String, _ text: String) -> (NSWindow, NSTextView) {
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 560, height: 300),
                          styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
    window.title = title
    let scroll = NSScrollView(frame: window.contentView!.bounds)
    scroll.autoresizingMask = [.width, .height]
    scroll.hasVerticalScroller = true
    let view = NSTextView(frame: scroll.bounds)
    view.isRichText = false
    view.isEditable = true
    view.isVerticallyResizable = true
    view.autoresizingMask = [.width]
    view.textContainer?.widthTracksTextView = true
    view.string = text
    scroll.documentView = view
    window.contentView = scroll
    window.center()
    return (window, view)
}

let args = CommandLine.arguments
let (target, targetText) = makeWindow(args[1], args[3] + args[4])
let (other, otherText) = makeWindow(args[2], args[5])
other.setFrameOrigin(NSPoint(x: target.frame.minX + 90, y: target.frame.minY - 70))
var focusChanges = 0
let windowObservers = [NSWindow.didBecomeKeyNotification, NSWindow.didResignKeyNotification].map { name in
    NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in
        focusChanges += 1
    }
}
let appObserver = NSWorkspace.shared.notificationCenter.addObserver(
    forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
) { _ in focusChanges += 1 }

func focus(_ window: NSWindow, _ view: NSTextView) {
    app.activate(ignoringOtherApps: true)
    window.makeKeyAndOrderFront(nil)
    window.makeFirstResponder(view)
}

func snapshot() {
    let key = app.keyWindow
    let view = key === target ? targetText : otherText
    let state: [String: Any] = [
        "frontPid": NSWorkspace.shared.frontmostApplication?.processIdentifier ?? -1,
        "window": key?.title ?? "",
        "textFocused": key?.firstResponder === view,
        "focusChanges": focusChanges,
        "target": targetText.string,
        "targetCaret": targetText.selectedRange().location,
        "other": otherText.string,
        "axTrusted": AXIsProcessTrusted(),
        "canPostEvents": CGPreflightPostEventAccess()
    ]
    let data = try! JSONSerialization.data(withJSONObject: state)
    FileHandle.standardOutput.write(data + Data([10]))
}

Thread.detachNewThread {
    while let command = readLine() {
        DispatchQueue.main.async {
            switch command {
            case "target":
                focus(target, targetText)
                if targetText.string == args[3] + args[4] {
                    targetText.setSelectedRange(NSRange(location: args[3].utf16.count, length: 0))
                }
            case "other": focus(other, otherText)
            default: break
            }
            snapshot()
        }
    }
}
app.run()
"""


class PermissionBlocked(Exception):
    pass


@contextmanager
def process(args, stdin=subprocess.DEVNULL):
    with subprocess.Popen(args, stdin=stdin, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          text=True, encoding="utf-8", bufsize=1) as child:
        lines = queue.Queue()

        def read_output():
            for line in child.stdout:
                lines.put(line.rstrip("\n"))
            lines.put(None)

        def next_line():
            try:
                line = lines.get(timeout=10)
            except queue.Empty:
                raise AssertionError("Timed out waiting for child output") from None
            assert line is not None, "Child exited before replying"
            return line

        threading.Thread(target=read_output, daemon=True).start()
        try:
            yield child, next_line
        finally:
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()


def wait_for(probe, predicate, message, timeout=9):
    deadline = time.monotonic() + timeout
    while True:
        value = probe()
        if predicate(value):
            return value
        assert time.monotonic() < deadline, message
        time.sleep(0.05)


@contextmanager
def appkit_fixture(directory):
    source = Path(directory) / "Fixture.swift"
    binary = Path(directory) / APP_NAME
    source.write_text(FIXTURE, encoding="utf-8")
    subprocess.run(["xcrun", "swiftc", "-swift-version", "5", source, "-o", binary],
                   check=True, capture_output=True, timeout=60)
    with process([binary, TARGET, OTHER, PREFIX, SUFFIX, OTHER_TEXT], stdin=subprocess.PIPE) as (app, next_line):
        def query(command="snapshot"):
            app.stdin.write(command + "\n")
            app.stdin.flush()
            return json.loads(next_line())

        def focus(command, title):
            query(command)
            return wait_for(query, lambda s: s["frontPid"] == app.pid and s["window"] == title
                            and s["textFocused"], "The AppKit fixture did not get the requested focus")

        yield query, focus


def assert_contents(snapshot, inserted):
    expected = PREFIX + inserted + SUFFIX
    assert snapshot["target"] == expected, (
        f"Target NSTextView readback differed at caret {snapshot['targetCaret']}: "
        f"expected {expected!r}, got {snapshot['target']!r}"
    )
    assert snapshot["other"] == OTHER_TEXT, "Unrelated window text changed"


def assert_focus_unchanged(before, after):
    for key in ("frontPid", "window", "textFocused", "focusChanges"):
        assert before[key] == after[key], f"Delivery changed foreground state ({key})"


def run(binary, pair_sender, fixture, secrets):
    query, focus = fixture
    with process([binary, "-dev-loopback"]) as (_, next_line):
        startup = next_line().split(": ", 1)
        assert startup[0] == "Receiver endpoint" and len(startup) == 2, "Receiver endpoint missing"
        endpoint = startup[1]
        startup = next_line().split(": ", 1)
        assert len(startup) == 2 and startup[0].startswith("Local management"), "Management URL missing"
        local = urlsplit(startup[1])
        assert local.hostname == "127.0.0.1" and local.fragment, "Expected a private loopback management link"
        secrets.append(local.fragment)
        assert "DEVELOPMENT" in next_line(), "Receiver did not start in loopback development mode"
        base = f"{local.scheme}://{local.netloc}"
        state_url = base + "/manage/state"

        def state():
            return call(state_url, token=local.fragment)

        assert call(state_url, expected=401)["error"]["code"] == "AUTH_REQUIRED"
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), headless=True)
            page = browser.new_page(locale="zh-CN")
            response = page.goto(base + "/manage#" + local.fragment)
            assert response and response.status == 200, "Production management page failed to load"
            expect(page.locator("#power")).to_be_enabled()
            assert page.get_by_role("textbox").count() == 0, "Management exposes a textbox"
            assert page.locator('textarea, [contenteditable], #doc, #input-test').count() == 0, "Management exposes an editor or input test"
            assert page.get_by_role("button", name=re.compile("复制|历史")).count() == 0, "Management exposes copy or history"
            management = state()
            assert not {"document", "latest", "history"}.intersection(management), "Management exposes received text fields"
            assert management["paused"], "Receiver should start paused"
            device = management["deviceId"]

            page.locator("#power").click()
            expect(page.locator("#power")).to_have_text("暂停接收")
            page.locator("#new-code").click()
            expect(page.locator("#pair-code")).to_be_visible()
            code = page.locator("#pair-code").inner_text()
            secrets.append(code)
            assert re.fullmatch(r"[0-9]{6}", code) and state()["pairingCode"] == code, "Expected a six-digit pairing code"
            sender = str(uuid.uuid4())
            active = pair(pair_sender, endpoint, device, code, sender, "macOS native smoke sender")
            token, epoch = active["clientToken"], active["pairingEpoch"]
            secrets.append(token)
            ctx = pinned_context({"endpoint": endpoint, "pin": active["pin"]})
            health_url = endpoint + "/v1/health"
            segments = endpoint + "/v1/voice-input/segments"

            def health():
                return call(health_url, token=token, epoch=epoch, ctx=ctx)

            def record(sequence, payload):
                return {"version": 1, "deliveryId": str(uuid.uuid4()), "segmentId": str(uuid.uuid4()),
                        "senderId": sender, "targetDeviceId": device, "pairingEpoch": epoch,
                        "sequence": sequence, "kind": "segment", "formatVersion": 1, "payload": payload,
                        "payloadHash": hashlib.sha256(payload.encode("utf-8")).hexdigest()}

            def deliver(delivery, expected):
                return call(segments, "POST", delivery, token, epoch, ctx, expected)

            def assert_retryable(delivery):
                assert deliver(delivery, 503)["error"]["code"] == "NOT_READY"

            expect(page.locator("#pair-code")).to_be_hidden()
            assert not health()["applyReady"], "Pairing alone enabled delivery"
            assert any(p["epoch"] == epoch for p in state()["peers"]), "Paired peer missing"
            print("PASS editor-free management, reception enabled, six-digit pairing, pinned TLS 1.3", flush=True)

            status = state()["input"]["status"]
            if status == "permission-required":
                probe = query()
                raise PermissionBlocked(
                    f"receiver /manage/state input.status=permission-required. "
                    f"Separate AppKit process: AXIsProcessTrusted={probe['axTrusted']}, "
                    f"CGPreflightPostEventAccess={probe['canPostEvents']}. "
                    "Allow the receiver in macOS System Settings > Privacy & Security > Accessibility, then rerun."
                )
            assert status == "unbound", f"Expected native input support, got {status}"
            first = record(1, PARTS[0])

            with page.expect_response(lambda r: urlsplit(r.url).path == "/bind-native") as binding:
                page.locator("#bind").click()
            assert binding.value.ok and binding.value.request.post_data_json == {"epoch": epoch}
            pending = state()["input"]
            assert pending["status"] == "binding"
            deadline = datetime.fromisoformat(pending["deadline"].replace("Z", "+00:00"))
            assert 2 < (deadline - datetime.now(timezone.utc)).total_seconds() <= 6, "Expected a five-second binding deadline"
            focus("target", TARGET)
            assert_retryable(first)
            assert_contents(query(), "")

            # Reassert this disposable fixture's focus near the capture point.
            # Other apps on a shared Mac can activate during the countdown.
            time.sleep(max(0, (deadline - datetime.now(timezone.utc)).total_seconds() - 0.3))
            focus("target", TARGET)

            def capture_state():
                current = state()["input"]
                if current["status"] not in ("binding", "confirm-target"):
                    snapshot = query()
                    raise AssertionError(
                        f"Capture returned {current['status']}, window={snapshot['window']!r}, "
                        f"fieldFocused={snapshot['textFocused']}, caret={snapshot['targetCaret']}, "
                        f"focusChanges={snapshot['focusChanges']}"
                    )
                return current

            captured = wait_for(capture_state, lambda v: v["status"] == "confirm-target",
                                "Capture did not expose a target for confirmation")
            assert captured["target"] == f"{APP_NAME} · {TARGET}", "Capture did not identify the application and window"
            assert uuid.UUID(captured["bindingId"]).version == 4, "Expected a binding UUID"
            assert not health()["applyReady"], "Target is ready before confirmation"
            assert_retryable(first)
            assert_contents(query(), "")
            expect(page.locator("#target-name")).to_contain_text(TARGET)
            stale = call(base + "/confirm-native", "POST", {"bindingId": str(uuid.uuid4())},
                         token=local.fragment, expected=409)
            assert stale["error"]["code"] == "ANCHOR_CONFLICT" and not health()["applyReady"]
            # Chromium is headless. Move focus away explicitly to model returning
            # to a visible management browser while the captured target is pending.
            focus("other", OTHER)
            with page.expect_response(lambda r: urlsplit(r.url).path == "/confirm-native") as confirmed:
                page.get_by_role("button", name="确认绑定", exact=True).click()
            assert confirmed.value.ok and confirmed.value.request.post_data_json == {"bindingId": captured["bindingId"]}
            assert not health()["applyReady"], "Confirmation made an unfocused target writable"
            browser.close()
            print("PASS countdown and pending confirmation rejected delivery. Incorrect binding ID was refused.", flush=True)

        # Only sender endpoints after closing the browser. Cross the old editor's
        # lease duration after the first delivery to catch a polling dependency.
        focus("target", TARGET)
        wait_for(health, lambda v: v["applyReady"], "Confirmed native target did not become ready")
        expected_text = ""
        for sequence, part in enumerate(PARTS, 1):
            if sequence == 2:
                time.sleep(5.25)
            delivery = first if sequence == 1 else record(sequence, part)
            before = query()
            receipt = deliver(delivery, 202)
            assert receipt["state"] == "APPLIED" and receipt["applyStatus"] == "PROVED", "Expected verified native readback"
            expected_text += part
            after = query()
            assert_focus_unchanged(before, after)
            assert_contents(after, expected_text)
            assert deliver(delivery, 200) == receipt, "Duplicate returned a different receipt"
            after = query()
            assert_focus_unchanged(before, after)
            assert_contents(after, expected_text)
        print("PASS after explicit confirmation and browser closure, three exact AppKit readbacks and duplicate receipts with foreground unchanged", flush=True)

        retry = record(4, RETRY_TEXT)
        wrong = focus("other", OTHER)
        assert_retryable(retry)
        after = query()
        assert_focus_unchanged(wrong, after)
        assert_contents(after, expected_text)

        before = focus("target", TARGET)
        receipt = deliver(retry, 202)
        assert receipt["state"] == "APPLIED" and receipt["applyStatus"] == "PROVED"
        assert deliver(retry, 200) == receipt
        after = query()
        assert_focus_unchanged(before, after)
        assert_contents(after, expected_text + RETRY_TEXT)
        print("PASS immediate switch to the second window returned 503 NOT_READY without writing. Same-ID retry inserted once in the original field.", flush=True)


def main():
    if sys.platform != "darwin" or len(sys.argv) != 3:
        raise SystemExit(__doc__)
    secrets = []
    try:
        with tempfile.TemporaryDirectory(prefix="voice-input-native-smoke-") as directory:
            with appkit_fixture(directory) as fixture:
                run(*sys.argv[1:], fixture, secrets)
    except Exception as error:
        blocked = isinstance(error, PermissionBlocked)
        detail = str(error)
        if isinstance(error, subprocess.CalledProcessError) and error.stderr:
            detail += "\n" + error.stderr.decode("utf-8", errors="replace")
        for secret in secrets:
            if secret:
                detail = detail.replace(secret, "[redacted]")
        print(f"{'BLOCKED' if blocked else 'FAIL'} {type(error).__name__}: {detail}", file=sys.stderr)
        return 77 if blocked else 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
