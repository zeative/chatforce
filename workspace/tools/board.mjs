#!/usr/bin/env bun
// board.mjs — projects and task boards. One product = one project:
//   ~/projects/<slug>/               git repo + project CLAUDE.md + docs/
//   ~/projects/<slug>/project.json   metadata and tasks (the board's source of truth)
//   a channel #<slug> in the web app; with Discord connected also there, with one pinned board message that is kept up
//   to date
//
// The daemon (tools/agent.mjs) reads project.json: a "todo" task whose dependencies are all "done" is handed
// to its owner right away, in parallel, so nobody has to pass work along by chat.
//
// Usage:
//   new <slug> "<Name>" "<brief>"                       create a project (lead or Manager)
//   list                                                all projects
//   show <slug>                                         the board, with notes
//   add <slug> <owner> "<title>" [--deps 1,2] [--desc "..."] [--check "<command>"]
//   add-many <slug> <file.json>                         [{owner,title,desc,deps:[1],check}] in one go (ids in order)
//   check <slug> <id> "<command>"                       what has to pass before the task counts as done (lead or Manager)
//   done <slug> <id> "<technical note>" [--summary "<1-2 plain sentences>"] [--files a,b]
//   block <slug> <id> "<what you need>" [--to <key>]    wake whoever can help (not for waiting on other tasks)
//   deps <slug> <id> <id1,id2>                          make a task wait for others (starts when they are done)
//   unblock <slug> <id> "<answer or decision>"          the task runs again
//   reopen <slug> <id> "<reason>"                       reopen a finished task (a bug found by QA, say)
//   assign <slug> <id> <owner>                          give a task to someone else
//   close <slug> "<summary>"                            the project is finished

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, rmdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { TOOLS, PROJECTS, config, team, parseArgs, die, usage, readJson, discord as discordOn } from "./lib.mjs";
import { BUN, replaceFile } from "./os.mjs";
import { hideBoard } from "./code.mjs";

export { PROJECTS };
const DISCORD = join(TOOLS, "discord.mjs");
const projFile = (slug) => join(PROJECTS, slug, "project.json");

// Agents can edit project.json by hand, so what comes back always has the shape the rest counts on: the folder is the
// slug, a task is an object, and its title, note and lists are what they should be. Anything else in there is kept.
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v) => (typeof v === "string" ? v : v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
const items = (v) => (Array.isArray(v) ? v : []);
export function loadProject(slug) {
  if (typeof slug !== "string" || !/^[A-Za-z0-9][\w.-]*$/.test(slug)) return null;
  const p = readJson(projFile(slug), null);
  if (!isObj(p) || typeof p.slug !== "string") return null; // other tools have a file of this name too
  const tasks = items(p.tasks).filter((t) => isObj(t) && ["string", "number"].includes(typeof t.id));
  return {
    ...p, slug, name: text(p.name) || slug, channel: text(p.channel) || null, boardMessage: text(p.boardMessage) || null,
    tasks: tasks.map((t) => ({ ...t, owner: text(t.owner), title: text(t.title) || "(untitled)", desc: text(t.desc), note: text(t.note), deps: items(t.deps), files: items(t.files).map(text) })),
  };
}

export function listProjects() {
  if (!existsSync(PROJECTS)) return [];
  return readdirSync(PROJECTS)
    .map(loadProject)
    .filter(Boolean);
}

// Change project.json atomically: several agents may update the same board at once.
export function updateProject(slug, fn) {
  const lock = `${projFile(slug)}.lock`;
  for (let i = 0; ; i++) {
    try {
      mkdirSync(lock);
      break;
    } catch {
      if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > 15000) rmdirSync(lock);
      if (i > 200) throw new Error("project.json stayed locked for too long");
      Bun.sleepSync(50);
    }
  }
  try {
    const p = loadProject(slug);
    if (!p) throw new Error(`Project "${slug}" does not exist.`);
    const out = fn(p);
    writeFileSync(`${projFile(slug)}.tmp`, JSON.stringify(p, null, 2) + "\n");
    replaceFile(`${projFile(slug)}.tmp`, projFile(slug));
    return out;
  } finally {
    rmdirSync(lock);
  }
}

