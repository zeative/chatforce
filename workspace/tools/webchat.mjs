#!/usr/bin/env bun
// webchat.mjs — the chat bridge between the web app and the agents.
//
// The web app has no access to the agents. It only drops messages into an outbox, ~/hq-outbox/<anything>.json:
//   { chatId, to, text, files?, at }                       a direct message to one agent
//   { type: "channel", project, to?, text, files?, at }    a message in a channel: a project's (project = its slug) or
//                                                          #team-activity (project = null); to = the agents it @mentions
//   { type: "commands", text, reply?, files?, at }         a message to the Manager in #commands (see commands.mjs)
// files = [{ file, name }], already waiting in ~/hq-outbox/att/. (~/hq-outbox/settings/ belongs to settings.mjs.)
// This bridge validates each message, records it where the web app reads it, and answers it:
//   - a direct message goes to ~/agents/<to>/chat/<chatId>.jsonl
//   - a channel message goes to ~/agents/_channel.jsonl (see channelPost in lib.mjs); it is for the agents it
//     mentions, or for the team lead when it mentions no one
// Then:
//   1. A fast reply: a light `claude -p` with no tools answers small talk and questions about the boards in a couple
//      of seconds, streamed in chunk by chunk.
//   2. When the message needs real work, the fast reply ends with a marker and the message is queued for the full
//      agent. A direct message's run is mirrored into the chat. The agent answers with:
//        bun tools/webchat.mjs reply <chatId> "text"                     in a direct message
//        bun tools/webchat.mjs post <slug|team|commands> "text"          in a channel
//      (--file <path> attaches a file, up to 10 times; the agent's key comes from CF_AGENT)
//
// Usage:
//   bun tools/webchat.mjs loop
//   bun tools/webchat.mjs reply <chatId> "<text>" [--file <path>]...
//   bun tools/webchat.mjs post <slug|team|commands> "<text>" [--file <path>]...

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, appendFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ROOT, TOOLS, AGENTS, OUTBOX, CHANNEL_LOG, HQ_FILES, COMMAND_FILES, LOCAL, claude, engineState, config, team, nameOf, manager, readJson, parseArgs, die, usage, channelPost, commandPost, keepAttachment, takeUploads, filesNote, sayOnce, forgetNotices } from "./lib.mjs";
import { baseEnv } from "./os.mjs";

const LOG = join(AGENTS, "webchat.log");
const CHAT_ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MARK = "[[TEAM]]";
const FAST_TIMEOUT_MS = 30_000;
const FAST_CWD = join(ROOT, ".cache", "chatforce-fast"); // an empty folder, so no CLAUDE.md or settings are loaded
const ME = join(TOOLS, "webchat.mjs").replaceAll("\\", "/");
const MAX_TEXT = 3900;
const MAX_MENTIONS = 5;

const log = (...a) => appendFileSync(LOG, `${new Date().toISOString()} ${manager().redact(a.join(" "))}\n`);
const chatFile = (key, chatId) => join(AGENTS, key, "chat", `${chatId}.jsonl`);
const cap = (t) => (t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT)}\n… (+${t.length - MAX_TEXT} chars)` : t);
const channelName = (project) => (project ? `#${project}` : "#team-activity");
function record(key, chatId, entry) {
  mkdirSync(join(AGENTS, key, "chat"), { recursive: true });
  appendFileSync(chatFile(key, chatId), JSON.stringify({ ...entry, at: new Date().toISOString() }) + "\n");
}

