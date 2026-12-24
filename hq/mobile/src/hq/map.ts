// The server's answers, turned into what the screens draw. Each rule follows the web client (hq/public/app.js) so a
// message, a reaction or a pin means the same thing on both.

import type { Ask, Channel, ChannelId, Msg, Notif, Person, PersonId, Piece, Reaction, Run, Src, Task, ToolStep, Workspace, World, WorkLog } from '@/data';
import { fileSource, thumbSource } from '@/hq/client';
import type { Done } from '@/hq/lines';
import { hueOf, peep, type Look } from '@/hq/peeps';
import type { IconName } from '@/icons';

// ---------- what the server sends ----------
// `id` is the environment's own, the same wherever it's reached; older servers have none.
export type ApiMeta = { brand: string; company: string; owner: string; id?: string };
export type ApiMember = { key: string; name: string; emoji: string; role: string; agent: boolean; model: string | null; workspace?: string; merged?: string; gone?: boolean };
export type ApiStep = { kind: 'write' | 'tool' | 'think'; name?: string; sum?: string; desc?: string; n: number } | null;
export type ApiRunning = { agent: string; project: string; since: string | number | null; file: string | null; step?: ApiStep };
export type ApiProject = { slug: string; name: string; status: string; created: string | null; counts: Record<string, number>; ws?: string };
export type ApiPin = { sid: string; conv: string; from: string; at: string; text: string; pinnedAt: string };
export type ApiState = {
  members: ApiMember[];
  lead: string | null;
  avatars: Record<string, Look>;
  marks: { react: Record<string, string[]>; pins: ApiPin[] };
  running: ApiRunning[];
  projects: ApiProject[];
  workspaces?: Workspace[];
  bridge: { ok: boolean; pending?: number; reason?: string | null };
  activity: { all: string | null; projects: Record<string, string>; dms: Record<string, string | null>; commands: string | null };
  links: { from: string; to: string; n: number; last: string; kind: string }[];
  commands: { manager: { state: 'busy' | 'idle' | 'down'; since: string | null } } | null;
  voice?: { speak: string; dictation: string };
  // What a new server still needs, until it's done or dismissed.
  setup?: { items: SetupItem[] } | null;
  // What the models of added providers are called: "openrouter/z-ai/glm-5" → GLM-5.
  models?: Record<string, { label: string; logo?: string }>;
  // What agents wait for. Older servers send none of this.
  asks?: { id: string; agent: string; project: string | null; at: string | null; kind: 'approval' | 'question'; text: string; reason: string; questions?: { id: string; question: string; multi: boolean; options: { label: string }[] }[] }[];
};
export type SetupItem = { id: string; label: string; done: boolean; to: string; optional?: boolean };
export type ApiFile = { file?: string; name: string; type?: string; size?: number };
export type FeedItem = { id?: string; at: string; from: string; to?: string | string[] | null; kind: 'wake' | 'msg' | 'post' | 'system'; project: string | null; text: string; files?: ApiFile[]; live?: boolean; piece?: Omit<Piece, 'src'> };
export type CmdMsg = {
  id: string;
  at: string;
  from: string;
  name?: string;
  via?: string;
  text: string;
  files?: ApiFile[];
  reply?: { id: string; from: string | null; name?: string; text: string; att?: string };
  reacts?: { e: string; n: number; me: boolean }[];
};
export type CmdData = { messages: CmdMsg[]; manager: { state: 'busy' | 'idle' | 'down'; since: string | null }; sync: { ok: boolean; stale: boolean; error: string | null }; bridge: World['bridge'] };
export type DmItem = { id: string; from: string; at: string; text?: string; files?: ApiFile[]; live?: boolean; kind?: 'tool' | 'done'; name?: string; sum?: string; desc?: string; out?: string | null; err?: boolean; ok?: boolean; turns?: number; ms?: number };
export type DmData = { messages: DmItem[]; working: boolean; canChat: boolean; bridge: World['bridge'] };
export type BoardData = { slug: string; name: string; status: string; tasks: { id: number; owner: string; title: string; status: string; deps: number[]; note: string | null; updated: string | null }[] };
// How a run went comes with it, on servers that say so: when it ended, how long it took, its tool calls by name.
export type RunRef = { agent: string; project: string; file: string; startedAt: string; running: boolean; end?: string; ms?: number | null; ok?: boolean | null; did?: Record<string, number> };
export type RunItem =
  | { t: 'start'; at: string; tasks: ({ id: number | string; title?: string } | string | number)[] }
  | { t: 'text'; text: string }
  | { t: 'tool'; name: string; sum: string; desc: string; input: string; out: string | null; err: boolean }
  | { t: 'result'; ok: boolean; ms: number | null; turns: number | null; cost: number | null }
  | { t: 'end'; code: number | null; at: string };
