// A conversation as the lines that are drawn: messages, the work between them, and rounds that are over, folded into one
// line. The same rules as the web's (hq/public/runs.js and renderFeed in app.js). No React Native in here, so it can be
// tested on its own (scripts/check.mjs).
import type { Msg } from '@/data';

// A finished run: who, which log, what it did, how long it took and how it went.
export type Done = { agent: string; file: string; start: number; end: number; ms?: number; what: string; bad?: boolean };
export type Fold = { from: number; to: number; keep: string };
export type Line =
  | { t: 'msg'; id: string; m: Msg; head: boolean; aim: string[] | null }
  | { t: 'run'; id: string; run: Done }
  | { t: 'more'; id: string; n: number; open: boolean }
  | { t: 'fold'; id: string; open: boolean; who: string[]; ms: number; said: number }
  | { t: 'day'; id: string; label: string }
  | { t: 'new'; id: string };

const MIN = 60_000;
// What someone says next within this long goes without their face.
const GROUP = 7 * MIN;
const SILENCE = 6 * 60 * MIN;
const time = (at: string | undefined) => (at ? Date.parse(at) || 0 : 0);

// A round is an order and everything it set off, up to the next order or a long silence. Once it is over, what lies between
// the order and the last word on it folds: everything after `from` up to `to`, except the message `keep`.
export function roundsOf(msgs: { at: number; from: string; id: string }[], runs: number[], live: boolean): Fold[] {
  type Round = { from: number; to: number; keep: string | null; n: number };
  const rounds: Round[] = [];
  let r: Round | null = null;
  for (const m of msgs) {
    const order = m.from === 'owner' || m.from === 'manager';
    if (!r || (order && r.keep) || m.at - r.to > SILENCE) rounds.push((r = { from: m.at - 1, to: m.at, keep: null, n: 0 }));
    if (order && !r.keep) r.from = m.at;
    else if (m.from !== 'system') {
      r.keep = m.id;
      r.n++;
    }
    r.to = m.at;
  }
  return rounds
    .filter((x, i) => x.keep && (i < rounds.length - 1 || !live))
    .filter((x) => x.n - 1 + runs.filter((t) => t > x.from && t <= x.to).length >= 3)
    .map(({ from, to, keep }) => ({ from, to, keep: keep! }));
}

type Item = { at: number; m?: Msg; run?: Done };

// Messages with the finished runs between them, each where it ended. Work from before the oldest message shown belongs to
// messages that aren't here any more.
function between(list: Msg[], runs: Done[]): Item[] {
  const first = time(list[0]?.at);
  const rest = runs.filter((r) => !first || r.end >= first).sort((a, b) => a.end - b.end);
  const out: Item[] = [];
  let i = 0;
  for (const m of list) {
    const at = time(m.at);
    while (at && i < rest.length && rest[i].end <= at) out.push({ at: rest[i].end, run: rest[i++] });
    out.push({ at, m });
  }
  return [...out, ...rest.slice(i).map((run) => ({ at: run.end, run }))];
}

export function layOut(list: Msg[], runs: Done[], folds: Fold[], open: ReadonlySet<string>, dayOf: (at: number) => string): Line[] {
  const out: Line[] = [];
  let prev: { from: string; name?: string; where?: string; aim: string; at: number } | null = null;
  let day = '';
  let work: Done[] = [];
  const folded = new Map<Fold, { line: Extract<Line, { t: 'fold' }>; items: Item[] }>();

  // Runs that ended one after another make one block; more than four keep three in sight.
  const flush = () => {
    if (!work.length) return;
    const id = `more:${work[0].agent}/${work[0].file}`;
    const all = work.length <= 4 || open.has(id);
    if (work.length > 4) out.push({ t: 'more', id, n: work.length - 3, open: all });
    for (const run of all ? work : work.slice(-3)) out.push({ t: 'run', id: `run:${run.agent}/${run.file}`, run });
    work = [];
    prev = null;
  };
  const push = (l: Line) => {
    flush();
    out.push(l);
  };
  const dated = (label: string) => {
    if (!label || label === day) return;
    day = label;
    push({ t: 'day', id: `day:${label}`, label });
    prev = null;
  };

  for (const it of between(list, runs)) {
    // A run is part of the round it started in.
    const at = it.run ? it.run.start : it.at;
    const f = at ? folds.find((x) => at > x.from && at <= x.to && it.m?.id !== x.keep) : undefined;
    if (f) {
      let x = folded.get(f);
      if (!x) {
        dated(dayOf(it.at));
        folded.set(f, (x = { line: { t: 'fold', id: `fold:${f.from}`, open: open.has(`fold:${f.from}`), who: [], ms: 0, said: 0 }, items: [] }));
        push(x.line);
        prev = null;
      }
      x.items.push(it);
      if (!x.line.open) {
        if (it.m?.isNew) out.splice(out.indexOf(x.line), 0, { t: 'new', id: 'new' });
        continue;
      }
    }
    if (it.run) {
      dated(dayOf(it.at));
      work.push(it.run);
      continue;
    }
    const m = it.m!;
    // The demo's messages carry their day themselves.
    dated(it.at ? dayOf(it.at) : (m.day ?? day));
    if (m.isNew) {
      push({ t: 'new', id: 'new' });
      prev = null;
    }
    if (m.system) {
      push({ t: 'msg', id: m.id, m, head: true, aim: null });
      prev = null;
      continue;
    }
    const aim = (m.wake ?? []).join();
    const near = !prev?.at || !it.at || it.at - prev.at < GROUP;
    const head: boolean = !(prev && prev.from === m.author && prev.name === m.name && prev.where === m.where && near) || !!m.replyTo || !!m.quote;
    push({ t: 'msg', id: m.id, m, head, aim: m.wake?.length && (head || prev?.aim !== aim) ? m.wake : null });
    prev = m.thinking ? null : { from: m.author, name: m.name, where: m.where, aim, at: it.at };
  }
  flush();

  // Now that a round's length is known, its line can say it. Time counts once where runs overlapped.
  for (const { line, items } of folded.values()) {
    let end = 0;
    for (const r of items.flatMap((x) => x.run ?? []).sort((a, b) => a.start - b.start)) {
      if (r.end <= end) continue;
      line.ms += r.end - Math.max(r.start, end);
      end = r.end;
    }
    line.said = items.filter((x) => x.m && !x.m.system).length;
    line.who = [...new Set(items.map((x) => x.run?.agent ?? x.m!.author))].filter((k) => k !== 'owner' && k !== 'system').slice(0, 5);
  }
  return out;
}

// "42s", "4m 12s", "1h 28m": how long something took.
export function took(ms: number) {
  const s = Math.round(ms / 1000);
  const two = (a: number, x: string, b: number, y: string) => (b ? `${a}${x} ${b}${y}` : `${a}${x}`);
  return s < 60 ? `${s}s` : s < 3600 ? two(Math.floor(s / 60), 'm', s % 60, 's') : two(Math.floor(s / 3600), 'h', Math.floor((s % 3600) / 60), 'm');
}
// How long something has been going: seconds only in the first minute, so it doesn't tick all the time.
export const since = (at: number, now = Date.now()) => {
  const ms = Math.max(0, now - at);
  return ms < MIN || ms >= 60 * MIN ? took(ms) : `${Math.floor(ms / MIN)}m`;
};
