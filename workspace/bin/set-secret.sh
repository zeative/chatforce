#!/usr/bin/env bash
# Store a secret (an API token, say) on the server without sending it through chat. The owner runs this over SSH.
# Usage: bin/set-secret.sh <NAME>        e.g. bin/set-secret.sh CONTEXT7_API_KEY
# Saved in ~/.config/chatforce/secrets.env (mode 600). Agents get it on their next run;
# the Manager after bin/restart-manager.sh.
set -euo pipefail
name="${1:?Usage: bin/set-secret.sh <NAME>}"
[[ "$name" =~ ^[A-Z][A-Z0-9_]*$ ]] || { echo "The name must be UPPER_CASE_WITH_UNDERSCORES" >&2; exit 1; }
file="$HOME/.config/chatforce/secrets.env"
mkdir -p "$(dirname "$file")"; touch "$file"; chmod 600 "$file"
read -r -s -p "Paste the value of $name (it won't be shown): " value; echo
[ -n "$value" ] || { echo "Empty, nothing saved." >&2; exit 1; }
grep -v "^$name=" "$file" > "$file.tmp" || true
printf "%s='%s'\n" "$name" "${value//\'/\'\\\'\'}" >> "$file.tmp"
mv "$file.tmp" "$file"; chmod 600 "$file"
echo "OK: $name saved."
