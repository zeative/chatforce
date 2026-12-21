#!/usr/bin/env bun
// webchat.mjs — the chat bridge between the HQ web app and the agents.
//
// The HQ app has no access to the agents. It only drops messages into an outbox, ~/hq-outbox/<anything>.json:
//   { chatId, to, text, at }                        a direct message to one agent
//   { type: "channel", project, to?, text, at }     a message in a channel: a project's (project = its slug) or
//                                                   #team-activity (project = null); to = the agents it @mentions
// This bridge validates each message, records it where HQ reads it, and answers it:
//   - a direct message goes to ~/agents/<to>/chat/<chatId>.jsonl
//   - a channel message goes to ~/agents/_channel.jsonl (see channelPost in lib.mjs); it is for the agents it
//     mentions, or for the team lead when it mentions no one
// Then:
//   1. A fast reply: a light `claude -p` with no tools answers small talk and questions about the boards in a couple
//      of seconds, streamed in chunk by chunk.
//   2. When the message needs real work, the fast reply ends with a marker and the message is queued for the full
//      agent. A direct message's run is mirrored into the chat. The agent answers with:
//        bun tools/webchat.mjs reply <chatId> "text"            in a direct message
//        bun tools/webchat.mjs post <slug|team> "text"          in a channel (--file <path> attaches a file)
//      (the agent's key comes from CF_AGENT)
//
// Usage: bun tools/webchat.mjs loop | reply <chatId> "<text>" | post <slug|team> "<text>" [--file <path>]

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, appendFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { HOME, TOOLS, AGENTS, OUTBOX, CHANNEL_LOG, config, team, readJson, parseArgs, die, channelPost, keepAttachment } from "./lib.mjs";

const LOG = join(AGENTS, "webchat.log");
const CHAT_ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MARK = "[[TEAM]]";
const FAST_TIMEOUT_MS = 30_000;
const FAST_CWD = join(HOME, ".cache", "chatforce-fast"); // an empty folder, so no CLAUDE.md or settings are loaded
const MAX_TEXT = 3900;
const MAX_MENTIONS = 5;

const log = (...a) => appendFileSync(LOG, `${new Date().toISOString()} ${a.join(" ")}\n`);
const chatFile = (key, chatId) => join(AGENTS, key, "chat", `${chatId}.jsonl`);
const cap = (t) => (t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT)}\n… (+${t.length - MAX_TEXT} chars)` : t);
const channelName = (project) => (project ? `#${project}` : "#team-activity");
function record(key, chatId, entry) {
  mkdirSync(join(AGENTS, key, "chat"), { recursive: true });
  appendFileSync(chatFile(key, chatId), JSON.stringify({ ...entry, at: new Date().toISOString() }) + "\n");
}

// Mirror the agent's run into a direct message as it happens: text chunks, tool calls and their raw output.
async function followRun(agent, project, chatId, after) {
  const rk = `${agent}@${project || "general"}`;
  let live;
  for (const end = Date.now() + 30 * 60_000; !live && Date.now() < end; await Bun.sleep(500)) {
    const r = readJson(join(AGENTS, "_running.json"), {})[rk];
    if (r && r.since >= after) live = join(AGENTS, r.live);
  }
  if (!live) return log("FOLLOW", rk, chatId, "run did not start within 30 min");
  const put = (e) => record(agent, chatId, { from: agent, ...e });
  let sid = null;
  let acc = "";
  let n = 0;
  const mirror = (line) => {
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      return false;
    }
    const se = ev.type === "stream_event" ? ev.event : null;
    if (se?.type === "content_block_start" && se.content_block?.type === "text") {
      sid = `r${Date.now().toString(36)}${n++}`;
      acc = "";
    } else if (se?.type === "content_block_delta" && se.delta?.type === "text_delta" && sid) {
      acc += se.delta.text;
      if (acc.length <= MAX_TEXT) put({ stream: sid, delta: se.delta.text });
    } else if (se?.type === "content_block_stop" && sid) {
      if (acc.trim()) put({ stream: sid, text: cap(acc) });
      sid = null;
    } else if (ev.type === "assistant") {
      for (const c of ev.message?.content ?? []) if (c.type === "tool_use") put({ text: cap(`▶ ${c.name} ${JSON.stringify(c.input)}`) });
    } else if (ev.type === "user") {
      for (const c of ev.message?.content ?? []) {
        if (c.type !== "tool_result") continue;
        const raw = typeof c.content === "string" ? c.content : (c.content ?? []).map((x) => (x.type === "text" ? x.text : `[${x.type}]`)).join("\n");
        put({ text: cap(`${c.is_error ? "✖" : "◀"} ${raw}`) });
      }
    } else if (ev.type === "result") put({ text: `■ done (${ev.subtype ?? "-"}, ${ev.num_turns ?? 0} steps, ${Math.round((ev.duration_ms ?? 0) / 1000)}s)` });
    return ev.type === "cf_end";
  };
  let pos = 0;
  let rest = "";
  for (const end = Date.now() + 90 * 60_000; Date.now() < end; await Bun.sleep(300)) {
    let chunk = "";
    try {
      const buf = readFileSync(live);
      chunk = buf.subarray(pos).toString("utf8");
      pos = buf.length;
    } catch {
      continue;
    }
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    for (const l of lines) if (l.trim() && mirror(l)) return;
  }
}

