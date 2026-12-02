"""Paired ASR scheduling pilot. Only --run sends audio or starts inference."""

import argparse
import asyncio
import hashlib
import json
import math
from datetime import datetime, timezone
from pathlib import Path
import subprocess
import sys
import time

ASR = "127.0.0.1:18767"
OLLAMA = "http://127.0.0.1:11434"
MODEL = "voice-input-minicpm5:2b-q4"
DIGEST = "07af1b3511083a9be8cefbad044ef97b4192862774a5c1feaf7a2645e16f94d5"
FSDD_REV = "26eb9aaf76e81b692f806f9140c2d2777410d7a1"
FINAL_GUARD_MS = 2000
QUIET_SECONDS = 2
POLL_SECONDS = 0.25
MODEL_TIMEOUT_SECONDS = 12
CURL = ["/usr/bin/curl", "--disable", "--noproxy", "*", "-fsS"]
REQUEST = dict(
    model=MODEL, stream=False, think=False, format="json",
    messages=[
        dict(role="system", content="保守修复语音错字，不确定时保留原文。只输出含 text 字段的 JSON。"),
        dict(role="user", content="请用马可当记录会议。"),
    ],
    options=dict(temperature=0, seed=42, num_ctx=4096, num_predict=120),
)


class Guard(RuntimeError):
    pass


def stamp():
    mono_ns = time.monotonic_ns()
    return dict(utc=datetime.now(timezone.utc).isoformat(timespec="microseconds"), mono_ns=mono_ns)


def elapsed_ms(start, finish):
    return (finish["mono_ns"] - start["mono_ns"]) / 1_000_000


def emit(kind, **fields):
    row = dict(event=kind, at=stamp(), **fields)
    print(json.dumps(row, ensure_ascii=False), flush=True)
    return row


def get_json(url):
    return json.loads(subprocess.check_output([*CURL, "--max-time", "3", url], timeout=4))


def read_jsonl(path):
    return [json.loads(line) for line in path.read_text().splitlines()]


def preflight(fsdd):
    revision = subprocess.check_output(["git", "-C", str(fsdd), "rev-parse", "HEAD"], text=True).strip()
    if revision != FSDD_REV:
        raise Guard(f"unexpected FSDD revision {revision}")
    manifest = Path(__file__).with_name("fsdd-matched-baseline.jsonl")
    clips = []
    for row in read_jsonl(manifest):
        path = fsdd / "recordings" / (row["id"] + ".wav")
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if digest != row["audio_sha256"]:
            raise Guard(f"WAV checksum mismatch for {row['id']}")
        pcm = subprocess.check_output([
            "ffmpeg", "-v", "error", "-i", str(path), "-ar", "16000", "-ac", "1", "-f", "s16le", "-",
        ], timeout=5)
        if not pcm or len(pcm) % 2:
            raise Guard(f"invalid PCM for {row['id']}")
        clips.append((dict(id=row["id"], reference=row["reference"], audio_sha256=digest,
                           pcm_sha256=hashlib.sha256(pcm).hexdigest(), pcm_bytes=len(pcm)), pcm))
    health = get_json(f"http://{ASR}/health")
    if (health.get("status"), health.get("mode"), health.get("model"), health.get("model_revision")) != (
        "ok", "online", "paraformer-zh-streaming", "v2.0.4",
    ):
        raise Guard(f"unexpected ASR health response {health}")
    models = get_json(f"{OLLAMA}/api/tags")["models"]
    if not any(item["name"] == MODEL and item["digest"] == DIGEST for item in models):
        raise Guard(f"installed model digest does not match {MODEL}")
    emit("preflight", repo_rev=subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip(),
         fsdd_rev=revision, asr_health=health, ollama=get_json(f"{OLLAMA}/api/version"),
         initial_resident=resident_models(), model_digest=DIGEST, request=REQUEST,
         final_guard_ms=FINAL_GUARD_MS, quiet_seconds=QUIET_SECONDS, asr_poll_seconds=POLL_SECONDS,
         model_timeout_seconds=MODEL_TIMEOUT_SECONDS, clips=[clip for clip, _ in clips])
    return clips


