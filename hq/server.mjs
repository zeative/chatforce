#!/usr/bin/env bun
// Chatforce HQ: a Discord-style window into the agent team.
// Reads the agents' home folder (mounted read-only) and sends the owner's messages through the chat bridge outbox.
//
//   DATA_DIR      the agents' home, read-only (default /data): workspace/team.json, agents/, projects/
//   OUTBOX_DIR    the chat bridge outbox, writable (default /outbox), read by tools/webchat.mjs: direct messages and
//                 channel messages from the owner
//   STATE_DIR     HQ's own small writable state, such as custom avatars (default /state)
//   HQ_PASSWORD   login password (empty = every API call is refused)
//   HQ_BRAND      product name shown in the title (default Chatforce)
//   HQ_COMPANY    name of the home server (default: company in workspace/config.json)
//   HQ_OWNER      how the owner is called (default: owner.title in workspace/config.json)
//   HQ_INSECURE_COOKIE=1   drop the Secure cookie flag when HQ is served over plain http
//   PORT          default 3000
import { readFileSync, statSync, readdirSync, openSync, readSync, closeSync, writeFileSync, renameSync, unlinkSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";

const DATA = process.env.DATA_DIR || "/data";
const OUTBOX = process.env.OUTBOX_DIR || "/outbox";
const STATE = process.env.STATE_DIR || "/state";
const PASSWORD = process.env.HQ_PASSWORD || "";
const PORT = Number(process.env.PORT) || 3000;
const SECURE = process.env.HQ_INSECURE_COOKIE ? "" : " Secure;";
const PUB = join(import.meta.dir, "public");
const AGENTS = join(DATA, "agents");
const PROJECTS = join(DATA, "projects");
const CONFIG = join(DATA, "workspace", "config.json");
// team.json; layouts/karyawan.json is the older name of the same file.
const TEAM = [join(DATA, "workspace", "team.json"), join(DATA, "workspace", "layouts", "karyawan.json")];
const EDGES = join(AGENTS, "_edges.jsonl");
const CHANNEL = join(AGENTS, "_channel.jsonl"); // channel messages: the owner's, the agents' replies, project channel posts
const FILES = join(AGENTS, "_hq-files"); // files attached to channel messages
const FILE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9]{1,8})?$/;
const RUNNING = join(AGENTS, "_running.json");
const AVATARS = join(STATE, "avatars.json");
const MARKS = join(STATE, "marks.json"); // the owner's reactions and pinned messages
const SESSION_DAYS = 7;
const CHAT_PER_HOUR = 10; // to one member in a direct message
const CHANNEL_PER_HOUR = 20; // in one channel
const CHAT_PER_DAY = 80; // everything together
const MAX_MENTIONS = 5;

// Interface text is English only for now.
const MSG = {
  noPassword: "HQ_PASSWORD is not set on the server.",
  tooMany: "Too many attempts. Try again in 15 minutes.",
  wrong: "Wrong password.",
  login: "Please log in.",
  badProject: "invalid project",
  noProject: "project not found",
  noRun: "run not found",
  noMember: "member not found",
  badOrigin: "Invalid origin.",
  noWebChat: (n) => `${n} doesn't take messages from the web.`,
  length: "A message must be 1–2000 characters.",
  hourLimit: `Limit of ${CHAT_PER_HOUR} messages per hour to this member reached.`,
  channelHourLimit: `Limit of ${CHANNEL_PER_HOUR} messages per hour in this channel reached.`,
  noChannel: "That channel doesn't take messages.",
  dayLimit: `Limit of ${CHAT_PER_DAY} messages per day reached.`,
  outbox: "The chat bridge outbox can't be written to.",
  badAvatar: "That avatar isn't valid.",
  avatarStore: "Avatars can't be saved: STATE_DIR isn't writable.",
  badMark: "That reaction or pin isn't valid.",
  markStore: "Reactions and pins can't be saved: STATE_DIR isn't writable.",
  notFound: "not found",
  server: "Server error.",
};

