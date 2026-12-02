#!/usr/bin/env bash
set -euo pipefail

case "${1:-}" in
    --help|-h)
        echo "Usage: $0 [--build-only | --build-app | --hotkey]"
        exit 0
        ;;
    ""|--build-only|--hotkey)
        ;;
    --build-app)
        if [[ "$(uname -s)" != Darwin ]]; then
            echo "--build-app requires macOS" >&2
            exit 2
        fi
        ;;
    *)
        echo "Usage: $0 [--build-only | --build-app | --hotkey]" >&2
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

if [[ "${1:-}" == --build-app ]]; then
    bash ./provision-web-assets.sh
    bundle=build/GameJoyPad.app
    resources="$bundle/Contents/Resources"
    mkdir -p "$bundle/Contents/MacOS" "$resources/web-assets/gamejoypad-web"
    cp Info.plist "$bundle/Contents/Info.plist"
    # Replace the binary without modifying the executable of an open window.
    install -S -m 755 build/funasr-demo "$bundle/Contents/MacOS/GameJoyPad"
    cp config.json.websocket-local.example "$resources/default-config.json"
    rsync -a --delete dist-web-assets/gamejoypad-web/ "$resources/web-assets/gamejoypad-web/"
    cp webview-shortcuts.js "$resources/"
    sed -E 's#https://cdn\.jsdelivr\.net/npm/(nipplejs@0\.9\.1|vditor@3\.10\.4)#web-assets/gamejoypad-web/\1#g' \
        index.html > "$resources/index.html"
    codesign --force --sign - "$bundle"
    exit 0
fi

exec ./build/funasr-demo "$@"
