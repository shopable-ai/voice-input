#!/usr/bin/env python3
"""Check physical Android capture and ordered Markdown writes against an operator-configured WSS route."""

import argparse
import asyncio
from contextlib import suppress
from dataclasses import dataclass
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess

from acceptance import Suite, display_density
from android import Android, CheckFailed, PACKAGE, check
from journal import new_rows, utf16_length
from telemetry import RECOVERY_REASONS, read_log
from wss_evidence import (UUID, align_rows, attempt_ids, mark_failure, ms, normalize, read_references,
                          read_relay, relay_evidence, score_text, stage_summary)


WSS = re.compile(
    r"wss://(\[[a-f\d:.]+\]|[a-z\d.-]+)(?::(\d{1,5}))?(/[a-z\d._~!$&'()*+,;=:@/%-]*)?",
    re.IGNORECASE | re.ASCII,
)
GESTURE = Path(__file__).resolve().parents[4] / "packages/voice-input-core/gesture.js"
RENDER = """
const fs = require('node:fs');
const {renderAppend} = require(process.argv[1]);
let {body, segments} = JSON.parse(fs.readFileSync(0, 'utf8'));
const insertions = segments.map(([format, text]) => {
  const inserted = renderAppend(body, format, text);
  body += inserted;
  return inserted;
});
process.stdout.write(JSON.stringify(insertions));
"""


@dataclass(frozen=True)
class Segment:
    format: str
    hold_ms: int
    wav: Path | None


def canonical_wss(value):
    match = WSS.fullmatch(value.strip())
    if match:
        host, port_text, path = match.groups()
        port = int(port_text) if port_text else 443
        path = path or "/"
        if 0 < port <= 65535 and not re.search(r"%(?![a-fA-F0-9]{2})", path):
            authority = host.lower() + ("" if port == 443 else f":{port}")
            return f"wss://{authority}{path}"
    raise argparse.ArgumentTypeError("use a native WSS URL without credentials, query, or fragment")


