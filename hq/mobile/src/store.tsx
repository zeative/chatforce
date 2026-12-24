// The app's state: the environment that is open, the demo company, or nothing yet.
//
// One store outside React, read with selectors, so a poll that changes one agent's step redraws that agent and not
// every screen. Live data comes the way the web gets it: /api/state for the team, and the open conversation asked
// about every few seconds (faster while a reply streams in). Nothing is polled while the app is in the background.
//
// Several environments can be known, one is open. What was loaded of the others stays in memory, so going back to one
// shows it at once.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { tell } from '@/ask';
import { cannedReplies, demo, notifications as demoNotifs, seedMessages, seedPins, type Msg, type Notif, type Person, type PersonId, type World } from '@/data';
import * as hq from '@/hq/client';
import * as env from '@/hq/environments';
import {
  activityOf,
  buildNotifs,
  buildWorld,
  commandMsgs,
  convOf,
  dayOf,
  dmMsgs,
  feedMsgs,
  hhmm,
  ms,
  snippet,
  threadOfConv,
  type ApiMeta,
  type ApiState,
  type CmdData,
  type DmData,
  type FeedItem,
} from '@/hq/map';
import { hueOf, peep, type Look } from '@/hq/peeps';

export type Pin = { id: string; author: PersonId; when: string; text: string };
type Settings = { replies: boolean; blocked: boolean; finished: boolean; anyMessage: boolean; liveActivity: boolean };
// 'none' is the app with nothing to show: no environment yet, or one that signed this phone out.
type Mode = 'loading' | 'demo' | 'live' | 'none';
type Raw = FeedItem[] | CmdData | DmData;
// A row on the Environments page.
export type EnvRow = { id: string; name: string; host: string; state: 'online' | 'offline' | 'out' | null; here: boolean };
export type Draft = { text: string; photos: string[] };

type State = {
  mode: Mode;
  world: World;
  meta: ApiMeta | null;
  st: ApiState | null;
  messages: Record<string, Msg[]>;
  replyTo: Record<string, string | undefined>;
  // What is typed and not sent, per thread.
  drafts: Record<string, Draft>;
  pins: Record<string, Pin[]>;
  read: Set<string>;
  seenAt: number;
  unreadThreads: Set<string>;
  settings: Settings;
  hair: number;
  offline: boolean;
  envs: EnvRow[];
  // What the server's answer about a conversation says beyond its messages.
  extra: Record<string, { canChat?: boolean; working?: boolean; manager?: CmdData['manager']; sync?: CmdData['sync']; bridge?: World['bridge'] }>;
};

const PREFS = 'chatforce.prefs.v1';
type Prefs = env.Shelf & { mode?: 'demo' | 'live'; settings?: Settings; server?: string };

// Nobody and nothing: what shows until the open environment has answered, and all there is without one. Never the demo's
// made-up company.
function blank(name = 'Chatforce', server = ''): World {
  return {
    live: true,
    company: name,
    server,
    people: { owner: { id: 'owner', name: 'You', handle: 'owner', role: 'Owner', about: '', color: '#5b7cf0', avatar: peep('owner', null), owner: true } },
    agents: [],
    channels: { 'team-activity': { id: 'team-activity', name: 'Activity', kind: 'activity' } },
    workspaces: [{ id: 'main', name, color: '#ff7a2b' }],
    workspace: 'main',
    projects: [],
    everyProject: [],
    dmOrder: [],
    running: [],
    asks: [],
    notifications: [],
    lead: null,
    links: [],
    bridge: null,
    voice: { speak: 'device', dictation: 'device' },
  };
}

const initial: State = {
  mode: 'loading',
  world: blank(),
  meta: null,
  st: null,
  messages: {},
  replyTo: {},
  drafts: {},
  pins: {},
  read: new Set(),
  seenAt: 0,
  unreadThreads: new Set(),
  settings: { replies: true, blocked: true, finished: true, anyMessage: false, liveActivity: true },
  hair: -1,
  offline: false,
  envs: [],
  extra: {},
};
const demoState = (): Partial<State> => ({
  world: demo,
  messages: seedMessages,
  pins: seedPins,
  read: new Set(demoNotifs.filter((n) => n.earlier).map((n) => n.id)),
  unreadThreads: new Set(['commands', 'billing-api', 'dm:qa']),
});

// The same world, seen from one workspace. A workspace that was deleted elsewhere falls back to the first one.
function seenFrom(world: World, id: string | undefined): World {
  const ws = world.workspaces.find((w) => w.id === id) ?? world.workspaces[0];
  return { ...world, workspace: ws.id, projects: world.everyProject.filter((p) => (world.channels[p]?.ws ?? 'main') === ws.id) };
}

// ---------- the store ----------
let S: State = initial;
const subs = new Set<() => void>();
// Whoever shows a draft. Apart from the rest, so that a keystroke redraws the box it lands in and nothing else.
const typing = new Set<() => void>();
function set(patch: Partial<State> | ((s: State) => Partial<State>)) {
  S = { ...S, ...(typeof patch === 'function' ? patch(S) : patch) };
  subs.forEach((f) => f());
  typing.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};

