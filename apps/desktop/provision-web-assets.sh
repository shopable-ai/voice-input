#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
assets_root=dist-web-assets
assets="$assets_root/gamejoypad-web"

if [[ -d "$assets/nipplejs@0.9.1" && -d "$assets/vditor@3.10.4" && -s "$assets/SHA256SUMS" ]] && \
    (cd "$assets" && shasum -a 256 --status -c SHA256SUMS); then
    exit 0
fi

mkdir -p "$assets_root"
staging=$(mktemp -d "$assets_root/.gamejoypad-web.XXXXXX")
trap 'rm -rf "$staging"' EXIT

# Use published npm archives, without installing npm dependencies.
fetch_package() {
    local name=$1 version=$2 checksum=$3
    curl -fLsS --retry 2 --max-time 90 \
        "https://registry.npmjs.org/$name/-/$name-$version.tgz" -o "$staging/$name.tgz"
    printf '%s  %s\n' "$checksum" "$staging/$name.tgz" | shasum -a 256 -c -
}

fetch_package nipplejs 0.9.1 954057092573f1989ebbfdde8ddb0bd3defebd17078c8dde0367a06c4bc3a287
fetch_package vditor 3.10.4 aa2443d22f8fad12ecb0e30fef591496782e2fb9613179147676b21c2a1ca9b7

nipplejs_dir="$staging/assets/nipplejs@0.9.1"
vditor_dir="$staging/assets/vditor@3.10.4"
mkdir -p "$nipplejs_dir" "$vditor_dir"
tar -xzf "$staging/nipplejs.tgz" --strip-components=1 -C "$nipplejs_dir" \
    package/LICENSE package/dist/nipplejs.js
tar -xzf "$staging/vditor.tgz" --strip-components=1 -C "$vditor_dir" \
    package/LICENSE package/dist/index.css package/dist/index.min.js package/dist/method.min.js \
    package/dist/css package/dist/images package/dist/js

(
    cd "$staging/assets"
    find nipplejs@0.9.1 vditor@3.10.4 -type f -exec shasum -a 256 {} + > SHA256SUMS
)
mkdir -p "$assets"
rsync -a --checksum --delete --delay-updates "$staging/assets/" "$assets/"
