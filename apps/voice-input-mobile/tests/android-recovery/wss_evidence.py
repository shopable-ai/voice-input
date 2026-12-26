"""Offline correlation and redaction for the physical WSS smoke test."""

from collections import defaultdict
from hashlib import sha256
import json
from math import ceil
import os
import re
import stat
import unicodedata

from android import CheckFailed, check
from telemetry import RECOVERY_REASONS


UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
RELAY_EVENTS = frozenset({
    "hello_forwarded", "first_pcm_received", "first_pcm_forwarded", "stop_received", "stop_forwarded",
    "partial_received", "partial_forwarded", "final_received", "final_forwarded", "close_observed", "closed",
})
MAX_SCORE_CHARACTERS = 2048


def ms(nanoseconds):
    return round(nanoseconds / 1_000_000, 3)


def private_input(path):
    file = path.open("rb")
    mode = os.fstat(file.fileno()).st_mode
    if not stat.S_ISREG(mode) or mode & 0o077:
        file.close()
        raise CheckFailed("input must be a private regular file")
    return file


def normalize(text):
    return "".join(char for char in unicodedata.normalize("NFKC", text).casefold()
                   if not char.isspace() and not unicodedata.category(char).startswith("P"))


def read_references(path, count):
    with private_input(path) as file:
        payload = file.read(1024 * 1024 + 1)
    check(len(payload) <= 1024 * 1024, "reference array is too large")
    references = json.loads(payload.decode("utf-8"))
    check(isinstance(references, list) and len(references) == count, "reference count differs from schedule")
    for reference in references:
        check(isinstance(reference, str) and 0 < len(normalize(reference)) <= MAX_SCORE_CHARACTERS,
              "reference text is empty or too long")
        reference.encode("utf-8")
    return references


def read_relay(path, attempt_ids):
    attempts = defaultdict(lambda: defaultdict(list))
    with private_input(path) as file:
        remaining = 32 * 1024 * 1024
        while line := file.readline(65537):
            remaining -= len(line)
            check(remaining >= 0 and len(line) <= 65536, "relay trace is too large")
            # The writer can be live. Only newline-terminated records are complete.
            if not line.endswith(b"\n"):
                break
            event = json.loads(line)
            if not isinstance(event, dict) or event.get("component") != "relay":
                continue
            attempt, kind, timestamp = (event.get(key) for key in ("attemptId", "event", "monoNs"))
            if not isinstance(attempt, str) or attempt not in attempt_ids:
                continue
            if not isinstance(kind, str) or kind not in RELAY_EVENTS:
                continue
            check(type(timestamp) is int and timestamp > 0, "invalid relay timestamp")
            safe = {"monoNs": timestamp}
            for key, maximum in (("bytes", 65 * 16000 * 2), ("frames", 65 * 16000), ("code", 4999)):
                value = event.get(key)
                if type(value) is int and 0 <= value <= maximum:
                    safe[key] = value
            if event.get("side") in ("client", "service"):
                safe["side"] = event["side"]
            attempts[attempt][kind].append(safe)
    return attempts


def score_text(reference, raw):
    expected, actual = normalize(reference), normalize(raw)
    exact = sha256(reference.encode()).digest() == sha256(raw.encode()).digest()
    result = dict(exactUtf8Sha256Matches=exact, normalizedSha256Matches=(
        sha256(expected.encode()).digest() == sha256(actual.encode()).digest()))
    if len(actual) > MAX_SCORE_CHARACTERS:
        return dict(result, scored=False, reason="transcript-too-long")
    previous = list(range(len(actual) + 1))
    for row, expected_char in enumerate(expected, 1):
        current = [row]
        for column, actual_char in enumerate(actual, 1):
            current.append(min(current[-1] + 1, previous[column] + 1,
                               previous[column - 1] + (expected_char != actual_char)))
        previous = current
    edits = previous[-1]
    return dict(result, scored=True, edits=edits, referenceCharacters=len(expected), hypothesisCharacters=len(actual),
                characterErrorRate=round(edits / len(expected), 6))


def mark_failure(result, stage, code):
    result.setdefault("firstFailure", {"stage": stage, "code": code})


def align_rows(rows, by_operation, starts):
    """Use one clock and leave ambiguous slots empty when a gesture reserved no row."""
    anchors = [(-1, -1)]
    for row_index, row in enumerate(rows):
        events = by_operation.get(row["id"], ())
        anchor = next((event for kind in ("capture-requested", "first") for event in events if event.kind == kind), None)
        if anchor is not None:
            where = next((index for index, stamp in reversed(list(enumerate(starts)))
                          if stamp is not None and stamp <= anchor.epoch_ns), None)
            if where is not None:
                anchors.append((row_index, where))
    slots = [None] * len(starts)
    anchors.append((len(rows), len(slots)))
    if any(left[1] >= right[1] for left, right in zip(anchors, anchors[1:])):
        return slots
    for (left_row, left_slot), (right_row, right_slot) in zip(anchors, anchors[1:]):
        if right_row < len(rows):
            slots[right_slot] = rows[right_row]
        if right_row - left_row == right_slot - left_slot:
            slots[left_slot + 1:right_slot] = rows[left_row + 1:right_row]
    return slots


def attempt_ids(row, events):
    tokens = []
    for token in [*(event.attempt_id for event in events), row["attempt_id"]]:
        if isinstance(token, str) and UUID.fullmatch(token) and token not in tokens:
            tokens.append(token)
    return tokens


