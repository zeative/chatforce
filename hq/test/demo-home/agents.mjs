#!/usr/bin/env node
// Plays the agent server for a demo home made by make.mjs: rewrites the settings snapshot every few seconds, applies the
// changes the web app writes to the outbox the way the real server answers them, and answers chat messages.
//
//   node agents.mjs <folder> <outbox> [--v2 | --v1 | --empty] [--delay 700] [--manage <path to workspace/tools/manage.mjs>]
//
// For testing failures: a key that contains "bad" is refused, and `--delay` makes every change take that long. With
// `--manage` the real server's own code applies the changes to the demo home (tests of a key still answer from here).
import { readFileSync, writeFileSync, renameSync, readdirSync, unlinkSync, mkdirSync, existsSync, appendFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { OPS, CAN, snapshot } from "./make.mjs";

const [home, outbox] = process.argv.slice(2);
const flag = (n, d) => (process.argv.includes(`--${n}`) ? process.argv[process.argv.indexOf(`--${n}`) + 1] : d);
const kind = ["v1", "empty"].find((k) => process.argv.includes(`--${k}`)) || "v2";
const delay = Number(flag("delay", 700));
if (!home || !outbox) throw new Error("Usage: node agents.mjs <folder> <outbox> [--v1 | --empty] [--delay ms]");
const LEGACY = ["secret.set", "secret.delete", "account.use", "account.order", "account.label", "model.member", "model.project", "runtime.set", "runs.pause", "runs.resume", "content.pause", "content.resume", "voice.set", "service.restart", "service.stop", "service.start", "manager.restart", "servers.check"];

const SNAP = join(home, "agents", "_settings.json");
const TEAM = join(home, "workspace", "team.json");
const CONFIG = join(home, "workspace", "config.json");
const SECRETS = join(home, ".config", kind === "v1" ? "zlabs" : "chatforce", "secrets.env");
const INBOX = join(outbox, "settings");
const read = (f, d) => {
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return d;
  }
};
function write(f, v) {
  writeFileSync(`${f}.tmp`, `${JSON.stringify(v, null, 2)}\n`);
  renameSync(`${f}.tmp`, f);
}
mkdirSync(INBOX, { recursive: true });
let snap = read(SNAP, null) || snapshot(kind);
const save = () => write(SNAP, { ...snap, at: new Date().toISOString() });

const secrets = () => (existsSync(SECRETS) ? Object.fromEntries(readFileSync(SECRETS, "utf8").split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])) : {});
function keep(add, drop = []) {
  const s = { ...secrets(), ...add };
  for (const k of drop) delete s[k];
  mkdirSync(join(SECRETS, ".."), { recursive: true });
  writeFileSync(SECRETS, Object.entries(s).map(([k, v]) => `${k}=${v}\n`).join(""), { mode: 0o600 });
  refresh();
}
const NEEDS = new Map(); // "provider:id" | "tool:id" → secret names it uses
// The server names a custom entry's key after the entry: CUSTOM_API_KEY of "acme" is ACME_API_KEY.
const ownKeys = (id, v) => JSON.parse(JSON.stringify(v ?? {}).replace(/CUSTOM_((?:API|TOOL)_KEY)/g, `${id.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_$1`));
const refs = (v) => [...JSON.stringify(v ?? "").matchAll(/\$\{(\w+)\}/g)].map((m) => m[1]);
function refresh() {
  const have = secrets();
  for (const [list, k] of [[snap.providers, "provider"], [snap.tools?.mcp, "tool"]])
    for (const x of list ?? []) x.missing = [...new Set([...(NEEDS.get(`${k}:${x.id}`) ?? x.missing ?? [])])].filter((n) => !have[n]);
  if (snap.claude && snap.claude.login !== "account") snap.claude.login = have.ANTHROPIC_API_KEY ? "key" : null;
  if (snap.providers) snap.models = ["opus", "sonnet", "haiku", ...snap.providers.flatMap((p) => p.models.map((m) => `${p.id}/${m.id}`))];
}
// What only this one used goes with it, as on the real server.
function dropKeys(k) {
  const gone = NEEDS.get(k) ?? [];
  NEEDS.delete(k);
  const used = new Set([...NEEDS.values()].flat());
  keep({}, gone.filter((n) => !used.has(n)));
}
const slug = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const free = (id, taken) => {
  let x = id || "item", n = 2;
  while (taken.has(x)) x = `${id}-${n++}`;
  return x;
};
const find = (list, id, what) => list.find((x) => x.id === id) ?? fail(`That ${what} is gone.`);
const fail = (m) => {
  throw new Error(m);
};
const probe = (x) => {
  const v = Object.values(secrets());
  if (x.missing.length) return { ok: false, at: new Date().toISOString(), ms: null, error: `${x.missing[0]} isn't set.` };
  if ((NEEDS.get(`provider:${x.id}`) ?? NEEDS.get(`tool:${x.id}`) ?? []).some((n) => /bad/.test(secrets()[n] ?? "")) || !v) return { ok: false, at: new Date().toISOString(), ms: null, error: `${x.name} refused the key.` };
  return { ok: true, at: new Date().toISOString(), ms: 180 + (x.name.length * 17) % 240, error: null };
};
const config = (f) => write(CONFIG, f(read(CONFIG, {})));
const team = (f) => write(TEAM, f(read(TEAM, {})));

