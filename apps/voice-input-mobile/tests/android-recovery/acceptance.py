#!/usr/bin/env python3
"""Run native UI acceptance on one explicitly selected recovery debug package."""

import argparse
import asyncio
from contextlib import suppress
import json
from math import ceil
from pathlib import Path
import re
import shlex
import shutil
import sqlite3
import tarfile
from time import monotonic_ns
import wave

from android import Android, CheckFailed, ENDPOINT, PACKAGE, check
from journal import decode_bundle, new_rows, reconcile, retry_reservation, sealed, sealed_identity
from replay import Plan, Replay
from telemetry import clock_offset, only, read_log


LABELS = {
    "record": ["voice-pane", "语音操作区"],
    "recording": ["松手完成"],
    "recognizing": ["正在识别，可继续录音"],
    "settings": ["打开设置", "打开语音设置"],
    "voice_section": ["语音服务"],
    "change_address": ["更改地址"],
    "address_field": ["识别服务地址"],
    "apply_address": ["应用地址"],
    "fill_test_address": ["填入本机调试地址"],
    "authorize": ["授权此识别服务"],
    "close_settings": ["关闭"],
    "pending_title": ["待处理录音"],
    "home_retained": ["识别失败 · 可在语音服务设置中重试"],
    "home_missing": ["录音失败，请重说"],
    "retained": ["原音还在", "原音已保留", "已保留原音", "原音仍在"],
    "partial_audio": ["已保留部分原音", "部分原音还在", "保留了部分原音", "部分原音已保留"],
    "missing_audio": ["原音不可用", "原音已不可用", "没有可用原音", "没有留下可用原音"],
    "retry": ["重试这一段"],
    "discard": ["放弃录音"],
    "cancel_discard": ["取消"],
    "confirm_discard": ["确认放弃", "放弃录音"],
    "discard_title": ["放弃录音？"],
    "discard_audio_detail": ["放弃后，本机保留的原音将删除，无法再重试这一段。"],
    "discard_missing_detail": ["将清除这段录音的故障提示。"],
    "restart": ["应用重启，识别未完成"],
    "recognition_incomplete": ["识别未完成"],
    "interrupted": ["录音中断"],
    "no_audio": ["没有有效的录音"],
    "timeout": ["等待识别结果超时", "识别超时", "识别时间过长"],
    "cancelled": ["已取消本段"],
    "disconnect": ["识别服务连接断开"],
    "overload": ["服务拥塞", "服务繁忙"],
    "service_section": ["语音识别服务"],
    "service_unconfigured": ["识别服务尚未配置"],
    "service_unauthorized": ["识别服务未授权"],
    "service_authorized": ["识别服务已授权"],
    "route_changed": ["识别服务地址或语言已更改"],
    "cannot_retry": ["无法重试"],
    "retry_requires_authorization": ["授权原识别服务后可重试"],
    "retry_requires_original_route": ["恢复原服务设置并授权后可重试"],
}
VOICE_CAPTION = "voice-transcript-caption"
SETTINGS_STATUS = "voice-service-status"
RECOVERY_QUEUE = "recording-recovery-queue"
CONFIRM_DISCARD = "confirm-discard-recording"
SETTINGS_PENDING_ENTRY = "voice-settings-pending-recordings"
OVERLAY = ("sheet-content", "sheet-backdrop", "floating-sheet", "settings-drawer")
SEGMENT_ROW = re.compile(r"pending-recording-\d+$")
TECHNICAL_DETAIL = re.compile(
    r"\b(?:PCM\d*|websocket|sqlite|logcat|sha-?256|ECONNRESET|ETIMEDOUT)\b"
    r"|\bwss?://|\b[a-fA-F0-9]{64}\b|(?:关闭码|错误码|close code)\s*[:：]?\s*\d+",
    re.IGNORECASE,
)

# The service fixture never recognizes audio. These strings are synthetic and are
# used only for local comparisons. Evidence contains neither them nor the stale text.
REPEATED = "重复录音核对"
STALE = "失效终帧核对"


async def until(predicate, message, seconds=12, period=0.04):
    end = asyncio.get_running_loop().time() + seconds
    while True:
        value = await predicate()
        if value:
            return value
        if asyncio.get_running_loop().time() >= end:
            raise CheckFailed(message)
        await asyncio.sleep(period)


def ms(nanoseconds):
    return round(nanoseconds / 1_000_000, 3)


def percentiles(values):
    ordered = sorted(values)
    if not ordered:
        return dict(samples=0)
    return dict(samples=len(ordered), **{f"p{p}": ordered[ceil(p * len(ordered) / 100) - 1] for p in (50, 95, 99)})


def node_text(node):
    return " ".join(dict.fromkeys(filter(None, (node.get("text"), node.get("content-desc")))))


def node_id(node):
    return node.get("resource-id", "").rsplit(":id/", 1)[-1]


def contains_text(nodes, labels):
    return any(label in node_text(node) for node in nodes for label in labels)


def verify_plain_language(nodes):
    check(not any(TECHNICAL_DETAIL.search(node_text(node)) for node in nodes),
          "technical diagnostics appeared in recording recovery copy")


def bounds(node):
    match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
    check(match is not None, "accessibility node has invalid screen coordinates")
    return tuple(map(int, match.groups()))


def visible_bounds(node):
    if node is None:
        return False
    left, top, right, bottom = bounds(node)
    return left < right and top < bottom


def contains_bounds(container, node):
    left, top, right, bottom = bounds(container)
    x1, y1, x2, y2 = bounds(node)
    return left <= x1 < x2 <= right and top <= y1 < y2 <= bottom


def display_density(output):
    entries = dict(re.findall(r"(?m)^(Physical|Override) density:\s*(\d+)\s*$", output))
    density = int(entries.get("Override", entries.get("Physical", "0")))
    check(density > 0, "could not determine effective Android display density")
    return density


def panel_content(tree):
    nodes = [node for node in tree.nodes if node_id(node) == "sheet-content"]
    check(len(nodes) == 1, "expected one active Android panel")
    return nodes[0]


