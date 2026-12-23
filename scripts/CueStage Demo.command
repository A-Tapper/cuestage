#!/bin/zsh
# Double-click to reopen the local demo. Keep the terminal open while presenting.
set -eu
cd "${0:A:h}/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export PORT=3010 CUESTAGE_DEMO_DIR="$PWD/data/team-demo"
entry="$CUESTAGE_DEMO_DIR/Open CueStage.html"
url="http://127.0.0.1:$PORT"
check_server() {
  curl --noproxy '*' -fsS --max-time 2 "$url/api/auth/session" 2>/dev/null | grep -q '"teamMode":true'
}
open_demo() {
  if [[ -d /Applications/Comet.app ]]; then
    open -a Comet "$entry"
  else
    open "$entry"
  fi
}
if check_server; then
  open_demo
  exit 0
fi
if [[ ! -f apps/web/team-dist/index.html || ! -f apps/server/dist/index.js ]]; then
  npm run build:team
fi
node scripts/start-team.mjs &
server=$!
trap 'kill -TERM "$server" 2>/dev/null || true' EXIT
for attempt in {1..100}; do
  kill -0 "$server" 2>/dev/null || { wait "$server"; exit 1; }
  if [[ -s "$entry" ]] && check_server; then
    sleep 0.2
    open_demo
    wait "$server"
    exit 0
  fi
  sleep 0.1
done
echo "Не удалось запустить CoreStudio на порту 3010."
exit 1
