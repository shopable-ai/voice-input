#!/usr/bin/env python3
"""Exercise microphone revocation, ASR authorization, and route changes on the isolated Android recovery package."""

import argparse
import asyncio
import json
from pathlib import Path
import shlex
import shutil
import sqlite3

from acceptance import STALE, Suite, point, until
from android import Android, CheckFailed, DEVICE_PORT, PACKAGE, check
from journal import new_rows, reconcile, sealed, sealed_identity
from replay import Plan, Replay
from telemetry import only, read_log


MICROPHONE = "android.permission.RECORD_AUDIO"
ALTERNATE_ENDPOINT = f"wss://127.0.0.1:{DEVICE_PORT}/r25a-policy"
POLICY_LABELS = {
    "microphone_section": ["麦克风权限"],
    "microphone_denied": ["麦克风未授权"],
    "microphone_ready": ["检查麦克风"],
}


class PolicyReplay(Replay):
    def __init__(self):
        super().__init__()
        self.connections = 0

    async def handle(self, socket):
        # Include upgrades whose client never sends a valid start message.
        self.connections += 1
        await super().handle(socket)


class PolicySuite(Suite):
    def __init__(self, args, android, replay, report):
        super().__init__(args, android, replay, report)
        self.labels.update(POLICY_LABELS)

    async def settings(self):
        await self.android.tap(await self.ui(click="settings"))

    async def set_alternate_address(self, endpoint):
        await self.android.tap(await self.ui(click="change_address", scroll=True))
        tree = await self.ui("address_field", scroll=True)
        field = next((node for node in tree.nodes if node.get("class") == "android.widget.EditText"
                      and node.get("text", "").rstrip("/") == endpoint.rstrip("/")), None)
        check(field is not None, "recovery address editor did not expose the original loopback address")
        await self.android.tap(tree.center(field))
        await self.android.shell("input", "keyevent", "KEYCODE_MOVE_END", *(["KEYCODE_DEL"] * len(field.get("text"))))
        await self.android.shell("input", "text", ALTERNATE_ENDPOINT)
        tree = await self.ui("address_field", scroll=True)
        check(any(node.get("class") == "android.widget.EditText" and node.get("text") == ALTERNATE_ENDPOINT
                  for node in tree.nodes), "Android test keyboard altered the ASCII fixture URL")
        if "mInputShown=true" in await self.android.shell("dumpsys", "input_method"):
            await self.android.shell("input", "keyevent", "KEYCODE_BACK")
        await self.android.tap(await self.ui(click="apply_address", seconds=16, scroll=True))

    async def sealed_recording(self, before, intent, gate):
        index = len(self.replay.attempts)
        self.replay.plans.append(Plan(STALE, gate=gate))
        await asyncio.wait_for(self.capture(intent), 30)
        old = await self.attempt(index)

        def recognizing(snapshot):
            rows = new_rows(before, snapshot)
            return len(rows) == 1 and sealed(rows[0]) and rows[0]["state"] == "recognizing"

        original, = new_rows(before, await self.snapshot(recognizing, seconds=4))
        check(original["status"] == "PENDING" and original["attempt_id"] == old.attempt_id
              and original["format_intent"] == intent, "initial attempt or format did not survive sealing")
        self.verify_audio(original, old)
        return original, old

    @staticmethod
    def verify_identity(original, current, report):
        retained = sealed(current) and sealed_identity(original) == sealed_identity(current)
        report["sealedOriginalsLost"] = int(not retained)
        check(retained, "segment identity or sealed original changed")

    async def failed_recording(self, before, original, reason, report):
        def failed(snapshot):
            return any(row["id"] == original["id"] and row["state"] == "failed" and row["status"] == "SKIPPED"
                       for row in new_rows(before, snapshot))

        snapshot = await self.snapshot(failed)
        rows = new_rows(before, snapshot)
        check(len(rows) == 1, "revocation changed segment count")
        current, = rows
        self.verify_identity(original, current, report)
        check(current["reason"] == reason and current["attempt_id"] == original["attempt_id"],
              "revocation did not retain the expected failure reason and attempt")
        check(snapshot.document["body"] == before.document["body"]
              and snapshot.document["revision"] == before.document["revision"],
              "Markdown changed before explicit retry")
        return snapshot

    async def close_old_attempt(self, old, gate, report):
        async def closed():
            return old.close_ns

        async def late_final():
            return old.final_at_ns

        await until(closed, "revocation did not close the old WebSocket", seconds=5)
        gate.set()
        await until(late_final, "fixture did not attempt the old final after closure", seconds=3)
        check(old.final_sent == 0, "old final reached a WebSocket after revocation")
        report["oldSocketClosed"] = True
        report["oldFinalReachedOpenSocket"] = False

    async def retry_and_reconcile(self, before, original, old, target, text, report):
        gate = asyncio.Event()
        index = len(self.replay.attempts)
        skipped = await self.snapshot()
        self.replay.plans.append(Plan(text, duplicate_final=True, gate=gate))
        try:
            await self.android.tap(target)
            retry = await self.verify_retry(skipped, original, old, await self.attempt(index))
        finally:
            gate.set()

        after = await self.committed(before, 1)
        rows = reconcile(before, after, [(retry["id"], original["format_intent"], text)], report)
        check(len(rows) == 2 and rows[0]["id"] == original["id"] and rows[0]["status"] == "SKIPPED",
              "explicit retry changed the original failed reservation")

        async def completion_events():
            events = await read_log(self.android, {original["id"], retry["id"]})
            if any(event.operation_id == retry["id"] and event.kind == "completion-requested" for event in events):
                return events
            return None

        events = await until(completion_events, "completion request marker is missing", seconds=4, period=0.15)
        check(not any(event.operation_id == original["id"] and event.kind in ("commit-readback", "completion-requested")
                      for event in events), "skipped original emitted write or completion telemetry")
        readback = only(events, retry["id"], "commit-readback")
        cue = only(events, retry["id"], "completion-requested")
        check(readback.line < cue.line, "completion request preceded SQLite commit read-back")
        report["completionRequestsAfterReadback"] = 1
        report["retryUploadedSealedAudio"] = True
        await self.voice_settings("service_authorized", clear=True)
        report["settingsStayedOpenAfterRetry"] = True
        return after

    async def microphone(self, before, report):
        await self.settings()
        await self.ui("microphone_section", "microphone_ready")
        await self.android.tap(await self.ui(click="close_settings"))
        gate = asyncio.Event()
        original, old = await self.sealed_recording(before, "h2", gate)
        check(old.close_ns is None, "initial WebSocket closed before microphone revocation")
        try:
            await self.android.shell("pm", "revoke", "--user", "0", PACKAGE, MICROPHONE)
            await self.android.start()
            await self.close_old_attempt(old, gate, report)
            await self.failed_recording(before, original, "restarted", report)
            self.verify_clean_home(await self.ui("record"))
            await self.settings()
            await self.ui("microphone_section", "microphone_denied", scroll=True)
            await self.voice_settings("service_authorized")
            await self.saved("policy-microphone-revoked")
            await self.android.tap(await self.ui(click="voice_section"))
            actions = await self.recovery_panel(original["seq"], "restart")
            await self.saved("policy-microphone-pending")
            after = await self.retry_and_reconcile(before, original, old, actions["retry"], "麦克风恢复核对", report)
            report["retryCommittedWhileMicrophoneDenied"] = True
        finally:
            await self.android.shell("pm", "grant", "--user", "0", PACKAGE, MICROPHONE)

        await self.android.force_stop()
        await self.android.start()
        await self.settings()
        await self.ui("microphone_section", "microphone_ready")
        await self.android.tap(await self.ui(click="close_settings"))
        report["microphoneRestored"] = True
        return after

    async def asr(self, before, report):
        gate = asyncio.Event()
        original, old = await self.sealed_recording(before, "plain", gate)
        await self.android.tap(await self.ui("recognizing", click="settings", seconds=4))
        toggle = await self.ui("service_section", "service_authorized", click="authorize", seconds=4, scroll=True)
        check(old.close_ns is None, "initial WebSocket closed before ASR authorization was revoked")
        connections = self.replay.connections
        await self.android.tap(toggle)
        await self.close_old_attempt(old, gate, report)
        revoked = await self.failed_recording(before, original, "authorization", report)
        endpoint = before.settings["endpoint"]
        check(revoked.settings.get("authorized") is False and revoked.settings.get("endpoint") == endpoint,
              "ASR revocation did not retain the original service address")

        sequence = original["seq"]
        await self.voice_settings("service_unauthorized")
        await self.android.tap(await self.ui(click="close_settings"))
        self.verify_home(await self.ui("record"))
        await self.settings()
        await self.recovery_panel(sequence, "service_unauthorized", step="retry_requires_authorization")
        await self.saved("policy-asr-revoked")
        report["relayConnectionsWhileUnauthorized"] = self.replay.connections - connections
        check(self.replay.connections == connections, "relay connection opened while ASR was unauthorized")

        try:
            await self.set_alternate_address(endpoint)
            alternate = await self.snapshot(lambda current: current.settings.get("endpoint") == ALTERNATE_ENDPOINT)
            check(alternate.settings.get("authorized") is False, "changed ASR endpoint inherited authorization")
            await self.voice_settings("service_unauthorized")
            await self.android.tap(await self.ui(click="authorize", scroll=True))
            await self.voice_settings("service_authorized")
            await self.android.tap(await self.ui(click="voice_section"))
            await self.recovery_panel(sequence, "route_changed", step="retry_requires_original_route")
            moved, = new_rows(before, await self.snapshot())
            self.verify_identity(original, moved, report)
            check(moved["status"] == "SKIPPED" and moved["attempt_id"] == original["attempt_id"],
                  "ASR address change replayed or discarded the sealed recording")
            report["retryBlockedAfterAddressChange"] = True
            await self.saved("policy-asr-address-changed")
        finally:
            if (await self.snapshot()).settings.get("endpoint") == ALTERNATE_ENDPOINT:
                await self.android.force_stop()
                await self.android.start()
                await self.settings()
                await self.android.tap(await self.ui(click="change_address", scroll=True))
                await self.android.tap(await self.ui(click="fill_test_address", scroll=True))
                await self.android.tap(await self.ui(click="apply_address", seconds=16, scroll=True))
                await self.snapshot(lambda current: current.settings.get("endpoint") == endpoint)

        await self.voice_settings("service_unauthorized")
        await self.android.tap(await self.ui(click="authorize", scroll=True))

        authorized = await self.snapshot(lambda current: current.settings.get("authorized") is True)
        check(authorized.settings.get("endpoint") == endpoint and authorized.settings.get("lang") == before.settings["lang"],
              "ASR reauthorization changed the sealed recording route")
        await self.voice_settings("service_authorized")
        await self.android.tap(await self.ui(click="voice_section"))
        actions = await self.recovery_panel(sequence, "recognition_incomplete")
        await self.saved("policy-asr-reauthorized")
        report["relayConnectionsAfterReauthorizationBeforeRetry"] = self.replay.connections - connections
        check(self.replay.connections == connections, "ASR reauthorization automatically replayed the original")
        return await self.retry_and_reconcile(before, original, old, actions["retry"], "语音授权恢复核对", report)


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", choices=("all", "microphone", "asr"), default="all")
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
    parser.add_argument("--labels", type=Path, help="JSON overrides for acceptance.py selectors")
    audio = parser.add_mutually_exclusive_group()
    audio.add_argument("--audio-wav", type=Path, help="synthetic audio played via macOS afplay")
    audio.add_argument("--audio-command", help="trusted local playback argv, run without a shell")
    parser.add_argument("--private-frames", type=Path, help="new private directory for opt-in screenshots")
    parser.add_argument("--out", type=Path, required=True, help="new path for redacted JSON evidence")
    args = parser.parse_args()
    if args.allow_replace and not args.apk or args.apk and not args.apk.is_file():
        parser.error("invalid APK flags")
    if not 300 <= args.hold_ms <= 10000:
        parser.error("--hold-ms must be between 300 and 10000")
    if args.audio_wav and (not args.audio_wav.is_file() or not shutil.which("afplay")):
        parser.error("--audio-wav requires a readable WAV and afplay")
    if args.audio_command is not None:
        try:
            if not shlex.split(args.audio_command):
                raise ValueError
        except ValueError:
            parser.error("--audio-command requires nonempty, valid argv")
    args.scenario = "policy"
    return args


