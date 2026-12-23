// The app's state: the demo company, or a real server the owner signed in to.
//
// One store outside React, read with selectors, so a poll that changes one agent's step redraws that agent and not
// every screen. Live data comes the way the web gets it: /api/state for the team, and the open conversation asked
// about every few seconds (faster while a reply streams in). Nothing is polled while the app is in the background.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { tell } from '@/ask';
import { cannedReplies, demo, notifications as demoNotifs, seedMessages, seedPins, type Msg, type Notif, type Person, type PersonId, type World } from '@/data';
import * as hq from '@/hq/client';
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
import { land } from '@/land';

export type Pin = { id: string; author: PersonId; when: string; text: string };
type Settings = { replies: boolean; blocked: boolean; finished: boolean; anyMessage: boolean; liveActivity: boolean };
type Mode = 'loading' | 'demo' | 'live' | 'out';
type Raw = FeedItem[] | CmdData | DmData;

type State = {
  mode: Mode;
  world: World;
  meta: ApiMeta | null;
  st: ApiState | null;
  messages: Record<string, Msg[]>;
  replyTo: Record<string, string | undefined>;
  pins: Record<string, Pin[]>;
  read: Set<string>;
  seenAt: number;
  unreadThreads: Set<string>;
  settings: Settings;
  hair: number;
  offline: boolean;
  // Why the sign-in screen is showing, when it wasn't the owner's choice.
  notice: string | null;
  // What the server's answer about a conversation says beyond its messages.
  extra: Record<string, { canChat?: boolean; working?: boolean; manager?: CmdData['manager']; sync?: CmdData['sync']; bridge?: World['bridge'] }>;
};

const PREFS = 'chatforce.prefs.v1';
type Prefs = { mode?: 'demo' | 'live'; seen?: Record<string, number>; read?: string[]; seenAt?: number; settings?: Settings; server?: string; ws?: string };

const initial: State = {
  mode: 'loading',
  world: demo,
  meta: null,
  st: null,
  messages: seedMessages,
  replyTo: {},
  pins: seedPins,
  read: new Set(demoNotifs.filter((n) => n.earlier).map((n) => n.id)),
  seenAt: 0,
  unreadThreads: new Set(['commands', 'billing-api', 'dm:qa', 'dm:manager']),
  settings: { replies: true, blocked: true, finished: true, anyMessage: false, liveActivity: true },
  hair: -1,
  offline: false,
  notice: null,
  extra: {},
};

// A real server before its first answer: nobody, nothing, never the demo's made-up company.
function blank(): World {
  const server = hq.hostOf(hq.current()?.base ?? '');
  return {
    live: true,
    company: server,
    server,
    people: { owner: { id: 'owner', name: 'You', handle: 'owner', role: 'Owner', about: '', color: '#4e5058', avatar: '', owner: true } },
    agents: [],
    channels: { 'team-activity': { id: 'team-activity', name: 'team-activity', kind: 'activity' } },
    workspaces: [{ id: 'main', name: server, color: '#ff7a2b' }],
    workspace: 'main',
    projects: [],
    everyProject: [],
    dmOrder: [],
    notifications: [],
    lead: null,
    links: [],
    bridge: null,
    voice: { speak: 'device', dictation: 'device' },
  };
}

// The same world, seen from one workspace. A workspace that was deleted elsewhere falls back to the first one.
function seenFrom(world: World, id: string | undefined): World {
  const ws = world.workspaces.find((w) => w.id === id) ?? world.workspaces[0];
  return { ...world, workspace: ws.id, projects: world.everyProject.filter((p) => (world.channels[p]?.ws ?? 'main') === ws.id) };
}

// ---------- the store ----------
let S: State = initial;
const subs = new Set<() => void>();
function set(patch: Partial<State> | ((s: State) => Partial<State>)) {
  S = { ...S, ...(typeof patch === 'function' ? patch(S) : patch) };
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};

// Live bookkeeping that never draws anything by itself.
const raw = new Map<string, Raw>();
const pending = new Map<string, Msg[]>(); // the owner's messages on their way, per thread
const sentAt = new Map<string, number>(); // when the owner last wrote in a thread, for "Thinking…"
const watching = new Map<string, number>();
const newSince = new Map<string, number>(); // what was already read when a thread was opened, for the NEW line
let prefs: Prefs = {};
let cmdForNotifs: CmdData | null = null;
let feedForNotifs: FeedItem[] | null = null;
let turn = 0;
let pendingN = 0;

const savePrefs = (() => {
  let t: ReturnType<typeof setTimeout> | null = null;
  return (patch: Partial<Prefs>) => {
    prefs = { ...prefs, ...patch };
    if (t) clearTimeout(t);
    t = setTimeout(() => AsyncStorage.setItem(PREFS, JSON.stringify(prefs)).catch(() => {}), 400);
  };
})();