const DO = {
  "secret.set": (a) => (keep({ [a.name]: a.value }), "Saved."),
  "secret.delete": (a) => (keep({}, [a.name]), "Removed."),
  "provider.save"(a) {
    if (Object.values(a.secrets ?? {}).some((v) => /bad/.test(v))) fail(`${a.name} refused the key.`);
    const id = a.id ?? free(slug(a.name), new Set(snap.providers.map((p) => p.id)));
    const p = snap.providers.find((x) => x.id === id) ?? snap.providers[snap.providers.push({ id }) - 1];
    const env = ownKeys(id, a.env);
    Object.assign(p, { catalog: a.catalog ?? null, name: a.name, base: env.ANTHROPIC_BASE_URL ?? null, env, models: a.models, missing: [], test: null });
    NEEDS.set(`provider:${id}`, refs(env));
    keep(ownKeys(id, a.secrets));
    return a.id ? "Saved." : `${a.name} added.`;
  },
  "provider.delete": (a) => ((snap.providers = snap.providers.filter((p) => p.id !== a.id)), dropKeys(`provider:${a.id}`), "Removed."),
  "provider.test"(a) {
    const p = find(snap.providers, a.id, "provider");
    p.test = probe(p);
    return p.test.ok ? `Works, ${p.test.ms} ms` : fail(p.test.error);
  },
  "tool.save"(a) {
    if (Object.values(a.secrets ?? {}).some((v) => /bad/.test(v))) fail(`${a.name} refused the key.`);
    const id = a.id ?? free(slug(a.name), new Set(snap.tools.mcp.map((t) => t.id)));
    const t = snap.tools.mcp.find((x) => x.id === id) ?? snap.tools.mcp[snap.tools.mcp.push({ id, off: false }) - 1];
    Object.assign(t, { catalog: a.catalog ?? null, name: a.name, type: a.server.type, target: a.server.url ?? [a.server.command, ...(a.server.args ?? [])].join(" "), fields: a.fields ?? {}, access: a.access, missing: [], test: null });
    NEEDS.set(`tool:${id}`, refs(ownKeys(id, a.server)));
    keep(ownKeys(id, a.secrets));
    return a.id ? "Saved." : `${a.name} added.`;
  },
  "tool.toggle": (a) => ((find(snap.tools.mcp, a.id, "tool").off = !a.on), a.on ? "On." : "Off."),
  "tool.access": (a) => ((find(snap.tools.mcp, a.id, "tool").access = a.access), "Saved."),
  "tool.delete": (a) => ((snap.tools.mcp = snap.tools.mcp.filter((t) => t.id !== a.id)), dropKeys(`tool:${a.id}`), "Removed."),
  "tool.test"(a) {
    const t = find(snap.tools.mcp, a.id, "tool");
    t.test = probe(t);
    return t.test.ok ? "Works, 26 tools" : fail(t.test.error);
  },
  "skill.save"(a) {
    const id = a.id ?? slug(a.name);
    if (!a.id && snap.tools.skills.some((k) => k.id === id)) fail(`There's already a skill called ${id}.`);
    mkdirSync(join(home, ".claude", "skills", id), { recursive: true });
    writeFileSync(join(home, ".claude", "skills", id, "SKILL.md"), `---\nname: ${a.name}\ndescription: ${a.about}\n---\n\n${a.body}\n`);
    if (!snap.tools.skills.some((k) => k.id === id)) snap.tools.skills.push({ id, name: a.name, off: false, own: true });
    return "Saved.";
  },
  "skill.import"(a) {
    const id = slug(a.url.split("/").pop());
    if (/missing/.test(a.url)) fail("There's no SKILL.md at that address.");
    snap.tools.skills.push({ id, name: id, off: false, own: true });
    return `${id} added.`;
  },
  "skill.toggle": (a) => ((find(snap.tools.skills, a.id, "skill").off = !a.on), a.on ? "On." : "Off."),
  "skill.delete": (a) => ((snap.tools.skills = snap.tools.skills.filter((k) => k.id !== a.id)), rmSync(join(home, ".claude", "skills", slug(a.id)), { recursive: true, force: true }), "Deleted."),
  "member.save"(a) {
    const all = read(TEAM, {});
    const key = a.key ?? free(slug(a.name), new Set(Object.keys(all)));
    team((t) => ({ ...t, [key]: { ...t[key], name: `${a.name} ${a.emoji ?? ""}`.trim(), agent: true, role: a.role, instructions: a.instructions, model: a.model || undefined, tools: a.tools, heavy: a.heavy || undefined } }));
    mkdirSync(join(home, "agents", key), { recursive: true });
    return a.key ? "Saved." : `${a.name} joined the team.`;
  },
  "member.remove": (a) => (a.key === (read(CONFIG, {}).lead ?? "ceo") ? fail("The lead can't be removed.") : (team((t) => ({ ...t, [a.key]: { ...t[a.key], agent: false, firedAt: new Date().toISOString() } })), "Removed from the team.")),
  "member.restore": (a) => (team((t) => (delete t[a.key].firedAt, (t[a.key].agent = true), t)), "Back on the team."),
  "company.set": (a) => (config((c) => (a.field === "name" ? { ...c, company: a.value } : a.field === "owner" ? { ...c, owner: { ...c.owner, title: a.value } } : { ...c, [a.field]: a.value })), snap.company && (snap.company[a.field] = a.value), "Saved."),
  "discord.connect": (a) => (/bad/.test(a.token) ? fail("Discord refused the bot token.") : ((snap.discord = { state: "on", server: "Kite Labs", bot: "Kite Bot", error: null }), "Discord is connected.")),
  "discord.disconnect": () => ((snap.discord = { state: "off", server: null, bot: null, error: null }), "Discord is disconnected."),
  "github.connect": (a) => (/bad/.test(a.token) ? fail("GitHub refused the token.") : (keep({ GITHUB_PERSONAL_ACCESS_TOKEN: a.token }), (snap.github = { ok: true, account: "kitelabs-bot", scopes: "repo, read:org" }), "GitHub is connected.")),
  "model.member": (a) => (team((t) => ((a.model ? (t[a.key].model = a.model) : delete t[a.key].model), t)), "Saved."),
  "model.project"(a) {
    const f = join(home, "agents", "project-models.json");
    const m = read(f, {});
    if (a.model) m[a.slug] = a.model;
    else delete m[a.slug];
    write(f, m);
    return "Saved.";
  },
  "runtime.set": (a) => (a.value == null ? delete snap.runtime.set[a.field] : (snap.runtime.set[a.field] = a.value), "Saved."),
  "runs.pause": () => ((snap.paused = true), "Runs are paused."),
  "runs.resume": () => ((snap.paused = false), "Runs are back on."),
  "run.answer": ({ id, ok }) => {
    const file = join(home, "agents", "_asks.json");
    const all = read(file, []);
    if (!all.some((a) => a.id === id)) throw new Error("That was answered already, or the run is over.");
    write(file, all.filter((a) => a.id !== id));
    return ok == null ? "Answered." : ok ? "Allowed." : "Declined.";
  },
  "content.pause": () => ((snap.contentPaused = true), "Paused."),
  "content.resume": () => ((snap.contentPaused = false), "Resumed."),
  "service.restart": (a) => ((snap.services.find((s) => s.name === a.name).status = "online"), `${a.name} restarted.`),
  "service.start": (a) => ((snap.services.find((s) => s.name === a.name).status = "online"), `${a.name} started.`),
  "service.stop": (a) => ((snap.services.find((s) => s.name === a.name).status = "stopped"), `${a.name} stopped.`),
  "manager.restart": () => "The Manager restarted.",
};

