# What the app kept before the update, against what it has after it.
import json, sys
def load(f): return dict(l.rstrip('\n').split('\t', 1) for l in open(f) if '\t' in l)
a, b = (json.loads(load(f).get('chatforce.prefs.v1', '{}')) for f in sys.argv[1:3])
bad = 0
for k in ('mode', 'server', 'seen', 'read', 'seenAt', 'ws', 'settings'):
    same = a.get(k) == b.get(k); bad += not same
    print('ok  ' if same else 'FAIL', k, 'the same' if same else f'{a.get(k)} -> {b.get(k)}')
e = b.get('environments') or []
ok = len(e) == 1 and b.get('open') == e[0]['id'] and e[0]['base'] == a.get('server'); bad += not ok
print('ok  ' if ok else 'FAIL', 'one environment, open:', json.dumps(e))
sys.exit(bool(bad))