// Bookkeeping that never draws anything by itself, one per environment: an answer that comes in after you've gone to
// another one still lands where it belongs.
type Room = {
  raw: Map<string, Raw>;
  pending: Map<string, Msg[]>; // the owner's messages on their way, per thread
  sentAt: Map<string, number>; // when the owner last wrote in a thread, for "Thinking…"
  // For the New line: what was already read when a thread was opened, and the last thing that was there then. What lands
  // while you watch, or after you write, is read already.
  fresh: Map<string, { from: number; until?: number }>;
  cmd: CmdData | null;
  feed: FeedItem[] | null;
  tick: number;
  // What was on screen when another environment was opened.
  shown?: Partial<State>;
};
const room = (): Room => ({ raw: new Map(), pending: new Map(), sentAt: new Map(), fresh: new Map(), cmd: null, feed: null, tick: 0 });
const rooms = new Map<string, Room>();
let here = room();
const watching = new Map<string, number>();
let prefs: Prefs = {};
let turn = 0;
let pendingN = 0;

let saving: ReturnType<typeof setTimeout> | null = null;
function savePrefs(patch: Partial<Prefs>, now?: boolean) {
  prefs = { ...prefs, ...patch };
  if (saving) clearTimeout(saving);
  const write = () => AsyncStorage.setItem(PREFS, JSON.stringify(prefs)).catch(() => {});
  if (now) write();
  else saving = setTimeout(write, 400);
}

// The demo company changes when its settings do (hq/demo.ts).
export function changeDemo(edit: (w: World) => World) {
  if (S.mode === 'demo') set((s) => ({ world: edit(s.world) }));
}

// ---------- threads ----------
export const pathOf = (thread: string) =>
  thread === 'commands' ? '/api/commands' : thread === 'team-activity' ? '/api/feed' : thread.startsWith('dm:') ? `/api/dm/${encodeURIComponent(thread.slice(3))}` : `/api/feed?project=${encodeURIComponent(thread)}`;

// Equal enough to keep the old object, so a row that didn't change isn't drawn again.
const sig = (m: Msg) =>
  [m.text, m.time, m.day, m.isNew, m.live, m.pending, m.thinking, m.replyTo, m.quote?.text, m.name, m.via, m.where, m.wake?.join(), m.tool?.summary, m.tool?.steps, m.tool?.ms, m.tool?.list?.at(-1)?.out?.length, m.photos?.length, m.files?.length, JSON.stringify([m.reactions ?? null, m.piece ?? null])].join('\u0001');

function derive(thread: string) {
  if (S.mode !== 'live') return;
  const data = here.raw.get(pathOf(thread));
  const people = S.world.people;
  const c = { people, react: S.st?.marks.react ?? {}, lead: S.world.lead };
  let list: Msg[] = [];
  if (data) {
    if (thread === 'commands') list = commandMsgs((data as CmdData).messages, c);
    else if (thread.startsWith('dm:')) list = dmMsgs(thread.slice(3), (data as DmData).messages, c);
    else list = feedMsgs(data as FeedItem[], thread, c);
  }

  // The owner's own messages stay until the server has them.
  const mine = here.pending.get(thread) ?? [];
  if (mine.length) {
    const arrived = (p: Msg) => list.some((m) => m.author === 'owner' && m.text.trim() === p.text.trim() && ms(m.at) >= ms(p.at) - 120_000);
    const still = mine.filter((p) => !arrived(p));
    if (still.length !== mine.length) here.pending.set(thread, still);
    list = [...list, ...still];
  }

  // Whoever the owner just wrote to "thinks" until they answer or start working, for up to 90 seconds, as on the web.
  const t = here.sentAt.get(thread);
  if (t && Date.now() - t < 90_000) {
    for (const k of recipients(thread, data)) {
      const answered = list.some((m) => m.author === k && ms(m.at) > t);
      if (!answered && people[k] && !people[k].live) list = [...list, { id: `think:${k}`, author: k, time: '', text: '', thinking: true }];
    }
  }

  // A New line above the first message that arrived since the thread was last read.
  const since = here.fresh.get(thread);
  if (since?.from) {
    const i = list.findIndex((m) => m.author !== 'owner' && !m.thinking && ms(m.at) > since.from && ms(m.at) <= (since.until ?? Infinity));
    if (i >= 0) list[i] = { ...list[i], isNew: true };
  }

  const prev = new Map((S.messages[thread] ?? []).map((m) => [m.id, m]));
  list = list.map((m) => {
    const p = prev.get(m.id);
    return p && sig(p) === sig(m) ? p : m;
  });
  const old = S.messages[thread];
  if (old && old.length === list.length && old.every((m, i) => m === list[i])) return;
  set((s) => ({ messages: { ...s.messages, [thread]: list } }));
}

