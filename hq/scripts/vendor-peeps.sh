#!/bin/sh
# Rebuilds public/vendor/dicebear-open-peeps.js from npm. The web app itself has no build step:
# the bundle is committed, and this script is only for updating DiceBear.
#
#   sh scripts/vendor-peeps.sh            (needs Bun)
set -eu
CORE=11.2.1
STYLES=11.2.0
HERE=$(cd "$(dirname "$0")/.." && pwd)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

cp "$HERE/scripts/peeps-entry.js" "$TMP/entry.js"
cd "$TMP"
printf '{"name":"vendor","private":true}\n' > package.json
bun add --exact "@dicebear/core@$CORE" "@dicebear/styles@$STYLES" >/dev/null
bun build entry.js --outfile out.js --minify --format iife --target browser >/dev/null

mkdir -p "$HERE/public/vendor"
{
  printf '/*! DiceBear core %s (MIT, https://github.com/dicebear/dicebear)\n' "$CORE"
  printf ' *  Open Peeps style from @dicebear/styles %s: remix of "Open Peeps" by Pablo Stanley, CC0 1.0 (https://www.openpeeps.com/)\n' "$STYLES"
  printf ' *  Built by hq/scripts/vendor-peeps.sh. Do not edit by hand. */\n'
  cat out.js
} > "$HERE/public/vendor/dicebear-open-peeps.js"
echo "wrote public/vendor/dicebear-open-peeps.js ($(wc -c < "$HERE/public/vendor/dicebear-open-peeps.js") bytes)"
