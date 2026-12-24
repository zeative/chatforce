// Chatforce on this very computer, with nothing pretended but the model: local.mjs, the engine it downloads, and the
// Claude Code that is installed here, which talks to the stand-in provider (provider.mjs). The same on macOS, Windows and
// Linux:
//   bun workspace/test/e2e/local.mjs
import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { basename, join, resolve } from "node:path";
import { tmpdir } from "node:os";

const here = import.meta.dir;
const root = join(mkdtempSync(join(tmpdir(), "chatforce e2e ")), "home");
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC_|CLAUDE|CF_|T3)/.test(k)));
const model = Bun.spawn([process.execPath, join(here, "provider.mjs")], { env, stdout: "ignore", stderr: "inherit" });
const secret = randomBytes(32).toString("hex");
const app = Bun.spawn([process.execPath, resolve(here, "../../tools/local.mjs")], { env: { ...env, CF_HOME: root, CF_MERGE_MS: "100" }, stdin: "pipe", stdout: "pipe", stderr: "inherit" });
app.stdin.write(`${JSON.stringify({ secret, version: "e2e" })}\n`);
app.stdin.flush();

const read = (file) => {
  try {
    return JSON.parse(readFileSync(join(root, file), "utf8"));
  } catch {
    return null;
  }
};
async function until(what, check, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(300)) {
    const v = await check();
    if (v) return say(what), v;
  }
  throw new Error(`never happened: ${what}`);
}
// Everything that was started for this folder and still runs.
const mark = basename(resolve(root, ".."));
function left() {
  const ask = process.platform === "win32" ? ["powershell", "-NoProfile", "-Command", "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId) $($_.Name) $($_.CommandLine)\" }"] : ["ps", "-axww", "-o", "pid=,command="];
  return Bun.spawnSync(ask).stdout.toString().split("\n").map((l) => l.trim()).filter((l) => l.includes(mark));
}
async function main() {
  const out = app.stdout.getReader();
  let text = "";
  while (!/"state":"(ready|failed)"/.test(text)) text += new TextDecoder().decode((await out.read()).value);
  const { url, error } = JSON.parse(text.trim().split("\n").at(-1));
  if (!url) throw new Error(error);
  say("the page is there:", url);
  const at = Date.now(), nonce = randomBytes(16).toString("hex");
  const r = await fetch(`${url}/api/local/enter?t=${at}.${nonce}.${createHmac("sha256", secret).update(`enter.${at}.${nonce}`).digest("hex")}`, { redirect: "manual" });
  const cookie = r.headers.get("set-cookie").split(";")[0];
  const api = async (path, body) => (await fetch(url + path, { method: body ? "POST" : "GET", headers: { cookie, origin: url, "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();

  await until("the engine is up", () => {
    const e = read("agents/_engine.json");
    if (e?.state === "failed") throw new Error(e.error);
    return e?.state === "ready" && e.agents.every((a) => a.state !== "checking") && (say(e.agents.map((a) => `${a.name} ${a.state} ${a.version ?? ""}`).join(", ")), true);
  }, 300_000);
  // As Settings sends it.
  const id = randomUUID();
  const drop = (name) => join(root, "hq-outbox/settings", name);
  writeFileSync(drop(`.${id}.tmp`), JSON.stringify({ id, op: "provider.save", args: { name: "Stand-in", env: { ANTHROPIC_BASE_URL: "http://127.0.0.1:8787", ANTHROPIC_API_KEY: "${STAND_IN_KEY}" }, secrets: { STAND_IN_KEY: "e2e-right-key-0123456789" }, models: [{ id: "big-1" }] }, at: new Date().toISOString() }));
  renameSync(drop(`.${id}.tmp`), drop(`${id}.json`));
  await until("the provider is saved", () => read("agents/_settings.json")?.jobs?.some((j) => j.id === id && j.ok), 30_000);

  await api("/api/dm/qa", { text: "Some work for you" });
  const chat = async () => (await api("/api/dm/qa")).data?.messages ?? [];
  await until("the agent ran a command of its own and answered with it", async () => (await chat()).some((m) => m.from === "qa" && m.text === "Finished by the provider's model"), 180_000);
  await until("the run is over", async () => (await chat()).some((m) => m.kind === "done" && m.ok), 60_000);
  for (const m of await chat()) say(`  ${m.from}: ${m.kind ?? ""} ${(m.text ?? m.sum ?? "").slice(0, 120).replaceAll("\n", " ")}`);

  if (!left().length) throw new Error("its programs can't be seen, so the last check would mean nothing");
  const pids = [app.pid, Number(readFileSync(join(root, "engine/engine.pid"), "utf8"))];
  app.stdin.end();
  if ((await app.exited) !== 0) throw new Error(`it ended with ${app.exitCode}`);
  await until("nothing of it runs on", () => !left().length && pids.every((p) => {
    try {
      process.kill(p, 0);
      return false;
    } catch {
      return true;
    }
  }), 15_000).catch((e) => {
    throw new Error(`${e.message}\n${left().join("\n")}`);
  });
}
let code = 0;
await main().catch((e) => {
  code = 1;
  console.error(e);
  for (const f of ["agents/logs/agents.log", "agents/logs/web.log", "agents/logs/webchat.log", "agents/logs/settings.log", "engine/engine.log"])
    try {
      console.error(`--- ${f}\n${readFileSync(join(root, f), "utf8").slice(-4000)}`);
    } catch {}
});
app.stdin.end?.();
model.kill();
await Promise.race([app.exited, Bun.sleep(15_000)]);
try {
  rmSync(resolve(root, ".."), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
} catch (e) {
  // Not what this is about, but good to know: which file Windows wouldn't let go of.
  say(`${e.code}: ${readdirSync(resolve(root, ".."), { recursive: true }).slice(0, 12).join(", ")}`);
}
process.exit(code);
