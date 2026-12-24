// os.mjs — what differs between Linux, macOS and Windows, and between a container and someone's own computer.

import { readFileSync, readdirSync, renameSync, statfsSync, existsSync } from "node:fs";
import { spawnSync, spawn } from "node:child_process";
import { cpus, freemem, homedir, loadavg, totalmem, uptime } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";

export const WINDOWS = process.platform === "win32";
const MAC = process.platform === "darwin";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (file) => {
  try {
    return readFileSync(file, "utf8").trim();
  } catch {
    return "";
  }
};

// ---------- finding programs ----------
// Folders where people's command line programs are, for a process that wasn't started from their shell.
const HOME = homedir();
const USUAL = WINDOWS
  ? [join(HOME, ".local", "bin"), join(HOME, ".bun", "bin"), join(process.env.APPDATA ?? join(HOME, "AppData", "Roaming"), "npm")]
  : [join(HOME, ".local/bin"), join(HOME, ".bun/bin"), ...(MAC ? ["/opt/homebrew/bin"] : []), "/usr/local/bin", "/usr/bin", "/bin"];
// PATH with those added at the end, each folder once.
export const PATH = [...new Set([...(process.env.PATH ?? "").split(delimiter), ...USUAL].filter(Boolean))].join(delimiter);
export const which = (name) => Bun.which(name, { PATH });
export const BUN = process.execPath;
// How to start a program: [file, …arguments it needs first]. What npm installs on Windows is a .cmd script, which can't be
// started without a shell; this finds what the script would start.
export function launch(name) {
  const path = which(name);
  if (!path || !/\.(cmd|bat)$/i.test(path)) return [path ?? name];
  const target = read(path).match(/"%(?:~dp0|dp0%)(?!\\?node\.exe")\\?([^"]+\.(?:exe|c?js|mjs))"/i)?.[1];
  const file = target && resolve(dirname(path), target);
  if (!file || !existsSync(file)) return [process.env.ComSpec ?? "cmd.exe", "/d", "/c", path];
  return /\.exe$/i.test(file) ? [file] : [which("node") ?? BUN, file];
}
// Windows' own tar reads a zip; the one that comes with Git doesn't, and may be found first.
export const TAR = WINDOWS ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";

// What every program needs to run at all. Nothing here is a secret.
const KEEP = ["HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "LC_ALL", "TZ", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS", "BUN_INSTALL_CACHE_DIR", "PLAYWRIGHT_MCP_EXECUTABLE_PATH",
  ...(WINDOWS ? ["SystemRoot", "SystemDrive", "ComSpec", "PATHEXT", "TEMP", "TMP", "USERPROFILE", "USERNAME", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "windir"] : ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"])];
export const baseEnv = () => ({ ...Object.fromEntries(KEEP.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]])), HOME, LANG: process.env.LANG ?? "C.UTF-8", PATH });

// ---------- files ----------
// Windows refuses to replace a file that another program has open or a scanner is looking at; it lets go in a moment.
export function replaceFile(from, to) {
  for (let i = 0; ; i++) {
    try {
      return renameSync(from, to);
    } catch (e) {
      if (!WINDOWS || i >= 40 || !["EPERM", "EBUSY", "EACCES"].includes(e.code)) throw e;
      Bun.sleepSync(25);
    }
  }
}

// ---------- how busy the machine is ----------
// Memory that a new program could use, in MB. In a container its own limit counts, when that is tighter.
let mac = { at: 0, free: 0 };
export function freeMb() {
  if (MAC) {
    if (Date.now() - mac.at > 3000) {
      const out = spawnSync("vm_stat", { encoding: "utf8" }).stdout ?? "";
      const page = Number(out.match(/page size of (\d+)/)?.[1] ?? 16384);
      const of = (name) => Number(out.match(new RegExp(`Pages ${name}:\\s+(\\d+)`))?.[1] ?? 0);
      const free = ((of("free") + of("inactive") + of("purgeable") + of("speculative")) * page) / 1048576;
      mac = { at: Date.now(), free: free || freemem() / 1048576 };
    }
    return mac.free;
  }
  const m = read("/proc/meminfo").match(/MemAvailable:\s+(\d+)/);
  const host = m ? Number(m[1]) / 1024 : freemem() / 1048576;
  const box = container();
  return box ? Math.min(host, (box.max - box.used) / 1048576) : host;
}
// The container's own memory, in bytes, or null. Files the system caches count as used there, but are given back when
// something needs the room.
function container() {
  const max = read("/sys/fs/cgroup/memory.max");
  if (!/^\d+$/.test(max)) return null;
  const cache = Number(read("/sys/fs/cgroup/memory.stat").match(/^inactive_file (\d+)/m)?.[1] ?? 0);
  return { max: Number(max), used: Number(read("/sys/fs/cgroup/memory.current")) - cache };
}
export const load1 = () => loadavg()[0]; // Windows has no such number and says 0
export function host(folder) {
  const box = container();
  let disk = { total: 0, used: 0 };
  try {
    const s = statfsSync(folder);
    disk = { total: s.blocks * s.bsize, used: (s.blocks - s.bfree) * s.bsize };
  } catch {}
  const total = Math.min(box?.max ?? Infinity, totalmem());
  return {
    memUsed: box && box.max < totalmem() ? box.used : totalmem() - freeMb() * 1048576, memLimit: total,
    diskUsed: disk.used, diskTotal: disk.total,
    load: loadavg().map((x) => Math.round(x * 100) / 100), cpus: cpus().length, uptime: Math.round(uptime()),
  };
}

