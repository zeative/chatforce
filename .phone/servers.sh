#!/bin/bash
# Demo servers on this computer: Kite Labs on 4030, a fresh one called Harbor on 4031, one from before all this on 4032.
R="$(pwd)"
make() { # name port kind company tree
  d=/tmp/cf-$1; rm -rf $d; mkdir -p $d/home $d/outbox $d/state
  bun $5/hq/test/demo-home/make.mjs $d/home $3 >/dev/null
  [ -f $5/hq/test/demo-home/pieces.mjs ] && [ "$3" = --v2 ] && bun $5/hq/test/demo-home/pieces.mjs $d/home >/dev/null
  nohup bun $5/hq/test/demo-home/agents.mjs $d/home $d/outbox $3 --delay 700 > $d/agents.log 2>&1 &
  start "$1" "$2" "$4" "$5"
}
start() { d=/tmp/cf-$1; cd $4/hq; DATA_DIR=$d/home OUTBOX_DIR=$d/outbox STATE_DIR=$d/state PORT=$2 CHATFORCE_INSECURE_COOKIE=1 CHATFORCE_PASSWORD=demo-password-1 CHATFORCE_COMPANY="$3" nohup bun server.mjs >> $d/server.log 2>&1 & echo $! > /tmp/cf-$1.pid; for i in $(seq 30); do curl -fs localhost:$2/api/meta >/dev/null && return; sleep 0.5; done; echo "no server on $2"; }
stop() { kill "$(cat /tmp/cf-$1.pid)"; }
forget() { stop "$1"; sleep 1; python3 - "/tmp/cf-$1/state/auth.json" <<'PY'
import json, sys
a = json.load(open(sys.argv[1])); a['sessions'] = {}; json.dump(a, open(sys.argv[1], 'w'))
PY
}
code() { curl -s -c /tmp/jar -H "origin: http://localhost:$1" -H 'content-type: application/json' -d '{"password":"demo-password-1"}' localhost:$1/api/login >/dev/null; curl -s -b /tmp/jar -X POST -H "origin: http://localhost:$1" localhost:$1/api/pair | python3 -c 'import json,sys; print(json.load(sys.stdin)["code"])'; }
"$@"