async def run(args, report):
    android = Android(args.adb, args.serial)
    replay = PolicyReplay()
    suite = PolicySuite(args, android, replay, report)
    checks = ("microphone", "asr") if args.check == "all" else (args.check,)
    try:
        await android.preflight(args)
        async with replay.listener() as listener:
            port = listener.sockets[0].getsockname()[1]
            async with android.reverse(port):
                before = await suite.setup()
                try:
                    for name in checks:
                        result = report["checks"][name] = dict(passed=False)
                        before = await getattr(suite, name)(before, result)
                        result["passed"] = True
                finally:
                    for plan in (*replay.plans, *(item.plan for item in replay.attempts)):
                        if plan.gate is not None:
                            plan.gate.set()
                check(replay.connections == len(replay.attempts) == 2 * len(checks)
                      and not replay.plans and not replay.unexpected and not replay.invalid,
                      "unexpected, missing, or invalid relay connections")
    finally:
        suite.timing()
        report["relayConnections"] = replay.connections


def main():
    args = parse_args()
    report = dict(scenario=args.scenario, selectedCheck=args.check, deviceKind=args.device_kind, package=PACKAGE,
                  captureInput="host-speaker" if args.audio_wav or args.audio_command else "operator-or-emulator-mic",
                  checks={}, passed=False)
    with args.out.open("x", encoding="utf-8") as output:
        try:
            if args.private_frames:
                args.private_frames.mkdir(mode=0o700)
            asyncio.run(run(args, report))
            report["passed"] = True
        except CheckFailed as error:
            report["failure"] = str(error)
        except (OSError, sqlite3.Error, ValueError, KeyboardInterrupt) as error:
            report["failure"] = type(error).__name__
        json.dump(report, output, ensure_ascii=False, indent=2)
        output.write("\n")
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