// Who a thread's last message from the owner went to.
function recipients(thread: string, data: Raw | undefined): PersonId[] {
  if (thread === 'commands') return S.world.people.manager ? ['manager'] : [];
  if (thread.startsWith('dm:')) return [thread.slice(3)];
  const last = [...((data as FeedItem[] | undefined) ?? [])].reverse().find((e) => (e.from === 'owner' || e.from === 'founder') && e.kind === 'post');
  const to = last ? (Array.isArray(last.to) ? last.to : last.to ? [last.to] : []) : [];
  return (to.length ? to : S.world.lead ? [S.world.lead] : []).slice(0, 3);
}

const hot = (thread: string) => {
  const list = S.messages[thread] ?? [];
  const t = here.sentAt.get(thread);
  return list.some((m) => m.live || m.thinking) || (!!t && Date.now() - t < 90_000) || Object.values(S.world.people).some((p) => p.live?.channel === thread);
};

async function pull(thread: string) {
  const path = pathOf(thread);
  const at = here;
  const { data, changed } = await hq.getV<Raw>(path);
  if (changed || !at.raw.has(path)) {
    at.raw.set(path, data);
    if (thread === 'commands') at.cmd = data as CmdData;
    else if (thread === 'team-activity') at.feed = data as FeedItem[];
    if (at !== here) return;
    if (thread === 'commands') {
      const d = data as CmdData;
      set((s) => ({ extra: { ...s.extra, commands: { manager: d.manager, sync: d.sync, bridge: d.bridge } } }));
    } else if (thread.startsWith('dm:')) {
      const d = data as DmData;
      set((s) => ({ extra: { ...s.extra, [thread]: { canChat: d.canChat, working: d.working, bridge: d.bridge } } }));
    }
  }
  if (at !== here) return;
  const since = here.fresh.get(thread);
  if (since && !since.until) since.until = Date.now();
  derive(thread);
  if (watching.get(thread)) markSeen(thread);
}

const loops = new Map<string, { timer?: ReturnType<typeof setTimeout> }>();
// Asks about an open conversation again and again. A screen can be open before the server is (a cold start from a
// link), so this also runs for every open one once the app is signed in.
function follow(thread: string) {
  if (S.mode !== 'live' || !watching.get(thread) || loops.has(thread)) return;
  const me: { timer?: ReturnType<typeof setTimeout> } = {};
  loops.set(thread, me);
  here.fresh.set(thread, { from: seenOf(thread) });
  const loop = async () => {
    if (loops.get(thread) !== me) return;
    if (!watching.get(thread) || S.mode !== 'live') return void loops.delete(thread);
    if (AppState.currentState === 'active') {
      try {
        await pull(thread);
      } catch (e) {
        failed(e);
      }
    }
    if (loops.get(thread) !== me) return;
    if (watching.get(thread) && S.mode === 'live') me.timer = setTimeout(loop, hot(thread) ? 900 : 2500);
    else loops.delete(thread);
  };
  loop();
}
function watch(thread: string) {
  watching.set(thread, (watching.get(thread) ?? 0) + 1);
  follow(thread);
  return () => unwatch(thread);
}
function unwatch(thread: string) {
  const n = (watching.get(thread) ?? 1) - 1;
  if (n > 0) watching.set(thread, n);
  else {
    watching.delete(thread);
    here.fresh.delete(thread);
    const t = loops.get(thread)?.timer;
    if (t) clearTimeout(t);
    loops.delete(thread);
  }
}

// ---------- unread ----------
const threadsOf = (w: World) => [...Object.keys(w.channels), ...w.agents.map((a) => `dm:${a}`)];
const seenOf = (thread: string) => prefs.seen?.[thread] ?? 0;
function markSeen(thread: string) {
  const at = S.st ? activityOf(S.st, thread) : 0;
  savePrefs({ seen: { ...prefs.seen, [thread]: Math.max(Date.now(), at) } });
  if (S.unreadThreads.has(thread)) {
    const u = new Set(S.unreadThreads);
    u.delete(thread);
    set({ unreadThreads: u });
  }
}
function unreadFrom(st: ApiState, w: World) {
  const u = new Set<string>();
  for (const t of threadsOf(w)) {
    const at = activityOf(st, t);
    if (at && at > seenOf(t) && !watching.get(t)) u.add(t);
  }
  return u;
}

