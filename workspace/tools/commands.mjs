// commands.mjs — #commands: one conversation between the owner and the Manager. Runs inside the chat bridge
// (tools/webchat.mjs loop), which is the only process that writes ~/agents/_commands.json, the file the web app shows.
//
// Discord off: the conversation lives in that file alone. The owner writes in the web app, and the Manager answers from
//   here with a quick reply on the light model. The Manager is the face of this channel because the web app always shows
//   it as the line to the Manager; the Manager doesn't do the work itself, though, so whatever needs work is queued for
//   the lead, who reports back here with `webchat.mjs post commands "…"`. It is the same division as with Discord.
// Discord on: the file mirrors the #commands channel (new messages, edits, deletions, reactions, files), and what the
//   owner writes on the web is posted there through a webhook as "<Owner> (web)". The Manager is then a Claude Code
//   session in tmux, and gets what the owner writes on the web typed into it. That session needs a Claude sign-in
//   (Discord channels in Claude Code are not available with other providers); without one, the quick reply above
//   answers on both sides.

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { HOME, AGENTS, OUTBOX, COMMAND_FILES as FILES, COMMAND_INBOX, config, team, nameOf, readJson, writeJson, discord, takeUploads, filesNote, kindOf, sizeText, MAX_ATTACHMENT } from "./lib.mjs";

const STORE = join(AGENTS, "_commands.json");
const STATE = join(AGENTS, "_commands-state.json"); // Discord: what was sent from the web app, and which files were downloaded
const MANAGER_STATE = join(AGENTS, "manager.state"); // written by bin/run-manager.sh: waiting | running | restarting
const ACCESS = join(HOME, ".claude", "channels", "discord", "access.json"); // the plugin's list of paired accounts
const API = process.env.CF_DISCORD_API || "https://discord.com/api/v10";
const KEEP = 300; // messages in the file
const WEBHOOK_NAME = "Chatforce"; // the same one tools/discord.mjs uses
const SESSION = "claude"; // the Manager's tmux session

let log = () => {};
let answer = async () => {}; // (message) → quick reply, set by webchat.mjs

