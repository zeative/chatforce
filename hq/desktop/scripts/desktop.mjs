// What the tests of the built app need from each system: typing, pictures, which programs run, and starting and quitting.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const os = process.platform;

export const run = (cmd, ...args) => {
  // The environment as it is now: left out, Bun passes on the one this program was started with.
  const r = Bun.spawnSync([cmd, ...args], { env: process.env, stdout: "pipe", stderr: "pipe" });
  const out = `${r.stdout}${r.stderr}`.trim();
  if (r.exitCode) console.log(`${cmd} → ${r.exitCode} ${out}`);
  return out;
};
export const powershell = (script) => run("powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script);
const osa = (script) => run("osascript", "-e", script);

/** Waits until something is so, and says whether it became so. */
export async function within(seconds, test) {
  for (const end = Date.now() + seconds * 1000; ; await Bun.sleep(250)) {
    if (await test()) return true;
    if (Date.now() > end) return false;
  }
}

export const DESKTOP = {
  darwin: {
    config: join(homedir(), "Library/Application Support/app.chatforce.desktop"),
    data: [join(homedir(), "Library/WebKit/app.chatforce.desktop"), join(homedir(), "Library/Caches/app.chatforce.desktop")],
    picture: (f) => run("screencapture", "-x", f),
    front: () => osa('tell application "Chatforce" to activate'),
    type: (text) => osa(`tell application "System Events" to keystroke "${text}"`),
    enter: () => osa('tell application "System Events" to key code 36'),
    settings: () => osa('tell application "System Events" to keystroke "," using command down'),
    away: () => osa('tell application "System Events" to keystroke "h" using command down'),
  },
  win32: {
    config: join(process.env.APPDATA || "", "app.chatforce.desktop"),
    data: [join(process.env.LOCALAPPDATA || "", "app.chatforce.desktop")],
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
    data: [join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "app.chatforce.desktop"), join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "app.chatforce.desktop")],
    picture: (f) => run("import", "-window", "root", f),
    front: () => {},
    type: (text) => run("xdotool", "type", "--delay", "30", text),
    enter: () => run("xdotool", "key", "Return"),
    settings: () => run("xdotool", "key", "ctrl+comma"),
    away: () => {},
  },
}[os];

export const IN = {
  /** Every program that runs: { pid, command }. On Windows the path of the program comes first. */
  processes() {
    if (os === "win32") {
      const list = powershell("ConvertTo-Json -Compress @(Get-CimInstance Win32_Process | Select-Object ProcessId,ExecutablePath,CommandLine)");
      return JSON.parse(list).map((p) => ({ pid: p.ProcessId, command: `${p.ExecutablePath ?? ""} ${p.CommandLine ?? ""}` }));
    }
    const list = Bun.spawnSync(["ps", "-axww", "-o", "pid=,stat=,command="]).stdout.toString();
    return list.split("\n").map((line) => line.match(/^\s*(\d+)\s+(\S+)\s+(.*)$/)).filter((m) => m && !m[2].startsWith("Z")).map((m) => ({ pid: Number(m[1]), command: m[3] }));
  },
  /** Ends a program the way a crash does: at once, without a word to it. */
  kill(pid) {
    if (os === "win32") Bun.spawnSync(["taskkill", "/F", "/PID", String(pid)]);
    else Bun.spawnSync(["kill", "-9", String(pid)]);
  },
};

export const start = (exe, env = {}, words = []) => Bun.spawn([exe, ...words], { env: { ...process.env, ...env }, stdout: "inherit", stderr: "inherit" });
/** What Quit in the menu does: the app that runs hears it from a second one. */
export const quit = (exe, env = {}) => Promise.race([start(exe, env, ["--quit"]).exited, Bun.sleep(15_000)]);

/** As if the app had never run here. */
export function clear() {
  for (const folder of [DESKTOP.config, ...DESKTOP.data]) rmSync(folder, { recursive: true, force: true });
}
/** The pages its window has shown, from the app's log. */
export function pagesShown(home) {
  const log = join(home, "logs/desktop.log");
  return existsSync(log) ? [...readFileSync(log, "utf8").matchAll(/ shows (\S+)/g)].map((m) => m[1]) : [];
}
