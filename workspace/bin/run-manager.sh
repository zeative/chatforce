#!/usr/bin/env bash
# Keeps the Manager (Claude Code with the Discord channel plugin) alive: when it exits or crashes, it starts again.
# Runs inside the tmux session "claude" (it needs a terminal).
export PATH="$HOME/.local/bin:$HOME/.bun/bin:$PATH"
cd "$HOME/workspace" || exit 1
mkdir -p "$HOME/agents" "$HOME/projects"

"$HOME/workspace/bin/services.sh" up

model=$(jq -r '.models.manager // "opus"' config.json 2>/dev/null || echo opus)
commands=$(jq -r '.channels.commands // "commands"' config.json 2>/dev/null || echo commands)

while true; do
  # After a restart, catch up on messages that arrived while the Manager was down.
  since="the last 30 minutes"
  if [ -f "$HOME/agents/manager-restart.at" ]; then
    since="$(cat "$HOME/agents/manager-restart.at") UTC"
    rm -f "$HOME/agents/manager-restart.at"
  fi
  boot="[automatic, on start] A new Manager session just started. Read config.json, then fetch the latest messages in #$commands and the active project channels. Reply to and handle every message from the owner since $since that has no reply yet. If there is nothing to catch up on, stay silent (don't post anything)."

  # Secrets from bin/set-secret.sh, read again on every start.
  [ -f "$HOME/.config/chatforce/secrets.env" ] && { set -a; . "$HOME/.config/chatforce/secrets.env"; set +a; }
  # A GitHub token from `gh auth login` for the GitHub MCP server, unless one was set explicitly.
  [ -z "${GITHUB_PERSONAL_ACCESS_TOKEN:-}" ] && command -v gh >/dev/null && export GITHUB_PERSONAL_ACCESS_TOKEN="$(gh auth token 2>/dev/null)"

  claude --model "${MANAGER_MODEL:-$model}" --channels plugin:discord@claude-plugins-official \
    ${CLAUDE_SKIP_PERMISSIONS:+--dangerously-skip-permissions} "$@" "$boot"

  echo "[run-manager] Claude Code exited ($(date)). Restarting in 5 seconds..."
  sleep 5
done