// ---------- the store ----------
const S = { msgs: new Map(), sigs: new Map(), manager: { state: "idle", since: null }, err: null, wrote: 0, busy: 0, idleSeen: 0, hot: 0, filled: null, started: Date.now(), last: 0n };
// Ids are Discord's: the time in milliseconds since 2015, shifted left 22 bits. The web app sorts by them and expects
// their shape.
const cmp = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
function newId() {
  const id = (BigInt(Date.now()) - 1420070400000n) << 22n;
  S.last = id > S.last ? id : S.last + 1n;
  return S.last.toString();
}
function load() {
  for (const m of readJson(STORE, { messages: [] }).messages ?? []) if (m?.id) S.msgs.set(String(m.id), m);
  for (const id of S.msgs.keys()) if (BigInt(id) > S.last) S.last = BigInt(id);
}
function write() {
  const ids = [...S.msgs.keys()].sort(cmp);
  for (const id of ids.slice(0, Math.max(0, ids.length - KEEP))) S.msgs.delete(id);
  const messages = [...S.msgs.values()].sort((a, b) => cmp(a.id, b.id));
  mkdirSync(AGENTS, { recursive: true });
  writeJson(STORE, { at: new Date().toISOString(), sync: S.err ? { ok: false, error: S.err } : { ok: true }, manager: S.manager, messages });
  S.wrote = Date.now();
}
// Add a message that exists only here (`here`: the mirror leaves it alone). `local` is for the web app, which says
// under such a message that it couldn't be copied to Discord: only when there was a Discord to copy it to. Returns the
// id.
function put(entry, { failed = false } = {}) {
  const id = newId();
  S.msgs.set(id, { id, at: new Date().toISOString(), ...entry, here: true, ...(failed ? { local: true } : {}) });
  write();
  return id;
}
const snip = (t) => {
  const s = String(t ?? "").replace(/```[\s\S]*?```/g, " … ").replace(/[*_`>#|~]/g, "").replace(/\s+/g, " ").trim();
  return s.length > 120 ? `${s.slice(0, 119)}…` : s;
};
const attOf = (text, files) => (!text && files?.length ? { att: files[0].type } : {});
function quoteOf(id) {
  const m = S.msgs.get(id);
  if (!m) return { id, from: null, text: "" };
  return { id, from: m.from, ...(m.name ? { name: m.name } : {}), text: snip(m.text), ...attOf(snip(m.text), m.files) };
}
export const history = (n = 10) =>
  [...S.msgs.values()]
    .sort((a, b) => cmp(a.id, b.id))
    .filter((m) => m.text)
    .slice(-n)
    .map((m) => `${m.from === "system" ? (m.name ?? "System") : nameOf(m.from)}: ${m.text.slice(0, 600)}`)
    .join("\n");

// ---------- who answers ----------
// The Manager's own session: "up" while Claude Code runs in tmux, "starting" while it is about to (it catches up on what
// it missed by itself), "none" when there is no session to wait for.
function session() {
  if (!discord()) return "none";
  const st = (() => {
    try {
      return readFileSync(MANAGER_STATE, "utf8").trim();
    } catch {
      return "waiting";
    }
  })();
  if (st === "waiting" || spawnSync("tmux", ["has-session", "-t", SESSION], { stdio: "ignore" }).status !== 0) return "none";
  return st === "running" ? "up" : "starting";
}
function trackManager() {
  let now = S.busy ? "busy" : "idle";
  const s = session();
  if (s === "starting") now = "down";
  if (s === "up" && !S.busy) {
    // Claude Code shows "esc to interrupt" while it works.
    const out = spawnSync("tmux", ["capture-pane", "-p", "-t", SESSION], { encoding: "utf8" }).stdout ?? "";
    now = /esc to interrupt/i.test(out.split("\n").slice(-16).join("\n")) ? "busy" : "idle";
    // A short gap between two steps isn't the end: it has to look idle twice in a row.
    if (S.manager.state === "busy" && now === "idle" && ++S.idleSeen < 2) return false;
  }
  S.idleSeen = 0;
  if (now === S.manager.state) return false;
  S.manager = { state: now, since: new Date().toISOString() };
  return true;
}
// Paste the text into the session. It goes through stdin, not argv, and keeps its line breaks.
function typeToManager(text) {
  if (spawnSync("tmux", ["load-buffer", "-b", "hq", "-"], { input: text }).status !== 0) return false;
  if (spawnSync("tmux", ["paste-buffer", "-d", "-p", "-b", "hq", "-t", SESSION]).status !== 0) return false;
  Bun.sleepSync(300);
  return spawnSync("tmux", ["send-keys", "-t", SESSION, "Enter"]).status === 0;
}

// The quick reply: text that grows in place, then stays (and is posted on Discord when that is on).
async function reply(msg) {
  S.busy++;
  if (trackManager()) write();
  const id = newId();
  const at = new Date().toISOString();
  let text = "";
  let shown = 0;
  try {
    await answer({
      ...msg,
      onText: (chunk) => {
        text += chunk;
        if (discord()) return; // the finished text is posted there, and the mirror shows it here
        S.msgs.set(id, { id, at, from: "manager", text, here: true });
        if (Date.now() - shown > 350) (shown = Date.now()), write();
      },
      onDone: async (whole) => {
        if (!whole) return;
        if (discord()) await say("manager", whole);
        else S.msgs.set(id, { id, at, from: "manager", text: whole, here: true });
      },
    });
  } finally {
    S.busy--;
    trackManager();
    write();
  }
}

// ---------- the owner writes in the web app ----------
// m = { text, reply?: the id of the message it answers, files?: [{ file, name }] in outbox/att }
export async function fromHq(m) {
  const text = String(m.text ?? "").trim().slice(0, 2000);
  const files = takeUploads(m.files, FILES, (f, why) => log("COMMANDS", "file skipped", f, why));
  if (!text && !files.length) throw new Error("empty message");
  const replyTo = /^\d{15,25}$/.test(String(m.reply ?? "")) ? quoteOf(String(m.reply)) : null;
  S.hot = Date.now();
  const entry = { from: "owner", via: "hq", text, ...(files.length ? { files } : {}), ...(replyTo ? { reply: replyTo } : {}) };
  const on = discord();
  let id = null;
  if (on) {
    try {
      id = await postOwner(entry);
    } catch (e) {
      log("COMMANDS", "copy to Discord failed:", e.message);
    }
  }
  if (id) (S.msgs.set(id, { id, at: new Date().toISOString(), ...entry }), S.sigs.delete(id), write());
  else id = put(entry, { failed: !!on });
  log("COMMANDS", id, JSON.stringify(text.slice(0, 120)), files.length ? `+${files.length} files` : "");

  const s = session();
  if (s === "up") {
    const quote = replyTo ? `\n(In reply to ${replyTo.from ? nameOf(replyTo.from) : "an earlier message"}: "${replyTo.text}")` : "";
    const att = files.length ? `\nAttached files (open them with Read):\n${filesNote(files, FILES)}` : "";
    const cmds = config().channels.commands;
    typeToManager(
      `[Web] ${config().owner.title} writes in #${cmds}: ${text || `(${files.length} files)`}${quote}${att}\n` +
        (on && !S.msgs.get(id)?.local ? `This is an order from the owner, like any message of theirs in #${cmds} (message ${id}). Answer in #${cmds}; the web app shows that channel.` : `Discord didn't take a copy. Answer in #${cmds}; the web app shows that channel.`),
    );
  } else if (s === "none") reply({ text, files, dir: FILES, quote: replyTo }).catch((e) => log("COMMANDS", "reply failed:", e.message)); // the next message doesn't wait for it
  // "starting": the session reads what it missed as soon as it is up.
}

