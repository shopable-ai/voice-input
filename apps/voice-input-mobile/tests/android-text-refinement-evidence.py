#!/usr/bin/env python3
"""Read back the isolated Android TX02 app and compare Mac96 request counters."""

import argparse
import io
import json
from pathlib import Path
import sqlite3
import subprocess
import tarfile
import tempfile


PACKAGE = "com.shopable.voiceinput.mobile.tx02qa20261204"
DB = "voice-input-mobile-r1.sqlite"
COUNTERS = ("requests", "accepted", "modelDispatched", "modelCompleted", "disconnected",
            "untrustedTlsErrors", "untrustedHttp")
REMOTE_STATS = ('cd "$HOME/Library/Application Support/VoiceInput-LAN-Refinement" '
                '&& curl -fsS --unix-socket control.sock http://localhost/stats')


def command(*args):
    return subprocess.check_output(args, timeout=20)


def database_snapshot(adb):
    raw = command(*adb, "exec-out", f"run-as {PACKAGE} sh -c 'cd files/SQLite && "
                  f"if [ -f {DB}-wal ]; then tar -cf - {DB} {DB}-wal; else tar -cf - {DB}; fi'")
    with tempfile.TemporaryDirectory(prefix="voice-text-readback-") as root:
        with tarfile.open(fileobj=io.BytesIO(raw)) as archive:
            for name in {DB, DB + "-wal"} & set(archive.getnames()):
                with archive.extractfile(name) as contents:
                    (Path(root) / name).write_bytes(contents.read())
        with sqlite3.connect(f"{(Path(root) / DB).as_uri()}?mode=ro", uri=True) as db:
            db.row_factory = sqlite3.Row
            document = dict(db.execute("SELECT * FROM vi_document WHERE id = 'local-draft'").fetchone())
            segments = [dict(row) for row in db.execute("""
                SELECT o.seq, o.status, o.range_start, o.range_end, s.raw_text, s.inserted_text,
                    r.choice, r.patch_revision, r.patch_delta, r.review_json
                FROM vi_operation o
                JOIN vi_voice_snapshot s ON o.id = s.operation_id
                LEFT JOIN vi_native_review r ON o.id = r.operation_id
                WHERE o.doc_id = 'local-draft' AND o.generation = ? ORDER BY o.seq
            """, (document["generation"],))]
            for segment in segments:
                value = segment.pop("review_json")
                segment["review"] = json.loads(value) if value else None
            refinement = db.execute("SELECT value FROM vi_settings WHERE key='refinement-trial-v1'").fetchone()
            return {
                "document": document,
                "segments": segments,
                "refinement": json.loads(refinement[0]) if refinement else None,
                "outboxCount": db.execute("SELECT count(*) FROM vi_receiver_outbox").fetchone()[0],
            }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", required=True)
    parser.add_argument("--host", default="mac96")
    parser.add_argument("--before", type=Path)
    parser.add_argument("--expect-requests", type=int)
    parser.add_argument("--expect-model-completed", type=int)
    parser.add_argument("--unchanged-document", action="store_true")
    parser.add_argument("--screenshot", action="store_true")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if not args.before and (args.expect_requests is not None or args.expect_model_completed is not None
                            or args.unchanged_document):
        parser.error("assertions require --before")
    adb = ("adb", "-s", args.serial)
    foreground = command(*adb, "shell", "dumpsys", "activity", "activities").decode()
    if not any("topResumedActivity=" in line and f" {PACKAGE}/" in line for line in foreground.splitlines()):
        raise SystemExit("Expected the isolated TX02 app in the foreground")
    report = database_snapshot(adb)
    gateway = json.loads(command("ssh", "-T", "-o", "BatchMode=yes", args.host, REMOTE_STATS))
    report["gateway"] = {key: gateway[key] for key in ("run", "model", *COUNTERS)}
    failures = []
    if args.before:
        before = json.loads(args.before.read_text(encoding="utf-8"))
        if gateway["run"] != before["gateway"]["run"]:
            raise SystemExit("Mac96 gateway run changed during the case")
        difference = {key: gateway[key] - before["gateway"][key] for key in COUNTERS}
        report["gatewayDelta"] = difference
        report["gatewayEvents"] = [event for event in gateway["recent"]
                                   if event["seq"] > before["gateway"]["requests"]]
        for counter, expected in (("requests", args.expect_requests), ("modelCompleted", args.expect_model_completed)):
            if expected is not None and difference[counter] != expected:
                failures.append(f"{counter}: expected {expected}, saw {difference[counter]}")
        if args.unchanged_document and before["document"] != report["document"]:
            failures.append("Document differs from baseline")
    report["failedAssertions"] = failures
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x", encoding="utf-8") as output:
        json.dump(report, output, ensure_ascii=False, indent=2)
        output.write("\n")
    if args.screenshot:
        screen = command(*adb, "exec-out", "screencap", "-p")
        if not screen.startswith(b"\x89PNG\r\n\x1a\n"):
            raise SystemExit("Screenshot is invalid")
        with args.output.with_suffix(".png").open("xb") as output:
            output.write(screen)
    if failures:
        raise SystemExit("; ".join(failures))


if __name__ == "__main__":
    main()
