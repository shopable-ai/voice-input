#!/bin/bash
set -euo pipefail

if [[ $# -gt 2 ]]; then
    echo "Usage: bash $0 [INSTALL_DIRECTORY [EXISTING_PYTHON]]" >&2
    exit 2
fi

source_dir=$(cd "$(dirname "$0")" && pwd -P)
install_dir=${1:-"$HOME/Documents/Codex/gamejoypad-asr-streaming"}
mkdir -p "$install_dir" "$HOME/Library/LaunchAgents"
install_dir=$(cd "$install_dir" && pwd -P)
model_dir="$install_dir/models/paraformer-online-v2.0.4"
label=local.gamejoypad.funasr-streaming
plist="$HOME/Library/LaunchAgents/$label.plist"
domain="gui/$(id -u)"
launchctl print "$domain" >/dev/null

for file in streaming_server.py streaming-model.sh streaming-requirements.txt; do
    if [[ ! "$source_dir/$file" -ef "$install_dir/$file" ]]; then
        install -m 644 "$source_dir/$file" "$install_dir/$file"
    fi
done

if [[ $# -eq 2 ]]; then
    python=$2
else
    python="$install_dir/.venv/bin/python"
    uv=${UV_BIN:-uv}
    if [[ ! -x $python ]]; then
        "$uv" venv --python 3.11 "$install_dir/.venv"
    fi
    UV_LINK_MODE=clone "$uv" pip install --python "$python" -r "$install_dir/streaming-requirements.txt"
fi

# Verify reused environments without installing or upgrading packages in them.
"$python" - "$install_dir/streaming-requirements.txt" <<'PY'
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path
import sys

for requirement in Path(sys.argv[1]).read_text().splitlines():
    package, wanted = requirement.split("==")
    try:
        installed = version(package)
    except PackageNotFoundError:
        sys.exit(f"{package} {wanted} is required in {sys.executable}")
    if installed != wanted:
        sys.exit(f"{package} {wanted} is required in {sys.executable}, found {installed}")
PY

bash "$install_dir/streaming-model.sh" "$model_dir"
"$python" - "$label" "$install_dir" "$model_dir" "$plist" <<'PY'
from pathlib import Path
import plistlib
import sys

label, root, model_dir, plist = sys.argv[1:]
root = Path(root)
log = str(root / "streaming.log")
config = {
    "Label": label,
    "ProgramArguments": [
        sys.executable, "-u", str(root / "streaming_server.py"),
        "--model-dir", model_dir,
    ],
    "WorkingDirectory": str(root),
    "RunAtLoad": True,
    "KeepAlive": True,
    "ThrottleInterval": 15,
    "StandardOutPath": log,
    "StandardErrorPath": log,
}
target = Path(plist)
temporary = target.with_suffix(".plist.tmp")
temporary.write_bytes(plistlib.dumps(config))
temporary.replace(target)
PY

plutil -lint "$plist"
if running_job=$(launchctl print "$domain/$label" 2>/dev/null); then
    running_pid=$(awk '$1 == "pid" && $2 == "=" && $3 ~ /^[0-9]+$/ { print $3; exit }' <<< "$running_job")
    launchctl bootout "$domain/$label"
    for ((attempt=0; attempt<40; attempt++)); do
        if ! launchctl print "$domain/$label" >/dev/null 2>&1 &&
            { [[ -z "$running_pid" ]] || ! kill -0 "$running_pid" 2>/dev/null; }; then
            break
        fi
        sleep 0.25
    done
fi
launchctl enable "$domain/$label"
launchctl bootstrap "$domain" "$plist"
printf 'Check readiness with curl -fsS http://127.0.0.1:18767/health\nLog: %s\n' "$install_dir/streaming.log"
