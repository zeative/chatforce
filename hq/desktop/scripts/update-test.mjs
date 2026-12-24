#!/usr/bin/env bun
// Installs an earlier version the way people do, starts it, and sees it become the newest one by itself: running, with
// Chatforce on this computer in it, and only once.
//
//   bun scripts/update-test.mjs release <earlier version> <newest version> <folder for the picture>
//       after every release, with the two as they are published
//   bun scripts/update-test.mjs build <folder of an earlier build> <folder of this build> <its version> <programs> <folder for the picture>
//       before one, with an earlier build that looks for updates at http://127.0.0.1:4040 (.github/workflows/desktop.yml),
//       and the programs of `node scripts/runtime.mjs test`: it takes the newer one, and goes back from the broken one
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { DESKTOP, IN, clear, pagesShown, powershell, quit, run, start, within } from "./desktop.mjs";

const [mode, ...rest] = process.argv.slice(2);
const REPO = `https://github.com/${process.env.GITHUB_REPOSITORY || "zeative/chatforce"}/releases`;
const os = process.platform;
const pictures = resolve(rest.at(-1));
mkdirSync(pictures, { recursive: true });
const home = join(homedir(), ".chatforce");

const APP = {
  darwin: "/Applications/Chatforce.app/Contents/MacOS/chatforce",
  win32: join(process.env.LOCALAPPDATA || "", "Chatforce/chatforce.exe"),
  linux: join(homedir(), ".local/share/chatforce/Chatforce.AppImage"),
}[os];
const hash = (file) => new Bun.CryptoHasher("sha256").update(readFileSync(file)).digest("hex");
const version = (known) => {
  if (!existsSync(APP)) return "";
  if (os === "darwin") return run("defaults", "read", "/Applications/Chatforce.app/Contents/Info", "CFBundleShortVersionString");
  if (os === "win32") return powershell(`(Get-Item '${APP}').VersionInfo.ProductVersion`);
  return known[hash(APP)] ?? "another"; // an AppImage doesn't say its version, but what it hashes to is known
};
const apps = () => IN.processes().filter((p) => (os === "win32" ? p.command.toLowerCase().includes("\\chatforce\\chatforce.exe") : /(^|\/)chatforce$/.test(p.command)));
const supervisors = () => IN.processes().filter((p) => /local\.mjs/.test(p.command));

const step = async (what, seconds, test) => {
  const began = Date.now();
  if (await within(seconds, test)) return console.log(`✓ ${what} (${Math.round((Date.now() - began) / 1000)} s)`);
  DESKTOP.picture(join(pictures, "updated.png"));
  const log = join(home, "logs/desktop.log");
  console.log(`✗ ${what}\n${JSON.stringify({ apps: apps(), supervisors: supervisors(), shown: pagesShown(home) }, null, 1)}\n${existsSync(log) ? readFileSync(log, "utf8").slice(-4000) : "no log"}`);
  process.exit(1);
};
const here = () => pagesShown(home).filter((at) => at.startsWith("http://127.0.0.1:")).length;

