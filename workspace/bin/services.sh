#!/usr/bin/env bash
# Background services, each in its own tmux session with a restart loop:
#   agents   the agent daemon and scheduler (tools/agent.mjs daemon)
#   webchat  the HQ chat bridge (tools/webchat.mjs loop)
#   access   opens new Discord channels to the paired owner every minute
#
# Usage: bin/services.sh up | ls | restart <name> | stop <name>
set -u
W="$HOME/workspace"
LOGS="$HOME/agents/logs"
mkdir -p "$LOGS"

declare -A CMD=(
  [agents]="bun tools/agent.mjs daemon"
  [webchat]="bun tools/webchat.mjs loop"
  [access]="bun tools/discord.mjs sync-access; sleep 55"
)

start() {
  local name=$1
  tmux has-session -t "svc-$name" 2>/dev/null && return 0
  # A clean environment: the Manager's secrets never leak into a service.
  tmux new-session -d -s "svc-$name" -c "$W" \
    "env -i HOME='$HOME' USER='${USER:-agent}' SHELL=/bin/bash LANG=C.UTF-8 TERM=xterm \
      PATH='$HOME/.local/bin:$HOME/.bun/bin:/usr/local/bin:/usr/bin:/bin' DISABLE_AUTOUPDATER=1 \
      bash -c 'while true; do { ${CMD[$name]}; } >> \"$LOGS/$name.log\" 2>&1; sleep 5; done'"
  echo "started: $name"
}

case "${1:-up}" in
  up) for n in "${!CMD[@]}"; do start "$n"; done ;;
  ls)
    for n in "${!CMD[@]}"; do
      if tmux has-session -t "svc-$n" 2>/dev/null; then echo "$n	running	log: $LOGS/$n.log"; else echo "$n	stopped"; fi
    done ;;
  restart) tmux kill-session -t "svc-${2:?name}" 2>/dev/null; start "$2" ;;
  stop) tmux kill-session -t "svc-${2:?name}" 2>/dev/null && echo "stopped: $2" ;;
  *) echo "Usage: bin/services.sh up | ls | restart <name> | stop <name>" >&2; exit 1 ;;
esac