// The last few messages of a conversation, newest last, as context for the fast reply.
const linesOf = (file) => {
  try {
    return readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
};
const speaker = (from) => (from === "owner" ? config().owner.title : team()[from]?.name ?? from);
function chatTail(key, chatId, n = 8) {
  return linesOf(chatFile(key, chatId))
    .filter((o) => typeof o.text === "string" && o.text && !o.delta)
    .slice(-n)
    .map((o) => `${speaker(o.from)}: ${o.text.slice(0, 600)}`)
    .join("\n");
}
function channelTail(project, n = 10) {
  return linesOf(CHANNEL_LOG)
    .filter((o) => (o.project ?? null) === project && typeof o.text === "string" && o.text && o.delta === undefined)
    .slice(-n)
    .map((o) => `${speaker(o.from)}: ${o.text.slice(0, 600)}`)
    .join("\n");
}

function fastPrompt(member, projects, where) {
  const cfg = config();
  const list = projects
    .filter((x) => x.status === "active")
    .map((x) => {
      const c = (s) => x.tasks.filter((t) => t.status === s).length;
      return `- ${x.name} (${x.slug}): ${c("done")}/${x.tasks.length} tasks done, ${c("doing")} in progress, ${c("blocked")} blocked`;
    })
    .join("\n");
  return [
    `You are ${member.name} (${member.role}) at ${cfg.company}, replying to the ${cfg.owner.title} ${where} of the HQ web app. It is ${new Date().toUTCString()}.`,
    `Write in ${cfg.language}: friendly, respectful, short (1-3 sentences), no filler.`,
    "Formatting (the chat renders markdown): when you list 3 or more things, write one opening sentence, a blank line, a '- ' list with one short item per line, a blank line, then one closing sentence. No headings, no tables.",
    `Active project boards:\n${list || "- (none)"}`,
    "You have NO tools here. Greetings, small talk and questions answered by the boards or the conversation so far: answer directly.",
    `If the message asks for work, asks you to check or change something, or needs data that is not above: don't make anything up. Say in one sentence that you are on it, then end your reply with exactly ${MARK} (the full agent will follow up).`,
  ].join("\n\n");
}

// Run the light model and stream its chunks through put(). Returns { text, escalate, ok }.
async function fastReply({ key, text, history, where, id, put }) {
  const { listProjects } = await import("./board.mjs");
  mkdirSync(FAST_CWD, { recursive: true });
  const member = team()[key];
  const input = `${history ? `The conversation so far (newest last):\n${history}\n\n` : ""}Newest message from the ${config().owner.title}:\n${text}`;
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const sysFile = join(FAST_CWD, `${id}.md`);
  writeFileSync(sysFile, fastPrompt(member, listProjects(), where));
  const args = ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--model", config().models.chat,
    "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--tools", "", "--setting-sources", "",
    "--no-session-persistence", "--effort", "low", "--system-prompt-file", sysFile];
  const proc = Bun.spawn(["claude", ...args], { cwd: FAST_CWD, env, stdin: new Blob([input]), stdout: "pipe", stderr: "ignore" });
  const timer = setTimeout(() => proc.kill(), FAST_TIMEOUT_MS);
  const stream = `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  let full = "";
  let sent = 0;
  const flush = (final) => {
    // Hold back only a tail that could be the start of the marker; write the rest as it comes.
    let upto = full.length;
    if (!final)
      for (let k = Math.min(MARK.length - 1, full.length); k > 0; k--)
        if (MARK.startsWith(full.slice(-k))) {
          upto = full.length - k;
          break;
        }
    const at = full.indexOf(MARK);
    if (at >= 0) upto = Math.min(upto, at);
    if (upto > sent) {
      put({ from: key, stream, delta: full.slice(sent, upto) });
      sent = upto;
    }
  };
  let ok = false;
  try {
    const dec = new TextDecoder();
    let buf = "";
    for await (const chunk of proc.stdout) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        let e;
        try {
          e = JSON.parse(line);
        } catch {
          continue;
        }
        if (e.type === "stream_event" && e.event?.delta?.type === "text_delta") {
          full += e.event.delta.text;
          flush(false);
        } else if (e.type === "result") ok = !e.is_error;
      }
    }
    await proc.exited;
  } finally {
    clearTimeout(timer);
    try {
      unlinkSync(sysFile);
    } catch {}
  }
  flush(true);
  const shown = full.slice(0, sent).trim();
  if (sent) put({ from: key, stream, text: shown.slice(0, 4000) || "…" });
  return { text: shown, escalate: full.includes(MARK) || !ok, ok };
}

// Who a channel message is for: the agents HQ says it mentions, else any @key in the text, else the team lead.
function recipients(m, text) {
  const members = team();
  const isAgent = (k) => typeof k === "string" && members[k]?.agent === true;
  let to = Array.isArray(m.to) ? m.to.filter(isAgent) : [];
  if (!to.length) to = [...text.matchAll(/(?:^|[^\w/])@([a-z][a-z0-9-]{0,40})\b/g)].map((x) => x[1]).filter(isAgent);
  if (!to.length) to = [config().lead].filter(isAgent);
  return [...new Set(to)].slice(0, MAX_MENTIONS);
}

function handleDM(m, text, project) {
  const to = String(m.to ?? "");
  const chatId = String(m.chatId ?? "");
  if (!team()[to]?.agent) throw new Error(`invalid recipient: ${to}`);
  if (!CHAT_ID.test(chatId)) throw new Error("invalid chatId");
  record(to, chatId, { from: "owner", text });
  const t0 = Date.now();
  const owner = config().owner.title;
  // Not awaited: other messages are served while the model answers.
  fastReply({ key: to, text, history: chatTail(to, chatId), where: "in a direct message", id: chatId, put: (e) => record(to, chatId, e) })
    .catch((e) => ({ text: "", escalate: true, ok: false, err: e.message }))
    .then((r) => {
      log("FAST", to, chatId, `${Date.now() - t0}ms`, r.ok ? "ok" : `failed ${r.err ?? ""}`, r.escalate ? "→ agent" : "answered");
      if (!r.escalate) return;
      followRun(to, project, chatId, Date.now()).catch((e) => log("FOLLOW failed", chatId, e.message));
      enqueue({
        target: to,
        kind: "owner",
        from: `${owner} (HQ chat)`,
        edge: false, // the conversation is already in the DM; the team feed doesn't need a copy
        project,
        content:
          `Direct message from the ${owner} in the HQ chat (chatId ${chatId}):\n"${text}"\n\n` +
          (r.text
            ? `A quick reply was already shown: "${r.text}". Don't repeat that greeting or confirmation; do the work, then send the result with:\n`
            : "They are waiting for an answer in the chat. Reply briefly with:\n") +
          `bun ${join(TOOLS, "webchat.mjs")} reply ${chatId} "<your reply>"\n` +
          "If it is an order for work, confirm in the chat, then handle it as usual (board, lead).",
      });
    });
  log("OK", to, chatId, project ?? "-", JSON.stringify(text.slice(0, 120)));
}