// ---------- files ----------
const stamp = (p) => {
  try {
    const s = statSync(p);
    return `${Math.floor(s.mtimeMs)}:${s.size}`;
  } catch {
    return "0";
  }
};
const jsonCache = new Map();
function readJSON(p) {
  const st = stamp(p);
  const c = jsonCache.get(p);
  if (c && c.st === st) return c.v;
  let v = null;
  try {
    v = JSON.parse(readFileSync(p, "utf8"));
  } catch {}
  jsonCache.set(p, { st, v });
  return v;
}
function readTail(p, maxBytes) {
  let fd;
  try {
    fd = openSync(p, "r");
    const size = statSync(p).size;
    const start = Math.max(0, size - maxBytes);
    const buf = Buffer.alloc(size - start);
    readSync(fd, buf, 0, buf.length, start);
    let s = buf.toString("utf8");
    if (start > 0) s = s.slice(s.indexOf("\n") + 1);
    return s;
  } catch {
    return "";
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
const parseLines = (s) => {
  const out = [];
  for (const l of s.split("\n")) {
    if (!l.trim()) continue;
    try {
      out.push(JSON.parse(l));
    } catch {}
  }
  return out;
};
const dirCache = new Map();
function listDir(p) {
  const st = stamp(p);
  const c = dirCache.get(p);
  if (c && c.st === st) return c.v;
  let v = [];
  try {
    v = readdirSync(p);
  } catch {}
  dirCache.set(p, { st, v });
  return v;
}
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const RUNFILE = /^[0-9TZ-]+__[a-z0-9-]+\.jsonl$/;
const teamFile = () => TEAM.find((f) => existsSync(f)) ?? TEAM[0];

// ---------- data ----------
function meta() {
  const c = readJSON(CONFIG) || {};
  const brand = process.env.HQ_BRAND || "Chatforce";
  return {
    brand,
    lang: "en",
    company: process.env.HQ_COMPANY || c.company || brand,
    owner: process.env.HQ_OWNER || c.owner?.title || "Owner",
  };
}

// Who a channel message goes to when it mentions no one: config.json's lead, if that member is an agent.
function lead() {
  const k = String((readJSON(CONFIG) || {}).lead || "ceo");
  return members().some((m) => m.key === k && m.agent) ? k : null;
}

function members() {
  const k = readJSON(teamFile()) || {};
  return Object.entries(k).map(([key, v]) => {
    const full = String(v?.name ?? key);
    const m = full.match(/^(.+?)\s+([^\s\p{L}\p{N}]+)$/u);
    const role = String(v?.role ?? "");
    return {
      key,
      name: m ? m[1] : full,
      emoji: m ? m[2] : "",
      role: role.length > 220 ? `${role.slice(0, 217)}…` : role,
      agent: v?.agent === true,
      model: typeof v?.model === "string" ? v.model : null,
    };
  });
}
const memberKeys = () => new Set(members().map((m) => m.key));

// Avatars are Open Peeps faces drawn in the browser from the member's key. A look picked in HQ's avatar editor is
// saved in STATE_DIR/avatars.json. (team.json's "avatar" is a different thing: the image URL of the member's
// Discord webhook.) Part names are checked against the style in the browser; here only their shape is checked.
const AVATAR_PARTS = ["head", "expression", "facialHair", "accessories", "mask"];
const AVATAR_COLORS = ["skin", "hair", "clothing", "bg"];
function cleanAvatar(a) {
  if (!a || typeof a !== "object" || Array.isArray(a)) return null;
  const out = {};
  for (const k of AVATAR_PARTS) if (typeof a[k] === "string" && /^[a-zA-Z0-9]{1,32}$/.test(a[k])) out[k] = a[k];
  for (const k of AVATAR_COLORS) if (typeof a[k] === "string" && /^#[0-9a-fA-F]{6}$/.test(a[k])) out[k] = a[k].toLowerCase();
  return Object.keys(out).length ? out : null;
}
function avatars() {
  const out = {};
  for (const [key, v] of Object.entries(readJSON(AVATARS) || {})) {
    const a = cleanAvatar(v);
    if (a) out[key] = a;
  }
  return out;
}
function saveAvatar(key, a) {
  const all = { ...(readJSON(AVATARS) || {}) };
  if (a) all[key] = a;
  else delete all[key];
  return writeState(AVATARS, all);
}
// Written whole to a temporary file, then renamed over the old one, so a reader never sees half a file.
function writeState(file, data) {
  const tmp = join(STATE, `.${randomUUID()}.tmp`);
  try {
    writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o640 });
    renameSync(tmp, file);
    return true;
  } catch {
    try {
      unlinkSync(tmp);
    } catch {}
    return false;
  }
}

// ---------- reactions and pins ----------
// The owner's reactions and pinned messages live in HQ, not in the agents' files. A message is named by a short id
// the browser derives from it (see sidOf in app.js), the same wherever the message shows.
const SID = /^[a-z0-9]{4,16}$/;
const CONV = /^[fd]:[a-z0-9-]{1,64}$/;
const EMOJI = /^[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f]{1,16}$/u;
const isEmoji = (e) => typeof e === "string" && EMOJI.test(e) && /\p{Extended_Pictographic}/u.test(e);
const MAX_REACTED = 5000; // messages with reactions; the oldest drop off
const MAX_PINS = 300;
function marks() {
  const m = readJSON(MARKS) || {};
  const react = {};
  for (const [sid, list] of Object.entries(m.react || {})) {
    const ok = Array.isArray(list) ? [...new Set(list.filter(isEmoji))].slice(0, 20) : [];
    if (SID.test(sid) && ok.length) react[sid] = ok;
  }
  const pins = (Array.isArray(m.pins) ? m.pins : []).filter((p) => p && SID.test(p.sid) && CONV.test(p.conv));
  return { react, pins };
}
function mark(body) {
  const sid = String(body?.sid ?? "");
  if (!SID.test(sid)) return null;
  const m = marks();
  if (body.react != null) {
    if (!isEmoji(body.react)) return null;
    const list = m.react[sid] ?? [];
    const next = list.includes(body.react) ? list.filter((e) => e !== body.react) : [...list, body.react].slice(0, 20);
    delete m.react[sid];
    if (next.length) m.react[sid] = next;
    const keys = Object.keys(m.react);
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_REACTED))) delete m.react[k];
  } else if (body.pin === true) {
    const conv = String(body.conv ?? "");
    const from = String(body.from ?? "");
    if (!CONV.test(conv) || !(from === "owner" || memberKeys().has(from))) return null;
    m.pins = m.pins.filter((p) => p.sid !== sid);
    m.pins.push({ sid, conv, from, at: String(body.at ?? "").slice(0, 40), text: String(body.text ?? "").slice(0, 400), pinnedAt: new Date().toISOString() });
    m.pins = m.pins.slice(-MAX_PINS);
  } else if (body.pin === false) m.pins = m.pins.filter((p) => p.sid !== sid);
  else return null;
  return writeState(MARKS, m) ? m : false;
}

