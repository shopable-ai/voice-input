#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat >&2 <<'EOF'
Usage: package-opendesk.sh [--allow-development-signing] [--app-source <Script App directory>] <output directory> [--receiver-binary <macOS receiver binary>]
       package-opendesk.sh --legacy <legacy OpenDesk receiver source directory> <output directory> [verified macOS receiver binary]

Release packaging requires OPENDESK_RECEIVER_TEAM_ID and either a pre-signed
helper or OPENDESK_RECEIVER_SIGN_IDENTITY for a Developer ID Application identity.
Development archives are for isolated verification only.
EOF
  exit 2
}

project=$(cd -- "$(dirname -- "$0")/.." && pwd)
legacy=false
development=false
if [[ ${1:-} == --allow-development-signing ]]; then
  development=true
  shift
fi
if [[ ${1:-} == --legacy ]]; then
  ! $development || usage
  shift
  [[ $# == 2 || $# == 3 ]] || usage
  legacy=true
  source_dir=$(cd -- "$1" && pwd)
  output=$2
  supplied_helper=${3:-}
else
  source_dir="$project/../../../clawdesk/apps/voice-input-receiver"
  if [[ ${1:-} == --app-source ]]; then
    [[ $# -ge 3 && -n $2 ]] || usage
    source_dir=$2
    shift 2
  fi
  [[ $# == 1 || ( $# == 3 && $2 == --receiver-binary ) ]] || usage
  source_dir=$(cd -- "$source_dir" && pwd)
  output=$1
  supplied_helper=${3:-}
  for resource in focused-input.js focused-input.html catalog-lifetime.js; do
    if [[ ! -f "$source_dir/$resource" ]]; then
      echo "OpenDesk direct-input source is missing $resource in $source_dir." >&2
      exit 2
    fi
  done
fi

if [[ $(uname -s) != Darwin ]]; then
  echo 'The bundled receiver requires a native macOS build for Keychain and Bonjour.' >&2
  exit 2
fi

team_id=${OPENDESK_RECEIVER_TEAM_ID:-}
sign_identity=${OPENDESK_RECEIVER_SIGN_IDENTITY:-}
sign_identifier=com.opendesk.voice-input-receiver.helper
if ! $legacy && ! $development; then
  if [[ ! $team_id =~ ^[A-Z0-9]{10}$ || ( -z $supplied_helper && -z $sign_identity ) ]]; then
    echo 'Release requires the Developer ID team and a signing identity or pre-signed helper.' >&2
    exit 2
  fi
  requirement="identifier \"$sign_identifier\" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = \"$team_id\""
fi

version=$(python3 - "$source_dir/opendesk.app.json" <<'PY'
import json
import re
import sys

with open(sys.argv[1]) as manifest:
    app = json.load(manifest)
assert app['id'] == 'com.opendesk.voice-input-receiver'
assert re.fullmatch(r'[0-9]+[.][0-9]+[.][0-9]+', app['version'])
print(app['version'])
PY
)
arch=$(go env GOHOSTARCH)
mkdir -p -- "$output"
output_dir=$(cd -- "$output" && pwd)
stage=$(mktemp -d "$output_dir/.receiver-package.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT

package_dir="$stage/voice-input-receiver"
mkdir -p "$package_dir/assets"
cp "$source_dir/"*.js "$source_dir/"*.css "$source_dir/"*.html "$source_dir/opendesk.app.json" "$package_dir/"
cp "$source_dir/assets/tray.ico" "$source_dir/assets/tray-template.png" "$package_dir/assets/"
helper="$package_dir/assets/desktop-receiver-darwin-$arch"
if ! $legacy; then
  touch "$package_dir/assets/direct-input"
fi
if [[ -n $supplied_helper ]]; then
  /usr/bin/install -m 0755 "$supplied_helper" "$helper"
else
  (
    cd "$project"
    TMPDIR="$stage" GOTMPDIR="$stage" GOOS=darwin GOARCH="$arch" CGO_ENABLED=1 \
      go build -trimpath -ldflags='-s -w' -o "$helper" ./cmd/desktop-receiver
  )
fi

if ! $legacy && ! $development; then
  if [[ -z $supplied_helper ]]; then
    /usr/bin/codesign --force --sign "$sign_identity" --identifier "$sign_identifier" \
      --options runtime --timestamp -r "=designated => $requirement" "$helper"
  fi
  /usr/bin/codesign --verify --strict -R "=$requirement" "$helper"
  expected=$(/usr/bin/csreq -r "=designated => $requirement" -t)
  actual=$(/usr/bin/codesign --display -r- "$helper" 2>/dev/null)
  if [[ $actual != "$expected" ]]; then
    echo 'Helper designated requirement differs from the stable release requirement.' >&2
    exit 2
  fi
elif [[ -z $supplied_helper ]] && ! /usr/bin/codesign --verify --strict "$helper" 2>/dev/null; then
  /usr/bin/codesign --sign - "$helper"
fi

lipo_arch=$arch
[[ $arch != amd64 ]] || lipo_arch=x86_64
/usr/bin/lipo "$helper" -verify_arch "$lipo_arch"
/usr/bin/codesign --verify --strict "$helper"
if ! $legacy; then
  help=$("$helper" -h 2>&1)
  if [[ $help != *'direct input to the focused field'* || $help != *'-management-status'* ||
        $help != *'-keychain-user-interaction'* || $help != *'-remember-lan-port'* ]]; then
    echo 'The bundled Go executable predates focused input startup and authorization status.' >&2
    exit 2
  fi
fi
(
  cd "$stage"
  zip -q -X -r "$stage/receiver.zip" voice-input-receiver
)
suffix=
if $development; then suffix=-development; fi
archive="$output_dir/voice-input-receiver-$version-darwin-$arch$suffix.zip"
mv -f -- "$stage/receiver.zip" "$archive"
shasum -a 256 "$archive"