function handleChannel(m, text, active) {
  const project = m.project == null ? null : String(m.project);
  if (project !== null && !active.has(project)) throw new Error(`not an active project: ${project}`);
  const to = recipients(m, text);
  if (!to.length) throw new Error("no agent to answer (set config.json lead)");
  const where = channelName(project);
  const history = channelTail(project);
  channelPost({ from: "owner", project, text, to });
  const t0 = Date.now();
  const owner = config().owner.title;
  const id = `ch-${project ?? "team"}-${Date.now().toString(36)}`;
  // The first agent it is for answers quickly; when there is work, every agent it is for is woken.
  fastReply({ key: to[0], text, history, where: `in the ${where} channel`, id, put: (e) => channelPost({ project, ...e }) })
    .catch((e) => ({ text: "", escalate: true, ok: false, err: e.message }))
    .then((r) => {
      log("FAST", to[0], where, `${Date.now() - t0}ms`, r.ok ? "ok" : `failed ${r.err ?? ""}`, r.escalate ? `→ ${to.join(",")}` : "answered");
      if (!r.escalate) return;
      for (const target of to) {
        const others = to.filter((k) => k !== target);
        enqueue({
          target,
          kind: "owner",
          from: `${owner} (HQ ${where})`,
          edge: false, // the message is already in the channel
          project: project ?? undefined,
          content:
            `Message from the ${owner} in the ${where} channel on HQ${others.length ? ` (also for ${others.map((k) => `@${k}`).join(", ")})` : ""}:\n"${text}"\n\n` +
            (r.text && target === to[0]
              ? `A quick reply was already shown: "${r.text}". Don't repeat that greeting or confirmation; do the work, then post the result with:\n`
              : "They are waiting for an answer in the channel. Reply there with:\n") +
            `bun ${join(TOOLS, "webchat.mjs")} post ${project ?? "team"} "<your reply>"   (add --file <path> to attach a screenshot)\n` +
            "Answer in the channel, not on Discord. If it is an order for work, confirm there, then handle it as usual (board, lead).",
        });
      }
    });
  log("OK", where, to.join(","), JSON.stringify(text.slice(0, 120)));
}