// ---------- the team ----------
let stateTimer: ReturnType<typeof setTimeout> | null = null;
async function pullState() {
  const at = here;
  const { data: st, changed } = await hq.getV<ApiState>('/api/state');
  if (at !== here) return;
  const meta = S.meta ?? (await hq.get<ApiMeta>('/api/meta'));
  if (at !== here) return;
  const server = hq.hostOf(hq.current()?.base ?? '');
  if (!S.meta) known(meta);
  // A first visit counts everything before it as read; the last few hours stay new so the badge means something.
  if (!prefs.seen) {
    const seen: Record<string, number> = {};
    for (const t of threadsOf(buildWorld(meta, st, server, null))) seen[t] = activityOf(st, t);
    savePrefs({ seen, seenAt: Date.now() - 3 * 3_600_000 });
  }
  // The conversations the notifications come from, fetched when they've moved.
  const due = at.tick++ % 4 === 0;
  if (st.commands && (due || !at.cmd || ms(st.activity.commands) > ms(at.cmd.messages.at(-1)?.at))) {
    const { data } = await hq.getV<CmdData>('/api/commands');
    at.cmd = data;
    at.raw.set('/api/commands', data);
    if (at !== here) return;
  }
  if (due || !at.feed || ms(st.activity.all) > ms(at.feed.at(-1)?.at)) {
    const { data } = await hq.getV<FeedItem[]>('/api/feed');
    at.feed = data;
    at.raw.set('/api/feed', data);
    if (at !== here) return;
  }
  if (!changed && S.st && S.meta && !due) return reached(true);
  const world = seenFrom(buildWorld(meta, st, server, S.mode === 'live' ? S.world : null), prefs.ws);
  world.notifications = buildNotifs(st, at.cmd?.messages ?? null, at.feed, world);
  const pins: Record<string, Pin[]> = {};
  for (const p of [...st.marks.pins].reverse()) {
    const t = threadOfConv(p.conv);
    (pins[t] ??= []).push({ id: p.sid, author: p.from === 'founder' ? 'owner' : p.from, when: `${dayOf(p.at)} at ${hhmm(p.at)}`, text: p.text });
  }
  set({ meta, st, world, pins, unreadThreads: unreadFrom(st, world), read: new Set(prefs.read ?? []), seenAt: prefs.seenAt ?? 0 });
  reached(true);
  for (const t of watching.keys()) derive(t);
}
async function stateLoop() {
  if (stateTimer) clearTimeout(stateTimer);
  if (S.mode !== 'live') return;
  for (const t of watching.keys()) follow(t);
  if (AppState.currentState === 'active') {
    try {
      await pullState();
    } catch (e) {
      failed(e);
    }
  }
  if (S.mode === 'live') stateTimer = setTimeout(stateLoop, 3000);
}

export function failed(e: unknown) {
  if (e instanceof hq.SignedOut) return void (e.id && signedOut(e.id, false));
  reached(false);
}
function reached(yes: boolean) {
  if (S.offline !== yes || S.mode !== 'live') return;
  set({ offline: !yes });
  listEnvs();
}

// ---------- environments ----------
const health = new Map<string, 'online' | 'offline'>();
// The list as the pages show it, from what is kept and what was last seen of each.
function listEnvs() {
  const envs = env.envsOf(prefs).map((e): EnvRow => {
    const on = e.id === prefs.open && S.mode === 'live';
    return { id: e.id, name: env.nameOf(e), host: hq.hostOf(e.base), here: e.id === prefs.open, state: !hq.sessionOf(e.id) ? 'out' : on ? (S.offline ? 'offline' : S.st ? 'online' : null) : (health.get(e.id) ?? null) };
  });
  if (JSON.stringify(envs) !== JSON.stringify(S.envs)) set({ envs });
}
// What the open one says about itself, for its row and for finding it again at another address.
function known(meta: ApiMeta) {
  const e = env.envOf(prefs, prefs.open);
  if (!e || (e.company === meta.company && e.server === meta.id)) return;
  savePrefs(env.edit(prefs, e.id, { company: meta.company, server: meta.id }));
  listEnvs();
}

// Shows an environment, or nothing. What was on screen of the last one waits in its room.
function show(id: string | null) {
  const from = prefs.open;
  if (from && S.mode === 'live' && rooms.get(from) === here) {
    const { world, meta, st, messages, replyTo, drafts, pins, extra } = S;
    here.shown = { world, meta, st, messages, replyTo, drafts, pins, extra };
  }
  if (stateTimer) clearTimeout(stateTimer);
  const next = env.open(prefs, id);
  const e = env.envOf(next, id);
  savePrefs({ ...next, mode: e ? 'live' : undefined, ...(e ? { server: e.base } : {}) }, true);
  hq.use(e?.id ?? null);
  here = (e && rooms.get(e.id)) || room();
  if (e) rooms.set(e.id, here);
  const on = !!hq.current();
  set({
    ...initial,
    mode: on ? 'live' : 'none',
    world: blank(e && env.nameOf(e), e && hq.hostOf(e.base)),
    settings: S.settings,
    read: new Set(prefs.read ?? []),
    seenAt: prefs.seenAt ?? 0,
    drafts: typed(),
    ...(on ? here.shown : {}),
  });
  listEnvs();
}
const typed = () => Object.fromEntries(Object.entries(prefs.drafts ?? {}).map(([k, text]): [string, Draft] => [k, { text, photos: [] }]));

