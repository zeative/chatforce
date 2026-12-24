#!/usr/bin/env bun
// Chatforce: a Discord-style window into the agent team.
// Reads the agents' home folder (mounted read-only) and sends the owner's messages through the chat bridge outbox.
//
//   DATA_DIR      the agents' home, read-only (default /data): workspace/team.json, agents/, projects/
//   OUTBOX_DIR    the chat bridge outbox, writable (default /outbox), read by tools/webchat.mjs: direct messages,
//                 channel messages and #commands messages from the owner (images for #commands go in att/)
//   STATE_DIR     its own small writable state, such as custom avatars (default /state)
//   CHATFORCE_PASSWORD   login password (empty = the first visit sets one, with the setup code printed below)
//   CHATFORCE_BRAND      product name shown in the title (default Chatforce)
//   CHATFORCE_COMPANY    name of the home server (default: company in workspace/config.json)
//   CHATFORCE_OWNER      how the owner is called (default: owner.title in workspace/config.json)
//   CHATFORCE_INSECURE_COOKIE=1   for a client that doesn't say how it got here, assume plain http (a browser says)
//   CHATFORCE_TRUST_CLOUDFLARE=1  only Cloudflare can reach this server, so its CF-Connecting-IP header says who is asking
//   PORT          default 3000
//   CF_LOCAL=1    on someone's own computer, started by workspace/tools/local.mjs (docs/local.md)
import { readFileSync, statSync, readdirSync, writeFileSync, unlinkSync, existsSync, mkdirSync, chmodSync } from "node:fs";
import { join, extname } from "node:path";
import { createHmac, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { settingsModule, authModule } from "./settings.mjs";
import { pieces, pieceOf } from "./pieces.mjs";
import { codeDesk } from "./code.mjs";
import { fromSupervisor, localAuth } from "./local.mjs";
import { readBytes, readTail, readJson, replaceFile, parseJson, parseLines, plainText, cut, cutStart, clean, isObj, obj, objects, str, num, when } from "./files.mjs";

const DATA = process.env.DATA_DIR || "/data";
const OUTBOX = process.env.OUTBOX_DIR || "/outbox";
const STATE = process.env.STATE_DIR || "/state";
// These began with HQ_ once; an .env file from then still works.
const env = (name) => process.env[`CHATFORCE_${name}`] || process.env[`HQ_${name}`] || "";
const PASSWORD = env("PASSWORD");
const PORT = Number(process.env.PORT) || 3000;
const LOCAL = process.env.CF_LOCAL === "1";
const HOST = `127.0.0.1:${PORT}`; // the one name the local server answers to
// The session cookie may only travel over https, unless the browser itself says it came over plain http (a first
// run on localhost or a home network): a Secure cookie would be dropped there and signing in would seem to do nothing.
const secure = (req) => {
  const from = req.headers.get("origin") || "";
  return /^https:/i.test(from) || (!/^http:/i.test(from) && !env("INSECURE_COOKIE"));
};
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
// #commands: the owner ⇄ Manager conversation, the Manager's own channel. The bridge mirrors it here, files included;
// without this file there is no #commands channel.
const COMMANDS = join(AGENTS, "_commands.json");
const COMMAND_FILES = join(AGENTS, "_commands-files");
const RUNNING = join(AGENTS, "_running.json");
const ASKS = join(AGENTS, "_asks.json"); // what agents wait for the owner's yes, no or answer on
const AVATARS = join(STATE, "avatars.json");
const MARKS = join(STATE, "marks.json"); // the owner's reactions and pinned messages
const SESSION_DAYS = 7;
const CHAT_PER_HOUR = 120; // to one member in a direct message
const CHANNEL_PER_HOUR = 120; // in one channel
const CHAT_PER_DAY = 1000; // everything together
const TEXT_MAX = 8000; // characters in a message
const MAX_MENTIONS = 5;
const COMMANDS_PER_HOUR = 60; // to the Manager; doesn't count toward CHAT_PER_DAY (it wakes no agent by itself)
// Attachments, as on Discord: up to ten files of any kind with a message.
const MAX_FILES = 10;
const MAX_FILE = 25 * 1024 * 1024;
const MAX_UPLOAD = 50 * 1024 * 1024; // all of one message's files together

// Interface text is English only for now.
const MSG = {
  noPassword: "This server has no password yet. Open it in a browser to set one.",
  tooMany: "Too many attempts. Try again in 15 minutes.",
  wrong: "Wrong password.",
  busy: "The server is checking too many passwords right now. Try again in a moment.",
  wrongCode: "That code isn't right. It's in the server's log, and new each time the server starts.",
  badPair: "That code isn't right, or it has run out. Get a new one on your computer.",
  setUp: "This server already has a password. Log in instead.",
  stateStore: "The server can't save its settings: STATE_DIR isn't writable.",
  login: "Please log in.",
  badProject: "invalid project",
  noProject: "project not found",
  noRun: "run not found",
  noMember: "member not found",
  badOrigin: "Invalid origin.",
  noWebChat: (n) => `${n} doesn't take messages from the web.`,
  length: "A message must be 1–8000 characters, or have a file attached.",
  hourLimit: `Limit of ${CHAT_PER_HOUR} messages per hour to this member reached.`,
  channelHourLimit: `Limit of ${CHANNEL_PER_HOUR} messages per hour in this channel reached.`,
  noChannel: "That channel doesn't take messages.",
  dayLimit: `Limit of ${CHAT_PER_DAY} messages per day reached.`,
  commandsHourLimit: `Limit of ${COMMANDS_PER_HOUR} messages per hour in #commands reached.`,
  noCommands: "#commands isn't connected on this server.",
  badFiles: `Attach up to ${MAX_FILES} files, ${MAX_FILE / 1024 / 1024} MB each and ${MAX_UPLOAD / 1024 / 1024} MB together.`,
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
  const v = readJson(p);
  jsonCache.set(p, { st, v });
  return v;
}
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
// A work log is named after the moment it started; one that isn't has no place in a list by time.
const isRun = (f) => RUNFILE.test(f) && !!when(f.slice(0, f.indexOf("__")).replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, "T$1:$2:$3.$4Z"));
const teamFile = () => TEAM.find((f) => existsSync(f)) ?? TEAM[0];

// ---------- data ----------
let settings = null; // settings.mjs, set up once the helpers below exist
// Which Chatforce this is, for apps that know several: random, and the same for as long as its state is.
let myId = null;
function environmentId() {
  if (myId) return myId;
  const file = join(STATE, "id");
  try {
    myId = readFileSync(file, "utf8").trim();
  } catch {}
  if (/^[0-9a-f-]{36}$/.test(myId ?? "")) return myId;
  myId = randomUUID();
  try {
    writeFileSync(file, `${myId}\n`);
  } catch {}
  return myId;
}
function meta() {
  const c = obj(readJSON(CONFIG));
  const brand = env("BRAND") || "Chatforce";
  return {
    app: "chatforce",
    id: environmentId(),
    local: LOCAL,
    brand,
    lang: "en",
    company: settings?.overrides().company || env("COMPANY") || str(c.company, 60) || brand,
    owner: settings?.overrides().owner || env("OWNER") || str(c.owner?.title, 60) || "Owner",
  };
}
const metaFull = () => ({ ...meta(), lead: lead() });

