"""Compare device diagnostic markers and relay times without exporting logcat."""

from dataclasses import dataclass
import json
import re
from time import monotonic_ns

from android import check


RELEASE = re.compile(r"VoiceInputPcm:\s+(first|release) id=([\da-f-]+) elapsedRealtimeMs=(\d+) samples=(\d+)")
EPOCH = re.compile(r"^\s*(\d+)\.(\d+)\s+")
RECOVERY_REASONS = frozenset({
    "timeout", "disconnected", "overloaded", "restarted", "interrupted", "expired",
    "low-storage", "microphone", "authorization", "route-changed", "no-audio",
    "no-speech", "recognition", "write-failed", "document-changed",
})
RECOVERY_EVENTS = frozenset({
    "capture-requested", "attempt-started", "socket-open", "stop-sent", "first-partial", "partial-ui-accepted",
    "attempt-failed", "final-accepted", "commit-readback", "completion-requested",
})


@dataclass(frozen=True)
class Event:
    operation_id: str
    kind: str
    epoch_ns: int
    line: int
    elapsed_ms: int | None = None
    samples: int | None = None
    attempt_id: str | None = None
    reason: str | None = None


async def clock_offset(android):
    """Bound host monotonic minus Android wall time using the best bracket."""
    brackets = []
    for _ in range(5):
        start = monotonic_ns()
        remote = await android.shell("date", "+%s%N")
        end = monotonic_ns()
        if re.fullmatch(r"\d{19}", remote):
            brackets.append((start - int(remote), end - int(remote)))
    check(brackets, "could not sample Android epoch clock")
    lower, upper = min(brackets, key=lambda pair: pair[1] - pair[0])
    check(upper - lower < 500_000_000, "Android clock calibration uncertainty exceeds 500 ms")
    return lower, upper


def parse_log(raw, operation_ids):
    events = []
    for line_number, line in enumerate(raw.splitlines()):
        epoch = EPOCH.match(line)
        if not epoch:
            continue
        epoch_ns = int(epoch[1]) * 1_000_000_000 + int(epoch[2].ljust(9, "0")[:9])
        pcm = RELEASE.search(line)
        if pcm and pcm[2] in operation_ids:
            events.append(Event(pcm[2], pcm[1], epoch_ns, line_number, int(pcm[3]), int(pcm[4])))
        if "[voice-recovery]" in line and "{" in line:
            try:
                payload, _ = json.JSONDecoder().raw_decode(line[line.index("{"):])
            except ValueError:
                continue
            if isinstance(payload, dict) and isinstance(payload.get("id"), str) and payload["id"] in operation_ids:
                kind = payload.get("event")
                if isinstance(kind, str) and kind in RECOVERY_EVENTS:
                    reason = payload.get("reason")
                    samples = payload.get("samples")
                    attempt = payload.get("attempt")
                    events.append(Event(payload["id"], kind, epoch_ns, line_number,
                                        samples=samples if type(samples) is int and 0 <= samples <= 65 * 16000 else None,
                                        attempt_id=attempt if isinstance(attempt, str) else None,
                                        reason=reason if isinstance(reason, str) and reason in RECOVERY_REASONS else None))
    return events


async def read_log(android, ids):
    raw = await android.call("logcat", "-d", "-v", "epoch", "-v", "usec", "-s",
                             "VoiceInputPcm:D", "ReactNativeJS:I")
    return parse_log(raw.decode(errors="replace"), ids)


def only(events, id_, kind, attempt=None):
    matched = [item for item in events if item.operation_id == id_ and item.kind == kind
               and (attempt is None or item.attempt_id == attempt)]
    check(len(matched) == 1, f"expected exactly one diagnostic marker for {kind}")
    return matched[0]
