#!/usr/bin/env bash
# Starts the agent container. Needs nothing from the outside: no Discord, no Claude sign-in, no .env. What is missing is
# connected later in Settings.
set -euo pipefail

WS="$HOME/workspace"
mkdir -p "$WS" "$HOME/agents" "$HOME/projects" "$HOME/hq-outbox/settings" "$HOME/hq-outbox/att"
chmod 770 "$HOME/hq-outbox" "$HOME/hq-outbox/settings" "$HOME/hq-outbox/att"

# Code (tools/, bin/) always comes from the image, so rebuilding the image upgrades it.
# Everything else (CLAUDE.md, config.json, team.json, layouts/, .claude/) is yours: seeded once, never overwritten.
cp -Rn /opt/workspace/. "$WS/"
rm -rf /home/agent/workspace/tools /home/agent/workspace/bin # written out, so an empty variable can never widen it
cp -R /opt/workspace/tools /opt/workspace/bin "$WS/"
chmod +x "$WS/bin/"*.sh
[ -f "$WS/.env" ] || cp "$WS/.env.example" "$WS/.env"

# Discord from .env, for a setup without the web app. Only when it changed since the last start: what was connected or
# disconnected in Settings after that stays.
token_file="$HOME/.claude/channels/discord/.env"
seeded="$HOME/agents/.discord-seeded"
if [ -n "${DISCORD_BOT_TOKEN:-}" ] && [ -n "${DISCORD_GUILD_ID:-}" ]; then
  mark=$(printf '%s\n%s' "$DISCORD_BOT_TOKEN" "$DISCORD_GUILD_ID" | sha256sum | cut -c1-64)
  if [ "$(cat "$seeded" 2>/dev/null || true)" != "$mark" ]; then
    # The plugin's own file: the token is never in the environment of Claude Code or a service.
    (umask 077; mkdir -p "$(dirname "$token_file")"; printf 'DISCORD_BOT_TOKEN=%s\n' "$DISCORD_BOT_TOKEN" > "$token_file")
    { grep -v '^DISCORD_GUILD_ID=' "$WS/.env" || true; echo "DISCORD_GUILD_ID=$DISCORD_GUILD_ID"; } > "$WS/.env.tmp"
    mv "$WS/.env.tmp" "$WS/.env"
    echo "$mark" > "$seeded"
  fi
fi
unset DISCORD_BOT_TOKEN DISCORD_GUILD_ID

# Accept the one-time bypass warning up front, so an unattended restart never waits on the terminal.
if [ -n "${CLAUDE_SKIP_PERMISSIONS:-}" ]; then
  us="$HOME/.claude/settings.json"
  mkdir -p "$HOME/.claude"
  [ -s "$us" ] || echo '{}' > "$us"
  jq '.skipDangerousModePermissionPrompt = true' "$us" > "$us.tmp" && mv "$us.tmp" "$us"
fi

# Left over from before the container stopped.
rm -f "$HOME/agents/manager.state" "$HOME/agents/.services/"*.json

echo "[entrypoint] Chatforce is starting. Open it in your browser, or see the services: docker compose exec chatforce workspace/bin/services.sh ls"
stop() {
  trap - TERM INT
  tmux kill-server 2>/dev/null || true
  sleep 3 # the daemon puts unfinished work back in the queue
  exit 0
}
trap stop TERM INT
# Keep the services running. One that was stopped in Settings stays stopped.
while true; do
  "$WS/bin/services.sh" up || true
  sleep 10 &
  wait $! || true
done
