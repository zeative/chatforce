#!/usr/bin/env bash
# The web app with made-up data, in Docker (no Bun needed on this machine):
#
#   hq/test/demo.sh up [port] [--v2 | --v1 | --empty | --new]     default port 4010; log in with demo-password-1
#   hq/test/demo.sh down [port]
#   REAL=1 hq/test/demo.sh up …       changes are applied by the agent server's own code (workspace/tools/manage.mjs)
#
# --new starts without a password and without an agent server, as on a first `docker compose up`: the setup code is in
# `docker logs hq-demo-<port>`. The data is in $TMPDIR/hq-demo-<port>; see demo-home/make.mjs and agents.mjs.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cmd="${1:-up}"; port=4010; kind="--v2"
for a in "${@:2}"; do case "$a" in --*) kind="$a" ;; *) port="$a" ;; esac; done
name="hq-demo-$port"; dir="${TMPDIR:-/tmp}/$name"; me="$(id -u):$(id -g)"
docker rm -f "$name" "$name-agents" >/dev/null 2>&1 || true
[ "$cmd" = down ] && { rm -rf "$dir"; exit 0; }
rm -rf "$dir"; mkdir -p "$dir/home" "$dir/outbox" "$dir/state"
run() { docker run --rm -d --user "$me" --cpus 2 --memory 1g "$@"; }
docker run --rm --user "$me" -v "$here/demo-home:/demo:ro" -v "$dir/home:/home/demo" oven/bun:1-alpine bun /demo/make.mjs /home/demo "$kind"
if [ "$kind" != --new ]; then
  run --name "$name-agents" -v "$here/demo-home:/demo:ro" -v "$here/../../workspace/tools:/tools:ro" -v "$dir/home:/home/demo" -v "$dir/outbox:/outbox" oven/bun:1-alpine \
    bun /demo/agents.mjs /home/demo /outbox "$kind" --delay "${DELAY:-700}" ${REAL:+--manage /tools/manage.mjs} >/dev/null
fi
run --name "$name" -p "127.0.0.1:$port:3000" -v "$here/..:/app:ro" -v "$dir/home:/data:ro" -v "$dir/outbox:/outbox" -v "$dir/state:/state" -w /app \
  -e CHATFORCE_INSECURE_COOKIE=1 -e "CHATFORCE_PASSWORD=$([ "$kind" = --new ] || echo "${CHATFORCE_PASSWORD-demo-password-1}")" oven/bun:1-alpine bun server.mjs >/dev/null
echo "http://127.0.0.1:$port"
