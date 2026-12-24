#!/usr/bin/env bash
# End to end: builds the images, starts the stack as a new installation would (no .env, no Discord, no Claude sign-in)
# under a throwaway name, and drives it through the outbox. Uses made-up keys only. Removes everything it made.
#   workspace/test/e2e/run.sh
#   KEEP=1 leaves the stack running, PORT=4020 is the web app's port, NO_REAL_TOOLS=1 skips the two tools that need the
#   internet
set -euo pipefail
cd "$(dirname "$0")/../../.."
export CHATFORCE_PORT="${PORT:-4020}" CHATFORCE_PASSWORD="" DISCORD_BOT_TOKEN="" DISCORD_GUILD_ID=""
dc() { docker compose -p chatforce-e2e --env-file /dev/null -f docker-compose.yml -f workspace/test/e2e/compose.yml "$@"; }
end() {
  code=$?
  if [ $code -ne 0 ]; then dc logs --tail 40; dc exec -T chatforce bash -c 'tail -n 30 agents/logs/*.log agents/webchat.log' || true; fi
  [ -n "${KEEP:-}" ] || dc down -v --rmi local --remove-orphans > /dev/null 2>&1
  exit $code
}
trap end EXIT
dc down -v --remove-orphans > /dev/null 2>&1 || true
dc up -d --build --wait --wait-timeout 180

curl -fsS "http://127.0.0.1:$CHATFORCE_PORT/healthz" > /dev/null && echo "ok   the web app answers on port $CHATFORCE_PORT"
dc exec -T ${NO_REAL_TOOLS:+-e NO_REAL_TOOLS=1} web bun /e2e/drive.mjs catalog
# A Claude account that is signed in on the same machine: its token must never reach another provider.
dc exec -T chatforce bash -c 'mkdir -p ~/.claude; umask 077; echo "{\"claudeAiOauth\":{\"accessToken\":\"sk-ant-oat01-decoy\",\"refreshToken\":\"sk-ant-ort01-decoy\",\"expiresAt\":9999999999999,\"scopes\":[\"user:inference\"]}}" > ~/.claude/.credentials.json'
dc exec -T web bun /e2e/drive.mjs run
dc exec -T chatforce bash -c 'cd ~/workspace && bun tools/board.mjs new demo "Demo" "A small test"'
dc exec -T web bun /e2e/drive.mjs code

# From inside: keys are only in secrets.env and in the engine's own store, and nothing crash-loops.
dc exec -T chatforce bash -c '
  found=$(grep -rlE "e2e-right-key|e2e-probe-key|decoy-token|decoy-anthropic" "$HOME" --exclude-dir=.npm --exclude-dir=.bun --exclude-dir=e2e 2>/dev/null | grep -vE "/.config/chatforce/secrets.env$|/.engine/data/userdata/secrets/" || true)
  [ -z "$found" ] && echo "ok   keys are only where they belong" || { echo "FAIL a key is also in: $found"; exit 1; }
  curl -sm 5 -o /dev/null http://web:3000/healthz && { echo "FAIL the agents can reach the web app"; exit 1; } || echo "ok   the agents can not reach the web app"
  grep -L "\"restarts\":0" agents/.services/*.json | grep . && { echo "FAIL a service restarted"; exit 1; } || echo "ok   no service restarted"'
