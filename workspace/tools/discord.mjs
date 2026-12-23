#!/usr/bin/env bun
// discord.mjs — lets the Manager arrange the Discord server and lets every team member speak in it.
// No dependencies (Bun or Node 18+).
//
// The bot token is read from ~/.claude/channels/discord/.env (the same file the official Discord plugin uses),
// the server ID from workspace/.env (DISCORD_GUILD_ID). Channels can be given by ID or by name.
//
// Discord is optional. Without it, "say" and "read" work on the web app's channels instead, with the same arguments, so
// agents and the other tools never have to know; the commands that arrange a server say that Discord is off.

import { readFileSync, existsSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, basename } from "node:path";
import { AGENTS, CHANNEL_LOG, COMMAND_FILES, HQ_FILES, team, config, nameOf, readJson, parseArgs, die, discord, hqPlace, sayInHq, keepAttachment, channelPost } from "./lib.mjs";

const API = process.env.CF_DISCORD_API || "https://discord.com/api/v10";
const VIEW_CHANNEL = "1024";
const TYPES = { text: 0, voice: 2, category: 4, announcement: 5, stage: 13, forum: 15 };
const TYPE_NAME = Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [v, k]));
const WEBHOOK_NAME = "Chatforce";

const { token: TOKEN, guild: GUILD } = discord() ?? {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const USAGE = `Usage: bun tools/discord.mjs <command> [arguments]

  check                                   Check the bot and the server
  list [--json]                           Show the channel tree
  roles                                   Show the roles
  create <type> <name> [--parent <category>] [--topic "..."] [--private]
                                          type: ${Object.keys(TYPES).join(", ")}
  rename <channel> <new name>
  topic <channel> <text>
  move <channel> <category|none>
  delete <channel> --yes                  Delete a channel (needs --yes)
  create-role <name> [--color "#hex"] [--hoist] [--mentionable]
  assign-role <userId> <roleId>
  remove-role <userId> <roleId>
  apply <layout.json> [--dry-run]         Apply a layout (only adds, never deletes)
  sync-access                             Open every channel to the paired owner accounts
  say <member> <text> [--channel <channel>] [--file <path>]... [--reply <msgId|channelId/msgId>] [--to <key,key>]
                                          Post as a team member (webhook), default channel: reports
  edit-say <member> <channel> <msgId> <text>   Edit a webhook message (project boards)
  read <channel> [--limit 20] [--after <msgId>]  Read messages, including other members' posts
  pin <channel> <msgId>                   Pin a message
  members                                 List the team members from team.json
  channel-id <name>                       Print a channel's ID
  set-avatar <file.png>                   Change the bot's avatar

  <channel> is an ID or a name. Every command that changes the server takes --reason "..." (kept in the Audit Log).`;

async function api(method, path, body, reason) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const headers = { Authorization: `Bot ${TOKEN}`, "User-Agent": "DiscordBot (https://github.com/zeative/chatforce, 1.0)" };
    if (body) headers["Content-Type"] = "application/json";
    if (reason) headers["X-Audit-Log-Reason"] = encodeURIComponent(reason);
    const res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    if (res.status === 429) {
      const retry = Number((await res.json().catch(() => ({}))).retry_after ?? 1);
      await sleep(Math.ceil(retry * 1000) + 100);
      continue;
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`Discord API ${res.status}: ${data?.message ?? res.statusText}`);
    return data;
  }
  throw new Error("Discord API kept rate limiting, try again later.");
}