// Who a channel message goes to when it mentions no one: config.json's lead, if that member is an agent.
function lead() {
  const k = str(obj(readJSON(CONFIG)).lead, 64) || "ceo";
  return members().some((m) => m.key === k && m.agent) ? k : null;
}

// What agents wait for: { id, agent, project, at, kind: "approval" | "question", text, reason, questions? }. The owner's
// answer goes back as the settings change "run.answer".
function asks() {
  const keys = memberKeys();
  return objects(readJSON(ASKS)).filter((a) => typeof a.id === "string" && keys.has(a.agent)).slice(0, 50).map((a) => ({
    id: str(a.id, 300), agent: a.agent, project: str(a.project, 64) || null, at: when(a.at), kind: a.kind === "question" ? "question" : "approval", text: str(a.text, 4000), reason: str(a.reason, 1000),
    ...(a.kind === "question" ? { questions: objects(a.questions).slice(0, 10).map((q) => ({ id: str(q.id, 200), header: str(q.header, 200), question: str(q.question, 2000), multi: q.multiSelect === true, options: objects(q.options).slice(0, 12).map((o) => ({ label: str(o.label, 200), description: str(o.description, 500) })) })) } : {}),
  }));
}

const MEMBER = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const rawTeam = () => Object.fromEntries(Object.entries(obj(readJSON(teamFile()))).filter(([k, v]) => MEMBER.test(k) && isObj(v)));
function members() {
  return Object.entries(rawTeam()).map(([key, v]) => {
    const full = str(v.name, 120) || key;
    const m = full.match(/^(.+?)\s+([^\s\p{L}\p{N}]+)$/u);
    const role = str(v.role, 2000);
    return {
      key,
      name: m ? m[1] : full,
      emoji: m ? m[2] : "",
      role: role.length > 220 ? `${cut(role, 217)}…` : role,
      agent: v.agent === true,
      model: str(v.model, 200) || null,
      // Where a member sits in the team graph: a workspace led by the member with that key, or folded into another
      // member, or let go. All three are optional in team.json.
      ...(SLUG.test(str(v.workspace)) ? { workspace: v.workspace } : {}),
      ...(SLUG.test(str(v.mergedInto)) ? { merged: v.mergedInto } : {}),
      ...(v.firedAt ? { gone: true } : {}),
    };
  });
}
const memberKeys = () => new Set(members().map((m) => m.key));

// Avatars are Open Peeps faces drawn in the browser from the member's key. A look picked in the web app's avatar editor
// is saved in STATE_DIR/avatars.json. (team.json's "avatar" is a different thing: the image URL of the member's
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
  for (const [key, v] of Object.entries(obj(readJSON(AVATARS)))) {
    const a = cleanAvatar(v);
    if (a) out[key] = a;
  }
  return out;
}
function saveAvatar(key, a) {
  const all = { ...obj(readJSON(AVATARS)) };
  if (a) all[key] = a;
  else delete all[key];
  return writeState(AVATARS, all);
}
// Written whole to a temporary file, then renamed over the old one, so a reader never sees half a file.
function writeState(file, data) {
  const tmp = join(STATE, `.${randomUUID()}.tmp`);
  try {
    writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o640 });
    replaceFile(tmp, file);
    return true;
  } catch {
    try {
      unlinkSync(tmp);
    } catch {}
    return false;
  }
}

// ---------- reactions and pins ----------
// The owner's reactions and pinned messages live in the web app, not in the agents' files. A message is named by a
// short id the browser derives from it (see sidOf in app.js), the same wherever the message shows.
const SID = /^[a-z0-9]{4,16}$/;
const CONV = /^[fdc]:[a-z0-9-]{1,64}$/; // f: a channel feed, d: a direct message, c:commands
const EMOJI = /^[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f]{1,16}$/u;
const isEmoji = (e) => typeof e === "string" && EMOJI.test(e) && /\p{Extended_Pictographic}/u.test(e);
const MAX_REACTED = 5000; // messages with reactions; the oldest drop off
const MAX_PINS = 300;
function marks() {
  const m = obj(readJSON(MARKS));
  const react = {};
  for (const [sid, list] of Object.entries(obj(m.react))) {
    const ok = Array.isArray(list) ? [...new Set(list.filter(isEmoji))].slice(0, 20) : [];
    if (SID.test(sid) && ok.length) react[sid] = ok;
  }
  const pins = objects(m.pins).filter((p) => SID.test(p.sid) && CONV.test(p.conv));
  return { react, pins };
}
function mark(body) {
  const sid = str(body?.sid, 20);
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
    const conv = str(body.conv, 80);
    const from = str(body.from, 80);
    if (!CONV.test(conv) || !(from === "owner" || memberKeys().has(from))) return null;
    m.pins = m.pins.filter((p) => p.sid !== sid);
    m.pins.push({ sid, conv, from, at: when(body.at) ?? "", text: cut(plainText(str(body.text, 8000)), 400), pinnedAt: new Date().toISOString() });
    m.pins = m.pins.slice(-MAX_PINS);
  } else if (body.pin === false) m.pins = m.pins.filter((p) => p.sid !== sid);
  else return null;
  return writeState(MARKS, m) ? m : false;
}

// Who is running right now. With steps, each entry also says what the agent is doing this moment (see liveStep).
function running(steps = false) {
  return Object.entries(obj(readJSON(RUNNING))).map(([k, v]) => {
    const [agent, project] = k.split("@");
    const x = { agent, project: project || "general", since: num(v?.since) ?? when(v?.since), file: str(v?.live).split("/").pop() || null };
    if (steps && x.file && isRun(x.file) && SLUG.test(agent)) x.step = liveStep(parseRun(runPath(agent, x.file)));
    return x;
  }).filter((x) => MEMBER.test(x.agent) && SLUG.test(x.project));
}
const runPath = (agent, file) => join(AGENTS, agent, "live", file);

const STATUS = /^[a-z][a-z _-]{0,30}$/i;
const statusOf = (v, other) => (STATUS.test(str(v)) && !(v in {}) ? v : other);
function projects() {
  const out = [];
  for (const slug of listDir(PROJECTS)) {
    if (!SLUG.test(slug)) continue;
    const p = readJSON(join(PROJECTS, slug, "project.json"));
    if (!Array.isArray(p?.tasks)) continue;
    const counts = {};
    for (const t of objects(p.tasks)) counts[statusOf(t.status, "todo")] = (counts[statusOf(t.status, "todo")] || 0) + 1;
    out.push({ slug, name: str(p.name, 120) || slug, status: statusOf(p.status, "active"), created: when(p.created), counts });
  }
  return out;
}

// Whether the owner has written to anyone yet, for the last step of Get started. Once true it stays true.
let spokenOnce = false;
function spoken() {
  const cmd = commands();
  spokenOnce ||= !!cmd?.messages.some((m) => m.from === "owner") || posts().some((e) => e.from === "owner") || members().some((m) => m.agent && listDir(join(AGENTS, m.key, "chat")).includes(`${chatIdOf(m.key)}.jsonl`));
  return { any: spokenOnce, commands: !!cmd };
}