// A task can say what proves it: a command that is run in the project's folder when its owner reports it done. The next
// tasks only start on work that passed. Returns null, or what the command printed.
const CHECK_MS = 10 * 60_000;
const CHECK_TRIES = 3; // then it is for the lead
function failedCheck(p, t) {
  if (!t.check) return null;
  const r = spawnSync(t.check, { cwd: join(PROJECTS, p.slug), shell: true, encoding: "utf8", timeout: CHECK_MS, maxBuffer: 32e6, windowsHide: true });
  if (r.status === 0) return null;
  const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.trim().split("\n").slice(-60).join("\n");
  return `${r.signal ? `It didn't finish in ${CHECK_MS / 60_000} minutes.` : `It ended with ${r.status ?? r.error?.message}.`}\n${out}`;
}

export const depsDone = (p, t) => t.deps.every((d) => p.tasks.find((x) => x.id === d)?.status === "done");

// ---------- Discord ----------

// Runs tools/discord.mjs. Without Discord, "say" there writes to the web app's channels instead, and the rest has
// nothing to do.
function discord(args, asAgent) {
  if (!discordOn() && args[0] !== "say") return "";
  const env = { ...process.env };
  if (asAgent) env.CF_AGENT = asAgent;
  else delete env.CF_AGENT;
  const r = spawnSync(BUN, [DISCORD, ...args], { env, encoding: "utf8" });
  if (r.status !== 0) console.error(`(discord: ${(r.stderr || r.stdout).trim()})`);
  return r.stdout ?? "";
}

// The first sentence or two of a technical note (about 240 characters), for announcements.
function shortNote(note) {
  const n = String(note).replace(/\s+/g, " ").trim();
  if (n.length <= 240) return n;
  const cut = n.slice(0, 240);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  return (end > 80 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "") + "…").trim();
}

// Discord has nothing but the text to tell messages apart by; Chatforce shows a task's state itself.
const sign = (emoji) => (discordOn() ? `${emoji} ` : "");
function announce(p, who, text) {
  discord(["say", who, text, "--channel", p.channel ?? p.slug], who);
}

export function renderBoard(p) {
  const members = team();
  const done = p.tasks.filter((t) => t.status === "done").length;
  const icon = (t) => (t.status === "done" ? "✅" : t.status === "doing" ? "🔄" : t.status === "blocked" ? "🚫" : depsDone(p, t) ? "📥" : "⏳");
  const lines = p.tasks.map((t) => {
    const who = members[t.owner]?.name ?? t.owner;
    const wait = t.status === "todo" && !depsDone(p, t) ? ` · waiting for #${t.deps.join(", #")}` : "";
    const extra = t.status === "blocked" ? ` · needs: ${t.note}` : "";
    return `${icon(t)} **#${t.id}** ${who} · ${t.title}${wait}${extra}`;
  });
  const head = `📋 **${p.name} board** · ${p.status === "closed" ? "🏁 finished" : `${done}/${p.tasks.length} tasks done`} · <t:${Math.floor(Date.now() / 1000)}:t>`;
  const legend = "\n-# ✅ done · 🔄 in progress · 📥 ready · ⏳ waiting for another task · 🚫 blocked";
  let body = [head, "", ...(lines.length ? lines : ["_(no tasks yet, the lead is planning)_"])].join("\n");
  if (body.length > 1900) body = body.slice(0, 1900) + "\n…";
  return body + legend;
}

export function refreshBoard(slug) {
  const p = loadProject(slug);
  if (!p?.channel || !p.boardMessage) return;
  discord(["edit-say", "manager", p.channel, p.boardMessage, renderBoard(p)]);
}

// ---------- commands ----------