def resident_models():
    return [item["name"] for item in get_json(f"{OLLAMA}/api/ps")["models"]]


def require_no_connections(*ports):
    result = subprocess.run([
        "/usr/sbin/lsof", "-nP", "-a", *(f"-iTCP:{port}" for port in ports),
        "-sTCP:ESTABLISHED", "-Fpcn",
    ], capture_output=True, text=True, timeout=2)
    if (result.returncode, result.stdout, result.stderr) != (1, "", ""):
        raise Guard(f"socket check {ports} returned {result.returncode}: "
                    f"{(result.stdout + result.stderr).strip()}")


async def replay(clip, pcm, arm, pair):
    from websockets.asyncio.client import connect

    fields = dict(**clip, arm=arm, pair=pair)
    started = stamp()
    emit("asr_start", **fields, started=started)
    final_sent = None
    queued = None
    try:
        async with asyncio.timeout(6):
            async with connect(f"ws://{ASR}", open_timeout=3, close_timeout=0.5, proxy=None) as socket:
                await socket.send(json.dumps(dict(mode="online", is_speaking=True, chunk_size=[5, 10, 5],
                                                  chunk_interval=10, wav_name=clip["id"])))
                if arm == "deferred":
                    queued = emit("queued", **fields)["at"]
                for offset in range(0, len(pcm), 1920):
                    frame = pcm[offset:offset + 1920]
                    await socket.send(frame)
                    await asyncio.sleep(len(frame) / 32000)
                chunks = []
                final_sent = stamp()
                try:
                    async with asyncio.timeout(FINAL_GUARD_MS / 1000):
                        await socket.send('{"is_speaking":false}')
                        while True:
                            raw_message = await socket.recv()
                            received = stamp()
                            message = json.loads(raw_message)
                            if message["wav_name"] != clip["id"]:
                                raise Guard(f"unexpected wav_name {message['wav_name']!r}")
                            chunks.append(message["text"])
                            if message["is_final"] is True:
                                break
                except TimeoutError as error:
                    raise Guard(f"ASR final did not arrive within {FINAL_GUARD_MS} ms") from error
                final_ms = elapsed_ms(final_sent, received)
                raw = "".join(chunks)
                final = emit("asr_final", **fields, started=started, final_sent=final_sent,
                             final_received=received, final_ms=final_ms, raw=raw)
                if final_ms > FINAL_GUARD_MS or not raw.strip():
                    raise Guard(f"invalid ASR final: latency={final_ms:.2f} ms, empty={not raw.strip()}")
    except Exception as error:
        emit("asr_failed", **fields, final_sent=final_sent, error=str(error), error_type=type(error).__name__)
        raise
    return final, queued


async def infer(pair, clip, queued, final):
    require_no_connections(18767, 11434)
    started = stamp()
    fields = dict(pair=pair, id=clip["id"], queued=queued, started=started)
    emit("model_start", **fields)
    process = await asyncio.create_subprocess_exec(
        *CURL, "--max-time", str(MODEL_TIMEOUT_SECONDS), "-H", "Content-Type: application/json",
        "--data-binary", json.dumps(REQUEST), f"{OLLAMA}/api/chat",
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
    )
    response = asyncio.create_task(process.communicate())
    checks = 1
    try:
        while not (await asyncio.wait({response}, timeout=POLL_SECONDS))[0]:
            require_no_connections(18767)
            checks += 1
        stdout, stderr = response.result()
        finished = stamp()
        require_no_connections(18767)
        checks += 1
        if process.returncode:
            raise Guard(f"Ollama client exited {process.returncode}: {stderr.decode(errors='replace').strip()}")
        result = json.loads(stdout)
        if result.get("model") != MODEL or result.get("done") is not True or not result.get("eval_count"):
            raise Guard("Ollama did not return a completed generation for the selected model")
        return emit("model_final", **fields, finished=finished, socket_checks=checks,
                    model_wall_ms=elapsed_ms(started, finished), queue_ms=elapsed_ms(queued, started),
                    idle_ms=elapsed_ms(final["final_received"], started), reason=result.get("done_reason"),
                    **{key: result.get(key) for key in ("load_duration", "prompt_eval_count", "eval_count", "eval_duration")})
    finally:
        if process.returncode is None:
            try:
                process.terminate()
            except ProcessLookupError:
                pass
        await response