// Mirror the agent's run into a direct message as it happens: text chunks, tool calls and their raw output. The run's
// file has no secret values in it (see liveMask in manage.mjs); what is put together here is looked at once more, because
// it stays in the conversation.
// Messages sent while a run is still waiting to start are answered by that one run, so they share one mirror.
const waitingFor = new Set();
async function followRun(agent, project, chatId, after) {
  const rk = `${agent}@${project || "general"}`;
  if (waitingFor.has(`${rk} ${chatId}`)) return;
  waitingFor.add(`${rk} ${chatId}`);
  let live;
  // Long: without a model provider the message waits until one is connected.
  let pos = 0;
  for (const end = Date.now() + 12 * 3600_000; !live && Date.now() < end; await Bun.sleep(700)) {
    const r = readJson(join(AGENTS, "_running.json"), {})[rk];
    if (r && r.since >= after) live = join(AGENTS, r.live);
    // The agent was at work already, and got the message in the middle of it: its answer starts there.
    else if (r?.said?.at >= after) (live = join(AGENTS, r.live)), (pos = r.said.from);
  }
  waitingFor.delete(`${rk} ${chatId}`);
  if (!live) return log("FOLLOW", rk, chatId, "the run never started");
  const put = (e) => record(agent, chatId, { from: agent, ...e, ...(e.text ? { text: manager().redact(e.text) } : {}) });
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
const said = (o) => typeof o.text === "string" && (o.text || o.files?.length) && o.delta === undefined;
const spoken = (o) => `${nameOf(o.from)}: ${o.text.slice(0, 600)}${o.files?.length ? ` [${o.files.length} file(s): ${o.files.map((f) => f.name).join(", ")}]` : ""}`;
function chatTail(key, chatId, n = 8) {
  return linesOf(chatFile(key, chatId))
    .filter(said)
    .slice(-n)
    .map(spoken)
    .join("\n");
}
function channelTail(project, n = 10) {
  return linesOf(CHANNEL_LOG)
    .filter((o) => (o.project ?? null) === project && said(o))
    .slice(-n)
    .map(spoken)
    .join("\n");
}

// The owner's files: kept for the DM or channel line, named to the fast reply (which can't open them, so the message
// always goes on to the full agent), and given to the agent with their paths.
const uploads = (m) => takeUploads(m.files, HQ_FILES, (f, why) => log("FILE skipped", f, why));
const saved = (files) => (files.length ? { files: files.map(({ file, name, size }) => ({ file, name, size })) } : {});
const forFast = (text, files) =>
  files.length ? `${text || "(no text)"}\n\n[${files.length} file(s) attached: ${files.map((f) => f.name).join(", ")}. You can't open them here: say in one sentence that you'll look at them, then end with ${MARK}.]` : text;
const forAgent = (files, dir) => (files.length ? `\n\nAttached files (${files.length}, open them with Read; it reads images and PDFs too):\n${filesNote(files, dir)}` : "");

function fastPrompt(member, projects, where, more = []) {
  const cfg = config();
  const list = projects
    .filter((x) => x.status === "active")
    .map((x) => {
      const c = (s) => x.tasks.filter((t) => t.status === s).length;
      return `- ${x.name} (${x.slug}): ${c("done")}/${x.tasks.length} tasks done, ${c("doing")} in progress, ${c("blocked")} blocked`;
    })
    .join("\n");
  return [
    `You are ${member.name} (${member.role}) at ${cfg.company}, replying to ${cfg.owner.title} (the owner) ${where}. It is ${new Date().toUTCString()}.`,
    ...more,
    `Write in ${cfg.language}: friendly, respectful, short (1-3 sentences), no filler.`,
    "Formatting (the chat renders markdown): when you list 3 or more things, write one opening sentence, a blank line, a '- ' list with one short item per line, a blank line, then one closing sentence. No headings, no tables.",
    `Active project boards:\n${list || "- (none)"}`,
    "You have NO tools here. Greetings, small talk and questions answered by the boards or the conversation so far: answer directly.",
    `If the message asks for work, asks you to check or change something, or needs data that is not above: don't make anything up. Say in one sentence that you are on it, then end your reply with exactly ${MARK} (the full agent will follow up).`,
  ].join("\n\n");
}

// Run the light model and stream its chunks through put(). Returns { text, escalate, ok }, or { blocked } with the
// reason when no provider can answer; `place` is where that reason is shown, once.
async function fastReply({ key, text, history, where, more, id, put, place }) {
  const { listProjects } = await import("./board.mjs");
  mkdirSync(FAST_CWD, { recursive: true });
  const member = team()[key] ?? { name: "Manager", role: "Takes the owner's orders and hands them to the team" };
  const route = manager().route(config().models.chat);
  if (!route.ok) {
    // Which agents this computer has is only known once the engine is up: until then the order waits without a word.
    const now = engineState();
    if ((["ready", "failed"].includes(now.state) || (!LOCAL && !now.state)) && !now.agents?.some((a) => a.state === "checking")) sayOnce(place, route.error);
    return { text: "", escalate: true, ok: false, blocked: route.error, err: route.error };
  }
  // Only Claude Code answers this way. With another agent the message goes straight to the member, who answers in full.
  if (route.driver !== "claudeAgent") return { text: "", escalate: true, ok: true };
  const input = `${history ? `The conversation so far (newest last):\n${history}\n\n` : ""}Newest message from ${config().owner.title}:\n${text}`;
  const env = manager().envFor(route, { ...baseEnv(), DISABLE_AUTOUPDATER: "1" });
  const sysFile = join(FAST_CWD, `${id}.md`);
  writeFileSync(sysFile, fastPrompt(member, listProjects(), where, more));
  const args = ["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--model", route.model,
    "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--tools", "", "--setting-sources", "",
    "--no-session-persistence", ...(route.auto ? ["--effort", "low"] : []), "--system-prompt-file", sysFile];
  const proc = Bun.spawn([...claude(), ...args], { cwd: FAST_CWD, env, windowsHide: true, stdin: new Blob([input]), stdout: "pipe", stderr: "ignore" });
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
  if (ok) forgetNotices();
  return { text: shown, escalate: full.includes(MARK) || !ok, ok };
}

// Who a channel message is for: the agents the web app says it mentions, else any @key in the text, else the team lead.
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
  if (!Object.hasOwn(team(), to) || !team()[to].agent) throw new Error(`invalid recipient: ${to}`);
  if (!CHAT_ID.test(chatId)) throw new Error("invalid chatId");
  const files = uploads(m);
  if (!text && !files.length) throw new Error("empty message");
  const history = chatTail(to, chatId);
  record(to, chatId, { from: "owner", text, ...saved(files) });
  const t0 = Date.now();
  const owner = config().owner.title;
  const place = { chat: { key: to, id: chatId } };
  // Not awaited: other messages are served while the model answers.
  fastReply({ key: to, text: forFast(text, files), history, where: "in a direct message in the team's web app", id: chatId, put: (e) => record(to, chatId, e), place })
    .catch((e) => ({ text: "", escalate: true, ok: false, err: e.message }))
    .then((r) => {
      log("FAST", to, chatId, `${Date.now() - t0}ms`, r.ok ? "ok" : `failed ${r.err ?? ""}`, r.escalate || files.length ? "→ agent" : "answered");
      if (!r.escalate && !files.length) return;
      followRun(to, project, chatId, Date.now()).catch((e) => log("FOLLOW failed", chatId, e.message));
      enqueue({
        target: to,
        kind: "owner",
        from: `${owner} (web chat)`,
        edge: false, // the conversation is already in the DM; the team feed doesn't need a copy
        project,
        hq: place,
        content:
          `Direct message from ${owner} in the web app (chatId ${chatId}):\n"${text}"${forAgent(files)}\n\n` +
          (r.text
            ? `A quick reply was already shown: "${r.text}". Don't repeat that greeting or confirmation; do the work, then send the result with:\n`
            : "They are waiting for an answer in the chat. Reply briefly with:\n") +
          `bun "${ME}" reply ${chatId} "<your reply>"   (add --file <path> to attach a file)\n` +
          "If it is an order for work, confirm in the chat, then handle it as usual (board, lead).",
      });
    });
  log("OK", to, chatId, project ?? "-", JSON.stringify(text.slice(0, 120)), files.length ? `+${files.length} files` : "");
}

