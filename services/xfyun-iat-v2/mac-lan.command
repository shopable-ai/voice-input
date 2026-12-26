#!/bin/bash
# One private speech gateway for the current Mac login. No admin UI or startup item.
set -eu
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd)
private="$HOME/Library/Application Support/VoiceInput/xfyun-lan"
python="${VOICE_ROUTE_PYTHON:-$HOME/Documents/Codex/gamejoypad-asr-streaming/.venv/bin/python}"
label=local.voice-input.iasr.lan
if [[ ${1:-} == --stop ]]; then
  launchctl remove "$label"
  exit
fi
[[ -x "$python" && -r "$private/network.json" && -r "$private/tls.key" && -r "$private/state.json" ]] || {
  echo '未找到专用配置。请检查受信证书、手机和服务环境。'; exit 1;
}
if ! launchctl list "$label" >/dev/null 2>&1; then
  launchctl submit -l "$label" -o /dev/null -e "$private/lan.log" -- "$python" -B \
    "$root/services/speech-config/speech_config.py" run xfyun-iat-v2 --private-lan "$private"
fi
for attempt in {1..40}; do
  pid=$(launchctl list | awk -v name="$label" '$3==name && $1 ~ /^[0-9]+$/ {print $1}')
  if [[ -n "$pid" ]] && lsof -nP -a -p "$pid" -iTCP:18769 -sTCP:LISTEN >/dev/null; then
    echo '语音网关已启动。请保持 Mac 联网，在手机「设置 → 语音服务」选择讯飞并授权。'
    exit 0
  fi
  sleep .25
done
echo '启动未完成，请检查此 Mac 的局域网和专用配置。'
exit 1