def coordinates(value):
    match = re.fullmatch(r"(\d+),(\d+)", value)
    if not match:
        raise argparse.ArgumentTypeError("use nonnegative X,Y coordinates")
    return tuple(map(int, match.groups()))


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", required=True, help="ADB serial of the isolated physical device")
    parser.add_argument("--adb", default="adb")
    route = parser.add_mutually_exclusive_group(required=True)
    route.add_argument("--wss-url", type=canonical_wss, help="WSS URL to verify or configure in the isolated app")
    route.add_argument("--use-authorized-route", action="store_true", help="reuse the isolated app's saved WSS route")
    parser.add_argument("--configure", action="store_true", help="apply and authorize the URL through the App settings")
    schedule = parser.add_mutually_exclusive_group(required=True)
    schedule.add_argument("--segment", action="append", nargs=3, metavar=("FORMAT", "HOLD_MS", "WAV"),
                        help="repeat 2–20 times, WAV '-' for live speech")
    schedule.add_argument("--schedule", type=Path, help="private JSON schedule from make_acoustic_corpus.py")
    parser.add_argument("--gap-ms", type=int, default=400, help="additional pause after each gesture (default 400 ms)")
    parser.add_argument("--sequential", action="store_true", help="smoke-test without requiring overlapping recognition")
    parser.add_argument("--record", type=coordinates, help="override the recording start coordinates")
    parser.add_argument("--h2", type=coordinates, help="override the H2 release coordinates")
    parser.add_argument("--check-recognizing-ui", action="store_true",
                        help="check the caption after the first release, before recording the next segment")
    parser.add_argument("--expected-raw-sha256", action="append", default=[], metavar="SHA256",
                        help="optional SHA-256 of exact UTF-8 recognition text, once per segment in capture order")
    parser.add_argument("--references-json", type=Path, help="private UTF-8 JSON array with one reference per segment")
    parser.add_argument("--require-reference-match", action="store_true",
                        help="require every transcript to match its normalized reference")
    parser.add_argument("--relay-trace", type=Path, help="private relay JSONL, matched by Android attempt UUID")
    parser.add_argument("--apk", type=Path, help="read-only local APK for comparison with the installed base APK")
    parser.add_argument("--build-sha", help="source commit SHA recorded by the build operator (40 or 64 hex digits)")
    parser.add_argument("--limit", type=int, help="run the first 2–20 entries of a schedule")
    parser.add_argument("--out", type=Path, required=True, help="new path for redacted JSON")
    args = parser.parse_args(argv)
    if args.configure and args.use_authorized_route:
        parser.error("--configure requires an explicit WSS route")
    if args.require_reference_match and not args.references_json:
        parser.error("--require-reference-match requires references")
    if args.limit is not None and (not args.schedule or not 2 <= args.limit <= 20):
        parser.error("--limit requires a schedule and a limit between 2 and 20")
    if args.schedule:
        from wss_evidence import private_input
        try:
            with private_input(args.schedule) as file:
                schedule_bytes = file.read(65537)
            check(len(schedule_bytes) <= 65536, "schedule is too large")
            args.segment = json.loads(schedule_bytes)
            check(isinstance(args.segment, list), "schedule must be an array")
        except (OSError, ValueError, CheckFailed):
            parser.error("could not read a private JSON schedule")
    args.reference_count = len(args.segment)
    if args.limit is not None:
        args.segment = args.segment[:args.limit]
    if not 2 <= len(args.segment) <= 20 or any(not isinstance(fields, (list, tuple)) or len(fields) != 3
            or not all(isinstance(field, str) for field in fields) for fields in args.segment):
        parser.error("schedule 2–20 segments with a format, duration, and WAV or '-' for live speech")
    formats = {fields[0] for fields in args.segment}
    if not formats <= {"plain", "h2", "h4", "recenter"}:
        parser.error("formats are plain, h2, h4, or recenter")
    segments = []
    for fmt, duration, wav_text in args.segment:
        if not re.fullmatch(r"[0-9]{1,5}", duration) or not 300 <= int(duration) <= 59000:
            parser.error("each hold must be between 300 and 59000 ms")
        parent = args.schedule.parent if args.schedule else Path.cwd()
        wav = None if wav_text == "-" else (parent / wav_text).resolve()
        if wav is not None and (not wav.is_file() or not shutil.which("afplay")):
            parser.error("WAV playback requires a local file and afplay")
        segments.append(Segment(fmt, int(duration), wav))
    if not 0 <= args.gap_ms <= 10000:
        parser.error("--gap-ms must be between 0 and 10000")
    if args.expected_raw_sha256 and (len(args.expected_raw_sha256) != len(segments) or any(
            not re.fullmatch(r"[0-9a-fA-F]{64}", digest) for digest in args.expected_raw_sha256)):
        parser.error("supply one valid --expected-raw-sha256 per segment")
    if args.build_sha and not re.fullmatch(r"[0-9a-fA-F]{40}|[0-9a-fA-F]{64}", args.build_sha):
        parser.error("--build-sha must be a full Git SHA")
    args.expected_raw_sha256 = [digest.lower() for digest in args.expected_raw_sha256]
    args.segments = segments
    return args


def route_failure(snapshot, endpoint):
    try:
        actual = canonical_wss(snapshot.settings.get("endpoint", ""))
    except (argparse.ArgumentTypeError, AttributeError):
        actual = None
    if not snapshot.settings.get("endpoint"):
        return "unconfigured"
    if actual != endpoint:
        return "address-mismatch"
    if snapshot.settings.get("authorized") is not True:
        return "unauthorized"
    if snapshot.settings.get("lang") != "zh":
        return "language-mismatch"
    return None


def parse_package_info(raw):
    version_code = re.search(r"(?m)^\s*versionCode=(\d{1,20})(?:\s|$)", raw)
    version_name = re.search(r"(?m)^\s*versionName=([A-Za-z0-9._+\-]{1,80})[ \t]*$", raw)
    granted = re.search(r"(?m)^\s*android\.permission\.RECORD_AUDIO: granted=(true|false)\b", raw)
    return dict(versionCode=int(version_code[1]) if version_code else None,
                versionName=version_name[1] if version_name else None,
                microphoneGranted=granted[1] == "true" if granted else None)


