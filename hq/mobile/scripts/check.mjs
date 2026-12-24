// Rules that are easy to get wrong, tried on real cases: addresses and pairing links as people type them, versions, the list
// of environments, and how a conversation folds.
//   npm run check
import assert from 'node:assert/strict';

import { candidates, looksLikeCode, parsePair, tidyCode } from '../src/hq/address.ts';
import * as env from '../src/hq/environments.ts';
import { layOut, roundsOf, since, took } from '../src/hq/lines.ts';
import { newer } from '../src/hq/version.ts';

const good = {
  'chat.example.com': ['https://chat.example.com'],
  ' https://Chat.Example.com/ ': ['https://chat.example.com'],
  'https://chat.example.com/#/commands': ['https://chat.example.com'],
  'chat.example.com:8443': ['https://chat.example.com:8443'],
  '192.168.1.5:3000': ['http://192.168.1.5:3000', 'https://192.168.1.5:3000'],
  'http://192.168.1.5:3000/': ['http://192.168.1.5:3000'],
  '100.100.1.1:3000': ['http://100.100.1.1:3000', 'https://100.100.1.1:3000'],
  'nas.local:3000': ['http://nas.local:3000', 'https://nas.local:3000'],
  nas: ['http://nas', 'https://nas'],
  '[fd00::1]:3000': ['http://[fd00::1]:3000', 'https://[fd00::1]:3000'],
  '8.8.8.8': ['https://8.8.8.8'],
};
for (const [typed, tries] of Object.entries(good)) assert.deepEqual(candidates(typed), tries, typed);

// Plain http goes to your own network and nowhere else.
for (const typed of ['http://chat.example.com', 'http://8.8.8.8', 'http://172.32.0.1', 'http://100.128.0.1']) assert.throws(() => candidates(typed), /has to be opened with https/, typed);
for (const typed of ['', 'ftp://x.com', 'https://', 'a b!c', '-bad.com', 'chat.example.com:99999']) assert.throws(() => candidates(typed), Error, typed);

assert.deepEqual(parsePair('chatforce://pair?u=https%3A%2F%2Fchat.example.com&c=AB12CD34'), { base: 'https://chat.example.com', code: 'AB12CD34' });
assert.deepEqual(parsePair('chatforce:///pair?c=ab12-cd34&u=nas:3000'), { base: 'http://nas:3000', code: 'AB12CD34' });
for (const link of ['https://example.com', 'chatforce://pair?u=chat.example.com', 'chatforce://pair?u=http://example.com&c=AB12CD34', 'chatforce://settings']) assert.equal(parsePair(link), null, link);

assert.equal(tidyCode(' ab12 cd34 '), 'AB12CD34');
assert.ok(looksLikeCode('ab12-cd34') && !looksLikeCode('correct horse'));
assert.ok(newer('1.0.10', '1.0.9') && newer('1.1.0', '1.0.99') && newer('1.0.1', '1.0'));
assert.ok(!newer('1.0.9', '1.0.10') && !newer('1.0.9', '1.0.9') && !newer('', '1.0.0'));

// ---------- environments ----------
{
  // An app that knew one server, signed in: that server is the first environment, open, and nothing it had is touched.
  const before = { mode: 'live', server: 'https://a.example', seen: { x: 5 }, read: ['n1'], seenAt: 7, ws: 'w2', settings: { replies: false } };
  let s = env.adopt(before, 'https://a.example', 'A');
  assert.deepEqual(s, { ...before, open: 'A', environments: [{ id: 'A', base: 'https://a.example' }] });
  assert.equal(env.adopt(s, 'https://z.example', 'Z'), s, 'only ever once');
  assert.deepEqual(env.adopt({ settings: 1 }, null, 'A'), { settings: 1, environments: [] });
  assert.equal(env.nameOf(env.envOf(s, 'A')), 'a.example');

  // A second one starts with nothing; the first one's marks wait for it.
  s = env.edit(s, 'A', { company: 'Acme', server: 'id-a' });
  let r = env.add(s, { base: 'https://b.example', server: 'id-b', company: 'Bolt' }, 'B');
  assert.equal(r.id, 'B');
  s = env.open(r.shelf, 'B');
  assert.deepEqual([s.open, s.seen, s.read, s.ws, s.settings], ['B', undefined, undefined, undefined, { replies: false }]);
  assert.deepEqual(env.envOf(s, 'A').marks, { seen: { x: 5 }, read: ['n1'], seenAt: 7, ws: 'w2' });
  s = { ...s, seen: { y: 1 }, drafts: { commands: 'half a sentence' } };
  s = env.open(s, 'A');
  assert.deepEqual([s.seen, s.ws, s.drafts, env.envOf(s, 'A').marks], [{ x: 5 }, 'w2', undefined, undefined]);
  s = env.open(s, 'B');
  assert.deepEqual([s.seen, s.drafts], [{ y: 1 }, { commands: 'half a sentence' }]);
  assert.equal(env.open(s, 'B'), s);

  // The same place again is the same row: by its own id at a new address, or by its address when it has no id.
  r = env.add(env.edit(s, 'A', { name: 'Work' }), { base: 'http://192.168.1.5:3000', server: 'id-a', company: 'Acme' }, 'C');
  assert.deepEqual([r.id, r.shelf.environments.length, env.envOf(r.shelf, 'A').base, env.nameOf(env.envOf(r.shelf, 'A'))], ['A', 2, 'http://192.168.1.5:3000', 'Work']);
  assert.equal(env.add({ environments: [{ id: 'A', base: 'https://a.example' }] }, { base: 'https://a.example', server: 'id-a' }, 'C').id, 'A');
  // Another one that moved into the same address is not.
  assert.equal(env.add(s, { base: 'https://a.example', server: 'id-new' }, 'C').id, 'C');

  // Removing the open one leaves nothing of it behind; removing another one changes nothing here.
  const gone = env.remove(s, 'B');
  assert.deepEqual([gone.open, gone.seen, gone.drafts, gone.environments.map((e) => e.id)], [undefined, undefined, undefined, ['A']]);
  assert.deepEqual([env.remove(s, 'A').open, env.remove(s, 'A').seen], ['B', { y: 1 }]);
  assert.deepEqual([env.open(s, null).open, env.open(s, null).seen, env.envOf(env.open(s, null), 'B').marks.seen], [undefined, undefined, { y: 1 }]);
}

