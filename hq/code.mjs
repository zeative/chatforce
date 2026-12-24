// code.mjs — a project's files, changes and repository: /api/code/<slug>/… (docs/code.md).
//
// This server only looks: it can't write to the projects, and it never runs Git, because a repository can hold commands
// that run when Git reads it. So every question goes to the agents' side as a file in the outbox, and the answer comes back
// as a file (workspace/tools/code.mjs). What comes back was written by programs a model drives: it is passed on as data,
// and the page puts it in as text.
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, join } from "node:path";
import { clean, isObj, readBytes, readText, replaceFile, cut } from "./files.mjs";

const LOOK_MS = 25_000; // how long one request waits for its answer
const WORK_MS = 1500; // a commit or a push says after this what it is doing, and is asked about again
const LOST_MS = 10 * 60_000;
const MAX_SAVE = 4_500_000; // a file's text as JSON
const READS = { git: ["repo", "fresh"], diff: ["repo", "of", "space", "path", "from"], commits: ["repo"], branches: ["repo", "q"], files: ["path"], find: ["q", "in"], file: ["path"], raw: ["path"] };
const WORK = { commit: ["message", "files", "push", "pr", "branch"], push: [], pr: ["branch"], pull: [], branch: ["name"], switch: ["name"], init: [], publish: ["name", "private"], discard: ["files"], undo: ["undo"], save: ["path", "text", "was", "force"] };
const SHOWN = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/svg+xml", "application/pdf"]);
// A picture or a PDF opened by its own address runs nothing and loads nothing.
const CLOSED = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";

export function codeDesk({ DATA, OUTBOX, json, smallJson, sameOrigin, projects }) {
  const ASK = join(OUTBOX, "code");
  const ANSWERS = join(DATA, "agents", "_code");
  const waiting = new Map(); // id → when it was asked, for work that takes longer

  function ask(op, slug, args) {
    const id = randomUUID();
    const tmp = join(ASK, `.${id}.tmp`);
    try {
      mkdirSync(ASK, { recursive: true });
      writeFileSync(tmp, JSON.stringify({ op, slug, ...args, at: new Date().toISOString() }), { mode: 0o660 });
      replaceFile(tmp, join(ASK, `${id}.json`));
      return id;
    } catch {
      try {
        unlinkSync(tmp);
      } catch {}
      return null;
    }
  }
  // The answer, or where the work is after `ms`, or null when nobody answers.
  async function answer(id, ms) {
    let last = null;
    for (const [from, wait] = [Date.now(), [10, 15, 25, 40, 60]]; ; await Bun.sleep(wait.length > 1 ? wait.shift() : wait[0])) {
      let v = null;
      try {
        v = clean(JSON.parse(readText(join(ANSWERS, `${id}.json`))));
      } catch {} // not there yet
      if (isObj(v)) last = v;
      if (v?.done || Date.now() - from > ms) return last;
    }
  }
  const SILENT = { error: "The agents aren't answering. They may be starting." };
  function reply(v) {
    if (!v) return json({ ...SILENT, starting: true }, 503);
    const { done, status, error, ...more } = v;
    if (error) return json({ error: cut(String(error), 500), ...(more.starting ? { starting: true } : {}), ...(more.changed ? { changed: true } : {}) }, Number.isInteger(status) && status >= 400 && status < 600 ? status : 500);
    return json(more);
  }
  async function bytes(id, download) {
    const v = await answer(id, LOOK_MS);
    if (!v?.done || v.error) return reply(v?.done ? v : null);
    const body = readBytes(join(ANSWERS, `${id}.bin`));
    if (!body) return reply(null);
    const shown = !download && SHOWN.has(v.type);
    const name = basename(String(v.name ?? "file")).toWellFormed();
    return new Response(body, {
      headers: {
        "Content-Type": shown ? v.type : "application/octet-stream",
        "Content-Disposition": `${shown ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Content-Security-Policy": CLOSED, "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin", "Cache-Control": "private, no-store",
      },
    });
  }
  const pick = (names, from) => Object.fromEntries(names.filter((n) => from[n] !== undefined && from[n] !== null).map((n) => [n, from[n]]));

  // For someone who is signed in; null when the address isn't one of these.
  return async function handle(req, url) {
    const m = url.pathname.match(/^\/api\/code\/([^/]+)(?:\/([a-z]+))?$/);
    if (!m) return null;
    // Agents of an older Chatforce, which don't answer this: then the page shows no such tabs, and nothing is asked.
    if (!existsSync(ANSWERS)) return json({ error: "The agents here are of a version without this." }, 404);
    let slug;
    try {
      slug = decodeURIComponent(m[1]);
    } catch {
      return json({ error: "Bad request" }, 400);
    }
    if (!projects().some((p) => p.slug === slug)) return json({ error: "There is no such project." }, 404);
    const what = m[2];
    if (req.method === "GET" && Object.hasOwn(READS, what ?? "")) {
      const q = Object.fromEntries(url.searchParams);
      const args = pick(READS[what], q);
      for (const k of ["fresh", "space"]) if (k in args) args[k] = args[k] === "1";
      const id = ask(what, slug, args);
      if (!id) return reply(null);
      if (what === "raw") return bytes(id, q.download === "1");
      const v = await answer(id, LOOK_MS);
      return reply(v?.done ? v : null);
    }
    // Work that isn't done yet: { waiting, step }, and then again until it is.
    const progress = async (id, ms) => {
      const v = await answer(id, ms);
      if (v?.done) return waiting.delete(id), v.error ? reply(v) : reply({ ok: true, ...v });
      if (Date.now() - waiting.get(id) > LOST_MS) return waiting.delete(id), reply(null);
      return json({ waiting: id, step: typeof v?.step === "string" ? cut(v.step, 40) : null }, 202);
    };
    if (req.method === "GET" && what === "wait") {
      const id = url.searchParams.get("id") ?? "";
      return waiting.has(id) ? progress(id, 5000) : json({ error: "That isn't there any more." }, 404);
    }
    if (req.method !== "POST" || what) return json({ error: "Not found" }, 404);
    if (!sameOrigin(req, url)) return json({ error: "Bad origin" }, 403);
    const b = await smallJson(req, MAX_SAVE);
    if (!b || !Object.hasOwn(WORK, b.op)) return json({ error: "Bad request" }, 400);
    if (b.op === "undo") b.undo = b.id;
    const id = ask(b.op, slug, { repo: typeof b.repo === "string" ? b.repo : "", ...pick(WORK[b.op], b) });
    if (!id) return reply(null);
    waiting.set(id, Date.now());
    if (waiting.size > 200) waiting.delete(waiting.keys().next().value);
    return progress(id, WORK_MS);
  };
}