async def installed_metadata(android, report, apk):
    package, android_release, android_sdk = await asyncio.gather(
        android.shell("dumpsys", "package", PACKAGE), android.shell("getprop", "ro.build.version.release"),
        android.shell("getprop", "ro.build.version.sdk"),
    )
    report.update(parse_package_info(package))
    report["androidRelease"] = android_release if re.fullmatch(r"[0-9]+(?:\.[0-9]+){0,4}", android_release) else None
    report["androidApi"] = int(android_sdk) if re.fullmatch(r"\d{1,4}", android_sdk) else None
    paths = await android.apk_paths()
    output = await android.shell("sha256sum", *paths, timeout=60)
    digests = dict((path, digest) for line in output.splitlines()
                   if (match := re.fullmatch(r"([a-f0-9]{64})\s+(\S+)", line))
                   for digest, path in [match.groups()])
    check(all(path in digests for path in paths), "installed APK SHA-256 unavailable")
    report["installedBaseApkSha256"] = digests[paths[0]]
    report["installedSplitApkSha256"] = [digests[path] for path in paths[1:]]
    if apk is not None:
        with apk.open("rb") as file:
            local = sha256()
            while block := file.read(1024 * 1024):
                local.update(block)
        report["localApkSha256"] = local.hexdigest()
        report["localApkMatchesInstalledBase"] = local.hexdigest() == digests[paths[0]]
        check(report["localApkMatchesInstalledBase"], "local and installed APK differ")


async def configure_route(suite, before, endpoint):
    android = suite.android
    await android.tap(await suite.ui(click="settings"))
    await suite.voice_settings("service_authorized" if before.settings.get("authorized") else
                               "service_unauthorized" if before.settings.get("endpoint") else "service_unconfigured",
                               clear=True)
    if before.settings.get("endpoint") != endpoint:
        tree = await suite.ui("service_section")
        if tree.find(suite.labels["address_field"], label=True, substring=True) is None:
            await android.tap(await suite.ui(click="change_address", scroll=True))
        tree = await suite.ui("address_field", scroll=True)
        fields = [node for node in tree.nodes if node.get("class") == "android.widget.EditText"]
        check(len(fields) == 1, "could not find the WSS address input")
        field, = fields
        await android.tap(tree.center(field))
        await asyncio.sleep(0.65)
        old = before.settings.get("endpoint", "")
        if old:
            await android.shell("input", "keyevent", "KEYCODE_MOVE_END", *(["KEYCODE_DEL"] * len(old)))
        # Pace hardware-key injection so Android can settle each controlled TextInput update.
        for offset in range(0, len(endpoint), 4):
            await android.shell("input", "text", shlex.quote(endpoint[offset:offset + 4]))
            await asyncio.sleep(0.20)
        tree = await android.ui()
        check(any(node.get("class") == "android.widget.EditText" and node.get("text") == endpoint for node in tree.nodes),
              "Android keyboard altered the WSS address")
        if "mInputShown=true" in await android.shell("dumpsys", "input_method"):
            await android.shell("input", "keyevent", "KEYCODE_BACK")
        await android.tap(await suite.ui(click="apply_address", scroll=True, seconds=16))
        await suite.voice_settings("service_unauthorized")
    if not (await suite.snapshot()).settings.get("authorized"):
        await android.tap(await suite.ui(click="authorize", scroll=True))
    await suite.voice_settings("service_authorized")
    await android.tap(await suite.ui(click="close_settings"))
    return await suite.snapshot(lambda snapshot: snapshot.settings.get("endpoint") == endpoint
                                and snapshot.settings.get("authorized") is True)