// ---------- agents and the system write in #commands ----------
// Their messages wait in a folder (commandPost in lib.mjs); a quick reply streams from this same process.
async function takeInbox() {
  let names = [];
  try {
    names = readdirSync(COMMAND_INBOX).filter((f) => f.endsWith(".json")).sort();
  } catch {}
  for (const f of names) {
    const path = join(COMMAND_INBOX, f);
    const m = readJson(path, null);
    try {
      unlinkSync(path);
    } catch {}
    if (!m || typeof m.text !== "string") continue;
    await say(m.from === "system" || team()[m.from] ? m.from : "system", m.text, Array.isArray(m.files) ? m.files : [], m.name);
  }
}
async function say(from, text, files = [], name = "Chatforce") {
  if (discord() && from !== "system") {
    try {
      const member = team()[from] ?? {};
      for (let i = 0; i < text.length || i === 0; i += 1900) {
        const sent = await postHook({ content: text.slice(i, i + 1900), username: member.name ?? from, avatar_url: member.avatar, allowed_mentions: { parse: [] } }, i ? [] : files);
        (sent.attachments ?? []).forEach((a, k) => files[k] && (st().files[a.id] = files[k].file));
      }
      saveState();
      S.hot = Date.now();
      return;
    } catch (e) {
      log("COMMANDS", "post to Discord failed:", e.message);
    }
  }
  put({ from, ...(from === "system" ? { name } : {}), text: text.slice(0, 6000), ...(files.length ? { files } : {}) }, { failed: from !== "system" && !!discord() });
}

