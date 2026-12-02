#!/bin/bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
    echo "Usage: bash $0 MODEL_DIRECTORY" >&2
    exit 2
fi

model_dir=$1
model_url=https://modelscope.cn/models/iic/speech_paraformer-large_asr_nat-zh-cn-16k-common-vocab8404-online/resolve/v2.0.4
mkdir -p "$model_dir"
cd "$model_dir"

while read -r checksum filename; do
    if [[ -f $filename ]] && printf '%s  %s\n' "$checksum" "$filename" | shasum -a 256 -c --status; then
        continue
    fi

    # Keep incomplete downloads outside the model's expected filenames.
    partial="$filename.partial"
    if [[ ! -f $partial ]] || ! printf '%s  %s\n' "$checksum" "$partial" | shasum -a 256 -c --status; then
        echo "Downloading $filename" >&2
        curl --fail --silent --show-error --location --retry 3 --connect-timeout 15 \
            "$model_url/$filename" --output "$partial"
    fi
    printf '%s  %s\n' "$checksum" "$partial" | shasum -a 256 -c
    mv -f "$partial" "$filename"
done <<'CHECKSUMS'
29b3c740a2c0cfc6b308126d31d7f265fa2be74f3bb095cd2f143ea970896ae5 am.mvn
35e6bf41f8c7eaf9a0f787af7fdc8fc5ed75fa8009ade7d3c2f3ef5bce20c648 config.yaml
1aae0f45e3e503f52512eee4798d241611a44cc732a7a91d2e2d2f65dd9755be configuration.json
59a2ef803a3f1648ad03a2e1480db1c1ee0c0d7dc4ef4dbd16cea33944329022 seg_dict
2b20c2b12572d682afff84ce1c8d560f67b8b32a4c1f21567411d141ed352127 tokens.json
4fdfb48ed4471777c9a511e96a2acae17f77cac9d709cc756634622769192a64 model.pt
CHECKSUMS