async def capture_schedule(suite, segments, gap_ms, results, starts, offset=0):
    # Keep adjacent gestures on the device clock. Per-segment adb and UI-tree
    # round trips can otherwise exceed a normal, sub-second model response.
    script = ['set -e']
    x, y = suite.record
    for index, segment in enumerate(segments, offset + 1):
        end_x, end_y = {"h2": suite.h2, "h4": suite.h4}.get(segment.format, suite.record)
        script.extend(('started=$(date +%s%N)', f'input motionevent DOWN {x} {y}', f'echo recording-{index} "$started"'))
        if segment.format in ('h2', 'h4'):
            script.extend(('sleep 0.15', f'input motionevent MOVE {end_x} {end_y}'))
        if segment.format == 'recenter':
            script.extend(('sleep 0.1', f'input motionevent MOVE {suite.h2[0]} {suite.h2[1]}',
                           'sleep 0.1', f'input motionevent MOVE {x} {y}'))
        lead_ms = 200 if segment.format == 'recenter' else 150 if segment.format in ('h2', 'h4') else 0
        script.extend((f'sleep {(segment.hold_ms - lead_ms) / 1000:.3f}', f'input motionevent UP {end_x} {end_y}',
                       f'echo released-{index}'))
        if index < offset + len(segments):
            script.append(f'sleep {gap_ms / 1000:.3f}')
    await suite.android.foreground()
    command = await asyncio.create_subprocess_exec(*suite.android.prefix, 'shell', '; '.join(script),
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
    player = None
    try:
        for index, segment in enumerate(segments, offset + 1):
            result = results[index - 1]
            marker = await asyncio.wait_for(command.stdout.readline(), gap_ms / 1000 + 10)
            start = re.fullmatch(rb'recording-%d (\d{19})' % index, marker.strip())
            check(start, 'missing on-device gesture marker')
            starts[index - 1] = int(start[1])
            result['gestureStarted'] = True
            source = 'live speech' if segment.wav is None else 'host playback'
            print(f'Segment {index}/{len(results)} · {segment.format} · {source}', flush=True)
            if segment.wav is not None:
                try:
                    player = await asyncio.create_subprocess_exec('afplay', str(segment.wav),
                        stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
                except OSError:
                    mark_failure(result, 'playback', 'start-failed')
            release = await asyncio.wait_for(command.stdout.readline(), segment.hold_ms / 1000 + 10)
            check(release.strip() == f'released-{index}'.encode(), 'missing on-device release marker')
            result['gestureReleased'] = True
            if player is not None:
                if player.returncode is None:
                    mark_failure(result, 'playback', 'still-playing-at-release')
                    with suppress(ProcessLookupError):
                        player.terminate()
                elif player.returncode != 0:
                    mark_failure(result, 'playback', 'nonzero-exit')
                await player.wait()
                player = None
        check(await asyncio.wait_for(command.wait(), 10) == 0, 'on-device gesture schedule failed')
    finally:
        for running in (command, player):
            if running is not None and running.returncode is None:
                with suppress(ProcessLookupError):
                    running.terminate()
                await running.wait()


def render_insertions(body, segments):
    process = subprocess.run(
        ("node", "-e", RENDER, str(GESTURE)), input=json.dumps(dict(body=body, segments=segments)).encode(),
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=10, check=False,
    )
    check(process.returncode == 0, "Markdown renderer rejected the SQLite snapshots")
    return json.loads(process.stdout)


def verify_markdown(before, after, writes, report):
    body = before.document["body"]
    inputs = [("plain" if segment.format == "recenter" else segment.format, row["raw_text"])
              for row, segment, _, _ in writes]
    check(all(isinstance(raw, str) and raw.strip() for _, raw in inputs), "SQLite raw recognition text is empty")
    insertions = render_insertions(body, inputs)
    for index, ((row, _, result, digest), (fmt, raw), inserted) in enumerate(zip(writes, inputs, insertions, strict=True)):
        start = utf16_length(body)
        body += inserted
        result["formatMatches"] = row["written_format"] == fmt
        result["insertedSha256Matches"] = row["inserted_hash"] == sha256(inserted.encode()).hexdigest()
        result["writeMatches"] = (row["kind"] == "APPEND" and result["formatMatches"]
                                  and result["insertedSha256Matches"] and row["inserted_text"] == inserted
                                  and row["range_start"] == start and row["range_end"] == utf16_length(body)
                                  and row["applied_revision"] == before.document["revision"] + index + 1)
        if digest:
            result["expectedRawSha256Matches"] = sha256(raw.encode()).hexdigest() == digest
    report["sqlite"]["markdownMatches"] = body == after.document["body"]
    report["sqlite"]["revisionMatches"] = after.document["revision"] == before.document["revision"] + len(writes)
    check(report["sqlite"]["markdownMatches"] and report["sqlite"]["revisionMatches"]
          and all(item["writeMatches"] for _, _, item, _ in writes), "ordered Markdown, revision, format, range or digest differs")
    check(all(item.get("expectedRawSha256Matches", True) for _, _, item, _ in writes), "reference recognition digest differs")


def summarize_telemetry(rows, events, report):
    markers = {}
    for event in events:
        markers.setdefault((event.operation_id, event.kind), []).append(event)

    def single(row, kind):
        found = markers.get((row["id"], kind), [])
        return found[0] if len(found) == 1 else None

    def ordered(*items):
        return all(a.line < b.line and a.epoch_ns <= b.epoch_ns for a, b in zip(items, items[1:]))

    prior_first = prior_release = prior_final = None
    tokens = set()
    final_lines = []
    overlap_count = completion_count = 0
    for row, result in zip(rows, report["segments"]):
        if row is None:
            prior_first = prior_release = prior_final = None
            continue
        first, release, final, readback, completion = (
            single(row, kind) for kind in ("first", "release", "final-accepted", "commit-readback", "completion-requested")
        )
        if first and release:
            result["androidFirstPcmSamples"] = first.samples
            result["androidReleasedPcmSamples"] = release.samples
            result["androidFirstPcmToMicReleaseMs"] = release.elapsed_ms - first.elapsed_ms
        if release and final:
            result["micReleaseToFinalAcceptedMs"] = ms(final.epoch_ns - release.epoch_ns)
        if final and readback and completion:
            result["finalAcceptedToCommitReadbackMs"] = ms(readback.epoch_ns - final.epoch_ns)
            result["completionAfterCommitReadback"] = ordered(final, readback, completion)
            completion_count += result["completionAfterCommitReadback"]
        valid_capture = bool(first and release and first.elapsed_ms < release.elapsed_ms
                             and 0 < first.samples <= release.samples and release.samples >= 320)
        result["uniqueFinalAttempt"] = bool(final and isinstance(final.attempt_id, str)
                                            and UUID.fullmatch(final.attempt_id) and final.attempt_id not in tokens
                                            and (row["attempt_id"] is None or final.attempt_id == row["attempt_id"]))
        if final:
            final_lines.append(final.line)
            if isinstance(final.attempt_id, str):
                tokens.add(final.attempt_id)
        result["finalPcmCoverageMatches"] = bool(valid_capture and final and type(final.samples) is int
                                                 and final.samples == release.samples and ordered(first, release, final))
        result["attemptFailedMarkers"] = len(markers.get((row["id"], "attempt-failed"), []))
        stop, partial, caption = (single(row, kind) for kind in ("stop-sent", "first-partial", "partial-ui-accepted"))
        result["finalAccepted"] = final is not None
        result["stageRelativeMs"] = {
            event.kind: ms(event.epoch_ns - first.epoch_ns)
            for kind in ("capture-requested", "attempt-started", "socket-open", "first", "first-partial", "partial-ui-accepted",
                         "release", "stop-sent", "final-accepted", "commit-readback", "completion-requested", "attempt-failed")
            if first and (event := single(row, kind)) is not None
        }
        if stop:
            result["stopFrameSent"] = True
            result["stopPcmSamples"] = stop.samples
        if partial:
            result["partialBeforeMicRelease"] = bool(release and ordered(partial, release))
        if caption or single(row, "socket-open"):
            result["captionUsable"] = bool(caption and release and ordered(caption, release))
        if prior_release and prior_first and first:
            gap = first.elapsed_ms - prior_release.elapsed_ms
            result["previousMicReleaseToAndroidFirstPcmMs"] = gap
            result["afterPreviousMicRelease"] = gap >= 0 and ordered(prior_first, prior_release, first)
            if prior_final:
                lead = prior_final.epoch_ns - first.epoch_ns
                result["androidFirstPcmLeadOverPreviousFinalMs"] = ms(lead)
                overlap = result["afterPreviousMicRelease"] and lead > 0 and ordered(first, prior_final)
                result["androidFirstPcmBeforePreviousFinalAccepted"] = overlap
                overlap_count += overlap
        prior_first, prior_release, prior_final = first, release, final
    if len(final_lines) == len(report["segments"]):
        report["finalsAcceptedInCaptureOrder"] = sorted(final_lines) == final_lines
    report["overlappingAdjacentPairs"] = overlap_count
    report["adjacentPairsScheduled"] = len(report["segments"]) - 1
    report["completionRequestsAfterReadback"] = completion_count


async def run(args, report):
    android = Android(args.adb, args.serial)
    # Reuse the gesture and Expo SQLite reader. Pass no APK to preflight.
    apk = args.apk
    args.apk = args.labels = args.audio_command = None
    args.device_kind = "physical"
    suite = Suite(args, android, None, report)
    check(shutil.which("node") is not None, "node is required to verify the Markdown renderer")
    await android.preflight(args)
    await installed_metadata(android, report, apk)
    await android.foreground()
    report["foregroundConfirmed"] = True
    before = await suite.snapshot()
    pending = sum(row["status"] == "PENDING" for row in before.operations)
    if pending:
        report["preflightFailure"] = "pending-recordings"
        report["existingPendingCount"] = pending
        check(False, "isolated profile has pending recordings")
    if args.configure:
        before = await configure_route(suite, before, args.wss_url)
    endpoint = args.wss_url
    if args.use_authorized_route:
        try:
            endpoint = canonical_wss(before.settings.get("endpoint") or "")
        except argparse.ArgumentTypeError:
            pass
    route_issue = route_failure(before, endpoint)
    if endpoint is None and route_issue is None:
        route_issue = "invalid-wss"
    if route_issue:
        report["preflightFailure"] = route_issue
        check(False, "WSS route preflight failed")
    report["authorizedWssSettingsMatch"] = True
    if report["microphoneGranted"] is not True:
        report["preflightFailure"] = "microphone-permission"
        check(False, "isolated microphone permission not granted")
    references = read_references(args.references_json, args.reference_count)[:len(args.segments)] if args.references_json else None
    normalized_references = [normalize(value) for value in references] if references else []
    report["referencesProvided"] = references is not None
    if suite.record is None:
        tree = await suite.ui("record")
        suite.record = tree.center(tree.find(suite.labels["record"]))
    density = display_density(await android.shell("wm", "density"))
    if suite.h2 is None:
        suite.h2 = (suite.record[0] - round(50 * density / 160), suite.record[1])
    suite.h4 = (suite.record[0] + round(90 * density / 160), suite.record[1])
    check(suite.h2[0] >= 0, "computed H2 point is off-screen, set --record/--h2")

    starts = [None] * len(args.segments)
    schedule_failed = False
    try:
        if args.check_recognizing_ui:
            await capture_schedule(suite, args.segments[:1], args.gap_ms, report["segments"], starts)
            with suppress(CheckFailed):
                await suite.ui("recognizing", seconds=1)
                report["recognizingCaptionSeen"] = True
            report.setdefault("recognizingCaptionSeen", False)
            await capture_schedule(suite, args.segments[1:], args.gap_ms, report["segments"], starts, offset=1)
        else:
            await capture_schedule(suite, args.segments, args.gap_ms, report["segments"], starts)
    except (CheckFailed, TimeoutError):
        schedule_failed = True

    latest = None

    def settled(snapshot):
        nonlocal latest
        rows = new_rows(before, snapshot)
        latest = snapshot
        failed = any(row["state"] in {"failed", "missing"} or row["status"] == "SKIPPED" for row in rows)
        return len(rows) >= len(args.segments) and all(
            row["status"] != "PENDING" or failed and row["state"] in {"ready", "failed", "missing"} for row in rows
        )

    try:
        after = await suite.snapshot(settled)
    except CheckFailed:
        if latest is None:
            raise
        after = latest
    check(route_failure(after, endpoint) is None, "WSS route changed during capture")
    rows = new_rows(before, after)
    committed = [row for row in rows if row["status"] == "COMMITTED"]
    events = await read_log(android, {row["id"] for row in rows})
    by_operation = {row["id"]: [event for event in events if event.operation_id == row["id"]] for row in rows}
    slots = align_rows(rows, by_operation, starts)
    tokens = {row["id"]: attempt_ids(row, by_operation[row["id"]]) for row in rows}
    relay = read_relay(args.relay_trace, {token for values in tokens.values() for token in values}) if args.relay_trace else {}
    summarize_telemetry(slots, events, report)
    matched_ids = {row["id"] for row in slots if row is not None}
    report["sqlite"] = dict(operationCount=len(rows), markdownWrites=len(committed),
                            duplicateWrites=len(committed) - len({row["id"] for row in committed}),
                            missingWrites=len(args.segments) - sum(row["id"] in matched_ids for row in committed),
                            extraWrites=sum(row["id"] not in matched_ids for row in committed))
    writes = []
    for index, (row, result) in enumerate(zip(slots, report["segments"])):
        if row is None:
            mark_failure(result, "capture", "operation-unmatched" if starts[index] else "gesture-not-started")
            continue
        result["rowMatched"] = True
        if UUID.fullmatch(row["id"]):
            result["operationId"] = row["id"]
        result["committed"] = row["status"] == "COMMITTED"
        raw = row["raw_text"] or row["retained_final_text"]
        result["nonemptyFinal"] = bool(isinstance(raw, str) and raw.strip())
        result["savedAudio"] = bool(row["sealed_at"] and row["bytes"] and row["audio_hash"])
        if row["reason"] in RECOVERY_REASONS:
            result["recoveryReason"] = row["reason"]
        attempts = []
        for token in tokens[row["id"]]:
            attempt = {"attemptId": token}
            if reason := next((event.reason for event in by_operation[row["id"]]
                               if event.attempt_id == token and event.reason), None):
                attempt["reason"] = reason
            if token in relay:
                attempt["relay"] = relay_evidence(relay[token], result.get("androidReleasedPcmSamples"))
            attempts.append(attempt)
        result["attempts"] = attempts
        if not result.get("androidFirstPcmSamples"):
            mark_failure(result, "microphone", result.get("recoveryReason", "first-pcm-missing"))
        elif not result.get("finalAccepted"):
            forwarded_hello = any("hello_forwarded" in a.get("relay", {}).get("markers", {}) for a in attempts)
            stop_sent = result.get("stopFrameSent") or any(
                "stop_forwarded" in a.get("relay", {}).get("markers", {}) for a in attempts)
            stage = "recognition" if stop_sent else "transport" if not forwarded_hello else "stop-frame"
            mark_failure(result, stage, result.get("recoveryReason", "final-not-observed"))
        elif not result["nonemptyFinal"] and result.get("recoveryReason") in {"no-speech", "recognition"}:
            mark_failure(result, "recognition", result["recoveryReason"])
        elif not result["committed"]:
            mark_failure(result, "sqlite", result.get("recoveryReason", "ordered-write-pending"))
        if references and result["nonemptyFinal"]:
            result["accuracy"] = score_text(references[index], raw)
            normalized = normalize(raw)
            result["matchesOnlyDifferentReference"] = (normalized != normalized_references[index]
                and normalized in normalized_references)
        if result["committed"]:
            digest = args.expected_raw_sha256[index] if args.expected_raw_sha256 else None
            writes.append((row, args.segments[index], result, digest))
    verify_markdown(before, after, writes, report)
    check(not schedule_failed, "capture schedule failed")
    check(len(rows) == len(committed) == len(args.segments) and report["sqlite"]["duplicateWrites"] == 0
          and [row["seq"] for row in rows] == list(range(before.document["next_seq"], after.document["next_seq"])),
          "SQLite did not commit exactly one operation per scheduled recording in capture order")
    check(all(row is not None for row in slots), "could not match all scheduled segments to independent operations")
    if args.require_reference_match:
        check(all(item.get("accuracy", {}).get("normalizedSha256Matches") for item in report["segments"]),
              "transcript differs from the normalized reference")
    check(all(item.get("finalPcmCoverageMatches") and item.get("uniqueFinalAttempt") and not item["attemptFailedMarkers"]
              and item.get("completionAfterCommitReadback") for item in report["segments"]),
          "missing or inconsistent Android PCM, accepted-final, or completion telemetry")
    check(all(item.get("afterPreviousMicRelease") for item in report["segments"][1:]),
          "recording order differs from Android microphone release order")
    if not args.sequential:
        check(report["overlappingAdjacentPairs"] > 0, "Android first PCM did not precede a previous accepted final")
    check(report.get("recognizingCaptionSeen", True), "recognizing caption was not observed")


def main(argv=None):
    args = parse_args(argv)
    report = dict(scenario="physical-android-trusted-wss", package=PACKAGE, passed=False,
                  platform="android", sourceBuildSha=args.build_sha, gapMs=args.gap_ms, requiresOverlap=not args.sequential,
                  segments=[dict(segment=index, format=item.format, holdMs=item.hold_ms,
                                 input="speech" if item.wav is None else "host-speaker")
                            for index, item in enumerate(args.segments, 1)])
    try:
        output = os.open(args.out, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except OSError:
        print("Could not create a new evidence file.")
        return 1
    with os.fdopen(output, "w", encoding="utf-8") as file:
        try:
            asyncio.run(run(args, report))
            report["passed"] = True
        except CheckFailed as error:
            report["failure"] = str(error)
        except (Exception, KeyboardInterrupt) as error:
            report["failure"] = type(error).__name__
        stage_summary(report)
        json.dump(report, file, indent=2)
        file.write("\n")
    print("PASS" if report["passed"] else "FAIL · " + report["failure"])
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