// Signed in: this environment is in the list now, and open.
async function arrive(s: hq.Session) {
  const { id: server, company } = await hq.who(s);
  const { shelf, id } = env.add(prefs, { base: s.base, server, company }, newId());
  const old = hq.sessionOf(id);
  savePrefs(shelf);
  await hq.keep(id, s);
  // The one it had there before hears that it's done with.
  if (old?.cookie) hq.leave(old);
  if (prefs.open !== id || S.mode !== 'live') show(id);
  await pullState().catch(failed);
  stateLoop();
}
// Where to go when the open one is gone.
const first = () => (env.envsOf(prefs).find((e) => hq.sessionOf(e.id)) ?? env.envsOf(prefs)[0])?.id ?? null;
const newId = () => Math.random().toString(36).slice(2, 10);

// A session is over: the server ended it, or you did. Its row stays, and so do its marks, for when you come back.
function signedOut(id: string, tell: boolean) {
  if (!hq.sessionOf(id)) return;
  hq.drop(id, tell);
  rooms.delete(id);
  health.delete(id);
  if (id === prefs.open) show(id);
  else listEnvs();
}

// ---------- actions ----------
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function deliverText(thread: string, text: string, reply: Msg | undefined, ask?: PersonId) {
  const people = S.world.people;
  // "@Backend Dev" as typed becomes "@backend", the way the agents and the web name each other.
  let t = text;
  const named = Object.values(people)
    .filter((p) => !p.owner && p.id !== 'system')
    .sort((a, b) => b.name.length - a.name.length);
  for (const p of named) t = t.replace(new RegExp(`@${escRe(p.name)}(?![\\w-])`, 'gi'), `@${p.id}`);
  const mentioned = [...t.matchAll(/(?:^|[^\w/])@([a-z][a-z0-9-]{0,40})\b/g)].map((m) => m[1]).filter((k) => S.world.agents.includes(k));
  // A reply goes to whoever wrote what it answers, otherwise to whoever was picked on the composer; an @mention adds to
  // both. Nobody at all means the lead.
  const answered = reply && reply.author !== 'owner' && people[reply.author] ? reply.author : null;
  const to = [...new Set([...(answered ? [answered] : ask ? [ask] : []), ...mentioned])].slice(0, 5);
  const quoted = reply && thread !== 'commands' && people[reply.author] ? `> @${reply.author}: ${snippet(reply.text)}\n${t}` : t;
  return { body: quoted, plain: t, to };
}

async function sendLive(thread: string, text: string, photos: string[], re?: string, ask?: PersonId) {
  const at = here;
  const reply = re ? (S.messages[thread] ?? []).find((m) => m.id === re) : undefined;
  const { body, plain, to } = deliverText(thread, text, reply, ask);
  const now = new Date().toISOString();
  const p: Msg = { id: `pend:${++pendingN}`, author: 'owner', at: now, time: hhmm(now), text: thread === 'commands' ? text : plain, pending: true, photos: photos.length ? photos : undefined, ...(reply ? { replyTo: reply.id } : {}), ...(to.some((k) => k !== S.world.lead && k !== reply?.author) ? { wake: to } : {}) };
  at.pending.set(thread, [...(at.pending.get(thread) ?? []), p]);
  at.sentAt.set(thread, Date.now());
  at.fresh.delete(thread);
  set((s) => ({ replyTo: { ...s.replyTo, [thread]: undefined } }));
  derive(thread);
  const files = photos.map((uri, i) => ({ uri, name: `photo-${i + 1}.${/\.png$/i.test(uri) ? 'png' : 'jpg'}`, type: /\.png$/i.test(uri) ? 'image/png' : 'image/jpeg' }));
  try {
    if (thread === 'commands') await hq.post('/api/commands', { text, reply: reply?.cid ?? null }, files);
    else if (thread.startsWith('dm:')) await hq.post(`/api/dm/${encodeURIComponent(thread.slice(3))}`, { text: body }, files);
    else await hq.post('/api/channel', { project: thread === 'team-activity' ? null : thread, text: body, to }, files);
    if (at !== here) return;
    hq.forget(pathOf(thread));
    pull(thread).catch(failed);
  } catch (e) {
    at.pending.set(thread, (at.pending.get(thread) ?? []).filter((x) => x !== p));
    at.sentAt.delete(thread);
    // What was typed goes back to where it was typed, unless something new is there by now.
    const back = (drafts: Record<string, Draft> = {}) => (drafts[thread]?.text ? drafts : { ...drafts, [thread]: { text, photos } });
    if (at === here) {
      set((s) => ({ drafts: back(s.drafts), replyTo: { ...s.replyTo, [thread]: reply?.id } }));
      derive(thread);
    } else if (at.shown) at.shown.drafts = back(at.shown.drafts);
    if (e instanceof hq.SignedOut) return failed(e);
    tell('Not sent', e instanceof Error ? e.message : String(e));
  }
}