function cmdNew(slug, name, brief) {
  const cfg = config();
  const me = process.env.CF_AGENT;
  if (me && me !== cfg.lead) die("New projects are created by the lead or the Manager.");
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug ?? "") || !name) die('Usage: new <lowercase-slug> "<Name>" "<brief>"');
  const dir = join(PROJECTS, slug);
  if (existsSync(projFile(slug))) die(`Project ${slug} already exists.`);
  for (const d of ["docs/api", "docs/spec", "docs/design", "docs/decisions"]) mkdirSync(join(dir, d), { recursive: true });

  const out = discord(["create", "text", slug, "--parent", cfg.channels.projects, "--topic", `${name}: ${(brief ?? "").slice(0, 900)}`, "--reason", `New project: ${name}`]);
  const channel = out.match(/\((\d+)\)/)?.[1] ?? null;

  writeFileSync(join(dir, "docs/brief.md"), `# ${name}\n\n${brief ?? "(brief to follow)"}\n`);
  writeFileSync(
    join(dir, "docs/STATE.md"),
    `# STATE: ${name}\n\nA short map of the project for every agent. **Read this before exploring the repo.** The lead keeps it under ~150 lines;\nanyone may add 1-3 lines when they find something important.\n\n## Architecture and URLs\n(filled in by the lead at kickoff)\n\n## Key files and owners\n\n## Commands\n\n## Recent decisions\n\n## In progress (parallel tasks and file ownership)\n`,
  );
  writeFileSync(
    join(dir, "CLAUDE.md"),
    `# ${name}

${cfg.company} project \`${slug}\`. Channel: ${channel ?? slug}.
Task board: \`bun ${join(TOOLS, "board.mjs")} show ${slug}\`

## Layout
- **\`docs/STATE.md\` is the project map: read it first** · \`docs/brief.md\` the request · \`docs/plan.md\` plan and stack (lead)
- \`docs/spec/\` feature specs · \`docs/design/\` mockups and design system
- \`docs/api/\` **API contracts, the source of truth between frontend and backend** · \`docs/decisions/\` short decision records
- \`frontend/\` · \`backend/\` · \`infra/\` · \`tests/\`

## Conventions
- Read the relevant docs before asking a teammate. Write the contract or spec first, then build.
- Small, clear commits. \`git add\` only your own files (never \`git add -A\`).
- Stack and code rules: set in \`docs/plan.md\` at kickoff.
`,
  );
  const project = { slug, name, channel, boardMessage: null, status: "active", created: new Date().toISOString(), wrapNotified: false, tasks: [] };
  writeFileSync(projFile(slug), JSON.stringify(project, null, 2) + "\n");
  writeFileSync(join(dir, ".gitignore"), "project.json.lock\nnode_modules/\n.env\n");

  const git = (...a) => spawnSync("git", ["-C", dir, ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  hideBoard(dir); // it changes with every task, which is no part of the project's history
  git("add", "-A");
  git("-c", "user.name=Manager", "-c", "user.email=manager@chatforce.local", "commit", "-q", "-m", `Start project ${name}`);

  if (channel) {
    const sent = discord(["say", "manager", renderBoard(project), "--channel", channel, "--no-hq"]); // the web app has its own Tasks tab
    const id = sent.match(/message (\d+)/)?.[1];
    if (id) {
      updateProject(slug, (p) => (p.boardMessage = id));
      discord(["pin", channel, id]);
    }
  }
  console.log(`OK: project ${slug} created · folder ${dir} · channel ${channel ?? slug}`);
}

function addTasks(slug, items, by) {
  const members = team();
  const added = updateProject(slug, (p) => {
    if (p.status === "closed") p.status = "active";
    p.wrapNotified = false;
    const res = [];
    for (const it of items) {
      if (!members[it.owner]?.agent) throw new Error(`Owner "${it.owner}" is not an agent (see team.json).`);
      const id = Math.max(0, ...p.tasks.map((t) => Number(t.id) || 0)) + 1;
      const deps = (it.deps ?? []).map(Number);
      for (const d of deps) if (!p.tasks.find((t) => t.id === d)) throw new Error(`Dependency #${d} does not exist.`);
      p.tasks.push({ id, owner: it.owner, title: it.title, desc: it.desc ?? "", deps, status: "todo", note: "", files: [], by, ...(typeof it.check === "string" && it.check.trim() ? { check: it.check.trim() } : {}), updated: new Date().toISOString() });
      res.push(id);
    }
    return res;
  });
  refreshBoard(slug);
  console.log(`OK: added task #${added.join(", #")}`);
}

function setStatus(slug, id, status, note, extra = {}) {
  const t = updateProject(slug, (p) => {
    const t = p.tasks.find((x) => x.id === Number(id));
    if (!t) throw new Error(`Task #${id} does not exist in ${slug}.`);
    t.status = status;
    if (note) t.note = note;
    Object.assign(t, extra, { updated: new Date().toISOString() });
    if (status !== "done") p.wrapNotified = false;
    return { ...t };
  });
  refreshBoard(slug);
  return t;
}

if (import.meta.main) {
  const { pos, flags } = parseArgs(process.argv.slice(2));
  const [cmd, slug, ...rest] = pos;
  const me = process.env.CF_AGENT || "manager";
  const need = (p) => p ?? die(`Project "${slug}" does not exist. See: bun tools/board.mjs list`);
  try {
    if (cmd === "new") cmdNew(slug, rest[0], rest[1]);
    else if (cmd === "list") {
      for (const p of listProjects()) {
        const d = p.tasks.filter((t) => t.status === "done").length;
        console.log(`${p.slug.padEnd(20)} ${p.status.padEnd(7)} ${d}/${p.tasks.length} tasks · ${p.name}`);
      }
    } else if (cmd === "show") {
      const p = need(loadProject(slug));
      console.log(renderBoard(p).replace(/\*\*/g, "").replace(/<t:\d+:t>/, new Date().toISOString().slice(11, 16) + " UTC"));
      for (const t of p.tasks.filter((t) => t.check && t.status !== "done")) console.log(`  #${t.id} counts as done when this passes: ${t.check}`);
      for (const t of p.tasks.filter((t) => t.note || t.files.length)) console.log(`  #${t.id}: ${t.note}${t.files.length ? ` · files: ${t.files.join(", ")}` : ""}`);
    } else if (cmd === "add") {
      need(loadProject(slug));
      const [owner, title] = rest;
      if (!owner || !title) die('Usage: add <slug> <owner> "<title>" [--deps 1,2] [--desc "..."]');
      const deps = typeof flags.deps === "string" ? flags.deps.split(",").filter(Boolean) : [];
      addTasks(slug, [{ owner, title, desc: typeof flags.desc === "string" ? flags.desc : "", deps, check: flags.check }], me);
    } else if (cmd === "add-many") {
      need(loadProject(slug));
      addTasks(slug, JSON.parse(readFileSync(rest[0], "utf8")), me);
    } else if (cmd === "check") {
      const p = need(loadProject(slug));
      const [id, command] = rest;
      if (!id || !command) die('Usage: check <slug> <id> "<command>"');
      if (![config().lead, "manager"].includes(me)) die("The lead decides what proves a task. Tell them if the check is wrong.");
      const t = setStatus(slug, id, p.tasks.find((x) => x.id === Number(id))?.status, null, { check: command, failed: 0 });
      console.log(`OK: #${t.id} counts as done when this passes: ${command}`);
    } else if (cmd === "done") {
      const p = need(loadProject(slug));
      const [id, note] = rest;
      const task = p.tasks.find((x) => x.id === Number(id));
      const why = task && failedCheck(p, task);
      if (why) {
        const n = (Number(task.failed) || 0) + 1;
        setStatus(slug, id, task.status, null, { failed: n });
        die(
          `NOT DONE: the check of #${id} failed (${n} of ${CHECK_TRIES}).\n$ ${task.check}\n${why}\n\n` +
            (n < CHECK_TRIES ? "Fix the work, not the check, then report it done again." : `Three tries are enough. Say what you tried and what is in the way: bun ${join(TOOLS, "board.mjs")} block ${slug} ${id} "<...>" --to ${config().lead}`),
        );
      }
      const files = typeof flags.files === "string" ? flags.files.split(",").map((s) => s.trim()) : [];
      const summary = typeof flags.summary === "string" && flags.summary.trim() ? flags.summary.trim() : "";
      const t = setStatus(slug, id, "done", note ?? "", { files, nudged: false, ...(summary ? { summary } : {}) });
      // The channel is read by people: post the plain summary, keep the full technical note on the board.
      announce(p, t.owner, `${sign("✅")}**#${t.id} ${t.title}** done\n${summary || shortNote(note ?? "")}`);
      console.log(`OK: #${id} done. Tasks waiting for it start automatically.`);
    } else if (cmd === "block") {
      const p = need(loadProject(slug));
      const [id, note] = rest;
      if (!note) die('Usage: block <slug> <id> "<what you need>" [--to <key>]');
      // "block" is for decisions, access or help from someone else. Waiting for another task is what deps is for.
      const waitIds = [...note.matchAll(/#(\d+)/g)].map((m) => Number(m[1])).filter((n) => n !== Number(id));
      const waiting = /\b(wait|waiting|after|once|until)\b/i.test(note) && /\b(done|finished|ready|merged|lands?)\b/i.test(note);
      if (waitIds.length && waiting && !flags.force)
        die(
          `REFUSED: don't "block" just to wait for another task (${waitIds.map((n) => `#${n}`).join(", ")}). Use a dependency:\n  bun ${join(TOOLS, "board.mjs")} deps ${slug} ${id} ${waitIds.join(",")}\n` +
            "The task starts by itself once those are done. If you really need a decision, access or someone else's work, say that plainly (or add --force).",
        );
      const to = typeof flags.to === "string" ? flags.to : config().lead;
      const t = setStatus(slug, id, "blocked", note, { needs: to });
      announce(p, t.owner, `${sign("🚫")}**#${t.id} ${t.title}** is blocked, needs ${team()[to]?.name ?? to}: ${note}`);
      const { enqueue } = await import("./agent.mjs");
      enqueue({
        target: to,
        kind: "agent",
        fromKey: t.owner,
        from: team()[t.owner]?.name ?? t.owner,
        channel: p.channel ?? slug,
        project: slug,
        content: `Task #${t.id} "${t.title}" (${t.owner}) is blocked: ${note}\nHelp resolve it, then run: bun ${join(TOOLS, "board.mjs")} unblock ${slug} ${t.id} "<answer or decision>"`,
      });
      console.log(`OK: #${id} blocked, ${to} will be woken.`);
    } else if (cmd === "deps") {
      const [id, list] = rest;
      if (!id || !list) die("Usage: deps <slug> <id> <id1,id2,...>");
      const ids = list.split(",").map((x) => Number(x.trim())).filter(Boolean);
      let t;
      updateProject(slug, (p) => {
        t = p.tasks.find((x) => x.id === Number(id));
        if (!t) throw new Error(`Task #${id} does not exist.`);
        const missing = ids.filter((d) => !p.tasks.some((x) => x.id === d));
        if (missing.length) throw new Error(`Unknown dependencies: ${missing.map((d) => `#${d}`).join(", ")}`);
        t.deps = ids;
        if (t.status === "blocked") t.status = "todo";
      });
      refreshBoard(slug);
      console.log(`OK: #${id} waits for ${ids.map((d) => `#${d}`).join(", ")} (status ${t.status}).`);
    } else if (cmd === "unblock" || cmd === "reopen") {
      const p = need(loadProject(slug));
      const [id, note] = rest;
      if (!note) die(`Usage: ${cmd} <slug> <id> "<note>"`);
      const t = setStatus(slug, id, "todo", `${cmd === "reopen" ? "Reopened" : "Answer"} from ${me}: ${note}`, { nudged: false, failed: 0, needs: undefined });
      announce(p, me, `${sign("↩️")}**#${t.id} ${t.title}** ${cmd === "reopen" ? "reopened" : "continues"}: ${note}`);
      console.log(`OK: #${id} is back in ${t.owner}'s queue.`);
    } else if (cmd === "assign") {
      need(loadProject(slug));
      const [id, owner] = rest;
      if (!id || !owner) die("Usage: assign <slug> <id> <owner>");
      if (!team()[owner]?.agent) die(`"${owner}" is not an agent (see team.json).`);
      let t;
      updateProject(slug, (x) => {
        t = x.tasks.find((y) => y.id === Number(id));
        if (!t) throw new Error(`Task #${id} does not exist.`);
        if (t.status === "doing" || t.status === "done") throw new Error(`Task #${id} is ${t.status}; it stays with ${t.owner}.`);
        Object.assign(t, { owner, nudged: false, updated: new Date().toISOString() });
      });
      refreshBoard(slug);
      console.log(`OK: #${id} now belongs to ${owner} (status ${t.status}).`);
    } else if (cmd === "close") {
      const p = need(loadProject(slug));
      updateProject(slug, (x) => (x.status = "closed"));
      refreshBoard(slug);
      if (rest[0]) {
        announce(p, me, `${sign("🏁")}Project finished: ${rest[0]}`);
        discord(["say", me, `${sign("🏁")}**${p.name}** is finished: ${rest[0]}`, "--channel", config().channels.reports], me);
      }
      console.log(`OK: project ${slug} closed.`);
    } else console.log(usage(import.meta.url));
  } catch (e) {
    die(`FAILED: ${e.message}`);
  }
}
