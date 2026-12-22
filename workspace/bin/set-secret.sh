#!/usr/bin/env bash
# Store a secret (an API token, say) from a shell on the server. HQ's Settings, Secrets does the same in the browser.
# Usage: bin/set-secret.sh <NAME>        e.g. bin/set-secret.sh CONTEXT7_API_KEY
# Saved in ~/.config/chatforce/secrets.env (mode 600). Agents get it on their next run;
# the Manager after bin/restart-manager.sh.
set -euo pipefail
umask 077
name="${1:?Usage: bin/set-secret.sh <NAME>}"
[[ "$name" =~ ^[A-Z][A-Z0-9_]*$ ]] || { echo "The name must be UPPER_CASE_WITH_UNDERSCORES" >&2; exit 1; }
file="$HOME/.config/chatforce/secrets.env"
mkdir -p "$(dirname "$file")"; touch "$file"; chmod 600 "$file"
read -r -s -p "Paste the value of $name (it won't be shown): " value; echo
[ -n "$value" ] || { echo "Empty, nothing saved." >&2; exit 1; }
case $value in sk-ant-oat*|sk-ant-ort*) echo "That is a Claude account token. Sign in with 'claude auth login' instead." >&2; exit 1 ;; esac
grep -v "^$name=" "$file" > "$file.tmp" || true
printf "%s='%s'\n" "$name" "${value//\'/\'\\\'\'}" >> "$file.tmp"
mv "$file.tmp" "$file"; chmod 600 "$file"
echo "OK: $name saved."