class Suite:
    def __init__(self, args, android, replay, report):
        self.args = args
        self.android = android
        self.replay = replay
        self.report = report
        self.record = args.record
        self.h2 = args.h2
        self.release_ns = []
        self.density_dpi = None
        self.labels = dict(LABELS)
        if args.labels:
            override = json.loads(args.labels.read_text())
            check(isinstance(override, dict) and all(key in self.labels and isinstance(value, list)
                  and value and all(isinstance(item, str) and item for item in value)
                  for key, value in override.items()), "invalid selector overrides")
            self.labels.update(override)

    async def snapshot(self, predicate=lambda snapshot: True, seconds=12):
        async def read():
            # A checkpoint can race a live copy. Each attempt opens a fresh copy,
            # checks integrity and waits for the expected transaction boundary.
            with suppress(CheckFailed, sqlite3.Error, tarfile.TarError, TypeError):
                snapshot = decode_bundle(await self.android.db_bundle())
                if predicate(snapshot):
                    return snapshot
            return None

        return await until(read, "SQLite did not reach the expected read-back state", seconds, 0.15)

    async def ui(self, *keys, click=None, seconds=8, with_tree=False, present=(), absent=(), scroll=False):
        button_id = CONFIRM_DISCARD if click == "confirm_discard" else None
        swipes = 0

        async def read():
            nonlocal swipes
            with suppress(CheckFailed):
                tree = await self.android.ui()
                labels_found = all(tree.find(self.labels[key], label=key != "record", substring=key != "record")
                                   is not None for key in keys)
                ids_found = all(visible_bounds(tree.find([id_])) for id_ in present) and tree.find(absent) is None
                if labels_found and ids_found:
                    if click is None:
                        return tree
                    if button_id is not None:
                        node = tree.find([button_id], click=True)
                        if node is not None and not contains_text(node.iter("node"), self.labels[click]):
                            node = None
                    else:
                        for label in self.labels[click]:
                            node = tree.find([label], label=True, click=True,
                                             substring=click not in ("settings", "voice_section", "cancel_discard"))
                            if node is not None:
                                break
                    if visible_bounds(node):
                        point = tree.center(node)
                        return (tree, point) if with_tree else point
                if scroll and swipes < 4 and tree.find(["settings-drawer"]) is not None:
                    content = panel_content(tree)
                    x, _ = tree.center(content)
                    _, top, _, bottom = bounds(content)
                    inset = (bottom - top) // 5
                    await self.android.foreground()
                    await self.android.shell("input", "swipe", str(x), str(bottom - inset),
                                             str(x), str(top + inset), "240")
                    swipes += 1
            return None

        checks = [*keys, *([click] if click is not None else [])]
        found = await until(read, "UI accessibility selector missing: " + "/".join(checks or present), seconds, 0.05)
        self.report.setdefault("accessibleChecks", []).extend(checks)
        return found

    async def capture(self, intent, *, while_held=None, audio_wav=None):
        point = self.record
        end = self.h2 if intent == "h2" else point
        check(point and end, "coordinates unavailable for requested recording gesture")
        if intent == "cancel":
            end = (point[0], point[1] - round(80 * self.density_dpi / 160))
        check(min(end) >= 0, "gesture release point is off-screen")
        hold_ms = self.args.hold_ms
        if audio_wav is not None:
            with wave.open(str(audio_wav), "rb") as source:
                hold_ms = ceil(source.getnframes() * 1000 / source.getframerate()) + 300
            check(300 <= hold_ms <= 10000, "burst WAV duration exceeds supported hold")
        audio_wav = audio_wav or self.args.audio_wav
        await self.android.foreground()
        await self.android.move("DOWN", point)
        started = monotonic_ns()
        player = None
        try:
            if audio_wav:
                player = await asyncio.create_subprocess_exec("afplay", str(audio_wav),
                    stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
            elif self.args.audio_command:
                player = await asyncio.create_subprocess_exec(*shlex.split(self.args.audio_command),
                    stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
            if end != point:
                await asyncio.sleep(min(0.2, hold_ms / 2000))
                await self.android.move("MOVE", end)
            if while_held is not None:
                await while_held()
            await asyncio.sleep(max(0, hold_ms / 1000 - (monotonic_ns() - started) / 1e9))
        finally:
            # Take the host timestamp just before sending UP, independent of ADB latency.
            self.release_ns.append(monotonic_ns())
            await self.android.move("UP", end)
            if player is not None:
                if player.returncode is None:
                    with suppress(ProcessLookupError):
                        player.terminate()
                    await player.wait()
                else:
                    check(player.returncode == 0, "acoustic playback command failed")

    async def attempt(self, index, *, pcm=True, stop=True, seconds=8):
        async def probe():
            if len(self.replay.attempts) <= index:
                return None
            item = self.replay.attempts[index]
            if (not pcm or item.first_pcm_ns is not None) and (not stop or item.stop_ns is not None):
                return item
            return None

        return await until(probe, f"relay attempt {index + 1} lacked expected valid PCM or stop marker", seconds)

    async def saved(self, key):
        if self.args.private_frames:
            await self.android.screenshot(self.args.private_frames / (key + ".png"))

    def verify_no_legacy_recovery(self, tree):
        check(tree.find(["pending-recordings-entry", "pending-recordings"]) is None
              and tree.find(["查看录音"], label=True, substring=True) is None,
              "legacy recovery entry or standalone pending list is visible")

    def verify_no_recovery_controls(self, tree):
        self.verify_no_legacy_recovery(tree)
        check(tree.find([SETTINGS_PENDING_ENTRY, RECOVERY_QUEUE, CONFIRM_DISCARD]) is None
              and not any(node_id(node).startswith("pending-recording-") for node in tree.nodes)
              and not contains_text(tree.nodes, self.labels["pending_title"] + self.labels["retry"]
                                    + self.labels["discard"] + self.labels["discard_title"]),
              "unexpected recovery controls outside the pending recordings section")

    def verify_home(self, tree):
        self.verify_no_recovery_controls(tree)
        check(tree.find(OVERLAY) is None, "unexpected overlay on main screen")
        check(tree.find(self.labels["record"]) is not None, "recording target missing from main screen")

    def verify_clean_home(self, tree):
        self.verify_home(tree)
        recovery_labels = self.labels["home_retained"] + self.labels["home_missing"]
        check(not contains_text(tree.nodes, recovery_labels), "unexpected recovery status on main screen")

    async def recovery_home(self):
        status = "home_retained"
        tree = await self.ui("record", status, present=(VOICE_CAPTION,))
        self.verify_home(tree)
        node = tree.find([VOICE_CAPTION])
        status_nodes = [item for item in tree.nodes if contains_text([item], self.labels[status])]
        check(status_nodes == [node] and node.get("text", "").strip() in self.labels[status]
              and not node.get("content-desc") and node.get("clickable") != "true",
              "main recovery status must be exposed once as passive text")
        control = tree.find(self.labels["record"])
        check(control.get("content-desc", "").strip() in self.labels["record"]
              and control.get("clickable") == "true" and control.get("focusable") == "true",
              "voice control must retain its name and activation action after failure")
        tree.center(node)
        return tree

    def verify_settings_frame(self, tree):
        self.verify_no_legacy_recovery(tree)
        check(tree.find(self.labels["voice_section"], label=True) is not None
              and tree.find(["settings-drawer"]) is not None
              and tree.find(["floating-sheet", CONFIRM_DISCARD]) is None,
              "expected the ordinary voice service settings without a recovery overlay")
        return panel_content(tree)

    async def voice_settings(self, status, *, clear=False):
        tree = await self.ui("service_section", status, present=(SETTINGS_STATUS,),
                             absent=(SETTINGS_PENDING_ENTRY, RECOVERY_QUEUE, CONFIRM_DISCARD) if clear else (),
                             scroll=not clear)
        content = self.verify_settings_frame(tree)
        node = tree.find([SETTINGS_STATUS])
        check(node in list(content.iter("node")) and contains_text([node], self.labels[status]),
              f"wrong accessible service status: {status}")
        tree.center(node)
        if clear:
            self.verify_no_recovery_controls(tree)
        return tree

    async def recovery_panel(self, sequence, reason, *, audio="retained", step=None):
        row_id = f"pending-recording-{sequence}"
        tree = await self.ui("pending_title", present=(SETTINGS_PENDING_ENTRY, row_id))
        content = self.verify_settings_frame(tree)
        section = tree.find([SETTINGS_PENDING_ENTRY])
        content_nodes = list(content.iter("node"))
        check(section in content_nodes and contains_bounds(content, section),
              "pending recordings section is outside the voice settings content")
        # Android can expose the wrapper and its visual children as siblings.
        section_nodes = [node for node in content_nodes if node is not content and contains_bounds(section, node)]
        heading = next((node for node in section_nodes if contains_text([node], self.labels["pending_title"])), None)
        check(heading is not None, "pending recordings title missing from the voice settings section")
        section_bottom = bounds(section)[3]
        check(all(section_bottom <= bounds(node)[1] for node in content_nodes
                  if contains_text([node], self.labels["service_section"] + ["麦克风权限"])),
              "pending recordings were placed below or over the service or microphone controls")
        verify_plain_language(section_nodes)
        check(all(node in section_nodes for node in tree.nodes if node_id(node).startswith("pending-recording-")),
              "a recording recovery row or control appeared outside the settings section")
        check([node_id(node) for node in section_nodes if SEGMENT_ROW.fullmatch(node_id(node))] == [row_id],
              "settings must show only the failed or missing segment, without waiting rows")
        row = tree.find([row_id])
        row_top = bounds(row)[1]
        heading_bottom = bounds(heading)[3]
        check(heading_bottom <= row_top, "pending recording row appeared above or over its section title")
        check(tree.find([RECOVERY_QUEUE]) is None, "settings still indicate a blocked write queue")
        row_nodes = [node for node in section_nodes if node is not section and contains_bounds(row, node)]
        segment = f"第 {sequence} 段"
        check(contains_text(row_nodes, [segment]), "pending recording omitted its segment number")
        for part, key in (("audio", audio), ("reason", reason)):
            node = tree.find([f"pending-recording-{part}-{sequence}"])
            check(node in row_nodes and contains_text([node], self.labels[key]), f"missing recording {part}: {key}")
            tree.center(node)
        if step is not None:
            check(contains_text(row_nodes, self.labels[step]), f"missing recording next step: {step}")
        check(tree.find([f"pending-recording-settings-{sequence}"]) is None
              and not contains_text(row_nodes, ["打开语音设置"]), "a recording row linked to the settings already open")
        targets = {}
        hit_bounds = []
        for action in ("retry", "discard"):
            selector = f"pending-recording-{action}-{sequence}"
            if action == "retry" and (step is not None or audio == "missing_audio"):
                check(tree.find([selector]) is None and not contains_text(row_nodes, self.labels[action]),
                      "retry was offered for a blocked or missing recording")
                continue
            node = tree.find([selector], click=True)
            check(node in row_nodes and contains_text(node.iter("node"), self.labels[action])
                  and segment in node_text(node), f"recording action not reachable or named: {action}")
            hit_bounds.append(self.measure_recovery_target(action, node))
            targets[action] = tree.center(node)
        if len(hit_bounds) == 2:
            (left_a, top_a, right_a, bottom_a), (left_b, top_b, right_b, bottom_b) = hit_bounds
            check(right_a <= left_b or right_b <= left_a or bottom_a <= top_b or bottom_b <= top_a,
                  "recovery action bounds overlap")
        self.report.setdefault("accessibleChecks", []).extend([reason, audio, *targets])
        return targets

    def measure_recovery_target(self, action, node):
        left, top, right, bottom = bounds(node)
        width, height = right - left, bottom - top
        # UIAutomator reports integer screen pixels. Allow Android's nearest-pixel rounding.
        minimum = (48 * self.density_dpi + 80) // 160
        passed = min(width, height) >= minimum
        self.report.setdefault("recoveryTouchTargets", []).append(dict(
            action=action, widthPx=width, heightPx=height, minimumPx=minimum,
            widthDp=round(width * 160 / self.density_dpi, 2), heightDp=round(height * 160 / self.density_dpi, 2),
            meets48Dp=passed))
        check(passed, f"recording {action} touch target smaller than 48 dp")
        return left, top, right, bottom

    async def discard_dialog(self, sequence, detail, *, action="confirm_discard"):
        tree, point = await self.ui("discard_title", detail, click=action, with_tree=True, present=(CONFIRM_DISCARD,))
        self.verify_no_legacy_recovery(tree)
        content = panel_content(tree)
        nodes = list(content.iter("node"))
        check(contains_text(nodes, [f"第 {sequence} 段"]), "discard confirmation omitted the segment number")
        verify_plain_language(nodes)
        return point

    async def configure(self, snapshot):
        check(not snapshot.settings.get("endpoint"), "automatic configuration expects a fresh isolated profile")
        await self.android.tap(await self.ui(click="settings"))
        initial = await self.voice_settings("service_unconfigured", clear=True)
        if initial.find(self.labels["address_field"], label=True, substring=True) is None:
            await self.android.tap(await self.ui(click="change_address", scroll=True))
        tree = await self.ui("address_field", scroll=True)
        input_field = next((node for node in tree.nodes if node.get("class") == "android.widget.EditText"
                            and node.get("content-desc") in self.labels["address_field"]), None)
        if input_field is None:
            fields = [node for node in tree.nodes if node.get("class") == "android.widget.EditText"]
            input_field = fields[0] if len(fields) == 1 else None
        check(input_field is not None, "service address input not exposed")
        await self.android.tap(await self.ui(click="fill_test_address", scroll=True))
        await self.android.tap(await self.ui(click="apply_address", scroll=True))
        await self.voice_settings("service_unauthorized")
        await self.android.tap(await self.ui(click="authorize"))
        await self.voice_settings("service_authorized")
        await self.android.tap(await self.ui(click="close_settings"))

    async def setup(self):
        if self.args.grant_microphone:
            await self.android.shell("pm", "grant", "--user", "0", PACKAGE, "android.permission.RECORD_AUDIO")
        await self.android.force_stop()
        await self.android.start()
        before = await self.snapshot()
        configured = lambda data: (data.settings.get("endpoint", "").rstrip("/") == ENDPOINT.rstrip("/")
                                   and data.settings.get("authorized") is True and data.settings.get("lang") == "zh")
        if not configured(before) and self.args.configure:
            await self.configure(before)
            before = await self.snapshot(configured)
        check(configured(before), "isolated profile must authorize the loopback endpoint in Chinese")
        check(not any(row["status"] == "PENDING" or row["state"] in ("failed", "missing")
                      for row in before.operations), "isolated profile has pending recordings")
        async def target():
            with suppress(CheckFailed):
                tree = await self.android.ui()
                item = tree.find(self.labels["record"])
                if item is not None:
                    return tree.center(item)
            return None

        located = await until(target, "could not locate recording target")
        self.record = self.record or located
        self.density_dpi = display_density(await self.android.shell("wm", "density"))
        self.report["displayDensityDpi"] = self.density_dpi
        if self.h2 is None:
            self.h2 = (self.record[0] - round(50 * self.density_dpi / 160), self.record[1])
        check(self.h2[0] >= 0, "computed H2 point is off-screen, set --record/--h2")
        return before

    async def burst(self, before):
        texts = ["连续录音核对一", "核对 Voice Input", "核对 Voice Input"] + [f"连续录音核对{index}" for index in range(4, 21)]
        formats = ["h2" if number in (3, 6, 12, 18) else "plain" for number in range(1, 21)]
        clips = getattr(self.args, "burst_clips", None)
        clip_indices = [0, 1, 1] + [2 if number in (4, 10, 20) else 0 for number in range(4, 21)]

        capture_gates = [asyncio.Event() for _ in texts[1:]]
        retry_gate = asyncio.Event()
        self.replay.plans.extend([Plan(STALE, self.args.delay_seconds)]
            + [Plan(text, self.args.other_delay_seconds, duplicate_final=True, gate=gate)
               for text, gate in zip(texts[1:], capture_gates)]
            + [Plan(texts[0], duplicate_final=True, gate=retry_gate)])

        async def capture(index):
            await self.capture(formats[index], audio_wav=clips[clip_indices[index]] if clips else None)
            attempt = await self.attempt(index)
            sequence = before.document["next_seq"] + index

            def captured(snapshot):
                return any(row["seq"] == sequence and row["attempt_id"] == attempt.attempt_id and sealed(row)
                           for row in new_rows(before, snapshot))

            snapshot = await self.snapshot(captured, seconds=4)
            row = next(row for row in new_rows(before, snapshot) if row["seq"] == sequence)
            self.verify_audio(row, attempt)
            if index:
                # Committed recordings can be cleaned up immediately. Read the seal before releasing this final.
                capture_gates[index - 1].set()
            return row, attempt

        original, old = await capture(0)
        tree = await self.ui("recognizing", seconds=4)
        check(tree.completed_ns < old.stop_ns + 8_000_000_000, "recognizing keyframe exceeded old deadline")
        self.verify_clean_home(tree)
        second, next_attempt = await capture(1)
        self.report["secondPcmBeforeOldRelayTerminal"] = next_attempt.first_pcm_ns < min(
            value for value in (old.close_ns, old.final_at_ns, monotonic_ns()) if value is not None)
        check(self.report["secondPcmBeforeOldRelayTerminal"], "second PCM followed first attempt relay terminal")
        captured_rows = [original, second]
        for index in range(2, 20):
            row, _ = await capture(index)
            captured_rows.append(row)

        later_writes = [(row["id"], intent, text) for row, intent, text in
                        zip(captured_rows[1:], formats[1:], texts[1:])]
        continued = await self.committed(before, 19)
        failed, *_ = reconcile(before, continued, later_writes, {})
        check(failed["status"] == "SKIPPED" and failed["state"] == "failed" and failed["reason"] == "timeout"
              and failed["attempt_id"] == old.attempt_id and sealed_identity(failed) == sealed_identity(original),
              "first segment did not skip its write and retain the timed-out audio")
        self.report["segments"] = [dict(segment=index + 1, format=intent, pcmSamples=row["bytes"] // 2,
             sealedPcmSha256=row["audio_hash"], acousticInput=("short", "mixed", "long")[clip_indices[index]] if clips else "default")
             for index, (row, intent) in enumerate(zip(captured_rows, formats))]
        self.report["writesBeforeExplicitRetry"] = len(later_writes)
        self.verify_clean_home(await self.ui("record"))
        await self.android.tap(await self.ui(click="settings"))
        actions = await self.recovery_panel(failed["seq"], "timeout")
        await self.saved("burst-timeout")
        await self.android.tap(actions["retry"])
        retry = await self.verify_retry(continued, failed, old, await self.attempt(20))
        retry_gate.set()
        after = await self.committed(before, 20)
        await self.voice_settings("service_authorized", clear=True)
        rows = reconcile(before, after, later_writes + [(retry["id"], formats[0], texts[0])], self.report)
        check(len(rows) == 21 and rows[0]["status"] == "SKIPPED", "burst retry changed the original write position")
        self.report["sealedOriginalsLost"] = 0
        self.report["retryUploadedSealedAudio"] = True
        return captured_rows, after

    async def cancel(self, before):
        text = "取消后另一段核对"
        self.replay.plans.extend((Plan(STALE), Plan(text)))
        await self.capture("cancel", while_held=lambda: self.attempt(0, stop=False))
        await self.ui("cancelled")
        cancelled = await self.snapshot(lambda data: [row["status"] for row in new_rows(before, data)] == ["SKIPPED"])
        original, = new_rows(before, cancelled)
        first, = self.replay.attempts
        await until(lambda: self.cancelled_socket(first), "cancelled recording did not close its socket")
        check(first.first_pcm_ns is not None and first.stop_ns is None and first.final_sent == 0,
              "cancelled recording did not stop before a valid final")
        check(cancelled.document["body"] == before.document["body"]
              and cancelled.document["revision"] == before.document["revision"], "cancel changed Markdown")
        await self.capture("h2")
        await self.attempt(1)
        after = await self.committed(before, 1)
        skipped, committed = new_rows(before, after)
        check(skipped["id"] == original["id"] and skipped["status"] == "SKIPPED", "cancelled segment was rewritten")
        reconcile(before, after, [(committed["id"], "h2", text)], self.report)
        self.report["cancellation"] = dict(capturedPcm=True, closedBeforeStop=True, writes=0, nextSegmentWrites=1)
        return [committed], after

    @staticmethod
    async def cancelled_socket(attempt):
        return attempt.close_ns is not None

    async def ui_regression(self, before):
        normal = asyncio.Event()
        retry_gate = asyncio.Event()
        texts = ("正常等待核对", "正常后段核对", "故障后续录核对", "故障恢复核对")
        self.replay.plans.extend((Plan(texts[0], gate=normal), Plan(texts[1]), Plan(close_code=1013),
                                  Plan(texts[2], duplicate_final=True), Plan(texts[3], duplicate_final=True, gate=retry_gate)))
        checks = self.report["uiChecks"] = {}

        home = await self.ui("record")
        self.verify_clean_home(home)
        await self.android.tap(await self.ui(click="settings"))
        await self.voice_settings("service_authorized", clear=True)
        await self.android.tap(await self.ui(click="close_settings"))
        checks["settingsKeepServiceStatusWithoutRecoveryEntry"] = True

        def verify_bounds(reference, tree):
            check(tree.find(self.labels["record"]).get("bounds") == reference.find(self.labels["record"]).get("bounds"),
                  "recording surface moved")

        async def verify_held_layout(reference, attempt_index, frame):
            if self.args.device_kind == "physical":
                # UiAutomator on Android 13 can cancel an active touch when it attaches.
                await self.attempt(attempt_index, stop=False, seconds=4)
                await self.saved(frame)
                return
            tree = await self.ui("recording", seconds=4)
            self.verify_clean_home(tree)
            verify_bounds(reference, tree)

        self.report["holdObservation"] = ("pcm-and-optional-screenshot" if self.args.device_kind == "physical"
                                          else "android-accessibility-tree")
        await self.capture("plain", while_held=lambda: verify_held_layout(home, 0, "ui-normal-hold"))
        first = await self.attempt(0)
        await self.capture("plain")
        await self.attempt(1)
        queued = await self.snapshot(lambda snapshot: [row["state"] for row in new_rows(before, snapshot)]
                                     == ["recognizing", "ready"], seconds=4)
        check(queued.document["body"] == before.document["body"] and queued.document["revision"] == before.document["revision"],
              "out-of-order normal final changed the draft before the first result")
        tree = await self.ui("recognizing", seconds=4)
        check(tree.completed_ns < first.stop_ns + 8_000_000_000, "normal waiting frame crossed the first deadline")
        self.verify_clean_home(tree)
        verify_bounds(home, tree)
        normal.set()
        normal_after = await self.committed(before, 2)
        normal_writes = [(row["id"], "plain", text) for row, text in zip(new_rows(before, queued), texts[:2])]
        reconcile(before, normal_after, normal_writes, {})
        self.verify_clean_home(await self.ui("record"))
        checks["normalHoldAndOrderedWaitHaveNoRecovery"] = True

        await self.capture("h2")
        failed_attempt = await self.attempt(2)
        failure = await self.snapshot(lambda snapshot: any(row["state"] == "failed" and row["status"] == "SKIPPED"
                                      for row in new_rows(normal_after, snapshot)))
        head, = reconcile(normal_after, failure, [], {})
        check(sealed(head) and head["format_intent"] == "h2" and head["reason"] == "overloaded"
              and failed_attempt.injected_code == 1013, "single UI fault did not retain the sealed original after overload")
        fault_home = await self.recovery_home()
        await self.saved("ui-single-fault")
        checks["singleFaultShowsOnlyPassiveStatus"] = True

        await self.capture("plain", while_held=lambda: verify_held_layout(fault_home, 3, "ui-hold-after-fault"))
        later_attempt = await self.attempt(3)
        continued = await self.committed(normal_after, 1)
        skipped, tail = new_rows(normal_after, continued)
        check(skipped == head and tail["seq"] == head["seq"] + 1
              and later_attempt.final_sent >= 1, "later recording did not write while the failure remained recoverable")
        later_write = (tail["id"], "plain", texts[2])
        reconcile(normal_after, continued, [later_write], {})
        checks["continuedAfterFailureBeforeRetry"] = True
        tree = await self.ui("record")
        self.verify_clean_home(tree)
        verify_bounds(fault_home, tree)
        await self.android.tap(await self.ui(click="settings"))
        sequence = head["seq"]
        actions = await self.recovery_panel(sequence, "overload")
        await self.saved("ui-settings-pending")
        await self.android.tap(actions["discard"])
        cancel = await self.discard_dialog(sequence, "discard_audio_detail", action="cancel_discard")
        await self.saved("ui-discard-confirmation")
        await self.android.tap(cancel)
        actions = await self.recovery_panel(sequence, "overload")
        cancelled = await self.snapshot()
        check(new_rows(normal_after, cancelled)[0] == head and cancelled.document == continued.document,
              "cancelling discard changed the retained recording or document")
        checks["discardCancelPreservesRecordingInSettings"] = True
        await self.android.tap(actions["retry"])
        retry = await self.verify_retry(continued, head, failed_attempt, await self.attempt(4))
        retry_gate.set()
        after = await self.committed(before, 4)
        expected = normal_writes + [later_write, (retry["id"], "h2", texts[3])]
        rows = reconcile(before, after, expected, self.report)
        check(len(rows) == 5 and rows[2]["id"] == head["id"] and rows[2]["status"] == "SKIPPED",
              "explicit retry changed the original failed reservation")
        await self.voice_settings("service_authorized", clear=True)
        await self.saved("ui-settings-cleared")
        await self.android.tap(await self.ui(click="close_settings"))
        self.verify_clean_home(await self.ui("record"))
        checks["explicitRetryAppendsWithFreshOperation"] = True
        checks["settingsStayOpenAfterQueueClears"] = True

        await self.android.force_stop()
        await self.android.start()
        reopened = await self.snapshot()
        check(reopened.document == after.document and not any(row["status"] == "PENDING" for row in reopened.operations),
              "clean restart changed the draft or left pending journal operations")
        self.verify_clean_home(await self.ui("record"))
        await self.android.tap(await self.ui(click="settings"))
        await self.voice_settings("service_authorized", clear=True)
        await self.android.tap(await self.ui(click="close_settings"))
        self.verify_clean_home(await self.ui("record"))
        await self.saved("ui-clean-restart")
        checks["cleanRestartHasNoRecovery"] = True
        return rows, after

    async def committed(self, before, count):
        return await self.snapshot(lambda snapshot: sum(row["status"] == "COMMITTED"
                                    for row in new_rows(before, snapshot)) >= count)

    async def verify_retry(self, before, original, old, retried):
        check(old.attempt_id != retried.attempt_id and original["attempt_id"] == old.attempt_id,
              "retry reused or lost original attempt identity")
        self.verify_audio(original, retried)
        running = await self.snapshot(lambda snapshot: any(row["attempt_id"] == retried.attempt_id
                                      for row in new_rows(before, snapshot)), seconds=4)
        return retry_reservation(before, running, original, retried.attempt_id)

    @staticmethod
    def verify_audio(original, item):
        check(item.bytes_received == original["bytes"] and item.pcm_hash == original["audio_hash"],
              "relay PCM differs from sealed original by byte count or digest")

    async def cold(self, before):
        release_retry = asyncio.Event()
        self.replay.plans.extend((Plan(STALE, self.args.delay_seconds),
            Plan(REPEATED, duplicate_final=True, gate=release_retry), Plan(REPEATED, duplicate_final=True)))
        await self.capture("h2")
        old = await self.attempt(0)

        def head_sealed(snapshot):
            rows = new_rows(before, snapshot)
            return len(rows) == 1 and sealed(rows[0]) and rows[0]["state"] == "recognizing"

        original = new_rows(before, await self.snapshot(head_sealed, seconds=5))[0]
        check(original["format_intent"] == "h2" and original["attempt_id"] == old.attempt_id,
              "release did not seal H2 and the original attempt")
        self.verify_audio(original, old)
        await self.android.force_stop()
        self.report["forceStoppedBeforeFirstDeadline"] = monotonic_ns() < old.stop_ns + 8_000_000_000
        check(self.report["forceStoppedBeforeFirstDeadline"], "force-stop crossed the old deadline")
        await self.android.start()
        restored = await self.snapshot(lambda snapshot: any(row["state"] == "failed" and row["status"] == "SKIPPED"
                                      for row in new_rows(before, snapshot)))
        recovered, = reconcile(before, restored, [], {})
        same_original = sealed(recovered) and sealed_identity(recovered) == sealed_identity(original)
        self.report["sealedOriginalsLost"] = 0 if same_original else 1
        check(same_original, "cold launch changed or lost the original sealed segment")
        check(recovered["reason"] == "restarted", "cold recovery reason differs from restart")
        sequence = original["seq"]
        self.verify_clean_home(await self.ui("record"))
        await self.saved("cold-home")
        await self.android.tap(await self.ui(click="settings"))
        actions = await self.recovery_panel(sequence, "restart")
        await self.saved("cold-recovered")
        check(len(self.replay.attempts) == 1, "cold launch replayed the original before explicit retry")
        await self.android.tap(actions["retry"], times=2)
        retry = await self.verify_retry(restored, recovered, old, await self.attempt(1))
        await asyncio.sleep(0.25)
        check(len(self.replay.attempts) == 2, "double tap started a second retry")
        self.report["singleRetryOnDoubleTap"] = True
        self.report["retryUploadedSealedAudio"] = True
        release_retry.set()
        await self.committed(before, 1)
        await self.voice_settings("service_authorized", clear=True)
        await self.android.tap(await self.ui(click="close_settings"))
        self.verify_clean_home(await self.ui("record"))
        await self.capture("plain")
        await self.attempt(2)
        await self.committed(before, 2)

        async def old_final():
            return old.final_at_ns

        await until(old_final, "fixture did not attempt the scheduled old final", seconds=self.args.delay_seconds + 2)
        after = await self.snapshot()
        skipped, _, following = new_rows(before, after)
        check(skipped["id"] == original["id"] and skipped["status"] == "SKIPPED"
              and following["seq"] == retry["seq"] + 1,
              "cold retry changed the skipped reservation or the following position")
        rows = reconcile(before, after, [(retry["id"], "h2", REPEATED), (following["id"], "plain", REPEATED)], self.report)
        self.report["staleFinalWrites"] = 0
        self.report["oldFinalReachedOpenSocket"] = old.final_sent > 0
        await self.saved("cold-committed")
        await self.android.force_stop()
        await self.android.start()
        reopened = await self.snapshot()
        check(reopened.document == after.document and [(row["id"], row["status"], row["written_format"])
              for row in new_rows(before, reopened)] == [(row["id"], row["status"], row["written_format"]) for row in rows],
              "reopening committed document changed the journal or Markdown")
        self.verify_clean_home(await self.ui("record"))
        self.report["committedDocumentSurvivedSecondRestart"] = True
        return rows, after

    async def faults(self, before):
        disconnect = Plan(abort_transport=True) if self.args.tcp_drop else Plan(close_code=1011, close_during_pcm=True)
        plans = (Plan(STALE, self.args.delay_seconds), disconnect,
                 Plan(close_code=1013))
        self.replay.plans.extend(plans)
        expected = ("timeout", "disconnect", "overload")
        reasons = ("timeout", "disconnected", "overloaded")
        fault_checks = self.report.setdefault("faultChecks", {})
        for index, (label, reason, plan) in enumerate(zip(expected, reasons, plans)):
            await self.capture("plain")
            early_disconnect = plan.close_during_pcm or plan.abort_transport
            attempt = await self.attempt(index, pcm=not early_disconnect, stop=not early_disconnect)
            failed = await self.snapshot(lambda snapshot: any(row["seq"] == before.document["next_seq"] + index
                                         and row["state"] == "failed" and row["status"] == "SKIPPED"
                                         for row in new_rows(before, snapshot)))
            newest = new_rows(before, failed)[-1]
            check(sealed(newest) and newest["reason"] == reason, f"{label} reason or sealed audio is missing")
            if early_disconnect:
                check(newest["bytes"] > attempt.bytes_received, "local capture stopped with the transport")
            if plan.abort_transport:
                check(attempt.transport_aborted and attempt.final_sent == 0, "TCP abort injection missing")
            if plan.close_code:
                check(attempt.injected_code == plan.close_code, f"{label} close injection missing")
            await self.recovery_home()
            await self.android.tap(await self.ui(click="settings"))
            if label != "timeout":
                await self.voice_settings(label)
                await self.android.tap(await self.ui(click="voice_section"))
            actions = await self.recovery_panel(newest["seq"], label)
            await self.saved("fault-" + label)
            await self.android.tap(actions["discard"])
            confirm = await self.discard_dialog(newest["seq"], "discard_audio_detail")
            awaiting_confirmation = new_rows(before, await self.snapshot())[-1]
            check(awaiting_confirmation == newest,
                  "opening discard confirmation removed or changed the original recording")
            await self.android.tap(confirm)
            discarded = await self.snapshot(lambda snapshot: any(row["id"] == newest["id"] and row["status"] == "SKIPPED"
                                            and row["state"] in ("discarded", None)
                                            for row in new_rows(before, snapshot)))
            reconcile(before, discarded, [], {})
            await self.voice_settings("service_authorized", clear=True)
            await self.android.tap(await self.ui(click="close_settings"))
            self.verify_home(await self.ui("record"))
            fault_checks[label] = dict(audioRetained=True, retryAccessible=True, discarded=True,
                                       settingsStayedOpen=True, serviceFaultStatusChecked=label != "timeout")
        await self.check_interrupted_audio(await self.snapshot(), fault_checks)
        after = await self.snapshot()
        rows = reconcile(before, after, [], self.report)
        self.report["sealedOriginalsLost"] = 0
        return rows, after

    async def check_interrupted_audio(self, before, fault_checks):
        attempt_index = len(self.replay.attempts)
        self.replay.plans.append(Plan())
        checkpoint = None

        async def read_checkpoint():
            script = f"if [ -s {checkpoint} ]; then cat {checkpoint}; fi"
            raw = await self.android.shell("run-as", PACKAGE, "sh", "-c", shlex.quote(script))
            return json.loads(raw) if raw else None

        async def stop_with_checkpoint():
            nonlocal checkpoint
            await self.attempt(attempt_index, pcm=False, stop=False)
            recording, = new_rows(before, await self.snapshot(lambda snapshot: any(
                row["state"] == "recording" for row in new_rows(before, snapshot)), seconds=4))
            check(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,127}", recording["id"]) is not None,
                  "unexpected recording identity for the fault injection")
            checkpoint = f"no_backup/voice-input-pcm/{recording['id']}.checkpoint"

            async def interrupted_checkpoint():
                saved = await read_checkpoint()
                return saved and saved.get("cause") == "interrupted" and saved.get("bytes", 0) >= 640

            await until(interrupted_checkpoint, "capture did not publish a usable interrupted checkpoint", seconds=4)
            await self.android.force_stop()

        await self.capture("plain", while_held=stop_with_checkpoint)
        retained = await read_checkpoint()
        check(retained and retained.get("cause") in ("interrupted", "background")
              and retained.get("bytes", 0) >= 640 and re.fullmatch(r"[a-f0-9]{64}", retained.get("hash", "")),
              "stopping the app while recording did not leave a partial checkpoint")
        await self.android.start()
        partial, = new_rows(before, await self.snapshot(lambda snapshot: any(
            row["state"] == "failed" and row["status"] == "SKIPPED" for row in new_rows(before, snapshot))))
        check(sealed(partial) and partial["reason"] == "interrupted"
              and partial["bytes"] == retained["bytes"] and partial["audio_hash"] == retained["hash"],
              "partial segment did not preserve its verified PCM checkpoint")
        self.verify_clean_home(await self.ui("record"))
        await self.android.tap(await self.ui(click="settings"))
        await self.recovery_panel(partial["seq"], "interrupted", audio="partial_audio")
        await self.saved("fault-partial-audio")
        fault_checks["partialAudio"] = dict(restartRetainedPartialAudio=True, retryAccessible=True)

        await self.android.force_stop()
        hidden = checkpoint + ".r25a-held"
        await self.android.shell("run-as", PACKAGE, "mv", checkpoint, hidden)
        try:
            await self.android.start()
            missing, = new_rows(before, await self.snapshot(lambda snapshot: any(
                row["state"] == "missing" and row["status"] == "SKIPPED" for row in new_rows(before, snapshot))))
            check(missing["id"] == partial["id"] and missing["reason"] == "no-audio" and missing["bytes"] == 0,
                  "missing checkpoint did not invalidate the original audio for this segment")
            self.verify_clean_home(await self.ui("record"))
            await self.android.tap(await self.ui(click="settings"))
            actions = await self.recovery_panel(partial["seq"], "no_audio", audio="missing_audio", step="cannot_retry")
            await self.saved("fault-missing-audio")
            await self.android.tap(actions["discard"])
            await self.android.tap(await self.discard_dialog(partial["seq"], "discard_missing_detail"))
            await self.snapshot(lambda snapshot: any(row["id"] == partial["id"] and row["status"] == "SKIPPED"
                                                     and row["state"] in ("discarded", None)
                                                     for row in new_rows(before, snapshot)))
            await self.voice_settings("service_authorized", clear=True)
            await self.android.tap(await self.ui(click="close_settings"))
            self.verify_clean_home(await self.ui("record"))
            fault_checks["missingAudio"] = dict(noRetryOffered=True, clearedAfterConfirmation=True)
        finally:
            await self.android.shell("run-as", PACKAGE, "rm", "-f", hidden)

    async def verify_telemetry(self, capture_rows, before, after, initial_offset):
        if self.args.scenario not in ("burst", "cold", "cancel"):
            return
        rows = new_rows(before, after)
        writes = {row["id"] for row in rows if row["status"] == "COMMITTED"}
        events = await read_log(self.android, {row["id"] for row in rows})
        check(not any(event.operation_id not in writes and event.kind in ("commit-readback", "completion-requested")
                      for event in events), "uncommitted operation emitted write or completion telemetry")
        for id_ in writes:
            read = only(events, id_, "commit-readback")
            cue = only(events, id_, "completion-requested")
            check(read.line < cue.line, "completion request preceded SQLite commit read-back")
        self.report["completionRequestsAfterReadback"] = len(writes)
        if self.args.scenario != "burst":
            return
        final_offset = await clock_offset(self.android)
        lower = min(initial_offset[0], final_offset[0])
        upper = max(initial_offset[1], final_offset[1])
        self.report["clockOffsetBoundMs"] = ms(upper - lower)
        check(upper - lower < 500_000_000, "clock calibration drift or uncertainty exceeds 500 ms")
        old, second = self.replay.attempts[:2]
        first_terminal = only(events, capture_rows[0]["id"], "attempt-failed", old.attempt_id)
        self.report["secondPcmBeforeFirstAppTerminal"] = second.first_pcm_ns < first_terminal.epoch_ns + lower
        check(self.report["secondPcmBeforeFirstAppTerminal"], "second PCM did not precede first app terminal within clock bounds")
        boundaries = []
        for index, row in enumerate(capture_rows):
            first = only(events, row["id"], "first")
            release = only(events, row["id"], "release")
            check(first.samples > 0 and release.samples * 2 == row["bytes"] and release.elapsed_ms > first.elapsed_ms,
                  "native PCM telemetry differs from sealed recording")
            if index:
                native_gap = first.elapsed_ms - previous.elapsed_ms
                relay_gap = self.replay.attempts[index].first_pcm_ns - previous.epoch_ns
                check(native_gap >= 0 and relay_gap >= upper, "next capture started before prior microphone release")
                boundaries.append(dict(segment=index + 1, nativeFirstPcmSamples=first.samples,
                    previousMicReleaseToNativeFirstPcmMs=native_gap,
                    previousMicReleaseToRelayFirstPcmLowerMs=ms(relay_gap - upper),
                    previousMicReleaseToRelayFirstPcmUpperMs=ms(relay_gap - lower)))
            previous = release
        self.report["captureBoundaries"] = boundaries
        self.report["micReleaseToNativeFirstPcmMs"] = percentiles(
            [row["previousMicReleaseToNativeFirstPcmMs"] for row in boundaries])
        self.report["micReleaseToRelayFirstPcmMs"] = {
            key: percentiles([row[f"previousMicReleaseToRelayFirstPcm{key}Ms"] for row in boundaries])
            for key in ("Lower", "Upper")}

    def timing(self):
        records = []
        count = min(len(self.release_ns), len(self.replay.attempts))
        for index, item in enumerate(self.replay.attempts):
            record = dict(attempt=index + 1, pcmSamples=item.bytes_received // 2,
                          pcmMessages=item.pcm_messages, firstValidFrameSamples=item.first_pcm_samples,
                          finalSends=item.final_sent, injectionCloseCode=item.injected_code,
                          observedCloseCode=item.close_code)
            if item.transport_aborted:
                record["injectionTransportAbort"] = True
            if (self.args.scenario == "burst" and 0 < index < count and item.first_pcm_ns is not None):
                record["previousTouchUpToFirstPcmMs"] = ms(item.first_pcm_ns - self.release_ns[index - 1])
            if item.stop_ns is not None and item.final_at_ns is not None:
                record["stopToFinalAttemptMs"] = ms(item.final_at_ns - item.stop_ns)
            records.append(record)
        self.report["relay"] = records
        self.report["unexpectedRelayAttempts"] = self.replay.unexpected
        self.report["invalidRelayAttempts"] = self.replay.invalid
        self.report["touchUpToNextPcmMs"] = percentiles([rec["previousTouchUpToFirstPcmMs"] for rec in records
                                                         if "previousTouchUpToFirstPcmMs" in rec])


def point(text):
    try:
        x, y = map(int, text.split(","))
        if min(x, y) < 0:
            raise ValueError
        return x, y
    except ValueError:
        raise argparse.ArgumentTypeError("use nonnegative X,Y coordinates") from None


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scenario", choices=("burst", "cold", "faults", "ui", "cancel"))
    parser.add_argument("--serial", required=True)
    parser.add_argument("--device-kind", required=True, choices=("emulator", "physical"))
    parser.add_argument("--adb", default="adb")
    parser.add_argument("--aapt", default="aapt")
    parser.add_argument("--apk", type=Path)
    parser.add_argument("--allow-replace", action="store_true")
    parser.add_argument("--configure", action="store_true")
    parser.add_argument("--grant-microphone", action="store_true")
    parser.add_argument("--record", type=point)
    parser.add_argument("--h2", type=point)
    parser.add_argument("--hold-ms", type=int, default=900)
    parser.add_argument("--delay-seconds", type=float, default=9.5)
    parser.add_argument("--other-delay-seconds", type=float, default=0.06)
    parser.add_argument("--tcp-drop", action="store_true", help="in faults, abort TCP during PCM without a WebSocket close frame")
    parser.add_argument("--labels", type=Path)
    audio = parser.add_mutually_exclusive_group()
    audio.add_argument("--audio-wav", type=Path, help="synthetic audio played through host speakers using afplay")
    audio.add_argument("--burst-clips", type=Path, nargs=3, metavar=("SHORT", "MIXED", "LONG"),
                       help="short Chinese, repeated mixed-language and long Chinese WAVs for burst")
    audio.add_argument("--audio-command", help="trusted local playback argv, run once per recording without a shell")
    parser.add_argument("--private-frames", type=Path, help="new private directory for opt-in raw screenshots")
    parser.add_argument("--out", type=Path, required=True, help="new path for redacted JSON evidence")
    args = parser.parse_args()
    if (args.allow_replace and not args.apk or args.tcp_drop and args.scenario != "faults" or not 300 <= args.hold_ms <= 10000
            or not 8.5 <= args.delay_seconds <= 45 or not 0 <= args.other_delay_seconds <= 5
            or args.audio_wav and (not args.audio_wav.is_file() or not shutil.which("afplay"))
            or args.burst_clips and (args.scenario != "burst" or not all(clip.is_file() for clip in args.burst_clips)
                                    or not shutil.which("afplay"))
            or args.apk and not args.apk.is_file() or args.audio_command and not shlex.split(args.audio_command)):
        parser.error("invalid APK flag, playback input, or timing parameters")
    return args


async def run(args, report):
    android = Android(args.adb, args.serial)
    replay = Replay()
    suite = Suite(args, android, replay, report)
    try:
        await android.preflight(args)
        async with replay.listener() as listener:
            host_port = listener.sockets[0].getsockname()[1]
            async with android.reverse(host_port):
                before = await suite.setup()
                clock = await clock_offset(android) if args.scenario == "burst" else None
                try:
                    scenario = suite.ui_regression if args.scenario == "ui" else getattr(suite, args.scenario)
                    rows, after = await scenario(before)
                    await suite.verify_telemetry(rows, before, after, clock)
                finally:
                    for plan in (*replay.plans, *(item.plan for item in replay.attempts)):
                        if plan.gate is not None:
                            plan.gate.set()
                check(not replay.plans and not replay.unexpected and not replay.invalid,
                      "unexpected, missing, or invalid WebSocket attempts")
    finally:
        suite.timing()


def main():
    args = parse_args()
    account = dict(scenario=args.scenario, deviceKind=args.device_kind,
                   captureInput="host-speaker" if args.audio_wav or args.burst_clips or args.audio_command else "operator-or-emulator-mic",
                   package=PACKAGE, passed=False)
    with args.out.open("x", encoding="utf-8") as file:
        if args.private_frames:
            args.private_frames.mkdir(mode=0o700)
        try:
            asyncio.run(run(args, account))
            account["passed"] = True
        except CheckFailed as error:
            account["failure"] = str(error)
        except (OSError, sqlite3.Error, ValueError, KeyboardInterrupt) as error:
            account["failure"] = type(error).__name__
        json.dump(account, file, ensure_ascii=False, indent=2)
        file.write("\n")
    return 0 if account["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