function handleChannel(m, text, active) {
  const project = m.project == null ? null : String(m.project);
  if (project !== null && !active.has(project)) throw new Error(`not an active project: ${project}`);
  const to = recipients(m, text);
  if (!to.length) throw new Error("no agent to answer (set config.json lead)");
  const where = channelName(project);
  const files = uploads(m);
  if (!text && !files.length) throw new Error("empty message");
  const history = channelTail(project);
  channelPost({ from: "owner", project, text, to, ...saved(files) });
  const t0 = Date.now();
  const owner = config().owner.title;
  const id = `ch-${project ?? "team"}-${Date.now().toString(36)}`;
  // The first agent it is for answers quickly; when there is work, every agent it is for is woken.
  fastReply({ key: to[0], text: forFast(text, files), history, where: `in the ${where} channel of the team's web app`, id, put: (e) => channelPost({ project, ...e }), place: { project } })
    .catch((e) => ({ text: "", escalate: true, ok: false, err: e.message }))
    .then((r) => {
      log("FAST", to[0], where, `${Date.now() - t0}ms`, r.ok ? "ok" : `failed ${r.err ?? ""}`, r.escalate || files.length ? `→ ${to.join(",")}` : "answered");
      if (!r.escalate && !files.length) return;
      for (const target of to) {
        const others = to.filter((k) => k !== target);
        enqueue({
          target,
          kind: "owner",
          from: `${owner} (web ${where})`,
          edge: false, // the message is already in the channel
          project: project ?? undefined,
          hq: { project },
          content:
            `Message from ${owner} in the ${where} channel of the web app${others.length ? ` (also for ${others.map((k) => `@${k}`).join(", ")})` : ""}:\n"${text}"${forAgent(files)}\n\n` +
            (r.text && target === to[0]
              ? `A quick reply was already shown: "${r.text}". Don't repeat that greeting or confirmation; do the work, then post the result with:\n`
              : "They are waiting for an answer in the channel. Reply there with:\n") +
            `bun "${ME}" post ${project ?? "team"} "<your reply>"   (add --file <path> to attach a file)\n` +
            "If it is an order for work, confirm there, then handle it as usual (board, lead).",
        });
      }
    });
  log("OK", where, to.join(","), JSON.stringify(text.slice(0, 120)), files.length ? `+${files.length} files` : "");
}

