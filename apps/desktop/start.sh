#!/usr/bin/env bash
set -euo pipefail

case "${1:-}" in
    --help|-h)
        echo "Usage: $0 [--build-only | --hotkey]"
        exit 0
        ;;
    ""|--build-only|--hotkey)
        ;;
    *)
        echo "Usage: $0 [--build-only | --hotkey]" >&2
        exit 2
        ;;
esac

# Resolve caller-provided paths before changing into the desktop directory.
if [[ -n "${CONFIG_FILE:-}" && "$CONFIG_FILE" != /* ]]; then
    export CONFIG_FILE="$PWD/$CONFIG_FILE"
fi
if [[ -n "${GAMEJOYPAD_ASSETS:-}" && "$GAMEJOYPAD_ASSETS" != /* ]]; then
    export GAMEJOYPAD_ASSETS="$PWD/$GAMEJOYPAD_ASSETS"
fi
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
export GOWORK=off

mkdir -p build
go build -mod=readonly -o build/funasr-demo .

if [[ "${1:-}" == --build-only ]]; then
    exit 0
fi
exec ./build/funasr-demo "$@"