// ---------- Discord ----------
let ST = null;
function st() {
  ST ??= readJson(STATE, {});
  ST.sent ??= {}; // message id → what the owner wrote in the web app, whole; or { partOf } for a message that only carries more files
  ST.files ??= {}; // attachment id → our copy of the file
  return ST;
}
function saveState() {
  const s = st();
  const ids = Object.keys(s.sent).sort(cmp);
  for (const id of ids.slice(0, Math.max(0, ids.length - KEEP))) delete s.sent[id];
  writeJson(STATE, s);
}
async function api(path, { method = "GET", body, auth = true } = {}) {
  const on = discord();
  if (!on) throw new Error("Discord is off");
  for (let i = 0; i < 4; i++) {
    const headers = auth ? { Authorization: `Bot ${on.token}` } : {};
    if (body && !(body instanceof FormData)) headers["Content-Type"] = "application/json";
    const res = await fetch(API + path, { method, headers, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60_000) });
    if (res.status === 429) {
      await Bun.sleep(Math.ceil(((await res.json().catch(() => ({}))).retry_after ?? 1) * 1000) + 100);
      continue;
    }
    // Never the webhook's token, which is part of its address.
    if (!res.ok) throw new Error(`Discord answered ${res.status} to ${method} ${path.replace(/\/webhooks\/\d+\/[^/?]+/, "/webhooks/…").split("?")[0]}`);
    return res.json();
  }
  throw new Error("Discord keeps rate limiting");
}
// What is the same for as long as the connection is: the channel, the bot, the webhook and the server's names.
let D = { key: null };
async function link() {
  const on = discord();
  const name = config().channels.commands;
  const key = `${on.guild}/${on.token.slice(0, 24)}/${name}`;
  if (D.key === key && Date.now() - D.at < 600_000) return D;
  const norm = (s) => String(s).trim().toLowerCase().replace(/^#/, "").replace(/\s+/g, "-");
  const channels = await api(`/guilds/${on.guild}/channels`);
  const ch = channels.find((c) => c.type === 0 && norm(c.name) === norm(name));
  if (!ch) throw new Error(`There is no #${name} channel on the Discord server`);
  const same = D.key === key && D.channel === ch.id;
  D = { key, at: Date.now(), channel: ch.id, guild: on.guild, names: new Map(channels.map((c) => [c.id, c.name])), bot: same ? D.bot : (await api("/users/@me")).id, hook: same ? D.hook : null };
  return D;
}
async function postHook(payload, files = []) {
  const d = await link();
  if (!d.hook) {
    const hooks = await api(`/channels/${d.channel}/webhooks`);
    d.hook = hooks.find((h) => h.name === WEBHOOK_NAME && h.token) ?? (await api(`/channels/${d.channel}/webhooks`, { method: "POST", body: { name: WEBHOOK_NAME } }));
  }
  let body = payload;
  if (files.length) {
    body = new FormData();
    body.append("payload_json", JSON.stringify(payload));
    files.forEach((f, i) => body.append(`files[${i}]`, Bun.file(join(FILES, f.file)), f.name));
  }
  return api(`/webhooks/${d.hook.id}/${d.hook.token}?wait=true`, { method: "POST", body, auth: false });
}
const ownerName = () => `${config().owner.title} (web)`.slice(0, 80);
// The server's upload limit for one message follows its boost level.
let upload = { at: 0, bytes: 10 * 1024 * 1024 };
async function uploadLimit() {
  if (Date.now() - upload.at < 3_600_000) return upload.bytes;
  try {
    upload = { at: Date.now(), bytes: [10, 10, 50, 100][(await api(`/guilds/${discord().guild}`)).premium_tier ?? 0] * 1024 * 1024 };
  } catch {}
  return upload.bytes;
}
// Post what the owner wrote on the web: up to ten files and the upload limit per Discord message, the rest in further
// messages. A file over the limit is only named; it stays in the web app. Returns the first message's id.
async function postOwner({ text, files = [], reply: to }) {
  const d = await link();
  const limit = files.length ? await uploadLimit() : 0;
  const parts = [];
  const big = [];
  for (const f of files) {
    if (f.size > limit - 256 * 1024) {
      big.push(f);
      continue;
    }
    const cur = parts.at(-1);
    if (!cur || cur.length >= 10 || cur.reduce((n, x) => n + x.size, 0) + f.size > limit - 256 * 1024) parts.push([f]);
    else cur.push(f);
  }
  const head = to ? `↪️ replying to **${to.from ? nameOf(to.from) : "a message"}** · [view message](https://discord.com/channels/${d.guild}/${d.channel}/${to.id})\n> ${to.text || "(attachment)"}\n` : "";
  const tail = big.length ? `\n📎 Too big for Discord, open in Chatforce: ${big.map((f) => `${f.name} (${sizeText(f.size)})`).join(", ")}` : "";
  const room = 2000 - head.length - tail.length - 20;
  const content = `${head}${text.length > room ? `${text.slice(0, room)} … (all of it in Chatforce)` : text}${tail}`.slice(0, 2000) || `📎 ${files.length} files`;
  const as = { username: ownerName(), allowed_mentions: { parse: [] } };
  const first = await postHook({ content, ...as }, parts[0] ?? []);
  const keep = (msg, sent) => (msg.attachments ?? []).forEach((a, i) => sent[i] && (st().files[a.id] = sent[i].file)); // no need to download them again
  keep(first, parts[0] ?? []);
  st().sent[first.id] = { text, ...(files.length ? { files } : {}), ...(to ? { reply: to } : {}) };
  for (const more of parts.slice(1)) {
    try {
      const msg = await postHook({ content: "📎", ...as }, more);
      st().sent[msg.id] = { partOf: first.id };
      keep(msg, more);
    } catch (e) {
      log("COMMANDS", "more files failed:", e.message);
    }
  }
  saveState();
  return first.id;
}

const plainKey = (s) => String(s ?? "").normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase();
function author(m) {
  if (m.webhook_id) {
    // Anyone who may make a webhook can give it any name, so only a message this bridge sent itself is the owner's.
    if (st().sent[m.id]) return { from: "owner", via: "hq" };
    const n = plainKey(m.author?.username);
    const k = n && Object.entries(team()).find(([, x]) => plainKey(x.name) === n)?.[0];
    return k ? { from: k } : { from: "system", name: m.author?.username ?? "?" };
  }
  if (m.author?.id === D.bot) return { from: "manager" };
  if ((readJson(ACCESS, {}).allowFrom ?? []).includes(m.author?.id)) return { from: "owner", via: "discord" };
  return { from: "system", name: m.author?.global_name ?? m.author?.username ?? "?" };
}
function plainText(m, text) {
  const users = new Map((m.mentions ?? []).map((u) => [u.id, u.global_name ?? u.username]));
  return String(text ?? "")
    .replace(/<@!?(\d+)>/g, (_, id) => `@${id === D.bot ? "Manager" : (users.get(id) ?? "someone")}`)
    .replace(/<@&\d+>/g, "@role")
    .replace(/<#(\d+)>/g, (_, id) => `#${D.names.get(id) ?? "channel"}`)
    .replace(/<a?:(\w+):\d+>/g, ":$1:")
    .replace(/<t:(-?\d+)(?::[tTdDfFR])?>/g, (_, s) => `${new Date(Number(s) * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`);
}
// A webhook can't use Discord's own reply, so it quotes: this reads that quote back (see postOwner and discord.mjs say).
const QUOTE = /^\s*↪️ replying to \*\*([^*\n]+)\*\* · \[view message\]\(https:\/\/discord\.com\/channels\/\d+\/\d+\/(\d+)\)\n> ?([^\n]*)(?:\n|$)/u;
const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "audio/ogg": "ogg", "audio/mpeg": "mp3", "video/mp4": "mp4", "application/pdf": "pdf" };
async function keepFile(a) {
  const ext = (/\.([a-z0-9]{1,8})$/i.exec(a.filename ?? "")?.[1] ?? EXT[a.content_type] ?? "bin").toLowerCase();
  const about = { name: String(a.filename ?? "file").slice(0, 120), type: kindOf(ext, a.content_type), ...(a.size ? { size: a.size } : {}), ...(a.duration_secs ? { dur: Math.round(a.duration_secs) } : {}) };
  if (a.size > MAX_ATTACHMENT) return { ...about, big: true };
  const known = st().files[a.id];
  if (known && existsSync(join(FILES, known))) return { ...about, file: known };
  try {
    if (!/(^|\.)discord(app)?\.(com|net)$/.test(new URL(a.url).hostname) && !process.env.CF_DISCORD_API) throw new Error("not Discord's file server");
    const res = await fetch(a.url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_ATTACHMENT) return { ...about, big: true };
    const file = `${randomUUID()}.${ext}`;
    mkdirSync(FILES, { recursive: true });
    writeFileSync(join(FILES, file), buf, { mode: 0o644 });
    st().files[a.id] = file;
    saveState();
    return { ...about, file };
  } catch (e) {
    log("COMMANDS", "file not downloaded", a.id, e.message);
    return about;
  }
}
// A Discord message → an entry of the file, or null when there is nothing to show.
async function entryOf(m) {
  if (![0, 19].includes(m.type)) return null; // only messages and replies, not "X pinned a message"
  const who = author(m);
  const sent = st().sent[m.id];
  if (sent?.partOf) return null; // in the web app its files are on the first message
  const q = m.webhook_id ? QUOTE.exec(m.content ?? "") : null;
  let text = sent ? sent.text : plainText(m, q ? m.content.slice(q[0].length) : m.content).trim();
  for (const e of m.embeds ?? []) {
    if (e.type !== "rich") continue;
    const part = [e.title ? `**${e.title}**` : "", e.description ?? ""].filter(Boolean).join("\n");
    if (part) text += `${text ? "\n\n" : ""}${plainText(m, part)}`;
  }
  const files = [];
  if (sent) for (const f of sent.files ?? []) files.push(existsSync(join(FILES, f.file)) ? f : { name: f.name, type: f.type, size: f.size });
  else for (const a of (m.attachments ?? []).slice(0, 10)) files.push(await keepFile(a));
  if (!text && !files.length) return null;
  let quote = sent?.reply ?? null;
  if (!quote && q) quote = S.msgs.has(q[2]) ? quoteOf(q[2]) : { id: q[2], from: null, name: q[1], text: snip(q[3]) };
  if (!quote && m.message_reference?.message_id) {
    const r = m.referenced_message;
    const id = m.message_reference.message_id;
    quote = S.msgs.has(id) || !r ? quoteOf(id) : { id, ...author(r), via: undefined, text: snip(plainText(r, r.content)) };
  }
  const reacts = (m.reactions ?? []).slice(0, 12).map((r) => ({ e: r.emoji?.id ? `:${r.emoji.name}:` : String(r.emoji?.name ?? "?"), n: r.count ?? 1, ...(r.me ? { me: true } : {}) }));
  return {
    id: m.id, at: m.timestamp, from: who.from, ...(who.name ? { name: String(who.name).slice(0, 80) } : {}), ...(who.via ? { via: who.via } : {}),
    text: text.slice(0, 6000), ...(m.edited_timestamp ? { edited: m.edited_timestamp } : {}), ...(files.length ? { files } : {}), ...(quote ? { reply: quote } : {}), ...(reacts.length ? { reacts } : {}),
  };
}
const signature = (m) => JSON.stringify([m.edited_timestamp, m.content?.length, (m.reactions ?? []).map((r) => [r.emoji?.name, r.count, r.me]), (m.attachments ?? []).map((a) => a.id), m.referenced_message?.edited_timestamp, m.referenced_message === null]);
async function absorb(messages) {
  let changed = false;
  const fresh = [];
  for (const m of messages) {
    const sig = signature(m);
    if (S.sigs.get(m.id) === sig) continue;
    const isNew = !S.sigs.has(m.id) && !S.msgs.has(m.id);
    S.sigs.set(m.id, sig);
    const e = await entryOf(m);
    const before = JSON.stringify(S.msgs.get(m.id) ?? null);
    if (e) S.msgs.set(m.id, e);
    else S.msgs.delete(m.id);
    if (JSON.stringify(e) !== before) changed = true;
    if (isNew && e?.from === "owner" && e.via === "discord" && Date.parse(m.timestamp) > S.started) fresh.push(e);
  }
  return { changed, fresh };
}
async function mirror() {
  const d = await link();
  let changed = false;
  if (S.filled !== d.channel) {
    // First time on this channel: the last 200 messages.
    let before = "";
    const all = [];
    for (let i = 0; i < 2; i++) {
      const page = await api(`/channels/${d.channel}/messages?limit=100${before}`);
      all.push(...page);
      if (page.length < 100) break;
      before = `&before=${page.at(-1).id}`;
    }
    changed = (await absorb(all.reverse())).changed;
    S.filled = d.channel;
  }
  const latest = await api(`/channels/${d.channel}/messages?limit=50`);
  const got = await absorb([...latest].reverse());
  changed ||= got.changed;
  // Deleted on Discord: newer than the oldest of these 50, and not among them. Messages that only exist here stay.
  const seen = new Set(latest.map((m) => m.id));
  const oldest = latest.at(-1)?.id;
  if (oldest)
    for (const [id, e] of S.msgs)
      if (!e.here && !seen.has(id) && cmp(id, oldest) > 0 && Date.now() - Date.parse(e.at) > 10_000) {
        S.msgs.delete(id);
        S.sigs.delete(id);
        changed = true;
      }
  if (latest[0] && Date.now() - Date.parse(latest[0].timestamp) < 300_000) S.hot = Date.now();
  // No session to read Discord: the quick reply answers there too.
  if (got.fresh.length && session() === "none") for (const e of got.fresh) reply({ text: e.text, files: (e.files ?? []).filter((f) => f.file), dir: FILES, quote: e.reply }).catch((x) => log("COMMANDS", "reply failed:", x.message));
  return changed;
}

// Files no message shows any more, and uploads whose message never came.
function sweep() {
  const used = new Set([...S.msgs.values()].flatMap((m) => (m.files ?? []).map((f) => f.file)).filter(Boolean));
  for (const [dir, spare] of [[FILES, (f) => used.has(f)], [join(OUTBOX, "att"), () => false]]) {
    try {
      for (const f of readdirSync(dir)) if (!spare(f) && Date.now() - statSync(join(dir, f)).mtimeMs > 3_600_000) unlinkSync(join(dir, f));
    } catch {}
  }
  if (!ST) return;
  for (const [k, f] of Object.entries(st().files)) if (!existsSync(join(FILES, f))) delete st().files[k];
  saveState();
}

export async function commandsLoop(opts) {
  ({ log, answer } = opts);
  load();
  let next = 0;
  let looked = 0;
  let swept = Date.now();
  write();
  for (;;) {
    let changed = false;
    try {
      await takeInbox();
      if (discord()) {
        if (Date.now() > next) {
          changed = await mirror();
          next = Date.now() + (S.manager.state === "busy" || Date.now() - S.hot < 600_000 ? 2000 : 4000);
          if (S.err) (S.err = null), (changed = true);
        }
      } else if (S.err || S.filled) (S.err = S.filled = null), S.sigs.clear(), (D = { key: null }), (changed = true);
    } catch (e) {
      if (S.err !== e.message) log("COMMANDS", "mirror failed:", e.message), (changed = true);
      S.err = e.message;
      next = Date.now() + 15_000;
    }
    try {
      if (Date.now() - looked > 1500) (looked = Date.now()), (changed = trackManager() || changed);
      // Written at least once a minute: the web app tells from `at` that the conversation is alive.
      if (changed || Date.now() - S.wrote > 30_000) write();
      if (Date.now() - swept > 600_000) (swept = Date.now()), sweep();
    } catch (e) {
      log("COMMANDS", "error:", e.message);
    }
    await Bun.sleep(400);
  }
}
