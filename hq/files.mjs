// Reading the agents' files. Programs that a model drives write them, so anything can be in there: half a line, a number
// where a name should be, control characters, half an emoji, a pipe or a folder where a file should be. Nothing here
// throws or waits, and what comes out is safe to show: plain text without control characters, and values of the type asked for.
import { openSync, closeSync, fstatSync, readSync, renameSync, constants } from "node:fs";

const MAX_FILE = 64 * 1024 * 1024;
const DEEPEST = 32;

// ---------- files ----------
// Windows refuses to replace a file that another program has open; it lets go in a moment.
export function replaceFile(from, to) {
  for (let i = 0; ; i++) {
    try {
      return renameSync(from, to);
    } catch (e) {
      if (process.platform !== "win32" || i >= 40) throw e;
      Bun.sleepSync(25);
    }
  }
}
// Without O_NONBLOCK, opening a pipe that nobody writes to would hold the whole server. Only ordinary files are read.
function openFile(path) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    const s = fstatSync(fd);
    if (s.isFile()) return { fd, size: s.size };
  } catch {}
  if (fd !== undefined) closeSync(fd);
  return null;
}
// Bytes `from`…`to` of a file, or null. A file that got shorter meanwhile gives what is still there.
export function readBytes(path, from = 0, to = Infinity) {
  const f = openFile(path);
  if (!f) return null;
  try {
    const end = Math.min(f.size, to);
    const buf = Buffer.alloc(Math.max(0, Math.min(end - from, MAX_FILE)));
    let n = 0;
    while (n < buf.length) {
      const got = readSync(f.fd, buf, n, buf.length - n, from + n);
      if (!got) break;
      n += got;
    }
    return buf.subarray(0, n);
  } catch {
    return null;
  } finally {
    closeSync(f.fd);
  }
}
export function readText(path) {
  const f = openFile(path);
  if (!f) return null;
  closeSync(f.fd);
  return f.size > MAX_FILE ? null : (readBytes(path)?.toString("utf8") ?? null);
}
// The last lines of a file that only grows.
export function readTail(path, maxBytes) {
  const f = openFile(path);
  if (!f) return "";
  closeSync(f.fd);
  const from = Math.max(0, f.size - maxBytes);
  const s = readBytes(path, from)?.toString("utf8") ?? "";
  return from ? s.slice(s.indexOf("\n") + 1) : s;
}

// ---------- text ----------
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]+/g; // all but tab and line breaks
export const plainText = (s) => s.replace(CONTROL, "").toWellFormed();
// Cutting text can split an emoji in two, and half of one breaks encodeURIComponent: that half goes as well.
export const cut = (s, n) => (s.length > n ? s.slice(0, n).replace(/[\ud800-\udbff]$/, "") : s);
export const cutStart = (s, n) => (s.length > n ? s.slice(-n).replace(/^[\udc00-\udfff]/, "") : s);

// ---------- JSON ----------
// Without the keys that reach an object's prototype.
const NEVER = new Set(["__proto__", "constructor", "prototype"]);
export function clean(v, depth = 0) {
  if (v === null || typeof v !== "object") return v;
  if (depth > 12) return null;
  if (Array.isArray(v)) return v.map((x) => clean(x, depth + 1));
  const out = {};
  for (const [k, x] of Object.entries(v)) if (!NEVER.has(k)) out[k] = clean(x, depth + 1);
  return out;
}
// What an agent wrote: also without the names that make String(x) or JSON.stringify(x) call something, and with its text
// made plain.
const METHODS = new Set(["toString", "toLocaleString", "valueOf", "toJSON"]);
export function fromAgents(v, depth = 0) {
  if (typeof v === "string") return plainText(v);
  if (v === null || typeof v !== "object") return v;
  if (depth > DEEPEST) return null;
  if (Array.isArray(v)) return v.map((x) => fromAgents(x, depth + 1));
  const out = {};
  for (const [k, x] of Object.entries(v)) if (!NEVER.has(k) && !METHODS.has(k)) out[k] = fromAgents(x, depth + 1);
  return out;
}
export function parseJson(text, other = null) {
  try {
    return text == null ? other : fromAgents(JSON.parse(text));
  } catch {
    return other;
  }
}
export const readJson = (path, other = null) => parseJson(readText(path), other);
// One object per line; a line that is anything else is skipped.
export function parseLines(text) {
  const out = [];
  for (const l of text.split("\n")) {
    const v = l.trim() ? parseJson(l) : null;
    if (isObj(v)) out.push(v);
  }
  return out;
}

// ---------- values of a known type ----------
export const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
export const obj = (v) => (isObj(v) ? v : {});
export const objects = (v) => (Array.isArray(v) ? v.filter(isObj) : []);
export const str = (v, max = 500, other = "") => (typeof v === "string" ? cut(v, max) : typeof v === "number" && Number.isFinite(v) ? String(v) : other);
export const num = (v, other = null) => (typeof v === "number" && Number.isFinite(v) ? v : other);
// A moment as ISO text, or null when it isn't one.
export function when(v) {
  if (typeof v === "number") return Math.abs(v) <= 8.64e15 ? new Date(v).toISOString() : null;
  return typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? v : null;
}