// ---------- processes ----------
export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}
// A command that may start others: they end with it. Windows has no process groups; there taskkill walks the tree.
export const groupOptions = WINDOWS ? { windowsHide: true } : { detached: true };
export function killGroup(pid, signal = "SIGTERM") {
  if (!pid) return;
  try {
    if (WINDOWS) spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    else process.kill(-pid, signal);
  } catch {}
}
// Ask a process to end, and end it when it doesn't. On Windows a signal can't be caught, it is the end at once: there the
// programs take the end of their input for the question.
export async function endProcess(child, ms = 8000) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((r) => child.once("exit", () => r(true)));
  child.stdin?.end?.();
  if (!WINDOWS) child.kill("SIGTERM");
  if (!(await Promise.race([gone, sleep(ms).then(() => false)]))) WINDOWS ? killGroup(child.pid) : child.kill("SIGKILL");
  await gone;
}

// Servers an agent started for a test and left behind: they carry CF_AGENT in their environment, so nothing else on the
// computer is ever taken for one. [{ pid, ppid, age (seconds), cmd }]; Windows doesn't show this, and there is none.
export function leftBehind() {
  if (WINDOWS) return [];
  if (MAC) {
    // -E adds the environment of the user's own processes.
    const out = spawnSync("ps", ["-axEww", "-o", "pid=,ppid=,etime=,command="], { encoding: "utf8", maxBuffer: 64e6 }).stdout ?? "";
    return out.split("\n").flatMap((l) => {
      const m = l.match(/^\s*(\d+)\s+(\d+)\s+(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)\s+(.*)$/);
      if (!m || !/\sCF_AGENT=\S/.test(m[7])) return [];
      const age = Number(m[3] ?? 0) * 86400 + Number(m[4] ?? 0) * 3600 + Number(m[5]) * 60 + Number(m[6]);
      return [{ pid: Number(m[1]), ppid: Number(m[2]), age, cmd: m[7].replace(/\s[A-Za-z_][A-Za-z0-9_]*=.*$/s, "") }];
    });
  }
  const up = Number(read("/proc/uptime").split(" ")[0]);
  return readdirSync("/proc").filter((d) => /^\d+$/.test(d)).flatMap((d) => {
    if (!/(^|\0)CF_AGENT=[^\0]/.test(read(`/proc/${d}/environ`))) return [];
    const stat = read(`/proc/${d}/stat`);
    const f = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return f.length > 19 ? [{ pid: Number(d), ppid: Number(f[1]), age: up - Number(f[19]) / 100, cmd: read(`/proc/${d}/cmdline`).replace(/\0/g, " ") }] : [];
  });
}

// A browser that is on this computer, for looking at pages: its path, or null.
export function browser() {
  const set = process.env.PLAYWRIGHT_MCP_EXECUTABLE_PATH;
  if (set) return set;
  if (WINDOWS) {
    const roots = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA].filter(Boolean);
    return roots.flatMap((r) => [join(r, "Google/Chrome/Application/chrome.exe"), join(r, "Microsoft/Edge/Application/msedge.exe")]).find(existsSync) ?? null;
  }
  if (MAC) return ["Google Chrome", "Chromium", "Microsoft Edge", "Brave Browser"].flatMap((n) => [`/Applications/${n}.app/Contents/MacOS/${n}`, join(HOME, `Applications/${n}.app/Contents/MacOS/${n}`)]).find(existsSync) ?? null;
  return ["chromium", "google-chrome", "google-chrome-stable", "chromium-browser", "microsoft-edge", "brave-browser"].map(which).find(Boolean) ?? null;
}
