#!/usr/bin/env bash
# Runs one background service, and runs it again when it ends. bin/services.sh starts this inside tmux.
# A service that keeps ending right away waits longer each time (up to a minute) instead of spinning.
# Usage: bin/service-loop.sh <name>
set -u
name=${1:?Usage: bin/service-loop.sh <name>}
cd "$HOME/workspace" || exit 1
state="$HOME/agents/.services/$name.json"
mkdir -p "$HOME/agents/.services" "$HOME/agents/logs"
exec >> "$HOME/agents/logs/$name.log" 2>&1

case $name in
  agents)   run() { bun tools/agent.mjs daemon; } ;;
  webchat)  run() { bun tools/webchat.mjs loop; } ;;
  settings) run() { bun tools/settings.mjs loop; } ;;
  access)   run() { while bun tools/discord.mjs sync-access; do sleep 55; done; } ;;
  *) echo "Unknown service: $name" >&2; exit 1 ;;
esac

# Read by tools/settings.mjs, which shows the services in the web app.
save() {
  printf '{"up":%s,"since":%s,"restarts":%s,"fails":%s}\n' "$1" "$start" "$restarts" "$fails" > "$state.tmp" && mv "$state.tmp" "$state"
}
restarts=0
fails=0
while true; do
  start=$(date +%s)
  save true
  run
  code=$?
  ran=$(( $(date +%s) - start ))
  restarts=$((restarts + 1))
  if [ "$ran" -ge 60 ]; then fails=0; else fails=$((fails + 1)); fi
  wait=$((fails < 6 ? 2 ** fails : 60))
  save false
  echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $name ended (exit $code) after ${ran}s, starting again in ${wait}s"
  sleep "$wait"
done
