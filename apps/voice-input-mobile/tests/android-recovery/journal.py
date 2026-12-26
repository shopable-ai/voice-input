"""Read-only DB reconciliation. Raw SQLite and Markdown stay off the report."""

from contextlib import closing
from dataclasses import dataclass
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import sqlite3
import tarfile
from tempfile import TemporaryDirectory

from android import DB, check


@dataclass
class Snapshot:
    document: dict
    operations: list[dict]
    settings: dict


def decode_bundle(raw):
    with TemporaryDirectory(prefix="r25a-sqlite-") as work:
        with tarfile.open(fileobj=BytesIO(raw), mode="r:") as archive:
            names = set()
            for member in archive:
                check(member.name in {DB, DB + "-wal"} and member.isfile() and member.name not in names,
                      "unexpected SQLite snapshot member")
                names.add(member.name)
                with archive.extractfile(member) as file:
                    (Path(work) / member.name).write_bytes(file.read())
            check(DB in names, "isolated SQLite snapshot lacks database")
        path = (Path(work) / DB).as_uri() + "?mode=ro"
        with closing(sqlite3.connect(path, uri=True)) as db:
            db.row_factory = sqlite3.Row
            check(db.execute("PRAGMA quick_check").fetchone()[0] == "ok", "SQLite snapshot integrity check failed")
            document = dict(db.execute("SELECT * FROM vi_document WHERE id='local-draft'").fetchone())
            rows = db.execute("""
                SELECT o.id, o.seq, o.status, o.kind, o.applied_revision, o.range_start,
                       o.range_end, o.inserted_hash, s.raw_text, s.inserted_text,
                       s.format_intent AS written_format, r.state, r.reason,
                       r.format_intent, r.bytes, r.audio_hash, r.attempt_id,
                       r.expires_at, r.sealed_at, r.route_binding, r.final_text AS retained_final_text
                FROM vi_operation AS o
                LEFT JOIN vi_voice_snapshot AS s ON s.operation_id = o.id
                LEFT JOIN vi_android_recording AS r ON r.operation_id = o.id
                WHERE o.doc_id = ? AND o.generation = ? ORDER BY o.seq
                """, (document["id"], document["generation"]))
            settings = db.execute("SELECT value FROM vi_settings WHERE key='ui'").fetchone()
            return Snapshot(document, [dict(row) for row in rows], json.loads(settings[0]) if settings else {})


def new_rows(before, after):
    check(before.document["generation"] == after.document["generation"], "document generation changed")
    return [row for row in after.operations if row["seq"] >= before.document["next_seq"]]


def utf16_length(text):
    return len(text.encode("utf-16-le")) // 2


def expected_append(body, intent, text):
    # Controlled texts contain ordinary Chinese characters and ASCII digits only.
    if intent == "h2":
        lead = "" if not body or body.endswith("\n\n") else "\n" if body.endswith("\n") else "\n\n"
        return lead + "## " + text + "\n"
    check(intent == "plain", "unrecognized expected test format")
    return ("" if not body.strip() or body.endswith("\n") else " ") + text


def reconcile(before, after, expected, result):
    """Compare distinct operation IDs, exact app-provided insertion, and expected formatting."""
    rows = new_rows(before, after)
    committed = [row for row in rows if row["status"] == "COMMITTED"]
    intended_ids = {operation_id for operation_id, _, _ in expected}
    results = dict(operationCount=len(rows), markdownWrites=len(committed),
                   extraWrites=sum(row["id"] not in intended_ids for row in committed),
                   duplicateWrites=len(committed) - len({row["id"] for row in committed}),
                   missingWrites=len(intended_ids - {row["id"] for row in committed}), markdownMatches=False)
    result["sqlite"] = results
    check(len(intended_ids) == len(expected), "expected independent segments to have unique operation IDs")
    check([row["id"] for row in committed] == [key for key, _, _ in expected],
          "SQLite committed operation IDs differ from expected append order")
    body = before.document["body"]
    for index, (row, (_, intent, text)) in enumerate(zip(committed, expected), 1):
        rendered = expected_append(body, intent, text)
        check(row["kind"] == "APPEND" and row["raw_text"] == text and row["written_format"] == intent,
              f"SQLite snapshot text or original format differs at write {index}")
        check(row["inserted_text"] == rendered and row["range_start"] == utf16_length(body)
              and row["range_end"] == utf16_length(body + rendered)
              and row["inserted_hash"] == sha256(rendered.encode()).hexdigest()
              and row["applied_revision"] == before.document["revision"] + index,
              f"SQLite write range, revision or hash differs at write {index}")
        body += rendered
    results["markdownMatches"] = body == after.document["body"]
    check(results["markdownMatches"], "stored Markdown differs from expected sequential rendering")
    check(after.document["revision"] == before.document["revision"] + len(expected),
          "document revision differs from accepted write count")
    return rows


def sealed(row):
    return (row is not None and row["sealed_at"] is not None and isinstance(row["bytes"], int)
            and row["bytes"] >= 640 and isinstance(row["audio_hash"], str) and len(row["audio_hash"]) == 64)


def sealed_identity(row):
    check(sealed(row), "segment lacks sealed audio metadata")
    return tuple(row[key] for key in ("id", "seq", "format_intent", "bytes", "audio_hash", "sealed_at", "route_binding"))


def retry_reservation(before, running, original, attempt_id):
    """Read back one fresh tail reservation and the skipped original while the retry final is held."""
    rows = new_rows(before, running)
    check(len(rows) == 1, "explicit retry did not reserve exactly one new operation")
    retry, = rows
    check(retry["id"] != original["id"] and retry["seq"] == before.document["next_seq"]
          and retry["status"] == "PENDING" and retry["state"] == "recognizing"
          and retry["attempt_id"] == attempt_id, "retry did not reserve a fresh tail operation for the new attempt")
    skipped = next((row for row in running.operations if row["id"] == original["id"]), None)
    check(skipped is not None and skipped["seq"] == original["seq"] and skipped["status"] == "SKIPPED"
          and skipped["state"] is None, "retry changed the skipped operation or left a second recovery item")
    check(sealed_identity(retry)[2:] == sealed_identity(original)[2:] and retry["expires_at"] == original["expires_at"],
          "retry changed the sealed original audio, release format or service binding")
    check(running.document["body"] == before.document["body"]
          and running.document["revision"] == before.document["revision"], "retry wrote before its final")
    return retry
