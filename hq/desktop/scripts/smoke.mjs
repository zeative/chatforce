#!/usr/bin/env bun
// Starts the built app on a real desktop, does what people do, and takes pictures. Runs in CI on every system
// (.github/workflows/desktop.yml), where there is no Claude Code and no engine: the page has to open all the same.
// GitHub's Macs run without Notification Center, so there the last picture has no notification.
//
//   bun scripts/smoke.mjs <the app's executable> <folder for the pictures>
//
// 1. Nothing saved: this computer's page opens without typing, and nobody else gets in.
// 2. The app is killed: nothing it started is left. It opens again, and quits without leaving anything either.
// 3. The saved address of an older version: that server opens, one password, still signed in after a restart, and nothing
//    was started on this computer.
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, networkInterfaces, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { make } from "../../test/demo-home/make.mjs";
import { DESKTOP, IN, clear, pagesShown, quit, start, within } from "./desktop.mjs";

const [exe, pictures] = process.argv.slice(2).map((p) => resolve(p));
const os = process.platform;
mkdirSync(pictures, { recursive: true });
const picture = (name) => DESKTOP.picture(join(pictures, `${name}.png`));
const wrong = [];
const check = (what, ok, more = "") => {
  console.log(`${ok ? "✓" : "✗"} ${what}${ok ? "" : ` ${more}`}`);
  if (!ok) wrong.push(what);
  return ok;
};

const work = realpathSync(mkdtempSync(join(tmpdir(), "chatforce smoke "))); // a user's folder can have a space in it
const home = join(work, "home");
const env = { CF_HOME: home, ...(os === "darwin" ? { SHELL: "/bin/zsh" } : {}) };
const log = () => (existsSync(join(home, "logs/desktop.log")) ? readFileSync(join(home, "logs/desktop.log"), "utf8") : "");

/** Starts the app and waits for this computer's page. The app says in its log which page the window shows. */
async function openHere(name) {
  const before = pagesShown(home).length;
  const began = Date.now();
  const app = start(exe, env);
  let url;
  const ok = await within(90, () => (url = pagesShown(home).slice(before).find((at) => at.startsWith("http://127.0.0.1:"))));
  check(`${name}: this computer's page opens (${((Date.now() - began) / 1000).toFixed(1)} s)`, ok, log().slice(-3000));
  return { app, url: url && new URL(url).origin };
}
/** Everything that runs from the app's folder. By the folder's own name: Windows writes the way to it in two ways. */
const left = () => IN.processes().filter((p) => p.command.includes(basename(work)) && p.pid !== process.pid);

// ---------- 1. a fresh install ----------
clear();
if (os === "darwin") {
  // A program that only the terminal's settings know about.
  mkdirSync(join(work, "only-in-zshrc"));
  appendFileSync(join(homedir(), ".zshrc"), `\nexport PATH="${join(work, "only-in-zshrc")}:$PATH"\n`);
}
const first = await openHere("Nothing saved");
await Bun.sleep(5000);
picture("1-this-computer");
if (first.url) {
  const get = (at, headers) => fetch(at, { headers, redirect: "manual", signal: AbortSignal.timeout(5000) }).then((r) => r.status).catch(() => 0);
  const { port } = new URL(first.url);
  check("it stays on this computer's page", pagesShown(home).at(-1).startsWith(`${first.url}/`), pagesShown(home).join(" → "));
  check("the page is Chatforce on this computer", (await fetch(`${first.url}/api/meta`).then((r) => r.json())).local === true);
  check("nobody gets in without the app", (await get(`${first.url}/api/state`)) === 401);
  check("another name for the address is refused", (await get(`${first.url}/api/meta`, { Host: `evil.example:${port}` })) === 421);
  const away = Object.values(networkInterfaces()).flat().find((n) => n.family === "IPv4" && !n.internal)?.address;
  if (away) check("other computers can't reach it", (await get(`http://${away}:${port}/healthz`)) === 0);
}
if (os === "darwin") check("the PATH of the terminal is known", log().includes(join(work, "only-in-zshrc")), log().slice(-1500));
// The supervisor, the web server and the three services. What is seen here has to be gone further down.
check("the program runs from its own folder", await within(10, () => left().length >= 5), JSON.stringify(left(), null, 1));
DESKTOP.front();
await Bun.sleep(500);
DESKTOP.settings();
await Bun.sleep(2500);
picture("2-settings");

// ---------- 2. a crash, and quitting ----------
IN.kill(first.app.pid);
check("a killed app leaves nothing running", await within(25, () => !left().length), JSON.stringify(left(), null, 1));
const second = await openHere("After a crash");
check("it has the same address", second.url === first.url, `${first.url} ${second.url}`);
await quit(exe, env);
check("the app quits", await within(20, () => second.app.exitCode !== null));
check("quitting leaves nothing running", await within(5, () => !left().length), JSON.stringify(left(), null, 1));

// ---------- 3. the server of an older version ----------
const PASSWORD = "demo-password-1", PORT = 4030, SERVER = `http://localhost:${PORT}`;
const at = (name) => (mkdirSync(join(work, name), { recursive: true }), join(work, name));
const team = at("team"), outbox = at("outbox"), state = at("state");
make(team, "v2");
const server = Bun.spawn([process.execPath, resolve(import.meta.dir, "../../server.mjs")], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: team, OUTBOX_DIR: outbox, STATE_DIR: state, CHATFORCE_PASSWORD: PASSWORD },
  stdout: "inherit",
  stderr: "inherit",
});
await within(40, () => fetch(`${SERVER}/healthz`).then((r) => r.ok).catch(() => false));
clear();
rmSync(home, { recursive: true, force: true });
mkdirSync(DESKTOP.config, { recursive: true });
writeFileSync(join(DESKTOP.config, "hq.json"), JSON.stringify({ hq: SERVER, tried: "1.0.1" }));
let app = start(exe, env);
await Bun.sleep(12_000);
picture("3-old-server");
const session = () => readdirSync(state).filter((f) => f.endsWith(".json")).map((f) => readFileSync(join(state, f), "utf8")).find((text) => text.includes("Chatforce for "));
let signedIn = false;
for (let i = 0; i < 3 && !signedIn; i++) {
  DESKTOP.front();
  await Bun.sleep(1000);
  DESKTOP.type(PASSWORD);
  await Bun.sleep(500);
  DESKTOP.enter();
  signedIn = await within(12, session);
}
check("an older version's server opens and takes the password", signedIn);
await Bun.sleep(3000);
picture("4-signed-in");

// Someone answers while you work elsewhere.
DESKTOP.away();
await Bun.sleep(3000);
const chat = join(team, "agents/frontend/chat/hq-owner-frontend.jsonl");
if (existsSync(chat)) appendFileSync(chat, `${JSON.stringify({ from: "frontend", text: "The cart is live on staging.", at: new Date().toISOString() })}\n`);
await Bun.sleep(7500);
DESKTOP.notices?.();
await Bun.sleep(2000);
picture("5-notification");

await quit(exe, env);
await within(20, () => app.exitCode !== null);
app = start(exe, env);
await Bun.sleep(12_000);
DESKTOP.front();
await Bun.sleep(1000);
picture("6-still-signed-in");
check("the app still runs", app.exitCode === null);
check("nothing was started on this computer", !existsSync(home) && !left().length, JSON.stringify(left(), null, 1));
await quit(exe, env);
await within(20, () => app.exitCode !== null);
IN.kill(app.pid);
server.kill();

console.log(wrong.length ? `\n${wrong.length} wrong:\n- ${wrong.join("\n- ")}` : "\nAll good.");
process.exit(wrong.length ? 1 : 0);
