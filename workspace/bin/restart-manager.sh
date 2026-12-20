#!/usr/bin/env bash
# Restart the Manager so new secrets, MCP servers or settings are picked up.
# Safe to call from inside the Manager's own session: the restart runs in the background after a short delay.
set -euo pipefail
mkdir -p "$HOME/agents"
date -u +%Y-%m-%dT%H:%M:%SZ > "$HOME/agents/manager-restart.at"
setsid nohup bash -c '
  sleep "$1"
  tmux kill-session -t claude 2>/dev/null || true
  tmux new-session -d -s claude "$HOME/workspace/bin/run-manager.sh"
' _ "${1:-5}" > /dev/null 2>&1 &
echo "The Manager restarts in ${1:-5} seconds."