def p95(values):
    return sorted(values)[math.ceil(0.95 * len(values)) - 1]


def metrics(finals, models, count):
    if len(finals) != 2 * count or len(models) != count:
        raise Guard("incomplete experiment")
    pairs = []
    overlaps = 0
    for pair in range(1, count + 1):
        baseline, deferred = (next(row for row in finals if row["pair"] == pair and row["arm"] == arm)
                              for arm in ("baseline", "deferred"))
        model = next(row for row in models if row["pair"] == pair)
        if any(baseline[key] != deferred[key] for key in ("id", "audio_sha256", "pcm_sha256")):
            raise Guard(f"paired audio mismatch for pair {pair}")
        if not (model["id"] == deferred["id"] and
                deferred["started"]["mono_ns"] < model["queued"]["mono_ns"] <= deferred["final_sent"]["mono_ns"] and
                elapsed_ms(deferred["final_received"], model["started"]) >= 1000 * QUIET_SECONDS):
            raise Guard(f"deferred scheduling was not verified for pair {pair}")
        overlaps += sum(row["started"]["mono_ns"] < model["finished"]["mono_ns"] and
                        model["started"]["mono_ns"] < row["final_received"]["mono_ns"] for row in finals)
        pairs.append(dict(id=baseline["id"], baseline_ms=baseline["final_ms"], deferred_ms=deferred["final_ms"],
                          transcript_equal=baseline["raw"] == deferred["raw"]))
    before = p95([row["baseline_ms"] for row in pairs])
    after = p95([row["deferred_ms"] for row in pairs])
    ratio = (after / before - 1) * 100
    return dict(pairs=pairs, baseline_p95_ms=before, deferred_p95_ms=after, p95_change_percent=ratio,
                asr_model_overlaps=overlaps, passes_pilot_gate=ratio <= 10 and overlaps == 0
                and all(row["transcript_equal"] for row in pairs))


async def run(clips):
    finals, models = [], []
    for pair, (clip, pcm) in enumerate(clips, 1):
        arms = ("baseline", "deferred") if pair % 2 else ("deferred", "baseline")
        for arm in arms:
            await asyncio.sleep(QUIET_SECONDS)
            resident = resident_models()
            if set(resident) - {MODEL}:
                raise Guard(f"another model is resident: {resident}")
            require_no_connections(18767, 11434)
            emit("replay_gate", id=clip["id"], pair=pair, arm=arm, resident=resident)
            final, queued = await replay(clip, pcm, arm, pair)
            finals.append(final)
            if queued is not None:
                await asyncio.sleep(QUIET_SECONDS)
                models.append(await infer(pair, clip, queued, final))
    emit("summary", **metrics(finals, models, len(clips)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--run", action="store_true")
    mode.add_argument("--summarize", type=Path)
    parser.add_argument("--fsdd", type=Path, default=Path("/private/tmp/voice-input-fsdd"))
    args = parser.parse_args()
    if args.summarize:
        rows = read_jsonl(args.summarize)
        if any(row["event"] in ("abort", "asr_failed") for row in rows):
            raise Guard("recorded experiment aborted")
        check = next(row for row in rows if row["event"] == "preflight")
        emit("summary", **metrics([r for r in rows if r["event"] == "asr_final"],
                                  [r for r in rows if r["event"] == "model_final"], len(check["clips"])))
    else:
        clips = preflight(args.fsdd)
        if args.run:
            asyncio.run(run(clips))


if __name__ == "__main__":
    try:
        main()
    except (Exception, KeyboardInterrupt) as error:
        emit("abort", error=str(error), error_type=type(error).__name__)
        sys.exit(1)