const taskId = (v) => num(v) ?? (str(v, 40) || null);
function tasksOf(slug) {
  const p = readJSON(join(PROJECTS, slug, "project.json"));
  if (!isObj(p)) return null;
  return {
    slug,
    name: str(p.name, 120) || slug,
    status: statusOf(p.status, "active"),
    tasks: objects(p.tasks).map((t) => ({
      id: taskId(t.id) ?? "?",
      owner: str(t.owner, 64) || "?",
      title: str(t.title, 2000),
      status: statusOf(t.status, "todo"),
      deps: (Array.isArray(t.deps) ? t.deps : []).map(taskId).filter((x) => x != null),
      note: str(t.note, 400) || null,
      updated: when(t.updated),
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
    const at = when(e.at);
    if (!at) continue;
    list.push({ at, from: str(e.from, 64) || "?", to: str(e.to, 64) || null, kind: e.kind === "wake" ? "wake" : "msg", project: str(e.project, 64) || null, text: str(e.text, 4000) });
  }
  edgeCache = { st, list };
  return list;
}
// Who wakes or writes to whom: one row per pair, for the team graph. n counts both kinds; last is the newest.
let linkCache = { list: null, of: null };
function links() {
  const all = edges();
  if (linkCache.of === all) return linkCache.list;
  const by = new Map();
  for (const e of all) {
    if (!e.to || e.to === e.from) continue;
    const k = `${e.from}>${e.to}`;
    let x = by.get(k);
    if (!x) by.set(k, (x = { from: e.from, to: e.to, n: 0, last: e.at, kind: e.kind }));
    x.n++;
    if (e.at >= x.last) Object.assign(x, { last: e.at, kind: e.kind });
  }
  linkCache = { list: [...by.values()], of: all };
  return linkCache.list;
}
// One more line of a streamed message: the whole text closes it, a piece is added to it.
function grow(m, e, at) {
  if (typeof e.text === "string") (m.text = cut(e.text, 6000)), (m.open = false);
  else if (m.text.length < 6000) m.text += str(e.delta, 6000);
  m.last = at;
}
// _channel.jsonl: whole messages, or a reply streamed as { stream, delta } chunks closed by { stream, text }.
let postCache = { st: null, list: [] };
function posts() {
  const st = stamp(CHANNEL);
  if (postCache.st === st) return postCache.list;
  const list = [];
  const streams = new Map();
  const files = (e) => {
    const list = filesOf(e);
    return list.length ? { files: list } : {};
  };
  for (const e of parseLines(readTail(CHANNEL, 1_500_000))) {
    const at = when(e.at);
    if (!at) continue;
    const from = e.from === "founder" ? "owner" : str(e.from, 64) || "?";
    const project = SLUG.test(str(e.project)) ? e.project : null;
    const stream = str(e.stream, 80);
    if (stream) {
      let m = streams.get(stream);
      if (!m) {
        m = { id: `s:${stream}`, at, from, to: null, kind: "post", project, text: "", open: true, last: at };
        streams.set(stream, m);
        list.push(m);
      }
      grow(m, e, at);
      continue;
    }
    const text = typeof e.text === "string" ? cut(e.text, 6000) : "";
    const f = files(e);
    if (!text && !f.files) continue;
    const to = Array.isArray(e.to) ? e.to.filter((k) => typeof k === "string" && SLUG.test(k)).slice(0, MAX_MENTIONS) : null;
    const piece = pieceOf(e.piece);
    list.push({ at, from, to: to?.length ? to : null, kind: from === "system" ? "system" : "post", project, text, ...f, ...(piece ? { piece } : {}) });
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
  for (let i = 0, j = 0; i < a.length || j < b.length; ) out.push(j >= b.length || (i < a.length && a[i].at <= b[j].at) ? a[i++] : b[j++]);
  return out.slice(-400);
}

// #commands as the bridge mirrored it: { at, sync, manager: { state: busy|idle|down, since }, messages: [...] }. Each
// message: { id, at, from, name?, via?, text, edited?, files?, reply?, reacts? }. `from` is "owner", a member, or
// "system" (with a name) for anyone else; `via` says where the owner wrote it (discord, wa, hq); `reacts` are the
// emoji under it on the other side ({ e, n, me }: me = the Manager's own). Parsed once per change.
const KINDS = ["image", "audio", "video", "file"];
const SNOWFLAKE = /^\d{1,25}$/;
let cmdCache = { st: null, v: null };
function commands() {
  const st = stamp(COMMANDS);
  if (cmdCache.st === st) return cmdCache.v;
  const raw = readJSON(COMMANDS);
  let v = null;
  if (Array.isArray(raw?.messages)) {
    const keys = memberKeys();
    const known = (f) => f === "owner" || keys.has(f);
    const messages = [];
    for (const m of objects(raw.messages).slice(-300)) {
      const at = when(m.at);
      if (!SNOWFLAKE.test(str(m.id)) || !at) continue;
      const from = known(m.from) ? m.from : "system";
      const files = (Array.isArray(m.files) ? m.files : []).slice(0, MAX_FILES).map((f) => ({
        name: str(f?.name, 120) || "file",
        type: KINDS.includes(f?.type) ? f.type : "file",
        ...(typeof f?.file === "string" && FILE_NAME.test(f.file) ? { file: f.file } : {}),
        ...(Number.isFinite(f?.size) && f.size > 0 ? { size: Math.round(f.size) } : {}),
        ...(Number.isFinite(f?.dur) ? { dur: Math.max(0, Math.round(f.dur)) } : {}),
        ...(f?.big ? { big: true } : {}),
      }));
      const r = isObj(m.reply) && SNOWFLAKE.test(str(m.reply.id)) ? m.reply : null;
      const reacts = objects(m.reacts).slice(0, 12).map((x) => ({ e: str(x.e, 40), n: Math.max(1, Math.min(999, Math.round(num(x.n, 1)))), me: !!x.me })).filter((x) => x.e);
      messages.push({
        id: String(m.id),
        at,
        from,
        ...(from === "system" ? { name: str(m.name, 80) || str(m.from, 80) || "?" } : {}),
        ...(["discord", "wa", "hq"].includes(m.via) ? { via: m.via } : {}),
        text: str(m.text, 6000),
        ...(m.edited ? { edited: true } : {}),
        ...(files.length ? { files } : {}),
        ...(r ? { reply: { id: String(r.id), from: known(r.from) ? r.from : null, ...(str(r.name, 80) ? { name: str(r.name, 80) } : {}), text: str(r.text, 200), ...(KINDS.includes(r.att) ? { att: r.att } : {}) } } : {}),
        ...(reacts.length ? { reacts } : {}),
        ...(m.local ? { local: true } : {}),
      });
    }
    const mg = raw.manager;
    v = {
      messages,
      manager: mg && ["busy", "idle", "down"].includes(mg.state) ? { state: mg.state, since: when(mg.since) } : { state: "idle", since: null },
      at: Date.parse(when(raw.at)) || 0,
      error: raw.sync?.ok === false ? str(raw.sync.error, 200) : null,
    };
  }
  cmdCache = { st, v };
  return v;
}
// Whether the mirror is keeping up: it rewrites the file at least once a minute while it runs.
const commandsSync = (c) => ({ ok: !c.error && Date.now() - c.at < 180_000, stale: Date.now() - c.at >= 180_000, error: c.error });

// Latest activity per channel, for unread markers: the team feed, each project's chat, and each agent's replies in a DM.
const chatFile = (key) => join(AGENTS, key, "chat", `${chatIdOf(key)}.jsonl`);
const dmLastCache = new Map();
function dmLast(key) {
  const f = chatFile(key);
  const st = stamp(f);
  const c = dmLastCache.get(key);
  if (c && c.st === st) return c.at;
  let at = null;
  for (const e of parseLines(readTail(f, 64_000))) if (e.from !== "founder" && e.from !== "owner") at = when(e.at) ?? at;
  dmLastCache.set(key, { st, at });
  return at;
}
function activity() {
  const projects = {};
  let all = null;
  for (const e of edges()) {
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
  const cmd = commands();
  const commandsAt = cmd ? ([...cmd.messages].reverse().find((m) => m.from !== "owner")?.at ?? null) : null;
  return { all, projects, dms, commands: commandsAt };
}

// A project's runs, the ones at work first, then the newest finished ones. A finished run says how it went in numbers
// ({ end, ms, ok, did }), so a chat can show it as one line without its log. Reading a long log takes a moment, so a
// request reads only a few it hasn't seen; the rest come without numbers and follow with the next request.
const NEW_LOGS = 8;
function runsOf(project, limit = 12) {
  const all = [];
  const act = running();
  for (const agent of memberKeys()) {
    for (const f of listDir(join(AGENTS, agent, "live"))) {
      if (!isRun(f)) continue;
      const proj = f.slice(f.indexOf("__") + 2, -6);
      if (project && proj !== project) continue;
      all.push({ agent, project: proj, file: f, startedAt: f.slice(0, f.indexOf("__")) });
    }
  }
  all.sort((a, b) => (a.file < b.file ? 1 : -1));
  const isRunning = (r) => act.some((x) => x.agent === r.agent && x.file === r.file);
  const live = all.filter(isRunning).map((r) => ({ ...r, running: true }));
  let left = NEW_LOGS;
  const done = all.filter((r) => !isRunning(r)).slice(0, limit).map((r) => {
    const path = runPath(r.agent, r.file);
    if (!endCache.has(path) && left-- <= 0) return { ...r, running: false };
    return { ...r, running: false, ...runEnd(path) };
  });
  return [...live, ...done];
}
// How a finished run went: when it ended, how long it took, whether it worked, and its tool calls counted by name.
const endCache = new Map(); // path → { st, v }
function runEnd(path) {
  const st = stamp(path);
  const hit = endCache.get(path);
  if (hit?.st === st) return hit.v;
  const open = runCache.has(path);
  const c = parseRun(path);
  if (!open) runCache.delete(path); // only its numbers are wanted; the log itself is kept for whoever opens it
  const last = (t) => c?.items.findLast((x) => x.t === t);
  const start = Date.parse(c?.meta.at ?? "");
  const res = last("result");
  // A log without a last line stops when the file did.
  const end = last("end")?.at ?? (start && res?.ms ? when(start + res.ms) : null) ?? when(Number(st.split(":")[0]));
  const v = c ? { end, ms: res?.ms ?? (start ? Math.max(0, Date.parse(end) - start) : null), ok: res ? res.ok : null, did: Object.fromEntries([...c.did].slice(0, 40)), ...(last("end")?.changed ? { changed: last("end").changed } : {}) } : {};
  endCache.set(path, { st, v });
  if (endCache.size > 1000) endCache.delete(endCache.keys().next().value);
  return v;
}

// A run's stream-json log becomes a list of compact items, parsed incrementally (a log can be several MB).
const runCache = new Map();
const clip = (s, n) => (s.length > n ? `${cut(s, n)}\n… (+${s.length - n})` : s);
const asText = (v) => (typeof v === "string" ? v : (JSON.stringify(v, null, 2) ?? ""));
function toolSummary(input) {
  if (!isObj(input)) return "";
  const pick = input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.query ?? input.description ?? input.prompt;
  return cut(typeof pick === "string" ? pick : JSON.stringify(input), 300);
}
const toolDesc = (input) => (typeof input?.description === "string" ? cut(input.description, 120) : "");
// What a running agent is doing this moment: writing text, waiting on a tool call, or thinking between steps.
// `n` counts the tool calls so far.
function liveStep(c) {
  if (!c) return null;
  let n = 0;
  for (const x of c.did.values()) n += x;
  if (c.partial) return { kind: "write", n };
  for (let i = c.items.length - 1; i >= 0; i--) {
    const it = c.items[i];
    if (it.t === "tool") return it.out == null ? { kind: "tool", name: it.name, sum: cut(it.sum, 160), desc: it.desc, n } : { kind: "think", n };
    if (it.t === "text" || it.t === "start") break;
  }
  return { kind: "think", n };
}
const MAX_NEW = 32 * 1024 * 1024; // read at once of a log; of a longer one only the end counts
function parseRun(path) {
  let c = runCache.get(path);
  let size;
  try {
    size = statSync(path).size;
  } catch {
    return null;
  }
  if (!c || size < c.offset) c = { offset: 0, items: [], tools: new Map(), did: new Map(), partial: "", meta: {} };
  if (size > c.offset) {
    const from = Math.max(c.offset, size - MAX_NEW);
    const buf = readBytes(path, from, size);
    if (!buf) return null;
    // Only whole lines: the one still being written is read again next time.
    const end = buf.lastIndexOf(10) + 1;
    c.offset = end || from > c.offset ? from + end : c.offset;
    for (const ev of parseLines(buf.toString("utf8", 0, end))) runEvent(c, ev);
    if (c.items.length > 1500) c.items = c.items.slice(-1000);
  }
  runCache.set(path, c);
  if (runCache.size > 60) runCache.delete(runCache.keys().next().value);
  return c;
}
function runEvent(c, ev) {
  if (ev.type === "cf_start" || ev.type === "zl_start") {
    c.meta = { agent: str(ev.agent, 64), project: str(ev.project, 64), at: when(ev.at) };
    const tasks = (Array.isArray(ev.tasks) ? ev.tasks : []).slice(0, 50).map((x) => (isObj(x) ? { id: taskId(x.id) ?? "?", title: str(x.title, 300) } : str(x, 300)));
    c.items.push({ t: "start", at: when(ev.at), tasks: tasks.filter(Boolean) });
  } else if (ev.type === "stream_event") {
    const d = ev.event?.delta;
    if (ev.event?.type === "content_block_delta" && d?.type === "text_delta") c.partial = cutStart(c.partial + str(d.text, 20_000), 20_000);
  } else if (ev.type === "assistant") {
    c.partial = "";
    for (const b of objects(ev.message?.content)) {
      if (b.type === "text" && str(b.text, 1e6).trim()) c.items.push({ t: "text", text: clip(str(b.text, 1e6), 6000) });
      else if (b.type === "tool_use") {
        const item = { t: "tool", name: str(b.name, 80) || "tool", sum: toolSummary(b.input), desc: toolDesc(b.input), input: clip(asText(b.input), 3000), out: null, err: false };
        c.tools.set(b.id, item);
        c.did.set(item.name, (c.did.get(item.name) ?? 0) + 1);
        c.items.push(item);
      }
    }
  } else if (ev.type === "user") {
    for (const b of objects(ev.message?.content)) {
      const item = b.type === "tool_result" && c.tools.get(b.tool_use_id);
      if (!item) continue;
      item.out = clip(typeof b.content === "string" ? b.content : objects(b.content).map((x) => (x.type === "text" ? str(x.text, 1e6) : `[${str(x.type, 40)}]`)).join("\n"), 2500);
      item.err = !!b.is_error;
      c.tools.delete(b.tool_use_id);
    }
  } else if (ev.type === "result") c.items.push({ t: "result", ok: ev.subtype === "success", ms: num(ev.duration_ms), turns: num(ev.num_turns), cost: num(ev.total_cost_usd) });
  else if (ev.type === "cf_end" || ev.type === "zl_end") c.items.push({ t: "end", code: num(ev.code) ?? (str(ev.code, 40) || null), at: when(ev.at), ...(num(ev.changed?.files) ? { changed: { files: num(ev.changed.files, 0), add: num(ev.changed.add, 0), del: num(ev.changed.del, 0) } } : {}) });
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
    const at = when(e.at);
    if (!at) continue;
    const from = e.from === "founder" ? "owner" : str(e.from, 64);
    const stream = str(e.stream, 80);
    if (stream) {
      let m = streams.get(stream);
      if (!m) {
        m = { id: `s:${stream}`, from, text: "", at, open: true, last: at };
        streams.set(stream, m);
        out.push(m);
      }
      grow(m, e, at);
      continue;
    }
    if (typeof e.text !== "string") continue;
    const t = e.text;
    const att = filesOf(e);
    let x;
    if (from !== "owner" && from !== "system") {
      if ((x = t.match(/^▶ (\S+) ?([\s\S]*)$/))) {
        const input = parseJson(x[2]);
        const step = { id: idOf(at, from), from, at, kind: "tool", name: cut(x[1], 80), sum: isObj(input) ? toolSummary(input) : cut(x[2], 300), desc: toolDesc(input), input: clip(input ? asText(input) : x[2], 3000), out: null, err: false };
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
      if ((x = t.match(/^■ \S+ \(([^,]*), (\d+) [^,]+, (\d+) ?[^)]+\)/))) {
        out.push({ id: idOf(at, from), from, at, kind: "done", ok: x[1] === "success", turns: Number(x[2]), ms: Number(x[3]) * 1000 });
        waiting.delete(from);
        continue;
      }
    }
    if (!t && !att.length) continue;
    out.push({ id: idOf(at, from), from, text: cut(t, 6000), at, ...(att.length ? { files: att } : {}) });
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
      // The bridge may take it away between the two looks.
      const s = statSync(join(OUTBOX, f), { throwIfNoEntry: false });
      if (s) pending++;
      if (s && Date.now() - s.mtimeMs > 20_000) stale = true;
    }
  } catch {
    return { ok: false, reason: "outbox" };
  }
  return { ok: !stale, pending, reason: stale ? "bridge" : null };
}

// ---------- auth ----------
// Password and sessions live in settings.mjs: CHATFORCE_PASSWORD until the password is changed in Settings, one session
// per signed-in device so each can be listed and signed out.
const auth = LOCAL ? localAuth({ STATE, secret: await fromSupervisor(), port: PORT }) : authModule({ STATE, PASSWORD, SESSION_DAYS, secure, createHmac });
const validSession = (req) => !!auth.valid(req);
// Wrong passwords and codes: five from one address, and that way in is closed to it for 15 minutes. Each way in counts its
// own, so guessing pairing codes can't lock the owner out of the login page. There is no count over all addresses: anyone
// could fill it and lock everybody out. What stops a guesser with many addresses is a password of 12 characters or more,
// and codes with 31^8 possible values.
const WINDOW = 15 * 60_000;
const TRIES = 5;
const tries = new Map(); // "way:address" → times
const recent = (k) => (tries.get(k) ?? []).filter((t) => Date.now() - t < WINDOW);
const limiter = {
  blocked: (k) => recent(k).length >= TRIES,
  // A try counts before anything is checked, so a burst can't get past while the first checks are still running.
  take(k) {
    const f = recent(k);
    if (f.length >= TRIES) return false;
    tries.delete(k); // the most recent last, so the oldest go first when there are too many
    tries.set(k, [...f, Date.now()]);
    if (tries.size > 10_000) tries.delete(tries.keys().next().value);
    return true;
  },
  undo: (k) => tries.set(k, recent(k).slice(0, -1)),
  clear: (k) => tries.delete(k),
};
// Who is asking. A proxy's X-Forwarded-For counts only when the request comes from a private address, where a proxy would
// be, and then only its last hop: that one the proxy saw itself, anything before it is what the caller claims.
// CF-Connecting-IP is a header like any other unless the owner says nobody gets here except through Cloudflare. Without
// that, visitors who come through Cloudflare and a second proxy share Cloudflare's addresses, and one of them can use up
// the tries of all: that is why a browser that has signed in before counts by itself (see `remembered` in settings.mjs).
const PRIVATE = /^(::1$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|f[cd]|fe80:)/i;
const CLOUDFLARE = env("TRUST_CLOUDFLARE") === "1";
function ipOf(v) {
  const ip = String(v ?? "").trim().replace(/^\[(.+)\](:\d+)?$/, "$1").replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, "$1").replace(/^::ffff:(?=\d+\.)/i, "").replace(/%.*$/, "");
  return isIP(ip) ? ip.toLowerCase() : "";
}
let shared = false;
function addressOf(req, server) {
  const cf = ipOf(req.headers.get("cf-connecting-ip"));
  if (CLOUDFLARE && cf) return cf;
  const peer = ipOf(server?.requestIP(req)?.address);
  if (peer && !PRIVATE.test(peer)) return peer;
  const hop = ipOf(req.headers.get("x-forwarded-for")?.split(",").pop());
  if (cf && cf !== hop && !shared) {
    shared = true;
    console.log("Visitors seem to come through Cloudflare and share its addresses here. If that is the only way to reach it, set CHATFORCE_TRUST_CLOUDFLARE=1.");
  }
  return hop || peer || "local";
}
// Whoever has an IPv6 address has a whole /64 of them, so those count as one.
function network(ip) {
  if (!ip.includes(":")) return ip;
  const [a, b] = ip.split("::");
  const head = a ? a.split(":") : [], tail = b ? b.split(":") : [];
  const all = b === undefined ? head : [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill("0"), ...tail];
  return `${all.slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(":")}::/64`;
}

// ---------- http ----------
const HEADERS = {
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const json = (data, status = 200, { "Set-Cookie": cookies = [], ...extra } = {}) => {
  const headers = new Headers({ ...HEADERS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra });
  for (const c of [cookies].flat()) headers.append("Set-Cookie", c);
  return new Response(JSON.stringify(data), { status, headers });
};
// Versioned replies: the client sends ?v=<last version>; when nothing changed the answer is just {same:true}.
function versioned(req, v, make, more) {
  if (new URL(req.url).searchParams.get("v") === v) return json({ v, same: true, ...more });
  return json({ v, data: make(), ...more });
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
const PAGE = readFileSync(STATIC.get("/index.html"), "utf8").replace(/(src|href)="(\/[^"#?]+\.(?:js|css))"/g, (all, attr, path) =>
  ASSET_V.has(path) ? `${attr}="${path}?v=${ASSET_V.get(path)}"` : all,
);
// The page knows which version it is, and /api/state says which one the server has: an open page then loads the new one by
// itself (public/desktop.js).
const BUILD = Bun.hash(PAGE).toString(36).slice(0, 10);
const INDEX = PAGE.replace("<html ", `<html data-build="${BUILD}" `);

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
    replaceFile(tmp, join(OUTBOX, `${id}.json`));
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
const FILE_TYPES = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".ogg": "audio/ogg", ".oga": "audio/ogg", ".opus": "audio/ogg", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".wav": "audio/wav",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
};
// An image's type comes from its first bytes, never from its name.
function imageExt(b) {
  if (b.length > 8 && b[0] === 0x89 && b.toString("latin1", 1, 4) === "PNG") return "png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length > 6 && b.toString("latin1", 0, 4) === "GIF8") return "gif";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}
// A file's name on disk: a fresh id and an extension. An image's extension comes from its bytes (a pasted screenshot has
// no name; a file named .png that isn't one is kept as a plain download). Anything else keeps its own extension, and is
// served only as a download unless FILE_TYPES knows it.
const IMAGE_EXT = /^(png|jpe?g|gif|webp)$/;
function fileExt(name, buf) {
  const img = imageExt(buf);
  if (img) return img;
  const ext = (/\.([a-z0-9]{1,8})$/i.exec(String(name ?? ""))?.[1] ?? "").toLowerCase();
  return ext && !IMAGE_EXT.test(ext) ? ext : "bin";
}
function cleanName(name, ext) {
  const s = String(name ?? "").toWellFormed().normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f/\\]/g, "").replace(/\s+/g, " ").trim();
  if (!s) return `${IMAGE_EXT.test(ext) ? "image" : "file"}.${ext}`;
  return s.length > 120 ? `${cut(s, 100)}…${cutStart(s, 19)}` : s;
}
// The files of a DM or channel line: { files: [{ file, name, size? }] }, or one { file, name } in older lines.
function filesOf(e) {
  return objects(Array.isArray(e.files) ? e.files : [{ file: e.file, name: e.name }])
    .filter((f) => typeof f.file === "string" && FILE_NAME.test(f.file))
    .slice(0, MAX_FILES)
    .map((f) => ({ file: f.file, name: str(f.name, 120) || f.file, ...(Number.isFinite(f.size) && f.size > 0 ? { size: Math.round(f.size) } : {}) }));
}
// A message from the client: JSON, or multipart (a "json" field and up to MAX_FILES "file" fields) when files come
// along. Returns { body, files: [{ buf, ext, name }] } or { error }.
async function readMessage(req) {
  if (!(req.headers.get("content-type") || "").startsWith("multipart/form-data")) return { body: await req.json().catch(() => null), files: [] };
  if (Number(req.headers.get("content-length") || 0) > MAX_UPLOAD + 1024 * 1024) return { error: MSG.badFiles, status: 413 };
  const fd = await req.formData().catch(() => null);
  if (!fd) return { error: MSG.badFiles };
  let body = null;
  try {
    body = JSON.parse(String(fd.get("json") ?? "{}"));
  } catch {}
  const uploads = fd.getAll("file").filter((f) => typeof f === "object" && f !== null);
  if (!body || uploads.length > MAX_FILES) return { error: MSG.badFiles };
  let total = 0;
  const files = [];
  for (const f of uploads) {
    total += f.size;
    if (!f.size) return { error: MSG.badFiles };
    if (f.size > MAX_FILE || total > MAX_UPLOAD) return { error: MSG.badFiles, status: 413 };
    const buf = Buffer.from(await f.arrayBuffer());
    const ext = fileExt(f.name, buf);
    files.push({ buf, ext, name: cleanName(f.name, ext) });
  }
  return { body, files };
}
// Files go into the outbox's att/ folder before the message that names them, each written whole and then renamed.
// The folder is group-writable (setgid, like the outbox) so the bridge can take them away. Returns [{ file, name }],
// or null when they can't be written.
function keepFiles(files) {
  if (!files.length) return [];
  const dir = join(OUTBOX, "att");
  const kept = [];
  try {
    if (!existsSync(dir)) {
      mkdirSync(dir);
      chmodSync(dir, 0o2770);
    }
    for (const { buf, ext, name } of files) {
      const file = `${randomUUID()}.${ext}`;
      const tmp = join(dir, `.${file}.tmp`);
      writeFileSync(tmp, buf, { mode: 0o660 });
      replaceFile(tmp, join(dir, file));
      kept.push({ file, name });
    }
    return kept;
  } catch {
    for (const k of kept) {
      try {
        unlinkSync(join(dir, k.file));
      } catch {}
    }
    return null;
  }
}

// A small JSON body: read no further than it may be, whoever sends it.
async function smallJson(req, max = 8192) {
  if (Number(req.headers.get("content-length") || 0) > max || !req.body) return null;
  const parts = [];
  let size = 0;
  for await (const chunk of req.body) {
    size += chunk.length;
    if (size > max) return null;
    parts.push(chunk);
  }
  try {
    const v = clean(JSON.parse(Buffer.concat(parts).toString("utf8")));
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

async function api(req, url, server) {
  const path = url.pathname;
  const ip = addressOf(req, server);
  const from = network(ip);
  const post = req.method === "POST";

  if (path === "/api/meta" && req.method === "GET") return json(meta());
  if (LOCAL) {
    if (path === "/api/local/enter" && req.method === "GET") {
      const cookie = auth.enter(url.searchParams.get("t"));
      if (!cookie) return json({ error: "Open Chatforce again." }, 403);
      return new Response(null, { status: 302, headers: { ...HEADERS, Location: "/", "Set-Cookie": cookie, "Cache-Control": "no-store" } });
    }
    // For the app, before it puts a new version in place: is anybody at work?
    if (path === "/api/local/busy" && req.method === "GET") return json({ busy: running().length > 0 });
    if (path === "/api/local/proof" && req.method === "GET") return json({ proof: auth.proof(url.searchParams.get("c")) });
    if (/^\/api\/(setup|login|logout|pair)\b/.test(path)) return json({ error: MSG.notFound }, 404);
  }
  // The first visit: no password anywhere yet. The code in the log shows that whoever sets one runs this server.
  if (path === "/api/setup" && req.method === "GET") {
    const m = meta();
    return json({ needed: !auth.enabled(), brand: m.brand, company: m.company });
  }
  if (path === "/api/setup" && post) {
    if (!sameOrigin(req, url)) return json({ error: MSG.badOrigin }, 403);
    if (auth.enabled()) return json({ error: MSG.setUp }, 409);
    if (limiter.blocked(`setup:${from}`)) return json({ error: MSG.tooMany }, 429);
    const body = (await smallJson(req)) ?? {};
    if (!limiter.take(`setup:${from}`)) return json({ error: MSG.tooMany }, 429);
    if (!auth.isSetupCode(body.code)) return json({ error: MSG.wrongCode, field: "code" }, 401);
    limiter.clear(`setup:${from}`);
    try {
      const bad = auth.firstPassword(typeof body.password === "string" ? body.password : "");
      if (bad) return json({ error: bad, field: "password" }, 400);
      settings.firstRun(body);
      return json({ ok: true }, 200, { "Set-Cookie": [auth.start(req, ip, { desktop: body.desktop === true }), auth.remember(req)] });
    } catch (e) {
      console.error("setup:", e?.code ?? "error");
      return json({ error: MSG.stateStore }, 503);
    }
  }
  if (path === "/api/login" && post) {
    if (req.headers.get("origin") && !sameOrigin(req, url)) return json({ error: MSG.badOrigin }, 403);
    if (!auth.enabled()) return json({ error: MSG.noPassword }, 503);
    const known = auth.remembered(req);
    const way = known ? `login:browser ${known}` : `login:${from}`;
    if (limiter.blocked(way)) return json({ error: MSG.tooMany }, 429);
    const body = await smallJson(req);
    // Looked at again now that the body is in: many requests can be held open before the first wrong one counts.
    if (!limiter.take(way)) return json({ error: MSG.tooMany }, 429);
    const right = await auth.check(typeof body?.password === "string" ? body.password : "", !!known);
    if (right === null) {
      limiter.undo(way);
      return json({ error: MSG.busy }, 429, { "Retry-After": "5" });
    }
    if (!right) return json({ error: MSG.wrong }, 401);
    limiter.clear(way);
    return json({ ok: true }, 200, { "Set-Cookie": [auth.start(req, ip, { desktop: body.desktop === true }), auth.remember(req)] });
  }
  // A phone trades the code from the web page for a session of its own.
  if (path === "/api/pair/claim" && post) {
    if (!sameOrigin(req, url)) return json({ error: MSG.badOrigin }, 403);
    if (limiter.blocked(`pair:${from}`)) return json({ error: MSG.tooMany }, 429);
    const body = await smallJson(req);
    if (!limiter.take(`pair:${from}`)) return json({ error: MSG.tooMany }, 429);
    if (!auth.enabled() || !auth.claim(body?.code)) return json({ error: MSG.badPair }, 401);
    limiter.clear(`pair:${from}`);
    const m = meta();
    return json({ ok: true, brand: m.brand, company: m.company }, 200, { "Set-Cookie": auth.start(req, ip, { name: typeof body.name === "string" ? body.name : "", app: true }) });
  }
  if (path === "/api/logout" && post) {
    if (req.headers.get("origin") && !sameOrigin(req, url)) return json({ error: MSG.badOrigin }, 403);
    auth.end(req);
    return json({ ok: true }, 200, { "Set-Cookie": `hq_session=; HttpOnly;${secure(req) ? " Secure;" : ""} SameSite=Lax; Path=/; Max-Age=0` });
  }
  if (!validSession(req)) return json({ error: auth.enabled() ? MSG.login : MSG.noPassword, login: auth.enabled() }, 401);
  if (path === "/api/pair" && post) {
    if (!sameOrigin(req, url)) return json({ error: MSG.badOrigin }, 403);
    // The address the browser is on is the one the phone can reach too.
    const { code, expires, seconds } = auth.pair();
    return json({ code, expires, seconds, link: `chatforce://pair?u=${encodeURIComponent(new URL(req.headers.get("origin")).origin)}&c=${code}` });
  }
  if (path.startsWith("/api/settings") || path === "/api/speak" || path === "/api/transcribe") {
    const r = await settings.handle(req, url, sameOrigin, ip);
    if (r) return r;
  }

  if (path.startsWith("/api/code/")) return (await code(req, url)) ?? json({ error: "Not found" }, 404);
  if (path === "/api/state" && req.method === "GET") {
    const chats = members()
      .filter((x) => x.agent)
      .map((x) => stamp(chatFile(x.key)));
    // Each running agent's log is part of the version, so the live step under their name follows the work.
    const logs = running().map((x) => (x.file && isRun(x.file) ? stamp(runPath(x.agent, x.file)) : ""));
    const setup = settings.setup();
    const agent = settings.agent();
    const models = settings.modelNames();
    const v = Bun.hash([JSON.stringify([setup, agent, models]), stamp(teamFile()), stamp(CONFIG), stamp(join(STATE, "settings.json")), stamp(join(STATE, "workspaces.json")), stamp(AVATARS), stamp(MARKS), stamp(RUNNING), stamp(ASKS), stamp(PROJECTS), stamp(OUTBOX), stamp(EDGES), stamp(CHANNEL), stamp(COMMANDS), ...chats, ...logs, ...listDir(PROJECTS).map((s) => stamp(join(PROJECTS, s, "project.json")))].join("|")).toString(36);
    return versioned(req, v, () => {
      const cmd = commands();
      const ws = settings.workspaceOf();
      return { workspaces: settings.workspaces(), members: members(), lead: lead(), avatars: avatars(), marks: marks(), running: running(true), projects: projects().map((p) => ({ ...p, ws: ws(p.slug) })), bridge: bridgeStatus(), activity: activity(), links: links(), commands: cmd ? { manager: cmd.manager } : null, voice: settings.engines(), setup, agent, models, asks: asks() };
    }, { build: BUILD });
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
    return versioned(req, `${stamp(RUNNING)}|${runs.map((r) => `${r.file}${r.end || r.running ? "" : "?"}`).join(",")}`, () => runs);
  }
  m = path.match(/^\/api\/run\/([a-z0-9-]+)\/([^/]+)$/);
  if (m && req.method === "GET") {
    if (!memberKeys().has(m[1]) || !isRun(m[2])) return json({ error: MSG.noRun }, 404);
    const f = join(AGENTS, m[1], "live", m[2]);
    const act = running().some((x) => x.agent === m[1] && x.file === m[2]);
    const v = `${stamp(f)}|${act}`;
    if (url.searchParams.get("v") === v) return json({ v, same: true });
    const c = parseRun(f);
    if (!c) return json({ error: MSG.noRun }, 404);
    const items = c.items.slice(-500);
    return json({ v, data: { agent: m[1], file: m[2], meta: c.meta, running: act, partial: act ? cutStart(c.partial, 4000) : "", items, trimmed: c.items.length - items.length } });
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
  // An answer the owner reports: kept on this server, listed in Settings, Maintenance.
  if (path === "/api/report" && post) {
    if (!sameOrigin(req, url)) return json({ error: MSG.badOrigin }, 403);
    return settings.report(await smallJson(req, 64 * 1024));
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
      const msg = await readMessage(req);
      if (msg.error) return json({ error: msg.error }, msg.status ?? 400);
      const text = plainText(str(msg.body?.text, TEXT_MAX + 1)).trim();
      if ((!text && !msg.files.length) || text.length > TEXT_MAX) return json({ error: MSG.length }, 400);
      const limit = overLimit(who.key, CHAT_PER_HOUR, MSG.hourLimit);
      if (limit) return json({ error: limit }, 429);
      const files = keepFiles(msg.files);
      if (!files) return json({ error: MSG.outbox }, 503);
      const id = drop({ chatId: chatIdOf(who.key), to: who.key, text, ...(files.length ? { files } : {}) });
      if (!id) return json({ error: MSG.outbox }, 503);
      countSent(who.key);
      return json({ ok: true, id }, 202);
    }
  }
  // A message in a channel: a project's (project = its slug) or #team-activity (project = null). It goes to the agents
  // it mentions, or to the lead; the bridge records it in _channel.jsonl and wakes them.
  if (path === "/api/channel" && req.method === "POST") {
    if (!sameOrigin(req, url)) return json({ error: MSG.badOrigin }, 403);
    const msg = await readMessage(req);
    if (msg.error) return json({ error: msg.error }, msg.status ?? 400);
    const body = msg.body;
    const project = body?.project == null ? null : str(body.project, 80);
    if (project !== null && !projects().some((p) => p.slug === project && p.status === "active")) return json({ error: MSG.noChannel }, 400);
    const text = plainText(str(body?.text, TEXT_MAX + 1)).trim();
    if ((!text && !msg.files.length) || text.length > TEXT_MAX) return json({ error: MSG.length }, 400);
    const agents = new Set(members().filter((x) => x.agent).map((x) => x.key));
    const to = [...new Set(Array.isArray(body?.to) ? body.to.filter((k) => agents.has(k)) : [])].slice(0, MAX_MENTIONS);
    if (!to.length && !lead()) return json({ error: MSG.noChannel }, 400);
    const bucket = `#${project ?? "team"}`;
    const limit = overLimit(bucket, CHANNEL_PER_HOUR, MSG.channelHourLimit);
    if (limit) return json({ error: limit }, 429);
    const files = keepFiles(msg.files);
    if (!files) return json({ error: MSG.outbox }, 503);
    const id = drop({ type: "channel", project, to, text, ...(files.length ? { files } : {}) });
    if (!id) return json({ error: MSG.outbox }, 503);
    countSent(bucket);
    return json({ ok: true, id }, 202);
  }
  // #commands: read it (the Manager's channel, mirrored), or write to the Manager, files and all.
  if (path === "/api/commands" && req.method === "GET") {
    if (!commands()) return json({ error: MSG.noCommands }, 404);
    // The minute is part of the version, so a mirror that stops writing shows as stale within a minute or so.
    // `local` says a message has no copy on Discord, which is news only while Discord is connected.
    const discord = settings.agent().discord;
    return versioned(req, `${stamp(COMMANDS)}|${stamp(OUTBOX)}|${Math.floor(Date.now() / 60_000)}|${discord}`, () => {
      const c = commands();
      return { messages: discord ? c.messages : c.messages.map(({ local, ...m }) => m), manager: c.manager, sync: commandsSync(c), bridge: bridgeStatus() };
    });
  }
  if (path === "/api/commands" && req.method === "POST") {
    if (!sameOrigin(req, url)) return json({ error: MSG.badOrigin }, 403);
    if (!commands()) return json({ error: MSG.noCommands }, 400);
    const msg = await readMessage(req);
    if (msg.error) return json({ error: msg.error }, msg.status ?? 400);
    const text = plainText(str(msg.body?.text, TEXT_MAX + 1)).trim();
    const reply = msg.body?.reply;
    if (text.length > TEXT_MAX || (!text && !msg.files.length)) return json({ error: MSG.length }, 400);
    const now = Date.now();
    const recent = (sent.get("@commands") || []).filter((t) => now - t < 3_600_000);
    sent.set("@commands", recent);
    if (recent.length >= COMMANDS_PER_HOUR) return json({ error: MSG.commandsHourLimit }, 429);
    const files = keepFiles(msg.files);
    if (!files) return json({ error: MSG.outbox }, 503);
    const id = drop({ type: "commands", text, reply: /^\d{15,25}$/.test(str(reply)) ? str(reply) : null, files });
    if (!id) return json({ error: MSG.outbox }, 503);
    recent.push(now);
    return json({ ok: true, id }, 202);
  }
  // A file attached to a message. Images, sound and video show inline; anything else downloads, under the name
  // given in ?name= (the one it was sent with).
  m = path.match(/^\/api\/file\/([^/]+)$/);
  if (m && req.method === "GET") {
    if (!FILE_NAME.test(m[1])) return json({ error: MSG.notFound }, 404);
    const at = [FILES, COMMAND_FILES].map((d) => join(d, m[1])).find((p) => statSync(p, { throwIfNoEntry: false })?.isFile());
    if (!at) return json({ error: MSG.notFound }, 404);
    const f = Bun.file(at);
    const type = FILE_TYPES[extname(m[1])];
    const headers = {
      ...HEADERS,
      "Content-Type": type ?? "application/octet-stream",
      "Cache-Control": "private, max-age=86400, immutable",
      "Accept-Ranges": "bytes",
      ...(type ? {} : { "Content-Disposition": `attachment; filename="${m[1]}"; filename*=UTF-8''${encodeURIComponent(cleanName(url.searchParams.get("name") || m[1], "bin"))}` }),
    };
    // Audio and video players (Safari's above all) ask for byte ranges.
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
    if (range && (range[1] || range[2])) {
      const size = f.size;
      let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      let end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
      return new Response(f.slice(start, end + 1), { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) } });
    }
    return new Response(f, { headers });
  }
  return json({ error: MSG.notFound }, 404);
}

const code = codeDesk({ DATA, OUTBOX, json, smallJson, sameOrigin, projects });
settings = settingsModule({ DATA, OUTBOX, STATE, json, members, team: rawTeam, projects, meta: metaFull, auth, bridgeStatus, spoken, limiter, LOCAL });

// Settings is a long answer (every catalog is in it) that is asked for again and again, so long answers travel compressed.
async function squeeze(req, r) {
  if (!/\bgzip\b/.test(req.headers.get("accept-encoding") || "") || !/^application\/json/.test(r.headers.get("content-type") || "")) return r;
  const body = new Uint8Array(await r.arrayBuffer());
  const headers = new Headers(r.headers);
  if (body.length < 4096) return new Response(body, { status: r.status, headers });
  headers.set("Content-Encoding", "gzip");
  headers.append("Vary", "Accept-Encoding");
  return new Response(Bun.gzipSync(body), { status: r.status, headers });
}

Bun.serve({
  port: PORT,
  hostname: LOCAL ? "127.0.0.1" : "0.0.0.0",
  idleTimeout: 30,
  maxRequestBodySize: MAX_UPLOAD + 2 * 1024 * 1024,
  async fetch(req, server) {
    let url;
    try {
      url = new URL(req.url);
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    // A page on the internet can point a name of its own at this computer. It would send that name.
    if (LOCAL && req.headers.get("host") !== HOST) return new Response("Not here", { status: 421 });
    if (url.pathname === "/healthz") return new Response("ok");
    if (/^\/(p|api\/pieces)\//.test(`${url.pathname}/`)) return pieces(req, url, { DATA, STATE, json, listDir, projects, members, lead, validSession, sameOrigin, smallJson, overLimit, countSent, drop });
    if (url.pathname.startsWith("/api/")) {
      try {
        return await squeeze(req, await api(req, url, server));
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
console.log(`Chatforce on :${PORT} · data ${DATA} · outbox ${OUTBOX}`);
if (PASSWORD && PASSWORD.length < 12 && !auth.custom()) console.log("CHATFORCE_PASSWORD is short. Use 12 characters or more if Chatforce can be reached from the internet.");
if (auth.setupCode()) console.log(`\n  Chatforce has no password yet. Open it in your browser and enter this setup code:\n\n      ${auth.setupCode()}\n`);