function sendDemo(thread: string, text: string, o?: { to?: PersonId; photos?: string[]; replyTo?: string }) {
  const { to: replier, photos, replyTo: re } = o ?? {};
  const id = `u${Date.now()}`;
  set((s) => ({
    messages: { ...s.messages, [thread]: [...(s.messages[thread] ?? []), { id, author: 'owner', time: hhmm(Date.now()), text, photos: photos?.length ? photos : undefined, replyTo: re }] },
    replyTo: { ...s.replyTo, [thread]: undefined },
  }));
  if (!replier) return;
  // The agent shows "Thinking…" while it works, then answers in place, as on the web.
  const tid = `t${Date.now()}`;
  setTimeout(() => set((s) => ({ messages: { ...s.messages, [thread]: [...(s.messages[thread] ?? []), { id: tid, author: replier, time: hhmm(Date.now()), text: '', thinking: true }] } })), 700);
  const lines = cannedReplies[replier] ?? ['On it.'];
  const reply = lines[turn++ % lines.length];
  setTimeout(() => set((s) => ({ messages: { ...s.messages, [thread]: (s.messages[thread] ?? []).map((m) => (m.id === tid ? { ...m, thinking: false, time: hhmm(Date.now()), text: reply } : m)) } })), 3200);
}

async function markLive(body: Record<string, unknown>) {
  try {
    await hq.post('/api/mark', body);
    hq.forget('/api/state');
    await pullState();
  } catch (e) {
    if (e instanceof hq.SignedOut) return failed(e);
    tell('Not saved', e instanceof Error ? e.message : String(e));
  }
}

