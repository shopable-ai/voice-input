# ASR idle-window scheduling pilot

## Status

Read-only preflight passed on shopme at 17:25:41 China Standard Time on December 2, 2026. Both experiment worktrees were at `213ece7675c49e58a89be45018c9b3d4aab2885b`. The ASR health endpoint reported online Paraformer v2.0.4. Ollama 0.32.14 reported MiniCPM as the sole resident model. All six WAV checksums matched the existing manifest. The [preflight log](idle-window-preflight.jsonl) records the endpoint values, model digest, and prepared PCM checksums.

## MiniCPM 2B result

Run 1 completed at 17:26:46 China Standard Time on December 2, 2026, after 51.33 seconds from the logged run preflight. ASR final P95 rose from **763.08 ms to 786.36 ms (+3.05%)**, below the 10% pilot limit. All six pairs produced identical nonempty transcripts across arms. The independent timestamp check verified **zero overlaps** between the 12 ASR intervals and six inference intervals. No load guard fired. The [raw run log](idle-window-paired-minicpm-213ece7-run1.jsonl) has SHA-256 `e0ea2621918e45ef45599617d398c50a5e1b01ef2ff0f51251767bbf52db5aa4` in both worktrees.

| FSDD clip | Baseline final (ms) | Deferred final (ms) |
| --- | ---: | ---: |
| 0_george_0 | 722.20 | 786.36 |
| 1_jackson_0 | 690.63 | 718.54 |
| 2_lucas_0 | 680.54 | 606.71 |
| 3_nicolas_0 | 763.08 | 770.61 |
| 4_theo_0 | 722.98 | 741.00 |
| 5_yweweler_0 | 642.12 | 740.01 |

Inference started 2033.76–2043.45 ms after the paired ASR final. Queue-to-start was 3024.85–3282.25 ms and the model request took 195.02–290.69 ms. MiniCPM was resident before all 12 replays and each generation emitted seven tokens. This is evidence for a warm, short native inference workload. Cold loads, longer requests, and equivalent 4B load still need measurement.

At handoff the run process had exited, ASR health still reported online, and a read-only socket check found no established connections on either service port. MiniCPM remained resident under the existing Ollama expiry policy. We skipped the optional run with the historical 4B tag to preserve the natural speech agent's exclusive slot.

## Comparison

- Use the six clips from [the historical matched baseline](fsdd-matched-baseline.jsonl). Resample each WAV once using the existing FFmpeg settings and send identical 16 kHz mono PCM in both arms, paced at the same 60 ms frame size. The [FSDD attribution](README.md#真人数据与署名) and CC BY-SA 4.0 license apply to the audio-derived transcripts.
- Alternate baseline-first and deferred-first across clip pairs. Each replay begins after a two-second pause. In the baseline arm the runner issues zero model requests. In the deferred arm it queues a fixed synthetic request while the ASR stream is open, waits for its final response and socket closure, waits another two seconds, then sends one Ollama request. The runner waits for that response before starting the next replay's pause.
- Use the installed `voice-input-minicpm5:2b-q4` tag and the fixed synthetic prompt from the native decode diagnostic. The preceding text experiment had already loaded MiniCPM, so the pilot reuses it at a 4096-token context with the existing Ollama keep-alive policy. The baseline may have a model resident and the runner logs residency before each replay.
- Abort on a missing final at two seconds, an empty or mismatched ASR result, a competing established ASR or Ollama connection at a gate, another resident Ollama tag before replay, or a failed model request. During inference, sample established ASR connections at roughly 250 ms plus probe time. An observed connection aborts the run and closes the experiment's own HTTP client if still active.
- Use the ASR end-marker-to-final latency and nearest-rank P95. Require at most a 10% P95 increase and zero overlap between any experimental ASR and inference intervals. Retain UTC timestamps and host monotonic readings for the queue, ASR start/end marker/final, and model start/finish. With six observations in each arm, the P95 is the maximum.

The historical overlapped run measured a 38.51% P95 increase over five timestamp-matched pairs with a 4B model. This pilot reuses the six source clips and tests MiniCPM under a scheduled replay sequence with sampled checks for other clients. Production arbitration, recordings that arrive between checks, representative natural speech, and mobile microphone/WSS performance remain outside this pilot.

## Reproduction

Run from the root of any checkout containing `idle-window.py` and the matched FSDD manifest. For preflight and live replay, use the host with both loopback services and put FFmpeg on PATH. The recorded replay used Python 3.11 with `websockets` 17.4. Point `fsdd_dir` at the checkout described in the [dataset notes](README.md#真人数据与署名).

```sh
runner=docs/voice-input-refinement/idle-window.py
fsdd_dir=/path/to/voice-input-fsdd
run_log=docs/voice-input-refinement/idle-window-repro.jsonl

python3 -B "$runner" --check --fsdd "$fsdd_dir"

# Run during an agreed quiet slot of about a minute.
(
  set -C
  python3 -B "$runner" --run --fsdd "$fsdd_dir" > "$run_log"
)

python3 -B "$runner" --summarize "$run_log"
```

`--check` verifies the WAV checksums and reads the service endpoints. `--summarize` reads an existing JSONL file offline and additionally requires paired transcripts to match when computing the pilot gate. If a guard fires, keep the abort row and use a fresh output filename in another coordinated slot.

For the recorded pilot, we staged a uniquely named copy of the runner in the shopme holdout checkout and copied its JSONL output back to the local worktree.
