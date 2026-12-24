// bun engine/smoke.mjs <archive>: unpack it, start it as Chatforce does, ask it which agents this computer has, end it.
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { alive } from "../workspace/tools/os.mjs";

const work = mkdtempSync(join(tmpdir(), "engine smoke "));
const tar = process.platform === "win32" ? join(process.env.SystemRoot, "System32", "tar.exe") : "tar";
if (Bun.spawnSync([tar, "-xf", process.argv[2], "-C", work]).exitCode) throw new Error("can't unpack it");
const [top] = readdirSync(work);
process.env.CF_ENGINE = join(work, top, process.platform === "win32" ? "chatforce-engine.exe" : "chatforce-engine");
const { createEngine } = await import("../workspace/tools/engine.mjs");

const t0 = Date.now();
const engine = createEngine({ dir: join(work, "dir"), log: (m) => console.log(m) });
await engine.ready();
console.log(`ready after ${Date.now() - t0} ms, process ${engine.pid}`);
await engine.configure({ instances: Object.fromEntries(["claudeAgent", "codex", "opencode", "antigravity", "kiro"].map((d) => [d, { driver: d, name: d }])) });
const agents = await engine.agents({ refresh: true });
for (const a of agents) console.log(`${a.instanceId}: ${a.status}, installed ${a.installed}, ${a.version ?? "-"}, ${a.message ?? ""}`);
if (agents.filter((a) => ["claudeAgent", "codex", "opencode"].includes(a.driver)).length < 3) throw new Error("agents are missing from the list");
// Starting a turn on an agent that isn't there has to say so, not hang.
const run = await engine.run({ instance: "opencode", model: "x", cwd: work, title: "Smoke", text: "hi" });
const { failure } = await run.done;
if (!failure?.message) throw new Error("no reason was given");
console.log(`${failure.class}: ${failure.message}`);
const pid = engine.pid;
await engine.close();
for (let i = 0; i < 50 && alive(pid); i++) await Bun.sleep(100);
if (alive(pid)) throw new Error("it is still running");
rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
console.log("fine");
process.exit(0);