export type RunData = { agent: string; file: string; meta: { agent?: string; project?: string; at?: string }; running: boolean; partial: string; items: RunItem[]; trimmed: number };

// ---------- ids ----------
// A message's id: a 53-bit hash of what names it, in base 36, exactly as the web makes it. Reactions and pins are
// stored on the server under this id, so they show on both.
export function sidOf(str: string) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(8, '0');
}
// The conversation a pin belongs to, in the web's words.
export const convOf = (thread: string) => (thread === 'commands' ? 'c:commands' : thread === 'team-activity' ? 'f:all' : thread.startsWith('dm:') ? `d:${thread.slice(3)}` : `f:${thread}`);
export const threadOfConv = (conv: string) => (conv === 'c:commands' ? 'commands' : conv === 'f:all' ? 'team-activity' : conv.startsWith('d:') ? `dm:${conv.slice(2)}` : conv.slice(2));

// ---------- time ----------
const pad = (n: number) => String(n).padStart(2, '0');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const ms = (at: string | number | null | undefined) => (typeof at === 'number' ? at : Number(at) || Date.parse(String(at ?? '')) || 0);
export function hhmm(at: string | number | null | undefined) {
  const t = ms(at);
  if (!t) return '';
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function dayOf(at: string | number | null | undefined) {
  const t = ms(at);
  if (!t) return '';
  const d = new Date(t);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(new Date()) - start(d)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff > 1 && diff < 7) return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}
