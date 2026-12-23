#!/usr/bin/env bun
// Installs an earlier release the way people do (install.sh, install.ps1), starts it, and waits for it to become the
// newest one by itself and be running again. Runs in CI after every release.
//
//   bun scripts/update-test.mjs <earlier version> <newest version> <folder for the picture>
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const [before, now, pictures] = process.argv.slice(2);
const REPO = `https://github.com/${process.env.GITHUB_REPOSITORY || "zeative/chatforce"}/releases`;
const os = process.platform;
mkdirSync(pictures, { recursive: true });

const run = (cmd, args, env = {}) => {
  const r = Bun.spawnSync([cmd, ...args], { env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
  return { ok: r.exitCode === 0, out: `${r.stdout}`.trim(), all: `${r.stdout}${r.stderr}`.trim() };
};
const powershell = (script, env) => run("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script], env);
const here = (file) => resolve(import.meta.dir, "..", file);
const sums = async (version) => (await fetch(`${REPO}/download/desktop-v${version}/SHA256SUMS`)).text();
const picture = resolve(pictures, "updated.png");

const SYSTEM = {
  darwin: {
    install: (env) => run("sh", [here("install.sh")], env),
    version: () => run("defaults", ["read", "/Applications/Chatforce.app/Contents/Info", "CFBundleShortVersionString"]).out,
    start: () => run("open", ["/Applications/Chatforce.app"]),
    running: () => run("pgrep", ["-x", "chatforce"]).ok,
    picture: () => run("screencapture", ["-x", picture]),
  },
  win32: {
    install: (env) => powershell(`& '${here("install.ps1")}'`, env),
    version: () => powershell("(Get-Item $env:LOCALAPPDATA\\Chatforce\\chatforce.exe).VersionInfo.ProductVersion").out,
    start: () => powershell("Start-Process $env:LOCALAPPDATA\\Chatforce\\chatforce.exe"),
    running: () => powershell("(Get-Process chatforce).Count").out > 0,
    picture: () => powershell(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${picture}')`),
  },
  // An AppImage doesn't say its version, but the release says what each one hashes to.
  linux: {
    file: join(homedir(), ".local/share/chatforce/Chatforce.AppImage"),
    install: (env) => run("sh", [here("install.sh")], env),
    version() {
      if (!existsSync(this.file)) return "";
      const hash = new Bun.CryptoHasher("sha256").update(readFileSync(this.file)).digest("hex");
      return Object.keys(this.sums).find((v) => this.sums[v].includes(`${hash}  Chatforce-linux.AppImage`)) ?? "";
    },
    start() {
      Bun.spawn([this.file], { stdout: "inherit", stderr: "inherit" });
    },
    running: () => run("pgrep", ["-x", "chatforce"]).ok,
    picture: () => run("import", ["-window", "root", picture]),
  },
}[os];
if (os === "linux") SYSTEM.sums = { [before]: await sums(before), [now]: await sums(now) };

const until = async (what, seconds, test) => {
  const start = Date.now();
  while (Date.now() - start < seconds * 1000) {
    if (await test()) return console.log(`✓ ${what} (${Math.round((Date.now() - start) / 1000)} s)`);
    await Bun.sleep(2000);
  }
  SYSTEM.picture();
  console.log(`✗ ${what}: version ${SYSTEM.version() || "none"}, running: ${SYSTEM.running()}`);
  process.exit(1);
};

await until(`${now} is the newest release`, 300, async () => (await fetch(`${REPO}/latest/download/latest.json`).then((r) => r.json()).catch(() => null))?.version === now);
const installed = SYSTEM.install({ CHATFORCE_RELEASE: `${REPO}/download/desktop-v${before}`, CHATFORCE_QUIET: "1" });
console.log(installed.all);
await until(`${before} is installed`, 60, () => SYSTEM.version() === before);
SYSTEM.start();
await until(`it became ${now}`, 240, () => SYSTEM.version() === now);
await Bun.sleep(8000);
await until(`${now} is running`, 60, () => SYSTEM.running());
SYSTEM.picture();
process.exit(0);