def relay_evidence(events, released_samples):
    result = {"markers": {kind: len(found) for kind, found in events.items()}}
    times = {kind: found[0]["monoNs"] for kind, found in events.items() if found}
    if times:
        origin = min(times.values())
        result["firstMarkerRelativeMs"] = {kind: ms(stamp - origin) for kind, stamp in times.items()}
    stop = events.get("stop_forwarded", ())
    if len(stop) == 1:
        result["stopFrames"] = stop[0].get("frames")
        result["stopBytes"] = stop[0].get("bytes")
        if released_samples is not None:
            result["stopCoverageMatches"] = result["stopBytes"] == released_samples * 2
    if "stop_received" in times and "partial_forwarded" in times:
        result["partialBeforeRelayStop"] = times["partial_forwarded"] < times["stop_received"]
    if "final_forwarded" in times and "stop_forwarded" in times:
        gap = times["final_forwarded"] - times["stop_forwarded"]
        if gap >= 0:
            result["stopToFinalForwardedMs"] = ms(gap)
    close = events.get("close_observed", ())
    if close:
        result["close"] = {key: close[0][key] for key in ("side", "code") if key in close[0]}
    return result


def stage_summary(report):
    segments = report["segments"]
    scheduled = len(segments)
    attempted = [item for item in segments if item.get("gestureStarted") or item.get("rowMatched")]
    timeout_count = overload_count = 0
    for item in attempted:
        reasons = {item.get("recoveryReason"), *(attempt.get("reason") for attempt in item.get("attempts", ())) }
        overloaded = "overloaded" in reasons or any(
            attempt.get("relay", {}).get("close", {}).get("code") == 1013 for attempt in item.get("attempts", ())
        )
        relay_durations = [attempt.get("relay", {}).get("stopToFinalForwardedMs", 0)
                           for attempt in item.get("attempts", ())]
        late = max([item.get("micReleaseToFinalAcceptedMs", 0), *relay_durations]) >= 8000
        timed_out = "timeout" in reasons or late
        item["overloaded"] = overloaded
        item["timedOutOrLate"] = timed_out
        overload_count += overloaded
        timeout_count += timed_out and not overloaded
    report["outcomes"] = dict(scheduled=scheduled, attempted=len(attempted),
                              notStarted=scheduled - len(attempted),
                              finalAccepted=sum(item.get("finalAccepted", False) for item in segments),
                              nonemptyFinal=sum(item.get("nonemptyFinal", False) for item in segments),
                              committed=sum(item.get("committed", False) for item in segments),
                              captured=sum(bool(item.get("androidFirstPcmSamples")) for item in segments),
                              originalAudioRetained=sum(item.get("savedAudio", False) for item in segments),
                              captionObserved=sum(item.get("captionUsable") is not None for item in segments),
                              captionUsable=sum(item.get("captionUsable") is True for item in segments),
                              relayPartialBeforeStop=sum(any(attempt.get("relay", {}).get("partialBeforeRelayStop", False)
                                                            for attempt in item.get("attempts", ())) for item in segments))
    device_values = [item["micReleaseToFinalAcceptedMs"] for item in segments if "micReleaseToFinalAcceptedMs" in item]
    relay_values = [relay["stopToFinalForwardedMs"] for item in segments for attempt in item.get("attempts", ())
                    if (relay := attempt.get("relay", {})) and "stopToFinalForwardedMs" in relay]
    attempts = sum(len(item.get("attempts", ())) for item in segments)
    relay_attempts = sum("relay" in attempt for item in segments for attempt in item.get("attempts", ()))
    report["latency"] = {
        "micReleaseToFinalAcceptedMs": latency(device_values, scheduled),
        "relayStopToFinalForwardedMs": latency(relay_values, relay_attempts),
    }
    failed = timeout_count + overload_count
    report["budget"] = dict(p95LimitMs=6000, p99LimitMs=8000, timeoutOrOverloadRateLimit=0.01,
                            scheduled=scheduled, denominator=len(attempted), attemptTokensObserved=attempts,
                            outcomeUnknown=sum(not item.get("finalAccepted") and not item["timedOutOrLate"]
                                               and not item["overloaded"] for item in attempted),
                            timeoutOrLateWithoutOverload=timeout_count, overloaded=overload_count,
                            timeoutOrOverload=failed, observedRate=round(failed / len(attempted), 6) if attempted else None,
                            capacityValidated=False)
    if report.get("referencesProvided"):
        scores = [item["accuracy"] for item in segments if item.get("accuracy", {}).get("scored")]
        edits = sum(item["edits"] for item in scores)
        characters = sum(item["referenceCharacters"] for item in scores)
        report["accuracy"] = dict(scored=len(scores), scheduled=scheduled, edits=edits, referenceCharacters=characters,
                                  characterErrorRate=round(edits / characters, 6) if characters else None,
                                  normalizedExactMatches=sum(item["normalizedSha256Matches"] for item in scores),
                                  matchesOnlyDifferentReference=sum(item.get("matchesOnlyDifferentReference", False)
                                                                    for item in segments))


def latency(values, denominator):
    ordered = sorted(values)
    return dict(samples=len(values), denominator=denominator, missing=denominator - len(values),
                **{f"p{p}": ordered[ceil(p * len(values) / 100) - 1] if ordered else None for p in (50, 95, 99)})
