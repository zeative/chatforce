#!/usr/bin/env bun
// Starts the built app on a real desktop against a server with made-up data, signs in the way a person does, and takes
// pictures. Passes when the server saw the app sign in. Runs in CI on all three systems (.github/workflows/desktop.yml).
// GitHub's Macs run without Notification Center, so there the last picture has no notification.
//
//   bun scripts/smoke.mjs <the app's executable> <folder for the pictures>
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { make } from "../../test/demo-home/make.mjs";

const [exe, pictures] = process.argv.slice(2).map((p) => resolve(p));
const os = process.platform;
const PASSWORD = "demo-password-1", PORT = 4030, SERVER = `http://localhost:${PORT}`;
mkdirSync(pictures, { recursive: true });

const run = (cmd, ...args) => {
  const r = Bun.spawnSync([cmd, ...args], { stdout: "pipe", stderr: "pipe" });
  const out = `${r.stdout}${r.stderr}`.trim();
  if (r.exitCode) console.log(`${cmd} → ${r.exitCode} ${out}`);
  return out;
};
const powershell = (script) => run("powershell", "-NoProfile", "-Command", script);
const osa = (script) => run("osascript", "-e", script);

const DESKTOP = {
  darwin: {
    config: join(homedir(), "Library/Application Support/app.chatforce.desktop"),
    picture: (f) => run("screencapture", "-x", f),
    front: () => osa('tell application "Chatforce" to activate'),
    type: (text) => osa(`tell application "System Events" to keystroke "${text}"`),
    enter: () => osa('tell application "System Events" to key code 36'),
    settings: () => osa('tell application "System Events" to keystroke "," using command down'),
    away: () => osa('tell application "System Events" to keystroke "h" using command down'),
  },
  win32: {
    config: join(process.env.APPDATA || "", "app.chatforce.desktop"),
    picture: (f) => powershell(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${f}')`),
    front: () => powershell("$w=New-Object -ComObject WScript.Shell; $w.AppActivate('Chatforce')"),
    type: (text) => powershell(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${text}')`),
    enter: () => powershell("Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')"),
    settings: () => powershell("Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^,')"),
    away: () => powershell("Start-Process explorer"),
    // The machine doesn't let banners through, so look in the notification center (Win+N).
    notices: () => powershell(`Add-Type 'using System; using System.Runtime.InteropServices; public class K { [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); }'; $n=[UIntPtr]::Zero; [K]::keybd_event(0x5B,0,0,$n); [K]::keybd_event(0x4E,0,0,$n); [K]::keybd_event(0x4E,0,2,$n); [K]::keybd_event(0x5B,0,2,$n)`),
  },
  linux: {
    config: join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "app.chatforce.desktop"),
    picture: (f) => run("import", "-window", "root", f),
    front: () => {},
    type: (text) => run("xdotool", "type", "--delay", "30", text),
    enter: () => run("xdotool", "key", "Return"),
    settings: () => run("xdotool", "key", "ctrl+comma"),
    away: () => {},
  },
}[os];

// ---------- the server ----------
const dir = mkdtempSync(join(tmpdir(), "smoke-"));
const at = (name) => (mkdirSync(join(dir, name), { recursive: true }), join(dir, name));
const home = at("home"), outbox = at("outbox"), state = at("state");
make(home, "v2");
const server = Bun.spawn(["bun", resolve(import.meta.dir, "../../server.mjs")], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: home, OUTBOX_DIR: outbox, STATE_DIR: state, CHATFORCE_PASSWORD: PASSWORD },
  stdout: "inherit",
  stderr: "inherit",
});
const until = async (what, test, seconds = 40) => {
  for (let i = 0; i < seconds * 2; i++) {
    if (await test()) return true;
    await Bun.sleep(500);
  }
  console.log(`✗ ${what}`);
  return false;
};
const answers = () => fetch(`${SERVER}/healthz`).then((r) => r.ok).catch(() => false);
const signedIn = () => readdirSync(state).some((f) => f.endsWith(".json") && readFileSync(join(state, f), "utf8").includes("Chatforce for "));

// ---------- the app ----------
await until("the server starts", answers);
mkdirSync(DESKTOP.config, { recursive: true });
writeFileSync(join(DESKTOP.config, "hq.json"), JSON.stringify({ hq: SERVER }));
const app = Bun.spawn([exe], { stdout: "inherit", stderr: "inherit" });
await Bun.sleep(12_000);
DESKTOP.picture(join(pictures, "1-sign-in.png"));

let ok = false;
for (let i = 0; i < 3 && !ok; i++) {
  DESKTOP.front();
  await Bun.sleep(1000);
  DESKTOP.type(PASSWORD);
  await Bun.sleep(500);
  DESKTOP.enter();
  ok = await until("the app signs in", signedIn, 12);
}
await Bun.sleep(4000);
DESKTOP.picture(join(pictures, "2-hq.png"));
DESKTOP.settings();
await Bun.sleep(2500);
DESKTOP.picture(join(pictures, "3-settings.png"));

// Someone answers while you work elsewhere.
DESKTOP.away();
await Bun.sleep(3000);
const chat = join(home, "agents/frontend/chat/hq-owner-frontend.jsonl");
if (existsSync(chat)) appendFileSync(chat, `${JSON.stringify({ from: "frontend", text: "The cart is live on staging.", at: new Date().toISOString() })}\n`);
await Bun.sleep(7500);
DESKTOP.notices?.();
await Bun.sleep(2000);
DESKTOP.picture(join(pictures, "4-notification.png"));

const alive = app.exitCode === null;
app.kill();
server.kill();
console.log(ok && alive ? "✓ the app connected and signed in" : `✗ signed in: ${ok}, still running: ${alive}`);
process.exit(ok && alive ? 0 : 1);
