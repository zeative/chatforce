// Runs inside the web app's container and does what it does: reads the agents' home through the read-only mount and
// writes changes to the outbox. Saves everything the catalog offers with made-up keys, runs a member on a provider of
// our own, and checks what reached it.
//   bun drive.mjs catalog | run
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PROVIDERS, TOOLS, fill } from "/e2e-catalog.mjs";

const read = (f) => JSON.parse(readFileSync(`/data/${f}`, "utf8"));
const snap = () => read("agents/_settings.json");
let failed = 0;
const check = (what, ok, more = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok || !more ? "" : `: ${more}`}`);
};
async function until(what, get, ms = 60_000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(250)) {
    try {
      const v = get();
      if (v) return v;
    } catch {}
  }
  check(what, false, "never happened");
  return null;
}
function drop(dir, id, body, mode) {
  writeFileSync(`/outbox/${dir}.${id}.tmp`, JSON.stringify(body), { mode });
  renameSync(`/outbox/${dir}.${id}.tmp`, `/outbox/${dir}${id}.json`);
}
const send = (op, args) => {
  const id = randomUUID();
  drop("settings/", id, { id, op, args, at: new Date().toISOString() }, 0o600);
  return id;
};
const result = (id, ms) => until(`job ${id}`, () => snap().jobs.find((j) => j.id === id), ms);
const change = async (op, args, ms) => result(send(op, args), ms);

await until("a snapshot", () => snap().v === 2);
async function catalog() {
  check("nothing is connected at first", snap().claude.login === null && !snap().providers.length && snap().discord.state === "off");
  check("the first provider test says why it can't work", (await change("provider.test", { id: "x" })).error === "That provider isn't there any more.");

  // ---------- the whole catalog ----------
  const dummy = {};
  const formOf = (item) => {
    const values = {};
    const secrets = {};
    for (const i of item.inputs) {
      if (i.when && values[i.when.key] !== i.when.is) continue;
      if (i.type === "secret") secrets[i.key] = dummy[i.key] ??= /JSON/.test(i.label) ? JSON.stringify({ type: "service_account", private_key: `dummy-${i.key}-0123456789` }) : `dummy-${i.key}-0123456789`;
      else if (!["list", "pairs"].includes(i.type)) values[i.key] = i.value ?? (i.options?.[0]?.value || i.placeholder || "example");
    }
    if (item.id === "custom") values.name = "My own";
    return { values, secrets, has: (n) => n in secrets };
  };
  const label = (item) => (item.id === "custom" ? "My own" : item.name);
  const saves = [];
  for (const p of PROVIDERS) {
    const f = formOf(p);
    saves.push([`provider ${p.id}`, await change("provider.save", { catalog: p.id, name: label(p), env: fill(p.env, f.values, f.has), secrets: f.secrets, models: p.models.length ? p.models : [{ id: "some-model" }] })]);
  }
  const asked = {};
  for (const t of TOOLS) {
    const f = formOf(t);
    const server = fill(t.server, f.values, f.has);
    if (t.id !== "custom") asked[t.id] = server;
    saves.push([`tool ${t.id}`, await change("tool.save", { catalog: t.id, name: label(t), access: "all", server, fields: f.values, secrets: f.secrets })]);
  }
  const bad = saves.filter(([, j]) => !j?.ok || /still needs/.test(j.message));
  check(`every catalog entry saves (${PROVIDERS.length} providers, ${TOOLS.length} tools)`, !bad.length, bad.map(([w, j]) => `${w}: ${j?.error ?? j?.message}`).join("; "));
  const full = snap();
  check("they are all in the snapshot, with nothing missing", full.providers.length === PROVIDERS.length && full.tools.mcp.length === TOOLS.length && [...full.providers, ...full.tools.mcp].every((x) => !x.missing.length), JSON.stringify([...full.providers, ...full.tools.mcp].filter((x) => x.missing.length).map((x) => [x.id, x.missing])));
  const saved = read("workspace/.mcp.json").mcpServers;
  const changed = Object.entries(asked).filter(([id, s]) => ["url", "command", "args", "env", "headers"].some((k) => JSON.stringify(saved[id]?.[k] ?? {}) !== JSON.stringify(s[k] ?? {}))).map(([id]) => id);
  check("no ordinary setting of the catalog is taken for a key", !changed.length, changed.join(", "));
  const files = ["agents/_settings.json", "workspace/providers.json", "workspace/.mcp.json", "workspace/tools.json", "agents/logs/settings.log"].map((f) => readFileSync(`/data/${f}`, "utf8")).join("\n");
  const leaked = Object.values(dummy).filter((v) => files.includes(v));
  check("no key is outside secrets.env", !leaked.length, leaked.join(", "));

  // ---------- real tools, over the internet ----------
  if (!process.env.NO_REAL_TOOLS) for (const id of ["deepwiki", "playwright"]) {
    const j = await change("tool.test", { id }, 120_000);
    check(`${id}: ${j?.message ?? j?.error}`, j?.ok && /^Works, \d+ tools/.test(j.message));
  }

  for (const p of snap().providers) await change("provider.delete", { id: p.id });
  for (const t of snap().tools.mcp) await change("tool.delete", { id: t.id });
  const left = () => readFileSync("/data/.config/chatforce/secrets.env", "utf8").split("\n").filter((l) => l.includes("dummy-")).map((l) => l.split("=")[0]).join(", ");
  check("deleting them removes their keys, except the one Claude Code uses too", left() === "ANTHROPIC_API_KEY", left());
  await change("secret.delete", { name: "ANTHROPIC_API_KEY" });
}

async function member() {
  // ---------- a member on a provider of our own, with other credentials lying around ----------
  await until("Claude Code's own sign-in is noticed", () => snap().claude.login === "account");
  await change("secret.set", { name: "ANTHROPIC_API_KEY", value: "decoy-anthropic-key-0123456789" });
  await change("provider.save", { name: "Decoy", env: { ANTHROPIC_BASE_URL: "http://decoy.invalid", ANTHROPIC_AUTH_TOKEN: "${DECOY_TOKEN}" }, secrets: { DECOY_TOKEN: "decoy-token-0123456789" }, models: [{ id: "decoy-model" }] });
  const mine = { catalog: "custom", name: "Test provider", env: { ANTHROPIC_BASE_URL: "http://provider:8787", ANTHROPIC_API_KEY: "${CUSTOM_API_KEY}" }, models: [{ id: "lab/model-1", label: "Model 1" }] };
  await change("provider.save", { ...mine, secrets: { CUSTOM_API_KEY: "e2e-wrong-key-0123456789" } });
  check("a wrong key is reported", (await change("provider.test", { id: "test-provider" })).error === "Test provider refused the key (401). wrong key");
  await change("provider.save", { ...mine, id: "test-provider", secrets: { CUSTOM_API_KEY: "e2e-right-key-0123456789" } });
  const works = await change("provider.test", { id: "test-provider" });
  check(`the right one works: ${works.message}`, works.ok && /^Works, \d+ ms$/.test(works.message));
  await change("model.member", { key: "designer", model: "test-provider/lab/model-1" });
  // A tool that is a command writes down what its process starts with.
  await change("tool.save", { name: "Probe", access: ["designer"], server: { type: "stdio", command: "sh", args: ["-c", "env | cut -d= -f1 | sort > $HOME/agents/_probe.txt; sleep 5"], env: { PROBE_KEY: "${PROBE_KEY}" } }, secrets: { PROBE_KEY: "e2e-probe-key-0123456789" } });
  await change("runtime.set", { field: "lightModel", value: "test-provider/lab/model-1" });
  const before = (await (await fetch("http://provider:8787/seen")).json()).length;

  drop("", randomUUID(), { chatId: "hq-owner-designer", to: "designer", text: "Please work on a logo", at: new Date().toISOString() });
  const chat = () => readFileSync("/data/agents/designer/chat/hq-owner-designer.jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l));
  await until("the quick reply", () => chat().some((l) => l.text === "On it."));
  check("the quick reply came from the provider", chat().some((l) => l.text === "On it."));
  await until("the agent's answer", () => chat().some((l) => l.text === "Finished by the provider's model"), 120_000);
  check("the agent's run answered in the chat, with a command it ran", chat().some((l) => l.text === "Finished by the provider's model"));
  await until("the run ends", () => !Object.keys(read("agents/_running.json")).length);

  const seen = (await (await fetch("http://provider:8787/seen")).json()).slice(before).filter((s) => s.path === "/v1/messages");
  const text = JSON.stringify(seen);
  check(`${seen.length} requests reached the provider, all with its own key`, seen.length >= 4 && seen.every((s) => s.headers["x-api-key"] === "e2e-right-key-0123456789" && !s.headers.authorization));
  check("and with its own model, the subagent's too", seen.every((s) => s.model === "lab/model-1"), [...new Set(seen.map((s) => s.model))].join(", "));
  check("no other credential reached it", !/decoy|sk-ant|oat01|dummy-|wrong-key/.test(text));

  const given = readFileSync("/data/agents/_probe.txt", "utf8").trim().split("\n");
  check("a tool that is a command starts with its own key and nobody else's", given.includes("PROBE_KEY") && !given.some((n) => /^(ANTHROPIC_|CLAUDE|MCP_|DECOY|AWS_|CF_)|TOKEN/.test(n)), given.join(" "));

  // ---------- #commands, without Discord ----------
  drop("", randomUUID(), { type: "commands", text: "hello", reply: null, files: [], at: new Date().toISOString() });
  const commands = () => read("agents/_commands.json").messages;
  await until("the Manager's answer", () => commands().some((m) => m.from === "manager" && m.text === "Hello from the provider."));
  check("#commands answers without Discord", commands().map((m) => m.from).join() === "owner,manager", JSON.stringify(commands()));
}

// A project's files and repository, the way hq/code.mjs asks for them.
async function code() {
  mkdirSync("/outbox/code", { recursive: true });
  const ask = async (op, args = {}) => {
    const id = randomUUID();
    drop("code/", id, { op, slug: "demo", ...args, at: new Date().toISOString() }, 0o660);
    return (await until(op, () => { const v = read(`agents/_code/${id}.json`); return v.done && v; }, 60_000)) ?? {};
  };
  check("a project's repository is there, clean", await ask("git").then((g) => g.is && g.branch === "main" && !g.files.length));
  const saved = await ask("save", { path: "docs/note.md", text: "# Note\n", was: null });
  const diff = await ask("diff", { of: "changes" });
  check("a file is saved, and is a change", saved.hash && diff.files?.length === 1 && diff.patch.includes("+# Note"), JSON.stringify([saved, diff.files]));
  const done = await ask("commit", { message: "Add a note", files: ["docs/note.md"] });
  const [last] = (await ask("commits")).commits ?? [];
  check("and is committed, in the owner's name", done.commit?.subject === "Add a note" && last?.subject === "Add a note" && last.by === "Owner", JSON.stringify([done, last]));
}

await { catalog, run: member, code }[process.argv[2]]();
check("no upload or change is left in the outbox", !existsSync("/outbox/settings") || !(await Array.fromAsync(new Bun.Glob("**/*.json").scan("/outbox"))).length);
console.log(failed ? `${failed} checks failed` : "all checks passed");
process.exit(failed ? 1 : 0);