let enqueue;
async function loop() {
  ({ enqueue } = await import("./agent.mjs"));
  const { listProjects } = await import("./board.mjs");
  mkdirSync(OUTBOX, { recursive: true });
  log("chat bridge running");
  const count = { day: "", n: 0 };
  for (;;) {
    for (const f of readdirSync(OUTBOX)) {
      if (!f.endsWith(".json")) continue;
      const path = join(OUTBOX, f);
      try {
        if (statSync(path).size > 16_384) throw new Error("file too large");
        const m = JSON.parse(readFileSync(path, "utf8"));
        const text = String(m.text ?? "").trim();
        if (!text || text.length > 2000) throw new Error("empty or too long");
        const active = new Set(listProjects().filter((x) => x.status === "active").map((x) => x.slug));
        const day = new Date().toISOString().slice(0, 10);
        if (count.day !== day) Object.assign(count, { day, n: 0 });
        if (++count.n > config().limits.chatPerDay) {
          const note = { from: "system", text: "Today's chat limit is reached. Messages will be delivered again tomorrow." };
          if (m.type === "channel") channelPost({ project: active.has(m.project) ? m.project : null, ...note });
          else if (team()[m.to]?.agent && CHAT_ID.test(String(m.chatId ?? ""))) record(m.to, m.chatId, note);
          throw new Error("daily limit");
        }
        if (m.type === "channel") handleChannel(m, text, active);
        else handleDM(m, text, active.has(m.project) ? m.project : undefined);
      } catch (e) {
        log("REFUSED", f, e.message);
      }
      try {
        unlinkSync(path);
      } catch {}
    }
    await Bun.sleep(250);
  }
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === "reply") {
  const key = process.env.CF_AGENT;
  const [chatId, ...words] = rest;
  const text = words.join(" ").trim();
  if (!key || !team()[key]) die("reply is for agents only (CF_AGENT is not set).");
  if (!CHAT_ID.test(chatId ?? "") || !text) die('Usage: bun tools/webchat.mjs reply <chatId> "<reply>"');
  if (!existsSync(chatFile(key, chatId))) die(`Chat ${chatId} not found for ${key}.`);
  record(key, chatId, { from: key, text: text.slice(0, 4000) });
  console.log(`OK: reply sent to the chat (${chatId}).`);
} else if (cmd === "post") {
  const key = process.env.CF_AGENT;
  const { pos, flags } = parseArgs(rest);
  const [where, ...words] = pos;
  const text = words.join(" ").trim();
  if (!key || !team()[key]) die("post is for agents only (CF_AGENT is not set).");
  if (!where || (!text && typeof flags.file !== "string")) die('Usage: bun tools/webchat.mjs post <slug|team> "<text>" [--file <path>]');
  let project = null;
  if (where !== "team") {
    const { listProjects } = await import("./board.mjs");
    if (!SLUG.test(where) || !listProjects().some((x) => x.slug === where)) die(`Project ${where} not found. Use a project slug, or "team" for #team-activity.`);
    project = where;
  }
  let file = null;
  if (typeof flags.file === "string") {
    if (!existsSync(flags.file)) die(`File ${flags.file} not found.`);
    file = keepAttachment(flags.file);
    if (!file) die(`File ${flags.file} can't be attached (empty, or over 10 MB).`);
  }
  channelPost({ from: key, project, text: text.slice(0, 4000), ...(file ?? {}) });
  console.log(`OK: posted in ${channelName(project)}.`);
} else if (cmd === "loop") await loop();
else die('Usage: bun tools/webchat.mjs loop | reply <chatId> "<text>" | post <slug|team> "<text>" [--file <path>]');