const actions = {
  // `to` is whoever was picked on the composer; in the demo they are the one who answers.
  send(thread: string, text: string, o?: { to?: PersonId; photos?: string[]; replyTo?: string }) {
    if (S.mode === 'live') sendLive(thread, text, o?.photos ?? [], o?.replyTo, o?.to);
    else if (S.mode === 'demo') sendDemo(thread, text, o);
  },
  setDraft(thread: string, d: Draft) {
    S = { ...S, drafts: { ...S.drafts, [thread]: d } };
    typing.forEach((f) => f());
    if (S.mode !== 'live') return;
    const { [thread]: _, ...rest } = prefs.drafts ?? {};
    savePrefs({ drafts: d.text ? { ...rest, [thread]: d.text } : rest });
  },
  // What an agent waits for: a yes, a no, or an answer. Throws with the server's reason when it doesn't take it.
  async answer(id: string, a: { ok: boolean; always?: boolean } | { answers: Record<string, string | string[]> }) {
    if (S.mode === 'demo') return changeDemo((w) => ({ ...w, asks: w.asks.filter((x) => x.id !== id) }));
    await hq.post('/api/settings', { op: 'run.answer', args: { id, ...a } });
    hq.forget('/api/state');
    await pullState().catch(failed);
  },
  setReply: (thread: string, id?: string) => set((s) => ({ replyTo: { ...s.replyTo, [thread]: id } })),
  markUnread(thread: string) {
    if (S.mode === 'live') savePrefs({ seen: { ...prefs.seen, [thread]: 0 } });
    set((s) => ({ unreadThreads: new Set(s.unreadThreads).add(thread) }));
  },
  react(thread: string, id: string, emoji: string) {
    if (S.mode === 'live') {
      // Shown at once; the server's answer confirms it.
      if (S.st) {
        const list = S.st.marks.react[id] ?? [];
        const next = list.includes(emoji) ? list.filter((e) => e !== emoji) : [...list, emoji];
        S = { ...S, st: { ...S.st, marks: { ...S.st.marks, react: { ...S.st.marks.react, [id]: next } } } };
        derive(thread);
      }
      markLive({ sid: id, react: emoji });
      return;
    }
    set((s) => ({
      messages: {
        ...s.messages,
        [thread]: (s.messages[thread] ?? []).map((m) => {
          if (m.id !== id) return m;
          const rs = [...(m.reactions ?? [])];
          const i = rs.findIndex((r) => r.emoji === emoji);
          if (i < 0) rs.push({ emoji, count: 1, mine: true });
          else if (rs[i].mine) {
            if (rs[i].count > 1) rs[i] = { ...rs[i], count: rs[i].count - 1, mine: false };
            else rs.splice(i, 1);
          } else rs[i] = { ...rs[i], count: rs[i].count + 1, mine: true };
          return { ...m, reactions: rs };
        }),
      },
    }));
  },
  pin(thread: string, m: Msg) {
    if (S.mode === 'live') {
      set((s) => ({ pins: { ...s.pins, [thread]: [{ id: m.id, author: m.author, when: `${dayOf(m.at)} at ${m.time}`, text: m.text }, ...(s.pins[thread] ?? [])] } }));
      markLive({ sid: m.id, pin: true, conv: convOf(thread), from: m.author, at: m.at ?? new Date().toISOString(), text: m.text.slice(0, 400) });
      return;
    }
    set((s) => {
      const list = s.pins[thread] ?? [];
      if (list.some((p) => p.id === m.id)) return {};
      return { pins: { ...s.pins, [thread]: [{ id: m.id, author: m.author, when: `Today at ${m.time}`, text: m.text }, ...list] } };
    });
  },
  unpin(thread: string, id: string) {
    set((s) => ({ pins: { ...s.pins, [thread]: (s.pins[thread] ?? []).filter((p) => p.id !== id) } }));
    if (S.mode === 'live') markLive({ sid: id, pin: false });
  },
  markRead(id: string) {
    const read = new Set(S.read).add(id);
    if (S.mode === 'live') savePrefs({ read: [...read].slice(-400) });
    set({ read });
  },
  markAllRead() {
    if (S.mode === 'live') {
      savePrefs({ seenAt: Date.now(), read: [] });
      set({ seenAt: Date.now(), read: new Set() });
    } else set({ read: new Set(S.world.notifications.map((n) => n.id)) });
  },
  openThread(thread: string) {
    if (S.mode === 'live') return markSeen(thread);
    if (!S.unreadThreads.has(thread)) return;
    const u = new Set(S.unreadThreads);
    u.delete(thread);
    set({ unreadThreads: u });
  },
  setSetting(k: keyof Settings, v: boolean) {
    const settings = { ...S.settings, [k]: v };
    savePrefs({ settings });
    set({ settings });
  },
  setHair: (i: number) => set({ hair: i }),
  // Get started: one step looked at, or the whole card put away.
  async setupStep(id: string | null) {
    if (S.mode !== 'live' || !S.st) return;
    if (id === null) set((s) => ({ st: s.st && { ...s.st, setup: null } }));
    try {
      await hq.post('/api/settings', id === null ? { op: 'hq.setup.dismiss', args: {} } : { op: 'hq.setup.seen', args: { id } });
      hq.forget('/api/state');
      await pullState();
    } catch (e) {
      failed(e);
    }
  },
  // Asks the server again right now, for a list that was pulled down.
  async refresh() {
    if (S.mode !== 'live') return;
    hq.forget('/api/state');
    await pullState().catch(failed);
  },
  openWorkspace(id: string) {
    if (S.world.workspace === id) return;
    savePrefs({ ws: id });
    set((s) => ({ world: seenFrom(s.world, id) }));
  },
  // Makes a workspace (no id) or changes one, then opens it. Throws with the server's reason when it's refused.
  async saveWorkspace(w: { id?: string; name: string; projects?: string[] }) {
    const { id } = await hq.post<{ ok: boolean; id: string }>('/api/settings', { op: 'workspace.save', args: w });
    savePrefs({ ws: id });
    hq.forget('/api/state');
    await pullState();
  },
  async deleteWorkspace(id: string) {
    await hq.post('/api/settings', { op: 'workspace.delete', args: { id } });
    savePrefs({ ws: 'main' });
    hq.forget('/api/state');
    await pullState();
  },
  // Your face as the server keeps it, for the web and the app alike.
  async saveLook(look: Look | null) {
    if (S.mode === 'demo') return changeDemo((w) => ({ ...w, people: { ...w.people, owner: { ...w.people.owner, avatar: peep('owner', look), color: hueOf('owner', look) } } }));
    try {
      if (look) await hq.put('/api/avatar/owner', look);
      else await hq.del('/api/avatar/owner');
      hq.forget('/api/state');
      await pullState();
    } catch (e) {
      if (e instanceof hq.SignedOut) return failed(e);
      tell('Not saved', e instanceof Error ? e.message : String(e));
    }
  },
  // With the password, or a code from the environment's Connect a phone page in its place.
  signIn: async (server: string, secret: string) => arrive(await hq.signIn(server, secret)),
  // With the link behind the QR code.
  pair: async (base: string, code: string) => arrive(await hq.claim(base, code)),
  tryDemo() {
    show(null);
    savePrefs({ mode: 'demo' }, true);
    set({ ...initial, mode: 'demo', settings: S.settings, envs: S.envs, ...demoState() });
  },
  openEnvironment(id: string) {
    if (id === prefs.open && S.mode === 'live') return;
    show(id);
    stateLoop();
  },
  nameEnvironment(id: string, name: string) {
    const e = env.envOf(prefs, id);
    if (!e) return;
    // Its company's own name isn't one you gave it, so it goes on following that.
    savePrefs(env.edit(prefs, id, { name: name && name !== e.company ? name : undefined }), true);
    listEnvs();
  },
  // The session ends and nothing of it stays on this phone. The next one in the list takes its place.
  removeEnvironment(id: string) {
    const open = id === prefs.open;
    hq.drop(id, true);
    rooms.delete(id);
    health.delete(id);
    savePrefs(env.remove(prefs, id), true);
    if (!open) return listEnvs();
    show(first());
    stateLoop();
  },
  signOut: (id: string) => signedOut(id, true),
  leaveDemo() {
    show(first());
    stateLoop();
  },
  // How the others are doing, for whoever is looking at the list.
  async checkEnvironments() {
    await Promise.all(
      env.envsOf(prefs).map(async (e) => {
        if ((e.id === prefs.open && S.mode === 'live') || !hq.sessionOf(e.id)) return;
        const now = await hq.look(e.id);
        if (now === 'out') return signedOut(e.id, false);
        health.set(e.id, now);
      }),
    );
    listEnvs();
  },
  lastServer: () => prefs.server ?? null,
};
export type Actions = typeof actions;

