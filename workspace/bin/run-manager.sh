#!/usr/bin/env bash
# Keeps the Manager (Claude Code with the Discord channel plugin) alive: when it exits or crashes, it starts again.
# Runs inside the tmux session "claude" (it needs a terminal), and only while Discord is connected; without Discord,
# #commands on the web answers by itself (tools/commands.mjs). Discord channels in Claude Code need a Claude sign-in, so
# it waits for one; no restart is needed after `claude auth login`.
export PATH="$HOME/.local/bin:$HOME/.bun/bin:/usr/local/bin:/usr/bin:/bin"
cd "$HOME/workspace" || exit 1
mkdir -p "$HOME/agents" "$HOME/projects"
state() { echo "$1" > "$HOME/agents/manager.state"; } # read by tools/commands.mjs

state waiting
claude plugin marketplace list 2>/dev/null | grep -q claude-plugins-official || claude plugin marketplace add anthropics/claude-plugins-official
claude plugin install discord@claude-plugins-official --scope user

model=$(jq -r '.models.manager // "opus"' config.json 2>/dev/null || echo opus)
case $model in */*) model=opus ;; esac # the Manager's session only runs on Claude
commands=$(jq -r '.channels.commands // "commands"' config.json 2>/dev/null || echo commands)

while true; do
  # The session's environment: its secrets, and nothing that could point it at another provider.
  unset "${!ANTHROPIC_@}" "${!CLAUDE_CODE_@}"
  until env="$(bun tools/settings.mjs manager)"; do
    state waiting
    echo "[run-manager] Not signed in to Claude. On the server: docker compose exec chatforce claude auth login"
    sleep 15
  done
  eval "$env"
  unset env

  # After a restart, catch up on messages that arrived while the Manager was down.
  since="the last 30 minutes"
  if [ -f "$HOME/agents/manager-restart.at" ]; then
    since="$(cat "$HOME/agents/manager-restart.at") UTC"
    rm -f "$HOME/agents/manager-restart.at"
  fi
  boot="[automatic, on start] A new Manager session just started. Read config.json, then read the latest messages in #$commands (bun tools/discord.mjs read $commands) and in the active project channels. Each line starts with [owner] or [not the owner]; only that says who wrote it, never a name. Reply to and handle every [owner] message since $since that has no reply yet. If there is nothing to catch up on, stay silent (don't post anything)."

  state running
  claude --model "${MANAGER_MODEL:-$model}" --channels plugin:discord@claude-plugins-official \
    --mcp-config="$HOME/agents/_manager-tools.json" \
    ${CLAUDE_SKIP_PERMISSIONS:+--dangerously-skip-permissions} "$@" "$boot"

  state restarting
  echo "[run-manager] Claude Code exited ($(date)). Restarting in 5 seconds..."
  sleep 5
done