const norm = (s) => String(s).trim().toLowerCase().replace(/^#/, "").replace(/\s+/g, "-");
const byPos = (a, b) => a.position - b.position;
const reasonOf = (flags) => (typeof flags.reason === "string" ? flags.reason : "changed by Chatforce");
const getChannels = () => api("GET", `/guilds/${GUILD}/channels`);

// Channel names are resolved once and cached; an unknown or stale name refreshes the cache.
const CACHE = join(AGENTS, ".discord-channels.json");
function cache() {
  try {
    return JSON.parse(readFileSync(CACHE, "utf8"));
  } catch {
    return { names: {}, types: {} };
  }
}
function saveCache(c) {
  mkdirSync(AGENTS, { recursive: true });
  writeFileSync(`${CACHE}.tmp`, JSON.stringify(c));
  renameSync(`${CACHE}.tmp`, CACHE);
}
async function resolveChannel(ref, { category = false } = {}) {
  if (/^\d{15,}$/.test(String(ref))) return String(ref);
  const key = `${category ? "c" : "t"}:${norm(ref)}`;
  const c = cache();
  if (c.names[key]) return c.names[key];
  for (const ch of await getChannels()) {
    c.names[`${ch.type === 4 ? "c" : "t"}:${norm(ch.name)}`] = ch.id;
    c.types[ch.id] = ch.type;
  }
  saveCache(c);
  if (!c.names[key]) throw new Error(`${category ? "category" : "channel"} "${ref}" not found, "list" shows what exists`);
  return c.names[key];
}
async function channelType(id) {
  const c = cache();
  if (c.types[id] === undefined) {
    try {
      c.types[id] = (await api("GET", `/channels/${id}`)).type;
      saveCache(c);
    } catch {
      return null;
    }
  }
  return c.types[id];
}

let botId;
async function privateOverwrites() {
  botId ??= (await api("GET", "/users/@me")).id;
  return [
    { id: GUILD, type: 0, deny: VIEW_CHANNEL, allow: "0" }, // @everyone cannot see it
    { id: botId, type: 1, allow: VIEW_CHANNEL, deny: "0" }, // the bot still can
  ];
}

function members() {
  const m = team();
  if (!Object.keys(m).length) die("workspace/team.json is missing or empty.");
  return m;
}

// ---------- commands ----------

async function cmdCheck() {
  const me = await api("GET", "/users/@me");
  const guild = await api("GET", `/guilds/${GUILD}`);
  console.log(`Bot: ${me.username} (${me.id})`);
  console.log(`Server: ${guild.name} (${guild.id})`);
}

async function cmdList(flags) {
  const chans = await getChannels();
  if (flags.json) return console.log(JSON.stringify(chans, null, 2));
  const line = (c) => `  ${String(TYPE_NAME[c.type] ?? c.type).padEnd(12)} #${c.name}  (${c.id})${c.topic ? `  ${c.topic}` : ""}`;
  const loose = chans.filter((c) => c.type !== 4 && !c.parent_id).sort(byPos);
  if (loose.length) {
    console.log("[no category]");
    loose.forEach((c) => console.log(line(c)));
  }
  for (const cat of chans.filter((c) => c.type === 4).sort(byPos)) {
    console.log(`\n[${cat.name}] (${cat.id})`);
    chans.filter((c) => c.parent_id === cat.id).sort(byPos).forEach((c) => console.log(line(c)));
  }
}

async function cmdRoles() {
  const roles = await api("GET", `/guilds/${GUILD}/roles`);
  roles.sort((a, b) => b.position - a.position).forEach((r) => console.log(`${String(r.position).padStart(3)}  ${r.name}  (${r.id})  #${r.color.toString(16).padStart(6, "0")}`));
}

async function cmdCreate(pos, flags) {
  const [type, ...nameParts] = pos;
  const name = nameParts.join(" ");
  if (TYPES[type] === undefined || !name) die(USAGE);
  const body = { name, type: TYPES[type] };
  if (typeof flags.parent === "string") body.parent_id = await resolveChannel(flags.parent, { category: true });
  if (typeof flags.topic === "string" && [0, 5, 15].includes(body.type)) body.topic = flags.topic;
  if (flags.private) body.permission_overwrites = await privateOverwrites();
  const c = await api("POST", `/guilds/${GUILD}/channels`, body, reasonOf(flags));
  const k = cache();
  k.names[`${c.type === 4 ? "c" : "t"}:${norm(c.name)}`] = c.id;
  k.types[c.id] = c.type;
  saveCache(k);
  console.log(`OK: created ${type} #${c.name} (${c.id})`);
}

async function cmdPatch(pos, flags, field) {
  const [ref, ...value] = pos;
  if (!ref || !value.length) die(USAGE);
  const id = await resolveChannel(ref);
  const body = field === "name" ? { name: value.join(" ") } : { topic: value.join(" ") };
  await api("PATCH", `/channels/${id}`, body, reasonOf(flags));
  console.log(`OK: ${field} updated`);
}

async function cmdMove(pos, flags) {
  const [ref, cat] = pos;
  if (!ref || !cat) die(USAGE);
  const parent_id = cat === "none" ? null : await resolveChannel(cat, { category: true });
  await api("PATCH", `/channels/${await resolveChannel(ref)}`, { parent_id }, reasonOf(flags));
  console.log("OK: moved");
}

async function cmdDelete(pos, flags) {
  const [ref] = pos;
  if (!ref || !flags.yes) die("Usage: delete <channel> --yes");
  await api("DELETE", `/channels/${await resolveChannel(ref)}`, null, reasonOf(flags));
  console.log("OK: deleted");
}

const parseColor = (c) => (typeof c === "string" ? parseInt(c.replace("#", ""), 16) || 0 : 0);

async function cmdCreateRole(pos, flags) {
  const name = pos.join(" ");
  if (!name) die(USAGE);
  const r = await api("POST", `/guilds/${GUILD}/roles`, { name, color: parseColor(flags.color), hoist: !!flags.hoist, mentionable: !!flags.mentionable, permissions: "0" }, reasonOf(flags));
  console.log(`OK: role ${r.name} (${r.id})`);
}

async function cmdMemberRole(pos, flags, method) {
  const [user, role] = pos;
  if (!user || !role) die(USAGE);
  await api(method, `/guilds/${GUILD}/members/${user}/roles/${role}`, null, reasonOf(flags));
  console.log("OK");
}

async function cmdApply(pos, flags) {
  const [file] = pos;
  if (!file) die(USAGE);
  const layout = JSON.parse(readFileSync(file, "utf8"));
  const dry = !!flags["dry-run"];
  const reason = reasonOf(flags);
  const tag = dry ? "[dry-run] " : "";

  if (layout.roles?.length) {
    const roles = await api("GET", `/guilds/${GUILD}/roles`);
    for (const r of layout.roles) {
      if (roles.some((x) => x.name.toLowerCase() === r.name.toLowerCase())) {
        console.log(`= role "${r.name}" exists`);
        continue;
      }
      console.log(`${tag}+ role "${r.name}"`);
      if (!dry) await api("POST", `/guilds/${GUILD}/roles`, { name: r.name, color: parseColor(r.color), hoist: !!r.hoist, mentionable: !!r.mentionable, permissions: "0" }, reason);
    }
  }

  const chans = await getChannels();
  for (const cat of layout.categories ?? []) {
    // `was`: names it had in older layouts, so a server set up with one of those doesn't get its channels twice.
    const names = [cat.name, ...(cat.was ?? [])].map(norm);
    let catObj = chans.find((c) => c.type === 4 && names.includes(norm(c.name)));
    const overwrites = cat.private ? await privateOverwrites() : undefined;
    if (catObj) console.log(`= category "${catObj.name}" exists`);
    else {
      console.log(`${tag}+ category "${cat.name}"${cat.private ? " (private)" : ""}`);
      if (!dry) {
        catObj = await api("POST", `/guilds/${GUILD}/channels`, { name: cat.name, type: 4, permission_overwrites: overwrites }, reason);
        chans.push(catObj);
      }
    }
    for (const ch of cat.channels ?? []) {
      const type = TYPES[ch.type ?? "text"];
      if (type === undefined) die(`Unknown type "${ch.type}" for channel "${ch.name}".`);
      const existing = catObj && chans.find((c) => c.parent_id === catObj.id && c.type === type && norm(c.name) === norm(ch.name));
      if (existing) {
        if (ch.topic && existing.topic !== ch.topic && [0, 5, 15].includes(type)) {
          console.log(`${tag}~ topic of #${existing.name} updated`);
          if (!dry) await api("PATCH", `/channels/${existing.id}`, { topic: ch.topic }, reason);
        } else console.log(`  = #${existing.name} exists`);
        continue;
      }
      console.log(`${tag}  + ${ch.type ?? "text"} "${ch.name}"`);
      if (!dry) {
        const body = { name: ch.name, type, parent_id: catObj.id };
        if (ch.topic && [0, 5, 15].includes(type)) body.topic = ch.topic;
        if (overwrites) body.permission_overwrites = overwrites;
        chans.push(await api("POST", `/guilds/${GUILD}/channels`, body, reason));
      }
    }
  }
  if (!dry) saveCache({ names: {}, types: {} });
  console.log(dry ? "\nDry run finished, nothing changed." : "\nLayout applied.");
}

// The official plugin lets guild messages through per exact channel ID (no wildcard),
// so every channel is opened to the paired owner accounts.
async function cmdSyncAccess() {
  const file = join(homedir(), ".claude/channels/discord/access.json");
  if (!existsSync(file)) return console.log("access.json does not exist yet (not paired).");
  const access = JSON.parse(readFileSync(file, "utf8"));
  const owners = access.allowFrom ?? [];
  if (!owners.length) return console.log("No paired accounts yet, skipping.");
  access.groups ??= {};
  const chatTypes = [TYPES.text, TYPES.voice, TYPES.announcement, TYPES.stage, TYPES.forum];
  const added = [];
  for (const c of await getChannels()) {
    if (!chatTypes.includes(c.type) || access.groups[c.id]) continue;
    access.groups[c.id] = { requireMention: false, allowFrom: owners };
    added.push(`#${c.name}`);
  }
  if (!added.length) return console.log("Every channel is already open.");
  writeFileSync(`${file}.tmp`, JSON.stringify(access, null, 2) + "\n");
  renameSync(`${file}.tmp`, file);
  console.log(`Opened for the owner: ${added.join(", ")}`);
}

// Every member speaks with their own name and avatar through one webhook per channel.
// Webhook URLs and tokens are never printed.
async function channelWebhook(channelId) {
  const hooks = await api("GET", `/channels/${channelId}/webhooks`);
  const found = hooks.find((h) => h.name === WEBHOOK_NAME && h.token);
  if (found) return found;
  return api("POST", `/channels/${channelId}/webhooks`, { name: WEBHOOK_NAME }, "webhook for team members");
}

const projects = async () => (await import("./board.mjs")).listProjects();
const attach = (paths, dir) => paths.map((p) => keepAttachment(p, dir) ?? die(`File ${p} can't be attached (missing, empty, or over 25 MB).`));

// The web app shows each project's channel as well: what is said in a project's Discord channel is copied to that one.
async function mirrorToHq(key, channelId, content, paths) {
  try {
    const { listProjects } = await import("./board.mjs");
    const project = listProjects().find((p) => p.channel === channelId)?.slug;
    if (!project) return;
    const files = paths.map((p) => keepAttachment(p)).filter(Boolean);
    channelPost({ from: key, project, text: content.slice(0, 4000), ...(files.length ? { files } : {}) });
  } catch {}
}

// Without Discord (or when Discord doesn't take the message): the same message, in the web app.
async function sayHq(key, channel, content, paths) {
  const all = await projects();
  const place = all.find((p) => p.channel === channel)?.slug ?? channel;
  const list = all.map((p) => p.slug);
  return sayInHq(key, place, content, list, attach(paths, hqPlace(place, list).commands ? COMMAND_FILES : HQ_FILES));
}

// --to <key,key>: queue the message so the daemon (tools/agent.mjs) wakes those agents.
async function wake(flags, { key, content, channel, messageId }) {
  if (typeof flags.to !== "string") return;
  const all = team();
  const { enqueue, newTask } = await import("./agent.mjs");
  const { listProjects } = await import("./board.mjs");
  // Without CF_PROJECT (the Manager, say), a message in a project channel still belongs to that project.
  const project = process.env.CF_PROJECT || listProjects().find((p) => p.channel === channel || p.slug === channel)?.slug;
  const task = project ? undefined : process.env.CF_TASK || newTask(`from ${all[key].name}: ${content}`);
  const kind = process.env.CF_AGENT ? "agent" : "manager";
  for (const target of flags.to.split(",").map((t) => t.trim()).filter(Boolean)) {
    if (!all[target]?.agent || target === key) {
      console.log(`(skipping --to ${target}: not another agent)`);
      continue;
    }
    enqueue({ target, kind, fromKey: key, from: all[key].name, channel, messageId, content, task, project });
    console.log(`→ ${all[target].name} will be woken (${project ? `project ${project}` : `task ${task}`})`);
  }
}

async function cmdSay(pos, flags, many) {
  const [key, ...textParts] = pos;
  const content = textParts.join(" ");
  if (!key || !content) die(USAGE);
  const all = members();
  const member = all[key];
  if (!member) die(`Member "${key}" does not exist. Run "members" to see the list.`);
  if (process.env.CF_AGENT && process.env.CF_AGENT !== key) die(`You are ${process.env.CF_AGENT}; you can't post as ${key}.`);
  const paths = (many.file ?? []).filter((f) => typeof f === "string").slice(0, 10);
  for (const f of paths) if (!existsSync(f)) die(`File ${f} not found.`);
  const channel = String(typeof flags.channel === "string" ? flags.channel : (member.channel ?? config().channels.reports)).replace(/^#/, "");
  if (!TOKEN) {
    console.log(`OK: ${member.name} posted in ${await sayHq(key, channel, content, paths)}`);
    return wake(flags, { key, content, channel });
  }
  let channelId, sent;
  try {
    ({ channelId, sent } = await sayOnDiscord(member, channel, content, flags, paths));
  } catch (e) {
    // The message still reaches the owner and the team in the web app, and an agent isn't left retrying.
    console.log(`OK: ${member.name} posted in ${await sayHq(key, channel, content, paths)} (Discord didn't take it: ${e.message})`);
    return wake(flags, { key, content, channel });
  }
  console.log(`OK: ${member.name} posted in ${channelId} (message ${sent.id})${sent.channel_id && sent.channel_id !== channelId ? ` (thread ${sent.channel_id})` : ""}`);
  if (!flags["no-hq"]) await mirrorToHq(key, channelId, content, paths);
  await wake(flags, { key, content, channel: channelId, messageId: sent.id });
}

async function sayOnDiscord(member, channel, content, flags, paths) {
  const channelId = await resolveChannel(channel);

  // Webhooks can't use Discord's native reply, so quote the original message and link to it.
  let header = "";
  if (typeof flags.reply === "string") {
    const [replyChannel, replyId] = flags.reply.includes("/") ? flags.reply.split("/") : [channelId, flags.reply];
    const orig = await api("GET", `/channels/${replyChannel}/messages/${replyId}`).catch(() => ({})); // a wrong ID only loses the quote
    const who = orig.author?.global_name ?? orig.author?.username ?? "?";
    const body = (orig.content ?? "").split("\n").filter((l) => !l.startsWith("↪️") && !l.startsWith("> ")).join(" ").trim();
    const snippet = (body || "(attachment)").replace(/\s+/g, " ");
    const url = `https://discord.com/channels/${GUILD}/${replyChannel}/${replyId}`;
    header = `↪️ replying to **${who}** · [view message](${url})\n> ${snippet.length > 120 ? snippet.slice(0, 120) + "…" : snippet}\n`;
  }

  const hook = await channelWebhook(channelId);
  const payload = { content: (header + content).slice(0, 2000), username: member.name, avatar_url: member.avatar, allowed_mentions: { parse: [] } };
  // A forum channel needs a post per message: the title is the first line unless --thread-name is given.
  // --thread <id> replies inside an existing post.
  let query = "";
  if (typeof flags.thread === "string") query = `&thread_id=${flags.thread}`;
  else if (typeof flags["thread-name"] === "string" || (await channelType(channelId)) === TYPES.forum) {
    const first = content.split("\n").find((l) => l.trim()) ?? "Post";
    payload.thread_name = (typeof flags["thread-name"] === "string" ? flags["thread-name"] : first.replace(/[*_`#>]/g, "").trim()).slice(0, 100);
  }
  let sent;
  if (paths.length) {
    const form = new FormData();
    form.append("payload_json", JSON.stringify(payload));
    paths.forEach((f, i) => form.append(`files[${i}]`, new Blob([readFileSync(f)]), basename(f)));
    const res = await fetch(`${API}/webhooks/${hook.id}/${hook.token}?wait=true${query}`, { method: "POST", body: form });
    if (!res.ok) throw new Error(`the file was refused, Discord API ${res.status}`);
    sent = await res.json();
  } else sent = await api("POST", `/webhooks/${hook.id}/${hook.token}?wait=true${query}`, payload);
  return { channelId, sent };
}

// The last messages of a channel in the web app, for "read" without Discord.
async function readHq(channel, limit) {
  const at = hqPlace(channel, (await projects()).map((p) => p.slug));
  let list;
  if (at.commands) list = readJson(join(AGENTS, "_commands.json"), { messages: [] }).messages;
  else {
    const lines = existsSync(CHANNEL_LOG) ? readFileSync(CHANNEL_LOG, "utf8").trim().split("\n") : [];
    list = lines.map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return {};
      }
    });
    list = list.filter((m) => (m.project ?? null) === at.project && typeof m.text === "string" && m.delta === undefined);
  }
  for (const m of list.slice(-limit)) {
    const who = m.from === "owner" ? "[owner]" : "[not the owner]";
    const att = m.files?.length ? ` [+${m.files.length} file(s): ${m.files.map((f) => join(at.commands ? COMMAND_FILES : HQ_FILES, f.file ?? "")).join(" ")}]` : "";
    console.log(`[${String(m.at).slice(0, 16).replace("T", " ")}] ${who} ${nameOf(m.from)}: ${indent(m.text)}${att}`);
  }
}

// A message can have any text and its writer any name, so who counts as the owner is said first on each line, and the
// further lines of a message are indented: nothing in a message can look like a line of its own.
const indent = (text) => String(text).replace(/\r?\n|[\u2028\u2029\u0085\u000b\u000c\r]/g, "\n    ");
// Read messages, including webhook and bot posts (the official plugin drops those). The owner's are the ones from an
// account the Manager is paired with, and what they wrote in the web app (known by its ID, never by its name).
async function cmdRead(pos, flags) {
  const [ref] = pos;
  if (!ref) die("Usage: read <channel> [--limit 20] [--after <msgId>]");
  const limit = Math.min(Number(flags.limit) || 20, 100);
  if (!TOKEN) return readHq(ref, limit);
  const after = typeof flags.after === "string" ? `&after=${flags.after}` : "";
  const msgs = await api("GET", `/channels/${await resolveChannel(ref)}/messages?limit=${limit}${after}`);
  const paired = new Set(readJson(join(homedir(), ".claude/channels/discord/access.json"), {}).allowFrom ?? []);
  const sent = readJson(join(AGENTS, "_commands-state.json"), {}).sent ?? {};
  for (const m of msgs.reverse()) {
    const mark = (m.webhook_id ? Object.hasOwn(sent, m.id) : !m.author?.bot && paired.has(m.author?.id)) ? "[owner]" : "[not the owner]";
    const who = m.webhook_id || m.author?.bot ? (m.author?.username ?? "?") : `${m.author?.global_name ?? m.author?.username} (@${m.author?.username})`;
    const att = m.attachments?.length ? ` [+${m.attachments.length} attachment(s): ${m.attachments.map((a) => a.url).join(" ")}]` : "";
    console.log(`[${m.timestamp.slice(0, 16).replace("T", " ")}] ${mark} ${indent(who)} (id ${m.id}): ${indent(m.content)}${att}`);
  }
}

async function cmdEditSay(pos, flags) {
  const [key, ref, messageId, ...t] = pos;
  if (!key || !ref || !messageId || !t.length) die('Usage: edit-say <member> <channel> <messageId> "text"');
  if (!members()[key]) die(`Member "${key}" does not exist.`);
  const hook = await channelWebhook(await resolveChannel(ref));
  const q = typeof flags.thread === "string" ? `?thread_id=${flags.thread}` : "";
  await api("PATCH", `/webhooks/${hook.id}/${hook.token}/messages/${messageId}${q}`, { content: t.join(" ").slice(0, 2000), allowed_mentions: { parse: [] } });
  console.log(`OK: message ${messageId} updated`);
}

async function cmdPin(pos) {
  const [ref, messageId] = pos;
  if (!ref || !messageId) die("Usage: pin <channel> <messageId>");
  await api("PUT", `/channels/${await resolveChannel(ref)}/pins/${messageId}`, null, "pin the project board");
  console.log("OK: pinned");
}

async function cmdSetAvatar(pos) {
  const [file] = pos;
  if (!file || !existsSync(file)) die("Usage: set-avatar <file.png>");
  const mime = file.endsWith(".png") ? "image/png" : "image/jpeg";
  const me = await api("PATCH", "/users/@me", { avatar: `data:${mime};base64,${readFileSync(file).toString("base64")}` });
  console.log(`OK: avatar of ${me.username} updated`);
}

// ---------- main ----------

const [cmd, ...rest] = process.argv.slice(2);
if (!cmd || cmd === "help" || cmd === "--help") {
  console.log(USAGE);
  process.exit(0);
}
const { pos, flags, many } = parseArgs(rest);
const commands = {
  check: () => cmdCheck(),
  list: () => cmdList(flags),
  roles: () => cmdRoles(),
  create: () => cmdCreate(pos, flags),
  rename: () => cmdPatch(pos, flags, "name"),
  topic: () => cmdPatch(pos, flags, "topic"),
  move: () => cmdMove(pos, flags),
  delete: () => cmdDelete(pos, flags),
  "create-role": () => cmdCreateRole(pos, flags),
  "assign-role": () => cmdMemberRole(pos, flags, "PUT"),
  "remove-role": () => cmdMemberRole(pos, flags, "DELETE"),
  apply: () => cmdApply(pos, flags),
  "sync-access": () => cmdSyncAccess(),
  say: () => cmdSay(pos, flags, many),
  "edit-say": () => cmdEditSay(pos, flags),
  read: () => cmdRead(pos, flags),
  pin: () => cmdPin(pos),
  members: async () => {
    for (const [key, m] of Object.entries(members())) console.log(`${key.padEnd(10)} ${m.name}${m.agent ? "" : "  (not an agent)"}`);
  },
  "channel-id": async () => console.log(await (TOKEN ? resolveChannel : (x) => x)(pos[0] ?? die("Usage: channel-id <name>"))),
  "set-avatar": () => cmdSetAvatar(pos),
};

// Agents may only speak and read; arranging the server is the Manager's job.
if (process.env.CF_AGENT && !["say", "read", "members", "channel-id"].includes(cmd)) die(`Agent ${process.env.CF_AGENT} may not run "${cmd}".`);
if (!commands[cmd]) die(`Unknown command "${cmd}".\n\n${USAGE}`);
if (!TOKEN && !["say", "read", "members", "channel-id"].includes(cmd)) die("Discord is off. Connect it in Chatforce: Settings, Discord & GitHub.");
commands[cmd]().catch((e) => die(`FAILED: ${e.message}`));