// ---------- start ----------
async function boot() {
  try {
    prefs = JSON.parse((await AsyncStorage.getItem(PREFS)) ?? '{}') as Prefs;
  } catch {
    prefs = {};
  }
  set({ settings: prefs.settings ?? initial.settings });
  // An app that knew one server: it becomes the first environment, open and signed in as it was.
  if (!prefs.environments) {
    const s = prefs.mode === 'live' ? await hq.firstSession() : null;
    savePrefs(env.adopt(prefs, s?.base ?? null, newId()), true);
    if (s && prefs.open) await hq.keep(prefs.open, s).catch(() => {});
  }
  await hq.restore(env.envsOf(prefs).map((e) => e.id));
  if (prefs.mode === 'demo') return set({ mode: 'demo', ...demoState() });
  const id = prefs.open ?? null;
  if (!id || !hq.sessionOf(id)) return show(id);
  // The opening stays up until the first answer, but not for long: after that Home says what it is waiting for.
  hq.use(id);
  rooms.set(id, here);
  const e = env.envOf(prefs, id)!;
  set({ world: blank(env.nameOf(e), hq.hostOf(e.base)), read: new Set(prefs.read ?? []), drafts: typed() });
  const wrong = await Promise.race([pullState().then(() => null, (x: unknown) => x), new Promise<null>((ok) => setTimeout(() => ok(null), 5000))]);
  if (wrong instanceof hq.SignedOut) return signedOut(id, false);
  // Can't be reached: the session is kept, and it keeps trying.
  set({ mode: 'live', offline: !!wrong });
  listEnvs();
  stateLoop();
}

// Called once by the root layout, before anything draws.
let booted = false;
export function useBoot() {
  useEffect(() => {
    if (!booted) {
      booted = true;
      boot();
    }
    // Back from the background: catch up at once instead of waiting out the timer.
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') stateLoop();
    });
    return () => sub.remove();
  }, []);
}
// The store lives outside React; this only keeps the tree's shape familiar.
export const StoreProvider = ({ children }: { children: ReactNode }) => children;

// ---------- reading it ----------
const snap = () => S;
export function useStore() {
  const s = useSyncExternalStore(subscribe, snap, snap);
  return useMemo(() => ({ ...s, ...actions }), [s]);
}
export const useActions = () => actions;
export const storeActions = actions;
const worldOf = () => S.world;
export const useWorld = () => useSyncExternalStore(subscribe, worldOf, worldOf);
const modeOf = () => S.mode;
export const modeNow = modeOf;
export const useMode = () => useSyncExternalStore(subscribe, modeOf, modeOf);
// One value out of the store; the selector must return something stable (a primitive or a stored object).
export function useSel<T>(sel: (s: State) => T) {
  const get = () => sel(S);
  return useSyncExternalStore(subscribe, get, get);
}

const EMPTY_DRAFT: Draft = { text: '', photos: [] };
export function useDraft(thread: string) {
  const get = () => S.drafts[thread] ?? EMPTY_DRAFT;
  return useSyncExternalStore((f) => (typing.add(f), () => void typing.delete(f)), get, get);
}

// Someone a message names who isn't (or is no longer) on the team still gets a face and a name.
const strangers = new Map<string, Person>();
export function personOf(id: PersonId, world: World = S.world): Person {
  const p = world.people[id];
  if (p) return p;
  let x = strangers.get(id);
  if (!x) strangers.set(id, (x = { id, name: id, handle: id, role: '', about: '', color: '#212125', avatar: '' }));
  return x;
}
export function usePerson(id: PersonId) {
  const get = () => personOf(id);
  return useSyncExternalStore(subscribe, get, get);
}

// A conversation's messages, asked about while the screen is open.
const EMPTY: Msg[] = [];
export function useThread(thread: string) {
  useEffect(() => watch(thread), [thread]);
  const get = () => S.messages[thread] ?? EMPTY;
  return useSyncExternalStore(subscribe, get, get);
}

// The kinds you turned off on the You tab don't count. Someone who can't go on without you always does.
export const wanted = (s: Pick<State, 'settings'>, n: Notif) => (n.kind === 'ask' ? true : n.kind === 'reply' ? s.settings.replies : n.kind === 'blocked' ? s.settings.blocked : s.settings.finished);
export function isUnreadNotif(s: Pick<State, 'read' | 'seenAt' | 'mode' | 'settings'>, n: Notif) {
  if (s.read.has(n.id) || !wanted(s, n)) return false;
  return s.mode !== 'live' || (n.at ?? 0) > s.seenAt;
}
