#!/usr/bin/env bash
# Background services, each in its own tmux session (svc-<name>) with a restart loop (bin/service-loop.sh):
#   agents    the agent daemon and scheduler (tools/agent.mjs daemon)
#   webchat   the HQ chat bridge, #commands included (tools/webchat.mjs loop)
#   settings  applies what is changed in HQ's Settings (tools/settings.mjs loop)
#   access    with Discord: opens new channels to the paired owner every minute
# With Discord connected there is also the Manager's own session, "claude" (bin/run-manager.sh).
#
# Usage: bin/services.sh up | ls | start <name> | stop <name> | restart <name> | discord-off
#   up starts whatever isn't running, except what was stopped on purpose; the container runs it every few seconds.
set -u
W="$HOME/workspace"
LOGS="$HOME/agents/logs"
OFF="$HOME/agents/.services"
BROWSER=$(command -v chromium || true) # for screenshots and the Playwright tool; can be left out of the image
mkdir -p "$LOGS" "$OFF"

discord_on() {
  grep -q '^DISCORD_BOT_TOKEN=.' "$HOME/.claude/channels/discord/.env" 2>/dev/null && grep -q '^DISCORD_GUILD_ID=.' "$W/.env" 2>/dev/null
}
names() {
  echo "agents webchat settings"
  if discord_on; then echo "access"; fi
}
check() {
  case " $(names | tr '\n' ' ') " in *" $1 "*) ;; *) echo "No such service: $1" >&2; exit 1 ;; esac
}
running() { tmux has-session -t "=$1" 2>/dev/null; }

start() {
  running "svc-$1" && return 0
  # A clean environment: nothing from the Manager's session or the container leaks into a service.
  tmux new-session -d -s "svc-$1" -c "$W" \
    "exec env -i HOME='$HOME' USER='${USER:-agent}' SHELL=/bin/bash LANG=C.UTF-8 TERM=xterm \
      PATH='$HOME/.local/bin:$HOME/.bun/bin:/usr/local/bin:/usr/bin:/bin' DISABLE_AUTOUPDATER=1 \
      BUN_INSTALL_CACHE_DIR='$HOME/.bun/cache' ${BROWSER:+PLAYWRIGHT_MCP_EXECUTABLE_PATH='$BROWSER'} \
      bash '$W/bin/service-loop.sh' '$1'"
  echo "started: $1"
}
stop() {
  tmux kill-session -t "=svc-$1" 2>/dev/null && echo "stopped: $1"
  return 0
}
manager_up() {
  if discord_on && ! running claude; then
    tmux new-session -d -x 180 -y 50 -s claude "$W/bin/run-manager.sh"
    echo "started: the Manager"
  fi
}

case "${1:-up}" in
  up)
    for n in $(names); do [ -e "$OFF/$n.off" ] || start "$n"; done
    manager_up ;;
  ls)
    for n in $(names); do
      if running "svc-$n"; then echo "$n	running	log: $LOGS/$n.log"; else echo "$n	stopped"; fi
    done ;;
  start) check "${2:?name}"; rm -f "$OFF/$2.off"; start "$2" ;;
  stop) check "${2:?name}"; touch "$OFF/$2.off"; stop "$2" ;;
  restart) check "${2:?name}"; rm -f "$OFF/$2.off"; stop "$2"; sleep 1; start "$2" ;;
  discord-off) stop access; tmux kill-session -t "=claude" 2>/dev/null; rm -f "$HOME/agents/manager.state" ;;
  *) echo "Usage: bin/services.sh up | ls | start <name> | stop <name> | restart <name> | discord-off" >&2; exit 1 ;;
esac