// #commands without a Manager session (see commands.mjs): the Manager answers quickly, and hands work to the lead.
async function answerCommands({ text, files, dir, quote, onText, onDone }) {
  const cfg = config();
  const lead = team()[cfg.lead]?.agent ? cfg.lead : null;
  const place = { commands: true };
  const t0 = Date.now();
  const quoted = quote?.text ? `${text}\n\n(In reply to: "${quote.text}")` : text;
  const r = await fastReply({
    key: "manager", text: forFast(quoted, files), history: commandHistory(12), place, id: `cmd-${Date.now().toString(36)}`,
    where: "in #commands, their line to you",
    more: [`You are the owner's one line to the whole team. You don't do the work yourself: orders go to the lead, ${nameOf(cfg.lead)}, who plans them with the team and reports back here.`],
    put: (e) => e.delta !== undefined && onText(e.delta),
  }).catch((e) => ({ text: "", escalate: true, ok: false, err: e.message }));
  await onDone(r.text);
  log("FAST", "manager", "#commands", `${Date.now() - t0}ms`, r.ok ? "ok" : `failed ${r.err ?? ""}`, r.escalate || files.length ? `→ ${lead ?? "nobody"}` : "answered");
  if ((!r.escalate && !files.length) || !lead) return;
  enqueue({
    target: lead,
    kind: "owner",
    from: `${cfg.owner.title} (owner, in #commands)`,
    hq: place,
    content:
      `Message from ${cfg.owner.title} to the Manager in #commands:\n"${quoted}"${forAgent(files, dir)}\n\n` +
      (r.text ? `The Manager already answered: "${r.text}". Don't repeat that.` : "Nobody has answered yet.") +
      ` It may be about any project; if it needs a new one, create it. When you have a result, a question or a short plan, tell them in #commands with:\n` +
      `bun "${ME}" post commands "<your message>"   (add --file <path> to attach a file)`,
  });
}