// The real thing, on the demo's files.
const manage = flag("manage", null);
let real = null;
if (manage) {
  const { createManager } = await import(manage);
  const answer = async (url, o) => new Response(JSON.stringify(/bad/.test(JSON.stringify(o?.headers ?? {})) ? { error: { message: "invalid key" } } : { type: "message", content: [{ type: "text", text: "OK" }] }), { status: /bad/.test(JSON.stringify(o?.headers ?? {})) ? 401 : 200 });
  real = createManager({ home, workspace: join(home, "workspace"), agents: join(home, "agents"), fetch: answer });
  const { providers, tools } = snap;
  for (const p of providers ?? []) await real.ops["provider.save"]({ catalog: p.catalog, name: p.name, env: p.env, models: p.models, secrets: {} }).catch((e) => console.error(p.name, e.message));
  const SERVER = {
    github: { type: "http", url: "https://api.githubcopilot.com/mcp/", headers: { Authorization: "Bearer ${GITHUB_PERSONAL_ACCESS_TOKEN}" } },
    figma: { type: "stdio", command: "bunx", args: ["figma-developer-mcp@0.13.3", "--stdio", "--no-telemetry"], env: { FIGMA_API_KEY: "${FIGMA_API_KEY}" } },
    sentry: { type: "stdio", command: "bunx", args: ["@sentry/mcp-server@4.9.0"], env: { SENTRY_AUTH_TOKEN: "${SENTRY_AUTH_TOKEN}" } },
  };
  for (const t of tools?.mcp ?? []) await real.ops["tool.save"]({ catalog: t.catalog, name: t.name, access: t.access, server: SERVER[t.id] ?? { type: "http", url: t.target }, fields: t.fields, secrets: {} }).catch((e) => console.error(t.name, e.message));
  const { claude: _, ...now } = real.snapshot();
  Object.assign(snap, now);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function jobs() {
  for (const f of readdirSync(INBOX).filter((x) => /^[0-9a-f-]{36}\.json$/.test(x))) {
    const j = read(join(INBOX, f), null);
    unlinkSync(join(INBOX, f));
    if (!j) continue;
    await wait(delay);
    const done = { id: j.id, op: j.op, target: String(j.args?.name ?? j.args?.id ?? j.args?.key ?? j.args?.field ?? "").slice(0, 64), at: new Date().toISOString() };
    try {
      if (!(snap.ops ?? LEGACY).includes(j.op)) fail("This server doesn't know that change.");
      const own = real && Object.hasOwn(real.ops, j.op) ? real.ops[j.op] : DO[j.op] ?? (() => "Saved.");
      snap.jobs.push({ ...done, ok: true, message: await own(j.args ?? {}) });
      if (real) {
        const { claude: _, ...now } = real.snapshot();
        Object.assign(snap, now);
      }
    } catch (e) {
      snap.jobs.push({ ...done, ok: false, error: e.message });
    }
    snap.jobs = snap.jobs.slice(-40);
    save();
  }
}
// `claude auth login` in the container leaves this file behind: `touch <folder>/.claude/.credentials.json` signs in.
function signIn() {
  if (!snap.claude || snap.claude.login === "account" || !existsSync(join(home, ".claude", ".credentials.json"))) return;
  snap.claude.login = "account";
  save();
}
let sent = 0;
async function messages() {
  for (const f of readdirSync(outbox).filter((x) => x.endsWith(".json"))) {
    const m = read(join(outbox, f), null);
    unlinkSync(join(outbox, f));
    if (!m) continue;
    const at = () => new Date().toISOString();
    // Files wait next to the message; the web app reads them from the agents' home.
    const files = (m.files ?? []).map(({ file, name }) => {
      const dir = join(home, "agents", m.type === "commands" ? "_commands-files" : "_hq-files");
      mkdirSync(dir, { recursive: true });
      const buf = readFileSync(join(outbox, "att", file));
      writeFileSync(join(dir, file), buf);
      return { file, name, size: buf.length, ...(/\.(png|jpe?g|gif|webp)$/.test(file) ? { type: "image" } : {}) };
    });
    const has = files.length ? { files } : {};
    const post = (e) => appendFileSync(join(home, "agents", "_channel.jsonl"), `${JSON.stringify({ at: at(), ...e })}\n`);
    if (m.type === "commands") {
      const C = join(home, "agents", "_commands.json");
      const add = (e, state) => {
        const c = read(C, { messages: [] });
        c.messages.push({ id: String(1400000000000000000n + BigInt(Date.now()) + BigInt(sent++)), at: at(), ...e });
        write(C, { ...c, at: at(), sync: { ok: true }, manager: { state, since: at() } });
      };
      add({ from: "owner", via: "hq", text: m.text, ...has }, "busy");
      await wait(1500);
      add({ from: "manager", text: "On it. I'll hand this to the CEO and report back here." }, "idle");
    } else if (m.type === "channel") {
      post({ from: "owner", project: m.project, text: m.text, ...(m.to?.length ? { to: m.to } : {}), ...has });
      await wait(1200);
      post({ from: m.to?.[0] ?? "ceo", project: m.project, text: "Got it. I'll take this next." });
    } else if (m.chatId) {
      const file = join(home, "agents", m.to, "chat", `${m.chatId}.jsonl`);
      mkdirSync(join(file, ".."), { recursive: true });
      appendFileSync(file, `${JSON.stringify({ from: "owner", text: m.text, at: at(), ...has })}\n`);
      await wait(1200);
      appendFileSync(file, `${JSON.stringify({ from: m.to, text: "Got it. I'll take this next.", at: at() })}\n`);
    }
  }
}

console.log(`Demo agents (${kind}) for ${home}, reading ${outbox}`);
refresh();
save();
setInterval(save, 10_000);
setInterval(() => write(join(home, "agents", "_commands.json"), { ...read(join(home, "agents", "_commands.json"), { messages: [] }), at: new Date().toISOString() }), 45_000);
for (;;) {
  signIn();
  await jobs().catch((e) => console.error(e));
  await messages().catch((e) => console.error(e));
  await wait(300);
}
