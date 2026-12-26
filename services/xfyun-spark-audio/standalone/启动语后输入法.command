#!/bin/zsh
# Local preview only. The app and model are served from the loopback interface.
set -eu
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
TOOLS="$(cd "$(dirname "$0")" && pwd)"
BROWSER='/Applications/ego lite.app'
if [[ ! -x "$BROWSER/Contents/MacOS/ego lite" ]]; then
  echo '没有找到 EGO lite，请先安装浏览器。'; exit 1
fi
if lsof -nP -iTCP:19172-19173 -sTCP:LISTEN >/dev/null; then
  echo '预览端口正在使用。请先关闭上一次启动的预览窗口。'; exit 1
fi
WORK="$(mktemp -d /private/tmp/yuho-ego.XXXXXXXX)"
server=''
cleanup() {
  if [[ -n "$server" ]]; then
    kill -TERM "$server" 2>/dev/null || true
    wait "$server" 2>/dev/null || true
  fi
  rm -rf -- "$WORK"
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM
cd "$WORK"
export TMPDIR="$WORK/"
echo '正在准备本机普通话识别，文稿由浏览器保存在本机。'
if ! npm pack vosk-browser@0.0.8 --offline --ignore-scripts --registry=https://registry.npmjs.org --silent > /dev/null; then
  echo '本机缺少离线运行库。请按构建说明缓存 vosk-browser 0.0.8。'; exit 1
fi
APP="$(python3 -B "$TOOLS/stage.py" --web "$WORK/vosk-browser-0.0.8.tgz")"
cd "$APP"
env -i HOME="$HOME" PATH="$PATH" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 CI=1 EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1 EXPO_NO_DOTENV=1 node scripts/web.cjs 19172 19173 > "$WORK/server.log" 2>&1 &
server=$!
for i in {1..100}; do
  if ! kill -0 "$server" 2>/dev/null; then echo '本机预览服务启动失败。'; exit 1; fi
  if curl --noproxy '*' --fail --max-time 2 --silent -o /dev/null http://127.0.0.1:19172/; then
    echo '请保留这个窗口。用完后按 Control+C 退出。'
    if [[ "$#" -eq 0 ]]; then open -a "$BROWSER" http://127.0.0.1:19172/
    elif [[ "$1" != '--test' ]]; then echo '未知参数'; exit 1; fi
    wait "$server"; exit $?
  fi
  sleep 1
done
echo '启动超时，请关闭后重试。'; exit 1