// ---------- a conversation ----------
{
  const T = Date.parse('2026-12-24T09:00:00Z');
  const at = (min) => new Date(T + min * 60_000).toISOString();
  const msg = (id, min, author, o) => ({ id, at: at(min), time: '', author, text: id, ...o });
  const run = (agent, from, to, o) => ({ agent, file: `${from}`, start: T + from * 60_000, end: T + to * 60_000, ms: (to - from) * 60_000, what: 'Ran 1 command', ...o });
  const day = () => 'Today';
  const none = new Set();
  const kinds = (lines) => lines.map((l) => (l.t === 'msg' ? l.id : l.t));

  // Who speaks shows once; a new target is a line of its own; after a pause the face comes back.
  const talk = [msg('a', 0, 'ceo', { wake: ['qa'] }), msg('b', 1, 'ceo', { wake: ['qa'] }), msg('c', 2, 'ceo', { wake: ['backend'] }), msg('d', 20, 'ceo')];
  const said = layOut(talk, [], [], none, day).filter((l) => l.t === 'msg');
  assert.deepEqual(said.map((l) => l.head), [true, false, false, true]);
  assert.deepEqual(said.map((l) => l.aim), [['qa'], null, ['backend'], null]);

  // Work stands where it ended, four in a row at most; what ended before the first message isn't shown.
  assert.deepEqual(kinds(layOut(talk, [run('qa', 1, 1.5), run('qa', -9, -5)], [], none, day)), ['day', 'a', 'b', 'run', 'c', 'd']);
  const many = [21, 22, 23, 24, 25].map((n) => run('qa', n, n + 0.5));
  assert.deepEqual(kinds(layOut(talk, many, [], none, day)).slice(5), ['more', 'run', 'run', 'run']);
  assert.equal(kinds(layOut(talk, many, [], new Set(['more:qa/21']), day)).filter((k) => k === 'run').length, 5);

  // A round that is over folds between the order and the last word on it, and says how long it was worked on.
  const round = [msg('order', 0, 'owner'), msg('1', 5, 'ceo'), msg('2', 9, 'qa', { isNew: true }), msg('3', 30, 'qa'), msg('last', 40, 'ceo'), msg('next', 60, 'owner'), msg('4', 61, 'ceo')];
  const runs = [run('ceo', 1, 11), run('qa', 6, 26)];
  const folds = roundsOf(round.map((m) => ({ at: Date.parse(m.at), from: m.author, id: m.id })), runs.map((r) => r.start), true);
  assert.deepEqual(folds.map((f) => f.keep), ['last']);
  const lines = layOut(round, runs, folds, none, day);
  assert.deepEqual(kinds(lines), ['day', 'order', 'new', 'fold', 'last', 'next', '4']);
  const f = lines.find((l) => l.t === 'fold');
  assert.deepEqual([f.said, f.ms, f.who], [3, 25 * 60_000, ['ceo', 'qa']]);
  assert.deepEqual(kinds(layOut(round, runs, folds, new Set([f.id]), day)), ['day', 'order', 'fold', '1', 'new', '2', 'run', 'run', '3', 'last', 'next', '4']);
  // Three things or fewer never fold, and neither does what is still going on.
  assert.equal(roundsOf([{ at: 1, from: 'owner', id: 'o' }, { at: 2, from: 'qa', id: 'x' }, { at: 3, from: 'qa', id: 'y' }], [], false).length, 0);
  assert.equal(roundsOf(round.slice(0, 5).map((m) => ({ at: Date.parse(m.at), from: m.author, id: m.id })), [], true).length, 0);

  assert.deepEqual([took(42_000), took(252_000), took(180_000), took(5_280_000), took(3_600_000)], ['42s', '4m 12s', '3m', '1h 28m', '1h']);
  assert.deepEqual([since(0, 42_000), since(0, 252_000), since(0, 5_280_000)], ['42s', '4m', '1h 28m']);
}
console.log('Addresses, links, versions, environments and conversations are fine.');