export function ago(at: string | number | null | undefined) {
  const t = ms(at);
  if (!t) return '';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d`;
  return dayOf(t);
}
// The short form at the end of a row: a time today, a word yesterday, a date before that.
export function short(at: number | undefined) {
  if (!at) return '';
  const d = dayOf(at);
  return d === 'Today' ? hhmm(at) : d === 'Yesterday' ? d : `${new Date(at).getDate()} ${MONTHS[new Date(at).getMonth()]}`;
}
// A work log's file starts with when it began: 2026-12-20T12-48-06-346Z.
export const runStart = (stamp: string) => stamp.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, 'T$1:$2:$3.$4Z');

// ---------- words ----------
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const base = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
const shortCmd = (s: string) => clip(s.replace(/^cd [^;&]+(?:&&|;)\s*/, '').split('\n')[0], 48);
const hostOfUrl = (u: string) => /^https?:\/\/([^/]+)/.exec(u)?.[1] ?? clip(u, 32);
export function stepPhrase(s: ApiStep | undefined): { text: string; icon: IconName } {
  if (!s) return { text: 'Working…', icon: 'agent' };
  if (s.kind === 'write') return { text: 'Writing…', icon: 'writing' };
  if (s.kind !== 'tool') return { text: 'Thinking…', icon: 'sparkle' };
  const n = s.name ?? '';
  const sum = s.sum ?? '';
  if (n === 'Bash') return { text: s.desc ? clip(s.desc, 60) : sum ? `Running ${shortCmd(sum)}` : 'Running a command', icon: 'terminal' };
  if (n === 'Read') return { text: `Reading ${clip(base(sum), 40)}`, icon: 'file' };
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(n)) return { text: `Editing ${clip(base(sum), 40)}`, icon: 'edit' };
  if (n === 'Grep' || n === 'Glob') return { text: `Searching for “${clip(sum, 32)}”`, icon: 'search' };
  if (n === 'WebFetch') return { text: `Opening ${hostOfUrl(sum)}`, icon: 'globe' };
  if (n === 'WebSearch') return { text: sum ? `Searching the web for “${clip(sum, 32)}”` : 'Searching the web', icon: 'globe' };
  if (n === 'Task' || n === 'Agent') return { text: s.desc ? clip(s.desc, 60) : 'Handing off a task', icon: 'team' };
  if (n === 'TodoWrite') return { text: 'Updating the plan', icon: 'tasks' };
  return { text: `Using ${n.startsWith('mcp__') ? (n.split('__').pop() ?? n).replace(/_/g, ' ') : n}`, icon: 'tools' };
}
// "Ran 3 commands, read 2 files, edited 1 file", as the web sums up a stretch of work.
const KINDS: [RegExp, (n: number) => string][] = [
  [/^Bash$/, (n) => `ran ${n} ${n === 1 ? 'command' : 'commands'}`],
  [/^Read$/, (n) => `read ${n} ${n === 1 ? 'file' : 'files'}`],
  [/^(Edit|MultiEdit|Write|NotebookEdit)$/, (n) => `edited ${n} ${n === 1 ? 'file' : 'files'}`],
  [/^(Grep|Glob|WebSearch)$/, (n) => `searched ${n} ${n === 1 ? 'time' : 'times'}`],
  [/^WebFetch$/, (n) => `opened ${n} ${n === 1 ? 'page' : 'pages'}`],
  [/^(Task|Agent)$/, (n) => `handed off ${n} ${n === 1 ? 'task' : 'tasks'}`],
  [/^TodoWrite$/, () => 'updated the plan'],
];
export function summarize(did: Record<string, number>, bad?: boolean) {
  const c = new Map<number, number>();
  for (const [name, n] of Object.entries(did)) {
    const i = KINDS.findIndex(([re]) => re.test(name));
    c.set(i, (c.get(i) ?? 0) + n);
  }
  const parts = [...KINDS.keys()].filter((i) => c.get(i)).map((i) => KINDS[i][1](c.get(i)!));
  if (c.get(-1)) parts.push(`used ${c.get(-1)} ${c.get(-1) === 1 ? 'tool' : 'tools'}`);
  const s = parts.slice(0, 3).join(', ') || 'worked';
  return bad ? `Failed · ${s}` : s.charAt(0).toUpperCase() + s.slice(1);
}
// The first clause of a role when it is a short title ("Tech Lead: …" → "Tech Lead").
export function shortRole(r: string) {
  const head = r.split(/[:.](?:\s|$)/)[0].trim();
  return head.length >= 3 && head.length <= 40 ? head : r;
}
export const modelName = (id: string | null) => {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(id ?? '');
  return m ? `Claude ${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : (id ?? undefined);
};
const sizeOf = (n?: number) => (!n ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const IMAGE = /\.(png|jpe?g|gif|webp|heic)$/i;

// ---------- the world ----------
function sameish(a: Person | undefined, b: Person) {
  if (!a || a.avatar !== b.avatar) return false;
  return JSON.stringify({ ...a, avatar: 0 }) === JSON.stringify({ ...b, avatar: 0 });
}

export function buildWorld(meta: ApiMeta, st: ApiState, server: string, prev: World | null): World {
  const look = (k: string) => st.avatars[k] ?? null;
  const running = (k: string) => st.running.filter((r) => r.agent === k);
  const members = st.members.filter((m) => m.key !== 'owner');
  const here = members.filter((m) => !m.gone && !m.merged);
  const keys = new Set(here.map((m) => m.key));
  const mgr = keys.has('manager') ? 'manager' : null;
  const lead = st.lead && keys.has(st.lead) && st.lead !== mgr ? st.lead : null;
  const top = mgr ?? 'owner';

  // Who leads whom: the web's team graph, rule for rule.
  const parent = new Map<string, string>();
  for (const m of here) {
    let p: string;
    if (m.key === mgr) p = 'owner';
    else if (m.key === lead) p = top;
    else if (m.workspace && m.workspace !== m.key && keys.has(m.workspace) && m.workspace !== mgr) p = m.workspace;
    else if (m.workspace === m.key) p = top;
    else p = m.agent && lead ? lead : top;
    parent.set(m.key, p);
  }
  for (const m of here) {
    const seen = new Set<string>();
    for (let k = m.key; k !== 'owner'; k = parent.get(k)!) {
      if (seen.has(k) || !parent.has(k)) {
        parent.set(m.key, top);
        break;
      }
      seen.add(k);
    }
  }

  const channels: Record<ChannelId, Channel> = {};
  if (st.commands) channels.commands = { id: 'commands', name: here.find((m) => m.key === mgr)?.name ?? 'Manager', kind: 'commands' };
  channels['team-activity'] = { id: 'team-activity', name: 'Activity', kind: 'activity' };
  for (const p of st.projects) {
    if (channels[p.slug]) continue;
    const c = p.counts;
    const total = Object.values(c).reduce((a, b) => a + b, 0);
    const status = p.status === 'active' || p.status === 'paused' ? p.status : 'closed';
    channels[p.slug] = { id: p.slug, name: p.name, kind: 'project', at: ms(st.activity.projects[p.slug]) || undefined, status, stats: { done: c.done ?? 0, total, blocked: c.blocked ?? 0, queued: c.todo ?? 0 }, ws: p.ws ?? 'main' };
  }
  const where = (project: string) => (project && project !== 'general' && channels[project] ? project : 'team-activity');

  const people: Record<PersonId, Person> = {};
  const owner: Person = { id: 'owner', name: meta.owner || 'Owner', handle: 'owner', role: 'Owner', about: `Owner · ${meta.company}`, color: hueOf('owner', look('owner')), avatar: peep('owner', look('owner')), owner: true };
  people.owner = owner;
  for (const m of members) {
    const r = running(m.key)[0];
    let live: Person['live'];
    if (r) {
      const s = stepPhrase(r.step);
      live = { step: s.text, icon: s.icon, channel: where(r.project), since: hhmm(r.since), at: ms(r.since) || undefined, log: r.file ? `${m.key}~${r.file}` : undefined };
    } else if (m.key === mgr && st.commands?.manager.state === 'busy') {
      const since = st.commands.manager.since;
      live = { step: 'Working…', icon: 'agent', channel: 'commands', since: hhmm(since), at: ms(since) || undefined };
    }
    people[m.key] = {
      id: m.key,
      name: m.name,
      handle: m.key,
      role: shortRole(m.role) || (m.agent ? 'Agent' : 'Member'),
      about: m.role,
      color: hueOf(m.key, look(m.key)),
      avatar: peep(m.key, look(m.key)),
      parent: parent.get(m.key),
      model: st.models?.[m.model ?? '']?.label ?? modelName(m.model),
      modelLogo: st.models?.[m.model ?? '']?.logo,
      live,
      gone: m.gone || !!m.merged || undefined,
    };
  }
  people.system = { id: 'system', name: 'System', handle: 'system', role: '', about: '', color: '#212125', avatar: '' };
  // Same person, same object: a screen that only compares props skips them on the next poll.
  if (prev) for (const k of Object.keys(people)) if (sameish(prev.people[k], people[k])) people[k] = prev.people[k];

  const working: Run[] = st.running
    .filter((r) => people[r.agent])
    .map((r) => {
      const s = stepPhrase(r.step);
      return { who: r.agent, channel: where(r.project), step: s.text, icon: s.icon, at: ms(r.since) || undefined, log: r.file ? `${r.agent}~${r.file}` : undefined };
    })
    .sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  const asks: Ask[] = (st.asks ?? [])
    .filter((a) => people[a.agent])
    .map((a) => ({ id: a.id, who: a.agent, channel: a.project && channels[a.project] ? a.project : null, at: ms(a.at) || undefined, kind: a.kind, text: a.text, reason: a.reason, questions: a.questions ?? [] }));
  const agents = here.filter((m) => m.agent || m.key === mgr).map((m) => m.key);
  // The newest first, and there they stay: a row that jumps while you reach for it is worse than one that's further down.
  const born = (slug: string) => ms(st.projects.find((p) => p.slug === slug)?.created);
  const projects = st.projects.filter((p) => p.status === 'active' && channels[p.slug]?.kind === 'project').map((p) => p.slug).sort((a, b) => born(b) - born(a));
  const dmOrder = here
    .filter((m) => m.agent && (st.activity.dms[m.key] || asks.some((a) => a.who === m.key && !a.channel)))
    .sort((a, b) => ms(st.activity.dms[b.key]) - ms(st.activity.dms[a.key]))
    .map((m) => m.key)
    .slice(0, 8);
  const who = (k: string) => (k === 'founder' ? 'owner' : k);

  return {
    live: true,
    company: meta.company,
    server,
    people,
    agents,
    channels,
    workspaces: st.workspaces ?? [{ id: 'main', name: meta.company, color: '#ff7a2b' }],
    workspace: 'main',
    projects,
    everyProject: projects,
    dmOrder,
    running: working,
    asks,
    notifications: prev?.notifications ?? [],
    lead,
    links: st.links.map((l) => ({ from: who(l.from), to: who(l.to), n: l.n })),
    bridge: st.bridge,
    voice: st.voice ?? { speak: 'device', dictation: 'device' },
  };
}

// When something last happened in a thread, for the unread dot.
export function activityOf(st: ApiState, thread: string) {
  if (thread === 'commands') return ms(st.activity.commands);
  if (thread === 'team-activity') return ms(st.activity.all);
  if (thread.startsWith('dm:')) return ms(st.activity.dms[thread.slice(3)]);
  return ms(st.activity.projects[thread]);
}

// ---------- messages ----------
type Ctx = { people: Record<PersonId, Person>; react: Record<string, string[]>; lead?: PersonId | null };
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function reactions(own: string[] | undefined, others?: CmdMsg['reacts']): Reaction[] | undefined {
  const out: Reaction[] = (others ?? []).map((r) => ({ emoji: r.e, count: r.n }));
  for (const e of own ?? []) {
    const r = out.find((x) => x.emoji === e);
    if (r) Object.assign(r, { count: r.count + 1, mine: true });
    else out.push({ emoji: e, count: 1, mine: true });
  }
  return out.length ? out : undefined;
}
function attachments(files?: ApiFile[]): Pick<Msg, 'photos' | 'files'> {
  if (!files?.length) return {};
  const photos: Src[] = [];
  const rest: { name: string; size: string }[] = [];
  for (const f of files) {
    if (f.file && (f.type === 'image' || (!f.type && IMAGE.test(f.file)))) photos.push(fileSource(f.file));
    else rest.push({ name: f.name, size: sizeOf(f.size) || (f.type && f.type !== 'file' ? f.type : '') });
  }
  return { ...(photos.length ? { photos } : {}), ...(rest.length ? { files: rest } : {}) };
}
// Messages between teammates often start with the sender's name ("Manager: …"); the name is already on the row.
function stripSelf(from: string, text: string, people: Ctx['people']) {
  const p = people[from];
  if (!p) return text;
  return text.replace(new RegExp(`^\\s*(${[p.name, p.id].map(esc).join('|')})\\s*:\\s*`, 'i'), '');
}
// The owner's reply quotes what it answers on its first line: "> @key: first words".
export function parseReply(raw: string, people: Ctx['people']) {
  const m = /^> @([a-z0-9-]+): ([^\n]*)\n([\s\S]*)$/.exec(raw);
  return m && people[m[1]] ? { key: m[1], text: m[2], body: m[3] } : null;
}
// A comment the owner pinned on something the team made says so on its first lines, for the agent; here the note itself is
// what matters, and what it's about (the same words as in hq/pieces.mjs).
const COMMENT = /^> (.{1,120}) v(\d+) · pieces\/[a-z0-9-]+(\/.{1,200} · comment [a-z0-9]{6})?\n(?:> at (.*)\n)?\n?([\s\S]*)$/;
export function commentOn(text: string) {
  const m = COMMENT.exec(text);
  return m ? { title: m[1], note: m[3] ? m[5].trim() : `Restore version ${m[2]}`, what: /"([^"]*)"$/.exec(m[4] ?? '')?.[1] } : null;
}
export const snippet = (t: string) => {
  const s = t.replace(/```[\s\S]*?```/g, ' … ').replace(/[*`#>]/g, '').replace(/\s+/g, ' ').trim();
  return s.length > 90 ? `${s.slice(0, 89)}…` : s;
};
// A day line wherever the day changes, as in Discord.
function days(list: Msg[]) {
  let day = '';
  for (const m of list) {
    const d = dayOf(m.at);
    if (d && d !== day) m.day = d;
    day = d;
  }
  return list;
}

export function feedMsgs(list: FeedItem[], thread: string, c: Ctx): Msg[] {
  const out: Msg[] = [];
  for (const e of list) {
    const from = e.from === 'founder' ? 'owner' : e.from;
    const to = Array.isArray(e.to) ? e.to : e.to ? [e.to] : [];
    const id = sidOf(`p|${e.id ?? `${e.at}|${e.from}|${to.join(',')}`}`);
    const base = { id, at: e.at, time: hhmm(e.at), where: thread === 'team-activity' && e.project ? e.project : undefined };
    if (e.kind === 'system') {
      out.push({ ...base, author: 'system', text: e.text, system: true });
      continue;
    }
    const post = e.kind === 'post';
    let text = String(e.text ?? '');
    const rq = post && from === 'owner' ? parseReply(text, c.people) : null;
    if (rq) text = rq.body;
    const spot = post && from === 'owner' ? commentOn(text) : null;
    if (spot) text = spot.note;
    if (!post) text = stripSelf(from, text, c.people);
    // Who it went to leads it, unless the text already @mentions them or it replies to them.
    const wake = post ? to.filter((k) => !new RegExp(`@${esc(k)}\\b`).test(text) && k !== rq?.key && !(from === 'owner' && k === c.lead)) : to;
    out.push({
      ...base,
      author: from,
      ...(c.people[from] ? {} : { name: from }),
      text,
      ...(rq ? { quote: { author: rq.key, text: rq.text } } : {}),
      ...(wake.length ? { wake, ...(e.kind === 'wake' ? { woke: true } : {}) } : {}),
      ...(e.live ? { live: true } : {}),
      ...attachments(e.files),
      ...(e.piece ? { piece: { ...e.piece, src: thumbSource(e.piece.project, e.piece.id, e.piece.version) } } : {}),
      ...(spot ? { spot: { title: spot.title, what: spot.what } } : {}),
      reactions: reactions(c.react[id]),
    });
  }
  return days(out);
}

export function commandMsgs(list: CmdMsg[], c: Ctx): Msg[] {
  const ids = new Set(list.map((m) => m.id));
  return days(
    list.map((m) => {
      const id = sidOf(`c|${m.id}`);
      const r = m.reply;
      return {
        id,
        cid: m.id,
        at: m.at,
        time: hhmm(m.at),
        author: m.from,
        ...(m.from === 'system' ? { name: m.name ?? 'Someone' } : {}),
        text: m.text,
        ...(m.via === 'discord' ? { via: 'Discord' } : m.via === 'wa' ? { via: 'WhatsApp' } : {}),
        ...(r && ids.has(r.id) ? { replyTo: sidOf(`c|${r.id}`) } : r ? { quote: { author: r.from ?? 'system', name: r.from ? undefined : r.name, text: r.text || (r.att ? `[${r.att}]` : '') } } : {}),
        ...attachments(m.files),
        reactions: reactions(c.react[id], m.reacts),
      };
    }),
  );
}

export function dmMsgs(key: string, list: DmItem[], c: Ctx): Msg[] {
  const out: Msg[] = [];
  let group: { msg: Msg; list: ToolStep[] } | null = null;
  const line = (g: { msg: Msg; list: ToolStep[] }, end?: DmItem) => {
    const did: Record<string, number> = {};
    for (const x of g.list) did[x.name] = (did[x.name] ?? 0) + 1;
    const bad = end?.ok === false;
    g.msg.tool = { summary: summarize(did, bad), steps: g.list.length, list: g.list, ...(end?.ms ? { ms: end.ms } : {}), ...(bad ? { bad } : {}) };
  };
  for (const e of list) {
    const from = e.from === 'founder' ? 'owner' : e.from;
    if (e.kind === 'tool' || e.kind === 'done') {
      // A stretch of tool steps folds into one line, the way the web shows it.
      if (!group || group.msg.author !== from) {
        group = { msg: { id: sidOf(`d|${key}|${e.id}`), author: from, at: e.at, time: hhmm(e.at), text: '' }, list: [] };
        out.push(group.msg);
      }
      if (e.kind === 'tool') group.list.push({ name: e.name ?? '', sum: e.sum ?? '', desc: e.desc ?? '', out: e.out ?? null, err: !!e.err });
      line(group, e.kind === 'done' ? e : undefined);
      if (e.kind === 'done') group = null;
      continue;
    }
    group = null;
    let text = String(e.text ?? '');
    const rq = from === 'owner' ? parseReply(text, c.people) : null;
    if (rq) text = rq.body;
    const id = sidOf(`d|${key}|${e.id ?? `${e.at}|${e.from}`}`);
    out.push({
      id,
      author: from,
      at: e.at,
      time: hhmm(e.at),
      text,
      ...(rq ? { quote: { author: rq.key, text: rq.text } } : {}),
      ...(e.live ? { live: true } : {}),
      ...attachments(e.files),
      reactions: reactions(c.react[id]),
    });
  }
  return days(out);
}

// ---------- tasks and work logs ----------
export function boardTasks(b: BoardData): Task[] {
  return b.tasks.map((t) => {
    const state: Task['state'] = t.status === 'done' ? 'done' : t.status === 'blocked' ? 'blocked' : t.status === 'todo' ? 'queued' : 'doing';
    const when = t.updated ? ago(t.updated) : '';
    const note =
      state === 'done'
        ? `Done${when ? ` ${when === 'now' ? 'just now' : `${when} ago`}` : ''}`
        : state === 'queued'
          ? t.deps.length
            ? `after ${t.deps.map((d) => `#${d}`).join(', ')}`
            : 'Queued'
          : state === 'doing'
            ? 'In progress'
            : when
              ? `${when} ago`
              : '';
    return { id: t.id, title: t.title, owner: t.owner, state, note, ...(state === 'blocked' && t.note ? { why: t.note } : {}), ...(t.note ? { detail: t.note } : {}) };
  });
}

// The finished ones as lines for a project's chat; a server from before runs said how they went has none.
export const doneRuns = (list: RunRef[]): Done[] =>
  list.flatMap((r) => {
    if (r.running || !r.end) return [];
    return [{ agent: r.agent, file: r.file, start: ms(runStart(r.startedAt)), end: ms(r.end), ms: r.ms ?? undefined, what: summarize(r.did ?? {}, r.ok === false), bad: r.ok === false }];
  });
export function runLogs(list: RunRef[]): WorkLog[] {
  return list.map((r) => {
    const at = runStart(r.startedAt);
    return { id: `${r.agent}~${r.file}`, who: r.agent, channel: r.project === 'general' ? 'team-activity' : r.project, started: hhmm(at), day: dayOf(at), live: r.running, at, ...(r.end ? { did: summarize(r.did ?? {}, r.ok === false), bad: r.ok === false } : {}) };
  });
}

// ---------- notifications ----------
// Where you talk to someone: the Manager in the Manager's channel when there is one.
export const chatHref = (id: PersonId, channels: World['channels']) => (id === 'manager' && channels.commands ? '/channel/commands' : `/dm/${id}`);

// What the owner asked to hear about: replies to them, a project with something blocked, an agent saying it's done.
export function buildNotifs(st: ApiState, cmd: CmdMsg[] | null, feed: FeedItem[] | null, { people, channels, asks }: World): Notif[] {
  const out: Notif[] = [];
  for (const a of asks) {
    const at = a.at ?? Date.now();
    out.push({ id: `a:${a.id}`, kind: 'ask', who: a.who, title: a.channel ? 'needs you in' : 'needs you', where: a.channel ? channels[a.channel].name : undefined, ago: ago(at), at, body: a.questions[0]?.question ?? (a.reason || a.text), href: a.channel ? `/channel/${a.channel}` : chatHref(a.who, channels) });
  }
  for (const m of (cmd ?? []).slice(-40)) {
    if (m.from === 'owner' || m.from === 'system' || !people[m.from]) continue;
    out.push({ id: `c:${m.id}`, kind: 'reply', who: m.from, title: 'replied to you', ago: ago(m.at), at: ms(m.at), body: snippet(m.text) || (m.files?.length ? 'Sent a file' : ''), href: '/channel/commands' });
  }
  for (const e of (feed ?? []).slice(-120)) {
    if (e.kind !== 'post' || !e.project || e.from === 'owner' || e.from === 'founder' || !people[e.from]) continue;
    const done = /^\s*(🏁|✅)/u.test(e.text);
    out.push({
      id: `p:${sidOf(`p|${e.id ?? `${e.at}|${e.from}|`}`)}`,
      kind: done ? 'finished' : 'reply',
      who: e.from,
      title: done ? 'finished in' : 'posted in',
      where: channels[e.project]?.name ?? e.project,
      ago: ago(e.at),
      at: ms(e.at),
      body: snippet(e.text),
      href: `/channel/${e.project}`,
    });
  }
  for (const p of st.projects) {
    const n = p.counts.blocked ?? 0;
    if (p.status !== 'active' || !n) continue;
    const at = ms(st.activity.projects[p.slug]) || ms(p.created);
    out.push({ id: `b:${p.slug}:${n}`, kind: 'blocked', title: p.name, where: `has ${n} blocked ${n === 1 ? 'task' : 'tasks'}`, ago: ago(at), at, body: '', href: `/tasks/${p.slug}` });
  }
  const day = Date.now() - 86_400_000;
  return out
    // Whoever waits for you comes first, however long ago they asked.
    .sort((a, b) => Number(b.kind === 'ask') - Number(a.kind === 'ask') || (b.at ?? 0) - (a.at ?? 0))
    .slice(0, 60)
    .map((n) => ({ ...n, earlier: n.kind !== 'ask' && (n.at ?? 0) < day }));
}

// The look of the owner's face, kept as the server keeps it.
export const ownerLook = (st: ApiState | null) => st?.avatars.owner ?? null;
