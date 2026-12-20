#!/usr/bin/env bun
// webchat.mjs — the chat bridge between the HQ web app and the agents.
//
// The HQ app has no access to the agents. It only drops messages into an outbox:
//   ~/hq-outbox/<anything>.json   { chatId, to, text, project?, at }
// This bridge validates each message, records it in ~/agents/<to>/chat/<chatId>.jsonl (which HQ reads),
// and answers it:
//   1. A fast reply: a light `claude -p` with no tools answers small talk and questions about the boards
//      in a couple of seconds, streamed into the chat file chunk by chunk.
//   2. When the message needs real work, the fast reply ends with a marker and the message is queued for the
//      full agent, whose run is mirrored into the chat. The agent answers with:
//        bun tools/webchat.mjs reply <chatId> "text"      (the agent's key comes from CF_AGENT)
//
// Usage: bun tools/webchat.mjs loop | reply <chatId> "<text>"

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, appendFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { HOME, TOOLS, AGENTS, OUTBOX, config, team, readJson, die } from "./lib.mjs";

const LOG = join(AGENTS, "webchat.log");
const CHAT_ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
const MARK = "[[TEAM]]";
const FAST_TIMEOUT_MS = 30_000;
const FAST_CWD = join(HOME, ".cache", "chatforce-fast"); // an empty folder, so no CLAUDE.md or settings are loaded
const MAX_TEXT = 3900;

const log = (...a) => appendFileSync(LOG, `${new Date().toISOString()} ${a.join(" ")}\n`);
const chatFile = (key, chatId) => join(AGENTS, key, "chat", `${chatId}.jsonl`);
const cap = (t) => (t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT)}\n… (+${t.length - MAX_TEXT} chars)` : t);
function record(key, chatId, entry) {
  mkdirSync(join(AGENTS, key, "chat"), { recursive: true });
  appendFileSync(chatFile(key, chatId), JSON.stringify({ ...entry, at: new Date().toISOString() }) + "\n");
}

// Mirror the agent's run into the chat as it happens: text chunks, tool calls and their raw output.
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

function threadTail(key, chatId, n = 8) {
  try {
    return readFileSync(chatFile(key, chatId), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((o) => typeof o.text === "string" && o.text)
      .slice(-n)
      .map((o) => `${o.from === "owner" ? "Owner" : o.from}: ${o.text.slice(0, 600)}`)
      .join("\n");
  } catch {
    return "";
  }
}

function fastPrompt(member, projects, project) {
  const cfg = config();
  const list = projects
    .filter((x) => x.status === "active")
    .map((x) => {
      const c = (s) => x.tasks.filter((t) => t.status === s).length;
      return `- ${x.name} (${x.slug}): ${c("done")}/${x.tasks.length} tasks done, ${c("doing")} in progress, ${c("blocked")} blocked`;
    })
    .join("\n");
  return [
    `You are ${member.name} (${member.role}) at ${cfg.company}, replying to the ${cfg.owner.title} directly in the HQ web chat. It is ${new Date().toUTCString()}.`,
    `Write in ${cfg.language}: friendly, respectful, short (1-3 sentences), no filler.`,
    "Formatting (the chat renders markdown): when you list 3 or more things, write one opening sentence, a blank line, a '- ' list with one short item per line, a blank line, then one closing sentence. No headings, no tables.",
    `Active project boards:\n${list || "- (none)"}${project ? `\nThe message was sent from project: ${project}.` : ""}`,
    "You have NO tools here. Greetings, small talk and questions answered by the boards or the chat history: answer directly.",
    `If the message asks for work, asks you to check or change something, or needs data that is not above: don't make anything up. Say in one sentence that you are on it, then end your reply with exactly ${MARK} (the full agent will follow up).`,
  ].join("\n\n");
}

// Run the light model and stream its chunks into the chat. Returns { text, escalate, ok }.
async function fastReply(key, chatId, text, project) {
  const { listProjects } = await import("./board.mjs");
  mkdirSync(FAST_CWD, { recursive: true });
  const member = team()[key];
  const tail = threadTail(key, chatId);
  const input = `${tail ? `This chat so far (newest last):\n${tail}\n\n` : ""}Newest message from the owner:\n${text}`;
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const sysFile = join(FAST_CWD, `${chatId}.md`);
  writeFileSync(sysFile, fastPrompt(member, listProjects(), project));
  const args = ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--model", config().models.chat,
    "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--tools", "", "--setting-sources", "",
    "--no-session-persistence", "--effort", "low", "--system-prompt-file", sysFile];
  const proc = Bun.spawn(["claude", ...args], { cwd: FAST_CWD, env, stdin: new Blob([input]), stdout: "pipe", stderr: "ignore" });
  const timer = setTimeout(() => proc.kill(), FAST_TIMEOUT_MS);
  const id = `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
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
      record(key, chatId, { from: key, stream: id, delta: full.slice(sent, upto) });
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
  }
  flush(true);
  const shown = full.slice(0, sent).trim();
  if (sent) record(key, chatId, { from: key, stream: id, text: shown.slice(0, 4000) || "…" });
  return { text: shown, escalate: full.includes(MARK) || !ok, ok };
}

async function loop() {
  const { enqueue } = await import("./agent.mjs");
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
        const members = team();
        const to = String(m.to ?? "");
        const text = String(m.text ?? "").trim();
        const chatId = String(m.chatId ?? "");
        if (!members[to]?.agent) throw new Error(`invalid recipient: ${to}`);
        if (!CHAT_ID.test(chatId)) throw new Error("invalid chatId");
        if (!text || text.length > 2000) throw new Error("empty or too long");
        const day = new Date().toISOString().slice(0, 10);
        if (count.day !== day) Object.assign(count, { day, n: 0 });
        if (++count.n > config().limits.chatPerDay) {
          record(to, chatId, { from: "system", text: "Today's chat limit is reached. Please use Discord for now." });
          throw new Error("daily limit");
        }
        const project = listProjects().some((x) => x.slug === m.project && x.status === "active") ? m.project : undefined;
        record(to, chatId, { from: "owner", text });
        const t0 = Date.now();
        // Not awaited: other chats are served while the model answers.
        fastReply(to, chatId, text, project)
          .catch((e) => ({ text: "", escalate: true, ok: false, err: e.message }))
          .then((r) => {
            log("FAST", to, chatId, `${Date.now() - t0}ms`, r.ok ? "ok" : `failed ${r.err ?? ""}`, r.escalate ? "→ agent" : "answered");
            if (!r.escalate) return;
            followRun(to, project, chatId, Date.now()).catch((e) => log("FOLLOW failed", chatId, e.message));
            enqueue({
              target: to,
              kind: "owner",
              from: `${config().owner.title} (HQ chat)`,
              project,
              content:
                `Direct message from the ${config().owner.title} in the HQ chat (chatId ${chatId}):\n"${text}"\n\n` +
                (r.text
                  ? `A quick reply was already shown: "${r.text}". Don't repeat that greeting or confirmation; do the work, then send the result with:\n`
                  : "They are waiting for an answer in the chat. Reply briefly with:\n") +
                `bun ${join(TOOLS, "webchat.mjs")} reply ${chatId} "<your reply>"\n` +
                "If it is an order for work, confirm in the chat, then handle it as usual (board, lead).",
            });
          });
        log("OK", to, chatId, project ?? "-", JSON.stringify(text.slice(0, 120)));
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
} else if (cmd === "loop") await loop();
else die('Usage: bun tools/webchat.mjs loop | reply <chatId> "<text>"');