// Who is running right now. With steps, each entry also says what the agent is doing this moment (see liveStep).
function running(steps = false) {
  const r = readJSON(RUNNING) || {};
  return Object.entries(r).map(([k, v]) => {
    const [agent, project] = k.split("@");
    const live = String(v?.live ?? "");
    const x = { agent, project: project || "general", since: v?.since ?? null, file: live.split("/").pop() || null };
    if (steps && x.file && RUNFILE.test(x.file) && SLUG.test(agent)) x.step = liveStep(parseRun(runPath(agent, x.file)));
    return x;
  });
}
const runPath = (agent, file) => join(AGENTS, agent, "live", file);

function projects() {
  const out = [];
  for (const slug of listDir(PROJECTS)) {
    if (!SLUG.test(slug)) continue;
    const p = readJSON(join(PROJECTS, slug, "project.json"));
    if (!p || !Array.isArray(p.tasks)) continue;
    const counts = {};
    for (const t of p.tasks) counts[t.status] = (counts[t.status] || 0) + 1;
    out.push({ slug, name: String(p.name ?? slug), status: String(p.status ?? "active"), created: p.created ?? null, counts });
  }
  return out;
}

function tasksOf(slug) {
  const p = readJSON(join(PROJECTS, slug, "project.json"));
  if (!p) return null;
  return {
    slug,
    name: String(p.name ?? slug),
    status: p.status,
    tasks: (p.tasks || []).map((t) => ({
      id: t.id,
      owner: t.owner,
      title: String(t.title ?? ""),
      status: String(t.status ?? "todo"),
      deps: Array.isArray(t.deps) ? t.deps : [],
      note: t.note ? String(t.note).slice(0, 400) : null,
      updated: t.updated ?? null,
    })),
  };
}

// _edges.jsonl parsed once per change; feed() and the unread index read from the same list.
let edgeCache = { st: null, list: [] };
function edges() {
  const st = stamp(EDGES);
  if (edgeCache.st === st) return edgeCache.list;
  const list = [];
  for (const e of parseLines(readTail(EDGES, 1_500_000))) {
    list.push({
      at: e.at,
      from: String(e.from ?? "?"),
      to: e.to ? String(e.to) : null,
      kind: e.kind === "wake" ? "wake" : "msg",
      project: e.project ?? null,
      text: String(e.text ?? "").slice(0, 4000),
    });
  }
  edgeCache = { st, list };
  return list;
}
// _channel.jsonl: whole messages, or a reply streamed as { stream, delta } chunks closed by { stream, text }.
let postCache = { st: null, list: [] };
function posts() {
  const st = stamp(CHANNEL);
  if (postCache.st === st) return postCache.list;
  const list = [];
  const streams = new Map();
  const files = (e) => (typeof e.file === "string" && FILE_NAME.test(e.file) ? { file: e.file, name: String(e.name ?? e.file).slice(0, 120) } : {});
  for (const e of parseLines(readTail(CHANNEL, 1_500_000))) {
    if (!e.at) continue;
    const from = e.from === "founder" ? "owner" : String(e.from ?? "?");
    const project = typeof e.project === "string" && SLUG.test(e.project) ? e.project : null;
    if (e.stream) {
      let m = streams.get(e.stream);
      if (!m) {
        m = { id: `s:${e.stream}`, at: e.at, from, to: null, kind: "post", project, text: "", open: true, last: e.at };
        streams.set(e.stream, m);
        list.push(m);
      }
      if (typeof e.text === "string") (m.text = e.text.slice(0, 6000)), (m.open = false);
      else if (m.text.length < 6000) m.text += String(e.delta ?? "");
      m.last = e.at;
      continue;
    }
    const text = typeof e.text === "string" ? e.text.slice(0, 6000) : "";
    const f = files(e);
    if (!text && !f.file) continue;
    const to = Array.isArray(e.to) ? e.to.filter((k) => typeof k === "string" && SLUG.test(k)).slice(0, MAX_MENTIONS) : null;
    list.push({ at: e.at, from, to: to?.length ? to : null, kind: from === "system" ? "system" : "post", project, text, ...f });
  }
  postCache = { st, list };
  return list;
}
// A channel shows the agents' messages to each other (edges) and the channel's own messages (posts), oldest first.
function feed(project) {
  const a = (project ? edges().filter((e) => e.project === project) : edges()).slice(-400);
  const now = Date.now();
  // A streamed reply says whether it is still coming in; the cache keeps what it was parsed as.
  const b = (project ? posts().filter((e) => e.project === project) : posts()).slice(-400).map(({ open, last, ...e }) => (e.id?.startsWith("s:") ? { ...e, live: streamLive({ open, last }, now) } : e));
  const out = [];
  for (let i = 0, j = 0; i < a.length || j < b.length; ) out.push(j >= b.length || (i < a.length && String(a[i].at) <= String(b[j].at)) ? a[i++] : b[j++]);
  return out.slice(-400);
}

