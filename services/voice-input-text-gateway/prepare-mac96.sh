#!/bin/bash
set -euo pipefail
umask 077

root="$HOME/Library/Application Support/VoiceInput-LAN-Refinement"
lan_ip=192.168.28.244
model_port=11436
model_job=local.voiceinput.r22-lan-isolated-ollama
gateway_job=local.voiceinput.r22-lan-text-gateway
mode="$1"
node_binary="$2"
ollama_binary="$HOME/.local/bin/ollama"
model_manifest=registry.ollama.ai/library/qwen2.5/1.5b
expected_model=65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b
launch_domain="gui/$(id -u)"
cd "$root"

write_job() {
  local label="$1" args_json="$2" env_json="$3" tmp
  tmp=$(mktemp "$root/job.XXXXXXXX")
  "$node_binary" -e '
    const [label, root, argv, env] = process.argv.slice(1);
    process.stdout.write(JSON.stringify({Label: label, ProgramArguments: JSON.parse(argv),
      EnvironmentVariables: JSON.parse(env), WorkingDirectory: root, RunAtLoad: true,
      StandardOutPath: "/dev/null", StandardErrorPath: "/dev/null"}));
  ' "$label" "$root" "$args_json" "$env_json" > "$tmp"
  plutil -convert xml1 -o "$root/$label.plist" "$tmp"
  rm "$tmp"
  launchctl bootstrap "$launch_domain" "$root/$label.plist"
}
json_args() {
  "$node_binary" -e 'process.stdout.write(JSON.stringify(process.argv.slice(1)))' "$@"
}
json_env() {
  "$node_binary" -e 'process.stdout.write(JSON.stringify(Object.fromEntries(process.argv.slice(1).map(v=>[v.slice(0,v.indexOf("=")),v.slice(v.indexOf("=")+1)]))))' "$@"
}
require_free() {
  if lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null; then
    printf '%s\n' "Port $1 is already in use" >&2
    exit 1
  fi
}

case "$mode" in
  prepare)
    /sbin/ifconfig en0 | awk -v address="$lan_ip" '$1=="inet" && $2==address && $4=="0xffffff00"{found=1} END{exit !found}'
    if [[ ! -f ca.pem || ! -f server.pem || ! -f server.key || ! -f untrusted.pem || ! -f untrusted.key ]]; then
      cert_stage=$(mktemp -d "$root/cert.XXXXXXXX")
      trap 'rm -rf "$cert_stage"' EXIT
      cd "$cert_stage"
      cat > root.cnf <<'CERT'
[req]
prompt = no
distinguished_name = name
x509_extensions = root
[name]
CN = Voice Input R2.2 Mac 96 LAN Acceptance CA
[root]
basicConstraints = critical,CA:true,pathlen:0
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
CERT
      cat > server.cnf <<'CERT'
[server]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = IP:192.168.28.244
subjectKeyIdentifier = hash
CERT
      openssl req -x509 -new -newkey rsa:3072 -nodes -sha256 -days 7 \
        -config root.cnf -keyout issuer.key -out ca.pem >/dev/null 2>&1
      openssl req -new -newkey rsa:3072 -nodes -subj /CN=192.168.28.244 \
        -keyout server.key -out server.csr >/dev/null 2>&1
      openssl x509 -req -in server.csr -CA ca.pem -CAkey issuer.key -CAcreateserial \
        -sha256 -days 7 -extfile server.cnf -extensions server -out server.pem >/dev/null 2>&1
      openssl req -x509 -new -newkey rsa:3072 -nodes -sha256 -days 7 \
        -subj '/CN=192.168.28.244' -addext 'subjectAltName=IP:192.168.28.244' \
        -addext 'basicConstraints=critical,CA:FALSE' -addext 'extendedKeyUsage=serverAuth' \
        -keyout untrusted.key -out untrusted.pem >/dev/null 2>&1
      openssl verify -CAfile ca.pem -purpose sslserver server.pem
      mv ca.pem server.pem server.key untrusted.pem untrusted.key "$root/"
      cd "$root"
    fi
    if ! launchctl print "$launch_domain/$model_job" >/dev/null 2>&1; then
      require_free "$model_port"
      model_source="$HOME/.ollama/models"
      model_target="$root/models"
      manifest="$model_source/manifests/$model_manifest"
      [[ $(shasum -a 256 "$manifest" | cut -d ' ' -f1) == "$expected_model" ]]
      mkdir -p "$model_target/blobs" "$model_target/manifests/$(dirname "$model_manifest")"
      "$node_binary" -e '
        const {config, layers} = JSON.parse(require("fs").readFileSync(process.argv[1]));
        for (const {digest} of [config, ...layers]) {
          if (!/^sha256:[0-9a-f]{64}$/.test(digest)) process.exit(1);
          console.log(digest.replace(":", "-"));
        }
      ' "$manifest" > model-blobs.txt
      while IFS= read -r name; do
        if [[ ! -f "$model_target/blobs/$name" ]]; then
          cp -c "$model_source/blobs/$name" "$model_target/blobs/$name.staging"
          mv "$model_target/blobs/$name.staging" "$model_target/blobs/$name"
        fi
        [[ $(shasum -a 256 "$model_target/blobs/$name" | cut -d ' ' -f1) == "$(cut -c 8- <<< "$name")" ]]
      done < model-blobs.txt
      cp "$manifest" "$model_target/manifests/$model_manifest"
      write_job "$model_job" "$(json_args "$ollama_binary" serve)" \
        "$(json_env "OLLAMA_HOST=127.0.0.1:$model_port" "OLLAMA_MODELS=$model_target" \
          OLLAMA_MAX_LOADED_MODELS=1 OLLAMA_NUM_PARALLEL=2 OLLAMA_NO_CLOUD=1 OLLAMA_KEEP_ALIVE=2m)"
    fi
    ;;
  start)
    launchctl print "$launch_domain/$model_job" >/dev/null
    [[ -s bearer.sha256 ]]
    if ! launchctl print "$launch_domain/$gateway_job" >/dev/null 2>&1; then
      require_free 19443
      require_free 19444
      write_job "$gateway_job" "$(json_args "$node_binary" gateway.cjs)" '{}'
    fi
    ;;
  *) exit 2 ;;
esac