let enqueue;
let commandHistory = () => "";
async function loop() {
  ({ enqueue } = await import("./agent.mjs"));
  const { listProjects } = await import("./board.mjs");
  const { commandsLoop, fromHq, history } = await import("./commands.mjs");
  commandHistory = history;
  mkdirSync(OUTBOX, { recursive: true });
  if (LOCAL) process.stdin.on("end", () => process.exit(0)).on("error", () => process.exit(0)).resume(); // it ends with local.mjs
  log("chat bridge running");
  commandsLoop({ log, answer: answerCommands }).catch((e) => (log("COMMANDS stopped:", e.stack), process.exit(1))); // the service loop starts it again
  let commands = Promise.resolve();
  const count = { day: "", n: 0 };
  for (;;) {
    // Oldest first: names are random, and messages sent one after another should arrive that way.
    const ready = readdirSync(OUTBOX)
      .filter((f) => f.endsWith(".json"))
      .map((f) => ({ f, t: statSync(join(OUTBOX, f), { throwIfNoEntry: false })?.mtimeMs ?? 0 }))
      .sort((a, b) => a.t - b.t || (a.f < b.f ? -1 : 1));
    for (const { f } of ready) {
      const path = join(OUTBOX, f);
      try {
        if (statSync(path).size > 65_536) throw new Error("file too large");
        const m = JSON.parse(readFileSync(path, "utf8"));
        const text = String(m.text ?? "").trim();
        if ((!text && !(Array.isArray(m.files) && m.files.length)) || text.length > 8000) throw new Error("empty or too long");
        // To the Manager. One at a time and in order, without holding up the rest; it doesn't count for the daily limit.
        if (m.type === "commands") {
          commands = commands.then(() => fromHq(m)).catch((e) => log("REFUSED", f, e.message));
          unlinkSync(path);
          continue;
        }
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
if (cmd === "loop") await loop();
else if (cmd === "reply" || cmd === "post") {
  const key = process.env.CF_AGENT;
  if (!key || !team()[key]) die(`${cmd} is for agents only (CF_AGENT is not set).`);
  const { pos, many } = parseArgs(rest);
  const [where, ...words] = pos;
  const text = words.join(" ").trim().slice(0, 4000);
  const paths = many.file ?? [];
  if (!where || (!text && !paths.length) || paths.includes(true)) die(usage(import.meta.url));
  if (paths.length > 10) die("10 files is the most for one message.");
  const attach = (dir) => {
    const files = paths.map((p) => keepAttachment(p, dir) ?? die(`File ${p} can't be attached (missing, empty, or over 25 MB).`));
    return files.length ? { files } : {};
  };
  if (cmd === "reply") {
    if (!CHAT_ID.test(where)) die(usage(import.meta.url));
    if (!existsSync(chatFile(key, where))) die(`Chat ${where} not found for ${key}.`);
    record(key, where, { from: key, text, ...attach(HQ_FILES) });
    console.log(`OK: reply sent to the chat (${where}).`);
  } else if (where === "commands") {
    commandPost({ from: key, text, ...attach(COMMAND_FILES) });
    console.log("OK: posted in #commands.");
  } else {
    let project = null;
    if (where !== "team") {
      const { listProjects } = await import("./board.mjs");
      if (!SLUG.test(where) || !listProjects().some((x) => x.slug === where)) die(`Project ${where} not found. Use a project slug, "team" for #team-activity or "commands" for #commands.`);
      project = where;
    }
    channelPost({ from: key, project, text, ...attach(HQ_FILES) });
    console.log(`OK: posted in ${channelName(project)}.`);
  }
} else die(usage(import.meta.url));