// Latest activity per channel, for unread markers: the team feed, each project's chat, and each agent's replies in a DM.
const chatFile = (key) => join(AGENTS, key, "chat", `${chatIdOf(key)}.jsonl`);
const dmLastCache = new Map();
function dmLast(key) {
  const f = chatFile(key);
  const st = stamp(f);
  const c = dmLastCache.get(key);
  if (c && c.st === st) return c.at;
  let at = null;
  for (const e of parseLines(readTail(f, 64_000))) if (e.from !== "founder" && e.from !== "owner" && e.at) at = e.at;
  dmLastCache.set(key, { st, at });
  return at;
}
function activity() {
  const projects = {};
  let all = null;
  for (const e of edges()) {
    if (!e.at) continue;
    if (!all || e.at > all) all = e.at;
    if (e.project && (!projects[e.project] || e.at > projects[e.project])) projects[e.project] = e.at;
  }
  // The owner's own channel messages are never unread.
  for (const e of posts()) {
    if (e.from === "owner") continue;
    if (!all || e.at > all) all = e.at;
    if (e.project && (!projects[e.project] || e.at > projects[e.project])) projects[e.project] = e.at;
  }
  const dms = {};
  for (const m of members()) if (m.agent) dms[m.key] = dmLast(m.key);
  return { all, projects, dms };
}

function runsOf(project, limit = 12) {
  const all = [];
  const act = running();
  for (const agent of memberKeys()) {
    for (const f of listDir(join(AGENTS, agent, "live"))) {
      if (!RUNFILE.test(f)) continue;
      const proj = f.slice(f.indexOf("__") + 2, -6);
      if (project && proj !== project) continue;
      all.push({ agent, project: proj, file: f, startedAt: f.slice(0, f.indexOf("__")) });
    }
  }
  all.sort((a, b) => (a.file < b.file ? 1 : -1));
  const isRunning = (r) => act.some((x) => x.agent === r.agent && x.file === r.file);
  const live = all.filter(isRunning).map((r) => ({ ...r, running: true }));
  const done = all.filter((r) => !isRunning(r)).slice(0, limit).map((r) => ({ ...r, running: false }));
  return [...live, ...done];
}