// The demo company changes when its settings do (hq/demo.ts).
export function changeDemo(edit: (w: World) => World) {
  if (S.mode === 'demo') set((s) => ({ world: edit(s.world) }));
}

// ---------- threads ----------
export const pathOf = (thread: string) =>
  thread === 'commands' ? '/api/commands' : thread === 'team-activity' ? '/api/feed' : thread.startsWith('dm:') ? `/api/dm/${encodeURIComponent(thread.slice(3))}` : `/api/feed?project=${encodeURIComponent(thread)}`;

// Equal enough to keep the old object, so a row that didn't change isn't drawn again.
const sig = (m: Msg) =>
  [m.text, m.time, m.day, m.isNew, m.live, m.pending, m.thinking, m.replyTo, m.quote?.text, m.name, m.via, m.where, m.wake?.join(), m.tool?.summary, m.tool?.steps, m.photos?.length, m.files?.length, JSON.stringify(m.reactions ?? null)].join('\u0001');

function derive(thread: string) {
  if (S.mode !== 'live') return;
  const data = raw.get(pathOf(thread));
  const people = S.world.people;
  const c = { people, react: S.st?.marks.react ?? {} };
  let list: Msg[] = [];
  if (data) {
    if (thread === 'commands') list = commandMsgs((data as CmdData).messages, c);
    else if (thread.startsWith('dm:')) list = dmMsgs(thread.slice(3), (data as DmData).messages, c);
    else list = feedMsgs(data as FeedItem[], thread, c);
  }

  // The owner's own messages stay until the server has them.
  const mine = pending.get(thread) ?? [];
  if (mine.length) {
    const arrived = (p: Msg) => list.some((m) => m.author === 'owner' && m.text.trim() === p.text.trim() && ms(m.at) >= ms(p.at) - 120_000);
    const still = mine.filter((p) => !arrived(p));
    if (still.length !== mine.length) pending.set(thread, still);
    list = [...list, ...still];
  }

  // Whoever the owner just wrote to "thinks" until they answer or start working, for up to 90 seconds, as on the web.
  const t = sentAt.get(thread);
  if (t && Date.now() - t < 90_000) {
    for (const k of recipients(thread, data)) {
      const answered = list.some((m) => m.author === k && ms(m.at) > t);
      if (!answered && people[k] && !people[k].live) list = [...list, { id: `think:${k}`, author: k, time: '', text: '', thinking: true }];
    }
  }

  // A red NEW line above the first message that arrived since the thread was last read.
  const since = newSince.get(thread);
  if (since) {
    const i = list.findIndex((m) => m.author !== 'owner' && !m.thinking && ms(m.at) > since);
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
  const t = sentAt.get(thread);
  return list.some((m) => m.live || m.thinking) || (!!t && Date.now() - t < 90_000) || Object.values(S.world.people).some((p) => p.live?.channel === thread);
};

async function pull(thread: string) {
  const path = pathOf(thread);
  const { data, changed } = await hq.getV<Raw>(path);
  if (changed || !raw.has(path)) {
    raw.set(path, data);
    if (thread === 'commands') {
      const d = data as CmdData;
      cmdForNotifs = d;
      set((s) => ({ extra: { ...s.extra, commands: { manager: d.manager, sync: d.sync, bridge: d.bridge } } }));
    } else if (thread.startsWith('dm:')) {
      const d = data as DmData;
      set((s) => ({ extra: { ...s.extra, [thread]: { canChat: d.canChat, working: d.working, bridge: d.bridge } } }));
    } else if (thread === 'team-activity') feedForNotifs = data as FeedItem[];
  }
  derive(thread);
  if (watching.get(thread)) markSeen(thread);
}

const loops = new Map<string, ReturnType<typeof setTimeout> | null>();
// Asks about an open conversation again and again. A screen can be open before the server is (a cold start from a
// link), so this also runs for every open one once the app is signed in.
function follow(thread: string) {
  if (S.mode !== 'live' || !watching.get(thread) || loops.has(thread)) return;
  loops.set(thread, null);
  newSince.set(thread, seenOf(thread));
  const loop = async () => {
    if (!watching.get(thread) || S.mode !== 'live') return void loops.delete(thread);
    if (AppState.currentState === 'active') {
      try {
        await pull(thread);
      } catch (e) {
        failed(e);
      }
    }
    if (watching.get(thread) && S.mode === 'live') loops.set(thread, setTimeout(loop, hot(thread) ? 900 : 2500));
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
    newSince.delete(thread);
    const t = loops.get(thread);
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
let tick = 0;
async function pullState() {
  const { data: st, changed } = await hq.getV<ApiState>('/api/state');
  const meta = S.meta ?? (await hq.get<ApiMeta>('/api/meta'));
  const server = hq.hostOf(hq.current()?.base ?? '');
  // A first visit counts everything before it as read; the last few hours stay new so the badge means something.
  if (!prefs.seen) {
    const seen: Record<string, number> = {};
    for (const t of threadsOf(buildWorld(meta, st, server, null))) seen[t] = activityOf(st, t);
    savePrefs({ seen, seenAt: Date.now() - 3 * 3_600_000 });
  }
  // The conversations the notifications come from, fetched when they've moved.
  const due = tick++ % 4 === 0;
  if (st.commands && (due || !cmdForNotifs || ms(st.activity.commands) > ms(cmdForNotifs.messages.at(-1)?.at))) {
    const { data } = await hq.getV<CmdData>('/api/commands');
    cmdForNotifs = data;
    raw.set('/api/commands', data);
  }
  if (due || !feedForNotifs || ms(st.activity.all) > ms(feedForNotifs.at(-1)?.at)) {
    const { data } = await hq.getV<FeedItem[]>('/api/feed');
    feedForNotifs = data;
    raw.set('/api/feed', data);
  }
  if (!changed && S.st && S.meta && !due) return;
  const world = seenFrom(buildWorld(meta, st, server, S.mode === 'live' ? S.world : null), prefs.ws);
  world.notifications = buildNotifs(st, cmdForNotifs?.messages ?? null, feedForNotifs, world.people);
  const pins: Record<string, Pin[]> = {};
  for (const p of [...st.marks.pins].reverse()) {
    const t = threadOfConv(p.conv);
    (pins[t] ??= []).push({ id: p.sid, author: p.from === 'founder' ? 'owner' : p.from, when: `${dayOf(p.at)} at ${hhmm(p.at)}`, text: p.text });
  }
  set({ meta, st, world, pins, unreadThreads: unreadFrom(st, world), offline: false, read: new Set(prefs.read ?? []), seenAt: prefs.seenAt ?? 0 });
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
  if (e instanceof hq.SignedOut) {
    if (S.mode === 'live') goOut('Your session ended. Sign in again.');
    return;
  }
  if (!S.offline) set({ offline: true });
}

// Nothing of one server stays behind for the next.
function forget() {
  if (stateTimer) clearTimeout(stateTimer);
  raw.clear();
  pending.clear();
  sentAt.clear();
  newSince.clear();
  cmdForNotifs = null;
  feedForNotifs = null;
}
// Signed in: a clean start with this server.
async function arrive() {
  forget();
  const base = hq.current()!.base;
  savePrefs({ mode: 'live', server: base, ...(S.mode === 'live' || prefs.server !== base ? { seen: undefined, read: undefined, seenAt: undefined, ws: undefined } : {}) });
  set({ ...initial, mode: 'live', world: blank(), messages: {}, pins: {}, read: new Set(), unreadThreads: new Set(), settings: S.settings });
  await pullState();
  stateLoop();
}

function goOut(notice: string | null) {
  forget();
  hq.signOut();
  savePrefs({ mode: undefined, seen: undefined, read: undefined, seenAt: undefined });
  set({ ...initial, mode: 'out', notice, settings: S.settings });
  land('/signin');
}

// ---------- actions ----------
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function deliverText(thread: string, text: string, reply: Msg | undefined) {
  const people = S.world.people;
  // "@Backend Dev" as typed becomes "@backend", the way the agents and the web name each other.
  let t = text;
  const named = Object.values(people)
    .filter((p) => !p.owner && p.id !== 'system')
    .sort((a, b) => b.name.length - a.name.length);
  for (const p of named) t = t.replace(new RegExp(`@${escRe(p.name)}(?![\\w-])`, 'gi'), `@${p.id}`);
  const mentioned = [...t.matchAll(/(?:^|[^\w/])@([a-z][a-z0-9-]{0,40})\b/g)].map((m) => m[1]).filter((k) => S.world.agents.includes(k));
  const to = [...new Set([...(reply && reply.author !== 'owner' && people[reply.author] ? [reply.author] : []), ...mentioned])].slice(0, 5);
  const quoted = reply && thread !== 'commands' && people[reply.author] ? `> @${reply.author}: ${snippet(reply.text)}\n${t}` : t;
  return { body: quoted, plain: t, to };
}

async function sendLive(thread: string, text: string, photos: string[], re?: string) {
  const reply = re ? (S.messages[thread] ?? []).find((m) => m.id === re) : undefined;
  const { body, plain, to } = deliverText(thread, text, reply);
  const at = new Date().toISOString();
  const p: Msg = { id: `pend:${++pendingN}`, author: 'owner', at, time: hhmm(at), text: thread === 'commands' ? text : plain, pending: true, photos: photos.length ? photos : undefined, ...(reply ? { replyTo: reply.id } : {}) };
  pending.set(thread, [...(pending.get(thread) ?? []), p]);
  sentAt.set(thread, Date.now());
  set((s) => ({ replyTo: { ...s.replyTo, [thread]: undefined } }));
  derive(thread);
  const files = photos.map((uri, i) => ({ uri, name: `photo-${i + 1}.${/\.png$/i.test(uri) ? 'png' : 'jpg'}`, type: /\.png$/i.test(uri) ? 'image/png' : 'image/jpeg' }));
  try {
    if (thread === 'commands') await hq.post('/api/commands', { text, reply: reply?.cid ?? null }, files);
    else if (thread.startsWith('dm:')) await hq.post(`/api/dm/${encodeURIComponent(thread.slice(3))}`, { text: body }, files);
    else await hq.post('/api/channel', { project: thread === 'team-activity' ? null : thread, text: body, to }, files);
    hq.forget(pathOf(thread));
    pull(thread).catch(failed);
  } catch (e) {
    pending.set(thread, (pending.get(thread) ?? []).filter((x) => x !== p));
    sentAt.delete(thread);
    derive(thread);
    if (e instanceof hq.SignedOut) return failed(e);
    tell('Not sent', e instanceof Error ? e.message : String(e));
  }
}

function sendDemo(thread: string, text: string, o?: { replier?: PersonId; photos?: string[]; replyTo?: string }) {
  const { replier, photos, replyTo: re } = o ?? {};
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
  send(thread: string, text: string, o?: { replier?: PersonId; photos?: string[]; replyTo?: string }) {
    if (S.mode === 'live') sendLive(thread, text, o?.photos ?? [], o?.replyTo);
    else sendDemo(thread, text, o);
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
  // With the password, or a code from the server's Connect a phone page in its place.
  async signIn(server: string, secret: string) {
    await hq.signIn(server, secret);
    await arrive();
  },
  // With the link behind the server's QR code.
  async pair(base: string, code: string) {
    await hq.claim(base, code);
    await arrive();
  },
  tryDemo() {
    savePrefs({ mode: 'demo' });
    set({ ...initial, mode: 'demo', settings: S.settings });
  },
  signOut() {
    if (S.mode === 'live') goOut(null);
    else {
      savePrefs({ mode: undefined });
      set({ mode: 'out', notice: null });
      land('/signin');
    }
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
  const settings = prefs.settings ?? initial.settings;
  const session = await hq.restore();
  if (session && prefs.mode === 'live') {
    // Still 'loading' (the opening stays up) until the server answers, so the demo never shows through.
    set({ world: blank(), settings, messages: {}, pins: {}, read: new Set(prefs.read ?? []), unreadThreads: new Set() });
    try {
      // A server that never answers counts as one that can't be reached: Android's network library waits forever.
      await Promise.race([pullState(), new Promise((_, no) => setTimeout(() => no(new Error('No answer')), 12_000))]);
      set({ mode: 'live' });
    } catch (e) {
      if (e instanceof hq.SignedOut) {
        await hq.signOut();
        set({ mode: 'out', settings, notice: 'Your session ended. Sign in again.' });
        return;
      }
      // Offline at launch: keep the session and keep trying.
      set({ mode: 'live', offline: true });
    }
    stateLoop();
    return;
  }
  set({ mode: prefs.mode === 'demo' ? 'demo' : 'out', settings });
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
      if (s === 'active' && S.mode === 'live') stateLoop();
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

// Someone a message names who isn't (or is no longer) on the team still gets a face and a name.
const strangers = new Map<string, Person>();
export function personOf(id: PersonId, world: World = S.world): Person {
  const p = world.people[id];
  if (p) return p;
  let x = strangers.get(id);
  if (!x) strangers.set(id, (x = { id, name: id, handle: id, role: '', about: '', color: '#4e5058', avatar: '' }));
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

// The kinds the owner turned off on the You tab don't count.
export const wanted = (s: Pick<State, 'settings'>, n: Notif) => (n.kind === 'reply' ? s.settings.replies : n.kind === 'blocked' ? s.settings.blocked : s.settings.finished);
export function isUnreadNotif(s: Pick<State, 'read' | 'seenAt' | 'mode' | 'settings'>, n: Notif) {
  if (s.read.has(n.id) || !wanted(s, n)) return false;
  return s.mode !== 'live' || (n.at ?? 0) > s.seenAt;
}