const known = {};
let now;
if (mode === "release") {
  const [before, newest] = rest;
  now = newest;
  const file = async (v, name) => (await fetch(`${REPO}/download/desktop-v${v}/${name}`)).text();
  for (const v of [before, now]) known[(await file(v, "SHA256SUMS")).split("\n").find((line) => line.endsWith("  Chatforce-linux.AppImage"))?.split(" ")[0]] = v;
  await step(`${now} is the newest release`, 300, async () => (await fetch(`${REPO}/latest/download/latest.json`).then((r) => r.json()).catch(() => null))?.version === now);
  // The installer of that release, as whoever has it got it.
  const script = join(mkdtempSync(join(tmpdir(), "install-")), os === "win32" ? "install.ps1" : "install.sh");
  writeFileSync(script, await file(before, os === "win32" ? "install.ps1" : "install.sh"));
  Object.assign(process.env, { CHATFORCE_RELEASE: `${REPO}/download/desktop-v${before}`, CHATFORCE_QUIET: "1" });
  console.log(os === "win32" ? powershell(`& '${script}'`) : run("sh", script));
  await step(`${before} is installed`, 60, () => version(known) === before);
  // It looks for a new version when it starts. What it can't replace while it runs goes in at the next start.
  for (let i = 0; i < 4 && version(known) !== now; i++) {
    const app = start(APP);
    await within(120, () => version(known) === now);
    if (version(known) === now && os === "win32") break; // the installer has started it
    IN.kill(app.pid);
    apps().forEach((p) => IN.kill(p.pid));
    await within(20, () => !supervisors().length);
  }
  await step(`it became ${now}`, 5, () => version(known) === now);
  // On Windows the installer puts the program itself in place first, then the rest, and starts it when it is done.
  if (os === "win32") await step("the installer starts it", 90, () => apps().length >= 1);
  else if (!apps().length) start(APP);
} else {
  const [older, newer, v, programs] = rest;
  now = v;
  const find = (folder, end) => {
    const all = readdirSync(folder, { recursive: true }).map((f) => join(folder, String(f))).filter((f) => f.endsWith(end) && basename(f).startsWith("Chatforce"));
    if (all.length !== 1) throw new Error(`${folder}: ${all.length} files end in ${end}`);
    return all[0];
  };
  const [end, key] = { darwin: [".app.tar.gz", `darwin-${process.arch === "arm64" ? "aarch64" : "x86_64"}`], win32: [".exe", "windows-x86_64"], linux: [".AppImage", "linux-x86_64"] }[os];
  const update = find(newer, end);
  const signature = readFileSync(`${update}.sig`, "utf8").trim();
  const offer = { program: null, app: false };
  const program = (name) => JSON.parse(readFileSync(join(programs, name, "runtime.json"), "utf8"));
  Bun.serve({
    hostname: "127.0.0.1",
    port: 4040,
    fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/latest.json" && offer.app) return Response.json({ version: now, platforms: { [key]: { signature, url: "http://127.0.0.1:4040/update" } } });
      if (path === "/update") return new Response(Bun.file(update));
      const file = offer.program && join(programs, offer.program, path);
      return file && existsSync(file) ? new Response(Bun.file(file)) : new Response("", { status: 404 });
    },
  });
  /** Whether the one server that runs is from this build, and answers. */
  const runs = async (build) => {
    const all = supervisors();
    const { port } = JSON.parse(readFileSync(join(home, "local.json"), "utf8"));
    return all.length === 1 && new RegExp(`[\\\\/]runtime[\\\\/]${build}[\\\\/]`).test(all[0].command) && (await fetch(`http://127.0.0.1:${port}/healthz`).then((r) => r.ok).catch(() => false));
  };
  // Installed by hand, as from the download page, where the app has never been.
  clear();
  rmSync(home, { recursive: true, force: true });
  if (os === "darwin") {
    rmSync("/Applications/Chatforce.app", { recursive: true, force: true });
    run("tar", "-xzf", find(older, end), "-C", "/Applications");
  } else if (os === "win32") {
    powershell(`Start-Process -Wait -FilePath '${find(older, end)}' -ArgumentList '/S'`);
  } else {
    mkdirSync(dirname(APP), { recursive: true });
    copyFileSync(find(older, end), APP);
    chmodSync(APP, 0o755);
    Object.assign(known, { [hash(APP)]: "0.9.0", [hash(update)]: now });
  }
  const before = version(known);
  const press = () => Promise.race([start(APP, {}, ["--update"]).exited, Bun.sleep(15_000)]); // the Update button
  offer.program = "newer";
  start(APP);
  await step(`${before} opens this computer's page`, 90, () => here() >= 1);
  const good = program("newer").build;
  await step(`the newer program ${good} takes over by itself`, 90, () => runs(good));
  offer.program = "broken";
  await press();
  await step(`it goes back from ${program("broken").build}, which doesn't start`, 90, () => existsSync(join(home, "runtime/bad.json")) && runs(good));
  const first = supervisors()[0].pid;
  const pages = here();
  offer.app = true;
  await press();
  await step(`it became ${now}`, 240, () => version(known) === now);
  await step("the new version opens this computer's page", 120, () => here() > pages);
  await step("the server of the old one is gone", 20, () => !supervisors().some((p) => p.pid === first));
  await step("the older program it brings doesn't replace the newer one", 20, () => runs(good));
}
await Bun.sleep(8000);
await step(`${now} is running`, 60, () => apps().length >= 1);
if (mode === "build" || existsSync(home)) await step("with one server", 30, () => supervisors().length === 1);
DESKTOP.picture(join(pictures, "updated.png"));
await quit(APP);
await step("it quits and leaves nothing running", 30, () => !apps().length && !supervisors().length);
process.exit(0);
