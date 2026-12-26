#!/bin/zsh
# Run in a private Terminal. The Python process owns the hidden prompts.
set -eu
umask 077
cd "$(dirname "$0")/../.."
python_bin="${VOICE_ROUTE_PYTHON:-$HOME/Documents/Codex/gamejoypad-asr-streaming/.venv/bin/python}"
if [[ ! -x "$python_bin" ]]; then python_bin="$(command -v python3)"; fi
samples="$PWD/apps/voice-input-mobile/evidence/xfyun-live-2026-12-24/samples"
if [[ "${1:-}" == --preflight ]]; then
  exec "$python_bin" -B services/xfyun-iat-v2/probe.py "$samples" --preflight
fi
if (( $# )); then print -u2 'Only --preflight is supported.'; exit 2; fi
print '仅限「记忆哦」讯飞中英听写 V2.0。请只用安全凭据，不使用已暴露的值。'
print '完成三项隐藏输入后将外发普通话、英语、中英混说和静音各一次。首个协议失败即停。'
print '若其中任何一段已经外发，或需取消，请按 Ctrl+C。'
exec "$python_bin" -B services/xfyun-iat-v2/probe.py "$samples" --live --prompt