// A run's stream-json log becomes a list of compact items, parsed incrementally (a log can be several MB).
const runCache = new Map();
const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}\n… (+${s.length - n})` : s);
function toolSummary(input) {
  if (!input || typeof input !== "object") return "";
  const pick = input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.query ?? input.description ?? input.prompt;
  return typeof pick === "string" ? pick.slice(0, 300) : JSON.stringify(input).slice(0, 300);
}
const toolDesc = (input) => (typeof input?.description === "string" ? input.description.slice(0, 120) : "");
// What a running agent is doing this moment: writing text, waiting on a tool call, or thinking between steps.
// `n` counts the tool calls so far.
function liveStep(c) {
  if (!c) return null;
  let n = 0;
  for (const it of c.items) if (it.t === "tool") n++;
  if (c.partial) return { kind: "write", n };
  for (let i = c.items.length - 1; i >= 0; i--) {
    const it = c.items[i];
    if (it.t === "tool") return it.out == null ? { kind: "tool", name: it.name, sum: it.sum.slice(0, 160), desc: it.desc, n } : { kind: "think", n };
    if (it.t === "text" || it.t === "start") break;
  }
  return { kind: "think", n };
}
function parseRun(path) {
  let c = runCache.get(path);
  let size;
  try {
    size = statSync(path).size;
  } catch {
    return null;
  }
  if (!c || size < c.offset) c = { offset: 0, rest: "", items: [], tools: new Map(), partial: "", meta: {} };
  if (size > c.offset) {
    const fd = openSync(path, "r");
    const buf = Buffer.alloc(size - c.offset);
    readSync(fd, buf, 0, buf.length, c.offset);
    closeSync(fd);
    c.offset = size;
    const parts = (c.rest + buf.toString("utf8")).split("\n");
    c.rest = parts.pop() ?? "";
    for (const l of parts) {
      if (!l) continue;
      let ev;
      try {
        ev = JSON.parse(l);
      } catch {
        continue;
      }
      if (ev.type === "cf_start" || ev.type === "zl_start") {
        c.meta = { agent: ev.agent, project: ev.project, at: ev.at };
        c.items.push({ t: "start", at: ev.at, tasks: (ev.tasks || []).map((x) => (typeof x === "object" ? { id: x.id, title: x.title } : x)) });
      } else if (ev.type === "stream_event") {
        const d = ev.event?.delta;
        if (ev.event?.type === "content_block_delta" && d?.type === "text_delta") c.partial += d.text;
      } else if (ev.type === "assistant") {
        c.partial = "";
        for (const b of ev.message?.content ?? []) {
          if (b.type === "text" && b.text?.trim()) c.items.push({ t: "text", text: clip(b.text, 6000) });
          else if (b.type === "tool_use") {
            const item = { t: "tool", name: String(b.name), sum: toolSummary(b.input), desc: toolDesc(b.input), input: clip(JSON.stringify(b.input, null, 2), 3000), out: null, err: false };
            c.tools.set(b.id, item);
            c.items.push(item);
          }
        }
      } else if (ev.type === "user") {
        const content = ev.message?.content;
        if (!Array.isArray(content)) continue;
        for (const b of content) {
          if (b.type !== "tool_result") continue;
          const item = c.tools.get(b.tool_use_id);
          if (!item) continue;
          const raw = typeof b.content === "string" ? b.content : (b.content || []).map((x) => (x.type === "text" ? x.text : `[${x.type}]`)).join("\n");
          item.out = clip(raw, 2500);
          item.err = !!b.is_error;
          c.tools.delete(b.tool_use_id);
        }
      } else if (ev.type === "result") {
        c.items.push({ t: "result", ok: ev.subtype === "success", ms: ev.duration_ms ?? null, turns: ev.num_turns ?? null, cost: ev.total_cost_usd ?? null });
      } else if (ev.type === "cf_end" || ev.type === "zl_end") {
        c.items.push({ t: "end", code: ev.code ?? null, at: ev.at });
      }
    }
    if (c.items.length > 1500) c.items = c.items.slice(-1000);
  }
  runCache.set(path, c);
  if (runCache.size > 60) runCache.delete(runCache.keys().next().value);
  return c;
}

// Owner ⇄ agent chat, written by the chat bridge: whole messages; replies streamed as { stream, delta } chunks closed by
// { stream, text }; and an agent's full run mirrored as it happens, one line per step: "▶ Tool {input}", then
// "◀ output" or "✖ error", and "■ done (success, 11 steps, 100s)" at the end (the wording may be another language).
// Steps become tool items the client folds into one activity row; a reply still streaming is `live`.
const chatIdOf = (key) => `hq-owner-${key}`;
const STREAM_IDLE_MS = 45_000; // a stream that hasn't grown for this long has stopped, closed or not
const streamLive = (m, now = Date.now()) => m.open && now - Date.parse(m.last) < STREAM_IDLE_MS;
// Changes every 15 s while a file is fresh, so a stream that stalls stops being live on the client too.
const freshness = (st) => (Date.now() - Number(st.split(":")[0]) < 60_000 ? Math.floor(Date.now() / 15_000) : 0);
function chatOf(key) {
  const lines = parseLines(readTail(chatFile(key), 800_000));
  const out = [];
  const streams = new Map();
  const waiting = new Map(); // from → tool calls still waiting for their result, oldest first
  const n = new Map(); // ids: same-millisecond lines get a counter
  const idOf = (at, from) => {
    const k = `${at}|${from}`;
    const i = (n.get(k) ?? 0) + 1;
    n.set(k, i);
    return i > 1 ? `${k}|${i}` : k;
  };
  for (const e of lines) {
    const from = e.from === "founder" ? "owner" : String(e.from ?? "");
    if (e.stream) {
      let m = streams.get(e.stream);
      if (!m) {
        m = { id: `s:${e.stream}`, from, text: "", at: e.at, open: true, last: e.at };
        streams.set(e.stream, m);
        out.push(m);
      }
      if (typeof e.text === "string") (m.text = e.text.slice(0, 6000)), (m.open = false);
      else if (m.text.length < 6000) m.text += String(e.delta ?? "");
      m.last = e.at;
      continue;
    }
    if (typeof e.text !== "string") continue;
    const t = e.text;
    let x;
    if (from !== "owner" && from !== "system") {
      if ((x = t.match(/^▶ (\S+) ?([\s\S]*)$/))) {
        let input = null;
        try {
          input = JSON.parse(x[2]);
        } catch {}
        const step = { id: idOf(e.at, from), from, at: e.at, kind: "tool", name: x[1].slice(0, 80), sum: input ? toolSummary(input) : x[2].slice(0, 300), desc: toolDesc(input), input: clip(input ? JSON.stringify(input, null, 2) : x[2], 3000), out: null, err: false };
        if (!waiting.has(from)) waiting.set(from, []);
        waiting.get(from).push(step);
        out.push(step);
        continue;
      }
      if ((x = t.match(/^([◀✖]) ?([\s\S]*)$/))) {
        const step = waiting.get(from)?.shift();
        if (step) (step.out = clip(x[2], 2500)), (step.err = x[1] === "✖");
        continue;
      }
      if ((x = t.match(/^■ \S+ \(([^,]*), (\d+) [^,]+, (\d+) [^)]+\)/))) {
        out.push({ id: idOf(e.at, from), from, at: e.at, kind: "done", ok: x[1] === "success", turns: Number(x[2]), ms: Number(x[3]) * 1000 });
        waiting.delete(from);
        continue;
      }
    }
    out.push({ id: idOf(e.at, from), from, text: t.slice(0, 6000), at: e.at });
  }
  const now = Date.now();
  for (const m of streams.values()) {
    m.live = streamLive(m, now);
    delete m.open;
    delete m.last;
  }
  return out.slice(-300);
}

function bridgeStatus() {
  let pending = 0;
  let stale = false;
  try {
    for (const f of readdirSync(OUTBOX)) {
      if (!f.endsWith(".json")) continue;
      pending++;
      if (Date.now() - statSync(join(OUTBOX, f)).mtimeMs > 20_000) stale = true;
    }
  } catch {
    return { ok: false, reason: "outbox" };
  }
  return { ok: !stale, pending, reason: stale ? "bridge" : null };
}

// ---------- auth ----------
const sessKey = () => createHmac("sha256", PASSWORD).update("chatforce-hq-session-v1").digest();
const sign = (exp) => createHmac("sha256", sessKey()).update(`owner.${exp}`).digest("hex");
function validSession(req) {
  if (!PASSWORD) return false;
  const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)hq_session=(\d+)\.([a-f0-9]{64})/);
  if (!m || Number(m[1]) < Date.now()) return false;
  const a = Buffer.from(m[2], "hex");
  const b = Buffer.from(sign(m[1]), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
const fails = new Map();
let globalFails = [];
const WINDOW = 15 * 60_000;
function loginBlocked(ip) {
  const now = Date.now();
  globalFails = globalFails.filter((t) => now - t < WINDOW);
  const f = (fails.get(ip) || []).filter((t) => now - t < WINDOW);
  fails.set(ip, f);
  return f.length >= 5 || globalFails.length >= 30;
}
const eqPass = (x) => timingSafeEqual(createHmac("sha256", "cmp").update(String(x)).digest(), createHmac("sha256", "cmp").update(PASSWORD).digest());

// ---------- http ----------
const HEADERS = {
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { ...HEADERS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra } });
// Versioned replies: the client sends ?v=<last version>; when nothing changed the answer is just {same:true}.
function versioned(req, v, make) {
  if (new URL(req.url).searchParams.get("v") === v) return json({ v, same: true });
  return json({ v, data: make() });
}

const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png" };
const STATIC = new Map();
for (const f of readdirSync(PUB, { recursive: true })) {
  const p = join(PUB, String(f));
  try {
    if (statSync(p).isFile()) STATIC.set(`/${String(f).replaceAll("\\", "/")}`, p);
  } catch {}
}
// Each deploy gets new script and stylesheet URLs: index.html links them with ?v=<content hash>. A CDN or browser that
// keeps assets for hours (Cloudflare can raise max-age to 4 hours) then still loads a new version right away.
const ASSET_V = new Map([...STATIC].map(([path, file]) => [path, Bun.hash(readFileSync(file)).toString(36).slice(0, 10)]));
const INDEX = readFileSync(STATIC.get("/index.html"), "utf8").replace(/(src|href)="(\/[^"#?]+\.(?:js|css))"/g, (all, attr, path) =>
  ASSET_V.has(path) ? `${attr}="${path}?v=${ASSET_V.get(path)}"` : all,
);

const sent = new Map(); // member key or "#channel" → [timestamps]
let sentDay = { day: "", n: 0 };
// Rate limits for one message: per hour to one member or in one channel, and per day overall. Returns an error or null.
function overLimit(bucket, perHour, hourMsg) {
  const now = Date.now();
  const list = (sent.get(bucket) || []).filter((t) => now - t < 3_600_000);
  sent.set(bucket, list);
  if (list.length >= perHour) return hourMsg;
  const day = new Date(now).toISOString().slice(0, 10);
  if (sentDay.day !== day) sentDay = { day, n: 0 };
  if (sentDay.n >= CHAT_PER_DAY) return MSG.dayLimit;
  return null;
}
function countSent(bucket) {
  sent.get(bucket).push(Date.now());
  sentDay.n++;
}
// Hand one message to the chat bridge: an atomic write into the outbox. Returns its id, or null when it can't be written.
function drop(msg) {
  const id = randomUUID();
  const tmp = join(OUTBOX, `.${id}.tmp`);
  try {
    writeFileSync(tmp, JSON.stringify({ ...msg, at: new Date().toISOString() }), { mode: 0o660 });
    renameSync(tmp, join(OUTBOX, `${id}.json`));
    return id;
  } catch {
    try {
      unlinkSync(tmp);
    } catch {}
    return null;
  }
}
const sameOrigin = (req, url) => {
  const origin = req.headers.get("origin");
  try {
    return !!origin && new URL(origin).host === url.host;
  } catch {
    return false;
  }
};
const FILE_TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };

async function api(req, url) {
  const path = url.pathname;
  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";

  if (path === "/api/meta" && req.method === "GET") return json(meta());
  if (path === "/api/login" && req.method === "POST") {
    if (!PASSWORD) return json({ error: MSG.noPassword }, 503);
    if (loginBlocked(ip)) return json({ error: MSG.tooMany }, 429);
    const body = await req.json().catch(() => ({}));
    if (!eqPass(body?.password ?? "")) {
      fails.get(ip).push(Date.now());
      globalFails.push(Date.now());
      return json({ error: MSG.wrong }, 401);
    }
    fails.delete(ip);
    const exp = Date.now() + SESSION_DAYS * 86_400_000;
    return json({ ok: true }, 200, { "Set-Cookie": `hq_session=${exp}.${sign(exp)}; HttpOnly;${SECURE} SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}` });
  }
  if (path === "/api/logout" && req.method === "POST") return json({ ok: true }, 200, { "Set-Cookie": `hq_session=; HttpOnly;${SECURE} SameSite=Lax; Path=/; Max-Age=0` });
  if (!validSession(req)) return json({ error: PASSWORD ? MSG.login : MSG.noPassword, login: !!PASSWORD }, 401);

  if (path === "/api/state" && req.method === "GET") {
    const chats = members()
      .filter((x) => x.agent)
      .map((x) => stamp(chatFile(x.key)));
    // Each running agent's log is part of the version, so the live step under their name follows the work.
    const logs = running().map((x) => (x.file && RUNFILE.test(x.file) && SLUG.test(x.agent) ? stamp(runPath(x.agent, x.file)) : ""));
    const v = Bun.hash([stamp(teamFile()), stamp(CONFIG), stamp(AVATARS), stamp(MARKS), stamp(RUNNING), stamp(PROJECTS), stamp(OUTBOX), stamp(EDGES), stamp(CHANNEL), ...chats, ...logs, ...listDir(PROJECTS).map((s) => stamp(join(PROJECTS, s, "project.json")))].join("|")).toString(36);
    return versioned(req, v, () => ({ members: members(), lead: lead(), avatars: avatars(), marks: marks(), running: running(true), projects: projects(), bridge: bridgeStatus(), activity: activity() }));
  }
  if (path === "/api/feed" && req.method === "GET") {
    const p = url.searchParams.get("project");
    if (p && !SLUG.test(p)) return json({ error: MSG.badProject }, 400);
    const st = stamp(CHANNEL);
    return versioned(req, `${stamp(EDGES)}|${st}|${freshness(st)}`, () => feed(p));
  }
  let m = path.match(/^\/api\/board\/([a-z0-9-]+)$/);
  if (m && req.method === "GET") {
    if (!SLUG.test(m[1])) return json({ error: MSG.badProject }, 400);
    const d = tasksOf(m[1]);
    if (!d) return json({ error: MSG.noProject }, 404);
    return versioned(req, stamp(join(PROJECTS, m[1], "project.json")), () => d);
  }
  if (path === "/api/runs" && req.method === "GET") {
    const p = url.searchParams.get("project");
    if (p && !SLUG.test(p)) return json({ error: MSG.badProject }, 400);
    const runs = runsOf(p, p ? 30 : 40);
    return versioned(req, `${stamp(RUNNING)}|${runs.map((r) => r.file).join(",")}`, () => runs);
  }
  m = path.match(/^\/api\/run\/([a-z0-9-]+)\/([^/]+)$/);
  if (m && req.method === "GET") {
    if (!memberKeys().has(m[1]) || !RUNFILE.test(m[2])) return json({ error: MSG.noRun }, 404);
    const f = join(AGENTS, m[1], "live", m[2]);
    const act = running().some((x) => x.agent === m[1] && x.file === m[2]);
    const v = `${stamp(f)}|${act}`;
    if (url.searchParams.get("v") === v) return json({ v, same: true });
    const c = parseRun(f);
    if (!c) return json({ error: MSG.noRun }, 404);
    const items = c.items.slice(-500);
    return json({ v, data: { agent: m[1], file: m[2], meta: c.meta, running: act, partial: act ? c.partial.slice(-4000) : "", items, trimmed: c.items.length - items.length } });
  }
  m = path.match(/^\/api\/avatar\/([a-z0-9-]+)$/);
  if (m && (req.method === "PUT" || req.method === "DELETE")) {
    if (!sameOrigin(req, url)) return json({ error: MSG.badOrigin }, 403);
    if (m[1] !== "owner" && !memberKeys().has(m[1])) return json({ error: MSG.noMember }, 404);
    let a = null;
    if (req.method === "PUT") {
      a = cleanAvatar(await req.json().catch(() => null));
      if (!a) return json({ error: MSG.badAvatar }, 400);
    }
    if (!saveAvatar(m[1], a)) return json({ error: MSG.avatarStore }, 503);
    return json({ ok: true, avatar: a });
  }
  if (path === "/api/mark" && req.method === "POST") {
    if (!sameOrigin(req, url)) return json({ error: MSG.badOrigin }, 403);
    const out = mark(await req.json().catch(() => null));
    if (out === null) return json({ error: MSG.badMark }, 400);
    if (out === false) return json({ error: MSG.markStore }, 503);
    return json({ ok: true, marks: out });
  }
  m = path.match(/^\/api\/dm\/([a-z0-9-]+)$/);
  if (m) {
    const who = members().find((x) => x.key === m[1]);
    if (!who) return json({ error: MSG.noMember }, 404);
    const f = chatFile(m[1]);
    if (req.method === "GET") {
      const act = running().some((x) => x.agent === m[1]);
      const st = stamp(f);
      return versioned(req, `${st}|${freshness(st)}|${act}|${stamp(OUTBOX)}`, () => ({ messages: chatOf(m[1]), working: act, canChat: who.agent, bridge: bridgeStatus() }));
    }
    if (req.method === "POST") {
      if (!sameOrigin(req, url)) return json({ error: MSG.badOrigin }, 403);
      if (!who.agent) return json({ error: MSG.noWebChat(who.name) }, 400);
      const body = await req.json().catch(() => null);
      const text = String(body?.text ?? "").trim();
      if (!text || text.length > 2000) return json({ error: MSG.length }, 400);
      const limit = overLimit(who.key, CHAT_PER_HOUR, MSG.hourLimit);
      if (limit) return json({ error: limit }, 429);
      const id = drop({ chatId: chatIdOf(who.key), to: who.key, text });
      if (!id) return json({ error: MSG.outbox }, 503);
      countSent(who.key);
      return json({ ok: true, id }, 202);
    }
  }
  // A message in a channel: a project's (project = its slug) or #team-activity (project = null). It goes to the agents
  // it mentions, or to the lead; the bridge records it in _channel.jsonl and wakes them.
  if (path === "/api/channel" && req.method === "POST") {
    if (!sameOrigin(req, url)) return json({ error: MSG.badOrigin }, 403);
    const body = await req.json().catch(() => null);
    const project = body?.project == null ? null : String(body.project);
    if (project !== null && !projects().some((p) => p.slug === project && p.status === "active")) return json({ error: MSG.noChannel }, 400);
    const text = String(body?.text ?? "").trim();
    if (!text || text.length > 2000) return json({ error: MSG.length }, 400);
    const agents = new Set(members().filter((x) => x.agent).map((x) => x.key));
    const to = [...new Set(Array.isArray(body?.to) ? body.to.map(String).filter((k) => agents.has(k)) : [])].slice(0, MAX_MENTIONS);
    if (!to.length && !lead()) return json({ error: MSG.noChannel }, 400);
    const bucket = `#${project ?? "team"}`;
    const limit = overLimit(bucket, CHANNEL_PER_HOUR, MSG.channelHourLimit);
    if (limit) return json({ error: limit }, 429);
    const id = drop({ type: "channel", project, to, text });
    if (!id) return json({ error: MSG.outbox }, 503);
    countSent(bucket);
    return json({ ok: true, id }, 202);
  }
  // A file attached to a channel message. Images show inline; anything else downloads.
  m = path.match(/^\/api\/file\/([^/]+)$/);
  if (m && req.method === "GET") {
    if (!FILE_NAME.test(m[1])) return json({ error: MSG.notFound }, 404);
    const f = Bun.file(join(FILES, m[1]));
    if (!(await f.exists())) return json({ error: MSG.notFound }, 404);
    const type = FILE_TYPES[extname(m[1])];
    return new Response(f, {
      headers: {
        ...HEADERS,
        "Content-Type": type ?? "application/octet-stream",
        "Cache-Control": "private, max-age=86400, immutable",
        ...(type ? {} : { "Content-Disposition": `attachment; filename="${m[1]}"` }),
      },
    });
  }
  return json({ error: MSG.notFound }, 404);
}

Bun.serve({
  port: PORT,
  idleTimeout: 30,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/healthz") return new Response("ok");
    if (url.pathname.startsWith("/api/")) {
      try {
        return await api(req, url);
      } catch (e) {
        console.error(e);
        return json({ error: MSG.server }, 500);
      }
    }
    const file = STATIC.get(url.pathname === "/" ? "/index.html" : url.pathname) ?? (extname(url.pathname) ? null : STATIC.get("/index.html"));
    if (!file) return new Response("Not found", { status: 404, headers: HEADERS });
    if (file === STATIC.get("/index.html")) return new Response(INDEX, { headers: { ...HEADERS, "Content-Type": MIME[".html"], "Cache-Control": "no-cache" } });
    const pinned = url.searchParams.get("v") === ASSET_V.get(url.pathname);
    return new Response(Bun.file(file), {
      headers: { ...HEADERS, "Content-Type": MIME[extname(file)] || "application/octet-stream", "Cache-Control": pinned ? "public, max-age=31536000, immutable" : "public, max-age=300" },
    });
  },
});
console.log(`Chatforce HQ on :${PORT} · data ${DATA} · outbox ${OUTBOX}`);
