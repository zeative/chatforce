#!/usr/bin/env bash
set -euo pipefail

WS="$HOME/workspace"
mkdir -p "$WS" "$HOME/agents" "$HOME/projects" "$HOME/hq-outbox"

# Code (tools/, bin/) always comes from the image, so rebuilding the image upgrades it.
# Everything else (CLAUDE.md, config.json, team.json, layouts/, .claude/) is yours: seeded once, never overwritten.
cp -rn /opt/workspace/. "$WS/"
rm -rf "$WS/tools" "$WS/bin"
cp -r /opt/workspace/tools /opt/workspace/bin "$WS/"
chmod +x "$WS/bin/"*.sh
[ -f "$WS/.env" ] || cp "$WS/.env.example" "$WS/.env"
if [ -n "${DISCORD_GUILD_ID:-}" ]; then
  grep -v '^DISCORD_GUILD_ID=' "$WS/.env" > "$WS/.env.tmp" || true
  echo "DISCORD_GUILD_ID=$DISCORD_GUILD_ID" >> "$WS/.env.tmp"
  mv "$WS/.env.tmp" "$WS/.env"
fi

# Hand the token to the plugin's own file, so Claude's shell environment never carries it.
if [ -n "${DISCORD_BOT_TOKEN:-}" ]; then
  mkdir -p "$HOME/.claude/channels/discord"
  (umask 077; printf 'DISCORD_BOT_TOKEN=%s\n' "$DISCORD_BOT_TOKEN" > "$HOME/.claude/channels/discord/.env")
fi
unset DISCORD_BOT_TOKEN

# Accept the one-time bypass warning up front, so an unattended restart never waits on the terminal.
if [ -n "${CLAUDE_SKIP_PERMISSIONS:-}" ]; then
  us="$HOME/.claude/settings.json"
  mkdir -p "$HOME/.claude"
  [ -s "$us" ] || echo '{}' > "$us"
  jq '.skipDangerousModePermissionPrompt = true' "$us" > "$us.tmp" && mv "$us.tmp" "$us"
fi

if [ ! -d "$HOME/.claude/plugins/marketplaces/claude-plugins-official" ]; then
  claude plugin marketplace add anthropics/claude-plugins-official || true
fi
claude plugin install discord@claude-plugins-official --scope user >/dev/null 2>&1 || true

tmux new-session -d -s claude "$WS/bin/run-manager.sh"
echo "[entrypoint] The Manager is running in tmux session 'claude' (docker exec -it <container> tmux attach -t claude)"

while tmux has-session -t claude 2>/dev/null; do sleep 10; done
echo "[entrypoint] tmux session ended, exiting"
