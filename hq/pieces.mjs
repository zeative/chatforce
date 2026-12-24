// The things the team makes to be looked at: designs, pages, documents, slides, 3D models. The tool workspace/tools/piece.mjs
// writes each version into agents/_pieces/<project>/<id>/ by content (files/<sha256>, one line per version in
// versions.jsonl); this shows them.
//
//   GET  /api/pieces[?project=]                 what there is
//   GET  /api/pieces/<project>/<id>[?at=<v>]    one, with its versions, its pins and the address of its pages
//   GET  …/thumb/<v>  …/file/<v>/<what>         its picture; a download (zip, html, pdf, glb …)
//   POST …/pin  …/pin/<pin>  …/restore          a comment on a spot; close or reopen it; an earlier version back
//   GET  /p/<token>/<path>                      the pages themselves, for a frame
//
// A model wrote those pages, so they are treated like pages of a stranger. They get no origin (CSP sandbox), so no
// cookies, storage or session; they load nothing but files of the same version (default-src 'none' and this token's own
// path); nobody can open one as a page of its own, where it could pretend to be Chatforce; and a file is served only
// when its content has the hash it is named after, so a link planted in the folder leads nowhere. The token stands in for the
// sign-in, which a page without an origin can't have: it names one version of one piece and runs out within an hour and a half.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { crc32, deflateRawSync } from "node:zlib";
import { lstatSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cut, isObj, num, obj, objects, parseLines, plainText, readBytes, readJson, readText, replaceFile, str, when } from "./files.mjs";

const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const HASH = /^[0-9a-f]{64}$/;
const PIN = /^[a-z0-9]{6}$/;
const HOST = /^(\[[0-9a-f:]+\]|[a-z0-9.-]+)(:\d{1,5})?$/i;
const KINDS = ["design", "page", "document", "slides", "model"];
const PINS_PER_HOUR = 60;
const MAX_PINS = 200; // on one piece
const HALF_HOUR = 30 * 60_000;
const MSG = {
  login: "Please log in.", origin: "Invalid origin.", none: "That piece isn't there.", version: "That version isn't there.", closed: "This project's channel doesn't take messages.",
  note: "Write what should change, in 1200 characters or less.", spot: "That spot isn't valid.", hour: `Limit of ${PINS_PER_HOUR} comments per hour reached.`, store: "Comments can't be saved: STATE_DIR isn't writable.", outbox: "The chat bridge outbox can't be written to.",
};
const TYPES = {
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", json: "application/json",
  svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon",
  woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf", glb: "model/gltf-binary", gltf: "model/gltf+json", stl: "model/stl",
  mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav", mp4: "video/mp4", webm: "video/webm", md: "text/plain; charset=utf-8", txt: "text/plain; charset=utf-8", csv: "text/plain; charset=utf-8", wasm: "application/wasm",
};
const typeOf = (path) => TYPES[/\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase()] ?? "application/octet-stream";

// The same as in workspace/tools/piece/build.mjs, where an agent looks at its page with these; a test keeps them equal.
export function pageHeaders(host, base) {
  const own = `http://${host}${base}`; // http: also stands for https
  return {
    "Content-Security-Policy": [
      "sandbox allow-scripts", "default-src 'none'", `script-src ${own} 'unsafe-inline' 'unsafe-eval' data: blob:`, `style-src ${own} 'unsafe-inline' data: blob:`, `img-src ${own} data: blob:`, `font-src ${own} data: blob:`,
      `media-src ${own} data: blob:`, `connect-src ${own} data: blob:`, "worker-src blob: data:", "frame-src 'none'", "object-src 'none'", "form-action 'none'", "base-uri 'none'", `frame-ancestors http://${host} https://${host}`,
    ].join("; "),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-DNS-Prefetch-Control": "off",
    "Permissions-Policy": "accelerometer=(), autoplay=(), camera=(), clipboard-read=(), clipboard-write=(), display-capture=(), fullscreen=(), geolocation=(), gyroscope=(), microphone=(), midi=(), payment=(), usb=(), xr-spatial-tracking=()",
    "Access-Control-Allow-Origin": "*",
    "Cross-Origin-Resource-Policy": "cross-origin",
  };
}

// ---------- tokens ----------
const SECRET = randomBytes(32); // new with every start; an open page asks for a new address by itself
const mac = (s) => createHmac("sha256", SECRET).update(s).digest("base64url");
// The same for half an hour, so a page that is open keeps its address; good for one to one and a half hours.
export function tokenFor(project, id, v, now = Date.now()) {
  const body = `${project}.${id}.${v}.${(Math.floor(now / HALF_HOUR) + 3).toString(36)}`;
  return `${body}.${mac(body)}`;
}
export function readToken(token, now = Date.now()) {
  const m = /^([a-z0-9-]{1,64})\.([a-z0-9-]{1,64})\.(\d{1,6})\.([a-z0-9]{1,10})\.([\w-]{43})$/.exec(token);
  if (!m) return null;
  const want = Buffer.from(mac(`${m[1]}.${m[2]}.${m[3]}.${m[4]}`)), got = Buffer.from(m[5]);
  if (want.length !== got.length || !timingSafeEqual(want, got) || parseInt(m[4], 36) * HALF_HOUR <= now) return null;
  return { project: m[1], id: m[2], v: Number(m[3]) };
}

// ---------- what the tool wrote ----------
const stamp = (path) => {
  const s = statSync(path, { throwIfNoEntry: false });
  return s ? `${Math.floor(s.mtimeMs)}:${s.size}` : "0";
};
const cache = new Map();
function once(path, make) {
  const st = stamp(path);
  const hit = cache.get(path);
  if (hit?.st === st) return hit.v;
  const v = make(path);
  cache.delete(path);
  cache.set(path, { st, v });
  if (cache.size > 400) cache.delete(cache.keys().next().value);
  return v;
}
const oneLine = (v, max) => cut(plainText(str(v, 4000)).replace(/\s+/g, " ").trim(), max);
const pathOk = (p) => p.length <= 300 && !/(^|\/)\.{0,2}(\/|$)|[\\\u0000-\u001f]/.test(p);
const paths = (m) => Object.entries(obj(m)).filter(([p, h]) => pathOk(p) && typeof h === "string" && HASH.test(h));
function versionOf(x) {
  const v = num(x.v);
  if (!Number.isInteger(v) || v < 1 || v > 999_999 || !KINDS.includes(x.kind) || !when(x.at)) return null;
  const pages = new Map([...paths(x.files), ...paths(x.built)]);
  const size = (n, max) => (num(n) ? Math.min(max, Math.max(40, Math.round(n))) : undefined);
  const spot = (n) => Math.min(40_000, Math.max(-40_000, Math.round(num(n, 0))));
  const views = objects(x.views).slice(0, 100).filter((w) => pages.has(w.file)).map((w) => ({
    file: w.file, source: oneLine(w.source, 200) || w.file, title: oneLine(w.title, 80), ...(/^\?[\w%.~*+&=-]{1,600}$/.test(str(w.query, 700)) ? { query: w.query } : {}),
    ...(size(w.w, 4000) && size(w.h, 12_000) ? { x: spot(w.x), y: spot(w.y), w: size(w.w, 4000), h: size(w.h, 12_000), ...(w.auto === true ? { auto: true } : {}) } : {}), ...(oneLine(w.facts, 80) ? { facts: oneLine(w.facts, 80) } : {}),
  }));
  if (!views.length) return null;
  return {
    v, at: when(x.at), by: SLUG.test(str(x.by)) ? x.by : "", kind: x.kind, title: oneLine(x.title, 80) || "Untitled", note: cut(plainText(str(x.note, 1000)), 600),
    pages, source: new Map(paths(x.files)), views, thumb: HASH.test(str(x.thumb)) ? x.thumb : null,
    downloads: objects(x.downloads).slice(0, 40).filter((d) => /^[a-z0-9-]{1,20}$/.test(str(d.id)) && HASH.test(str(d.file))).map((d) => ({ id: d.id, name: oneLine(d.name, 100) || d.id, file: d.file, size: num(d.size, 0) })),
  };
}

// What a message in the channel says about the piece it shows, or null.
export const pieceOf = (p) => (isObj(p) && SLUG.test(str(p.project)) && SLUG.test(str(p.id)) && KINDS.includes(p.kind) && Number.isInteger(p.version) ? { project: p.project, id: p.id, title: oneLine(p.title, 80), kind: p.kind, version: p.version } : null);

let ctx = null;
const at = (project, id, ...more) => join(ctx.DATA, "agents", "_pieces", project, id, ...more);
const versionsOf = (project, id) => once(at(project, id, "versions.jsonl"), (f) => parseLines(readText(f) ?? "").slice(-200).map(versionOf).filter(Boolean));
// Comments an agent has dealt with, as it wrote them down next to the piece.
const doneIn = (project, id) => join(ctx.DATA, "projects", project, "pieces", id, "comments.jsonl");
const doneOf = (project, id) => once(doneIn(project, id), (f) => new Map(parseLines(readText(f) ?? "").filter((x) => PIN.test(str(x.done))).map((x) => [x.done, { by: SLUG.test(str(x.by)) ? x.by : "", at: when(x.at) }])));

const runningFile = () => join(ctx.DATA, "agents", "_running.json");
const busy = (project, key) => Object.entries(obj(readJson(runningFile()))).some(([k, r]) => (k.startsWith(`${key}@`) || r?.agent === key) && (k.split("@")[1] === project || r?.project === project));

// A file by its hash. What is read must be what the name says.
function content(project, id, hash) {
  const path = at(project, id, "files", hash);
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) return null;
  const body = readBytes(path);
  return body && createHash("sha256").update(body).digest("hex") === hash ? body : null;
}
const projectNames = (project) => ctx.projects().filter((p) => !project || p.slug === project);
function idsOf(project) {
  return once(join(ctx.DATA, "agents", "_pieces", project), (dir) => ctx.listDir(dir).filter((x) => SLUG.test(x)));
}

// ---------- pins ----------
// The owner's comments, each on a spot: { id, file, view, v, note, at, px, py, sel, text, fx, fy, at3, n3, closed }. They live in the
// web app's own state; the team gets each one as a message in the project's channel.
const pinFile = () => join(ctx.STATE, "pieces.json");
const pinsAll = () => obj(readJson(pinFile()));
function savePins(key, list) {
  const all = pinsAll();
  if (list.length) all[key] = list.slice(-MAX_PINS);
  else delete all[key];
  const tmp = join(ctx.STATE, `.pieces-${randomBytes(6).toString("hex")}.tmp`);
  try {
    writeFileSync(tmp, JSON.stringify(all) + "\n", { mode: 0o640 });
    replaceFile(tmp, pinFile());
    return true;
  } catch {
    try {
      unlinkSync(tmp);
    } catch {}
    return false;
  }
}
const part = (v, min = 0, max = 1) => (num(v) === null ? undefined : Math.min(max, Math.max(min, v)));
const vec = (v) => (isObj(v) && [v.x, v.y, v.z].every((n) => num(n) !== null && Math.abs(n) < 1e6) ? { x: v.x, y: v.y, z: v.z } : undefined);
// What the page in the frame says about a spot is only words: one line, short, nothing that could look like the rest of
// the message.
const words = (v, max) => oneLine(v, max * 2).replace(/["`<>]/g, "'").slice(0, max).toWellFormed();
function spotOf(b) {
  const spot = { px: part(b.px), py: part(b.py), fx: part(b.fx), fy: part(b.fy), sel: oneLine(b.sel, 300).replace(/[^\w\s.#>:()\[\]="'~^$*|\\-]/gu, ""), text: words(b.text, 120), at3: vec(b.at3), n3: vec(b.n3) };
  return spot.px === undefined || spot.py === undefined ? null : Object.fromEntries(Object.entries(spot).filter(([, v]) => v !== undefined && v !== ""));
}
// A page can be on several boards, each with its own width.
const keyOf = (view) => (view.w ? `${view.file}@${view.w}` : view.file);
const round = (n, d = 1) => String(Math.round(n * 10 ** d) / 10 ** d);
export function messageFor({ id, title, v, pin, code, board }) {
  // JSCAD counts in millimetres with Z up, a GLB file in metres with Y up; the agent reads the numbers of its own file.
  const p = pin.at3;
  const where = p ? (code ? `x ${round(p.x * 1000)}, y ${round(-p.z * 1000)}, z ${round(p.y * 1000)} mm` : `x ${round(p.x, 3)}, y ${round(p.y, 3)}, z ${round(p.z, 3)} m`) : `${round(pin.px * 100)}%, ${round(pin.py * 100)}%${board ? ` of ${board.title}, ${board.w} wide` : ""}`;
  const what = [p ? "" : pin.sel && cut(pin.sel, 200), pin.text && `${p ? "part " : ""}"${pin.text}"`].filter(Boolean).join(" ");
  return `> ${title} v${v} · pieces/${id}/${pin.file} · comment ${pin.id}\n> at ${where}${what ? `: ${what}` : ""}\n\n${pin.note}`;
}

// ---------- a ZIP ----------
export function zip(files) {
  const parts = [], index = [];
  let offset = 0;
  for (const [path, body] of files) {
    const name = Buffer.from(path), packed = deflateRawSync(body);
    const less = packed.length < body.length;
    const data = less ? packed : body;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6); // names are UTF-8
    head.writeUInt16LE(less ? 8 : 0, 8);
    head.writeUInt16LE(0x21, 12); // 1 January 1980
    head.writeUInt32LE(crc32(body), 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(body.length, 22);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    head.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(offset, 42);
    parts.push(head, name, data);
    index.push(entry, name);
    offset += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(index), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

// ---------- requests ----------
const plain = (text, status) => new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'self'; sandbox", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" } });

function servePage(req, url) {
  const m = /^\/p\/([^/]+)\/(.+)$/.exec(url.pathname);
  const host = req.headers.get("host") ?? "";
  if (req.method !== "GET" || !m || !HOST.test(host)) return plain("Not found", 404);
  const t = readToken(m[1]);
  if (!t) return plain("This page's address has run out. Open it again in Chatforce.", 403);
  // Only inside Chatforce, never as a page of its own under Chatforce's address.
  if (req.headers.get("sec-fetch-dest") === "document") return plain("Open this in Chatforce.", 403);
  let path;
  try {
    path = decodeURIComponent(m[2]);
  } catch {
    return plain("Not found", 404);
  }
  const hash = versionsOf(t.project, t.id).find((x) => x.v === t.v)?.pages.get(path);
  const body = hash && content(t.project, t.id, hash);
  if (!body) return plain("Not found", 404);
  return new Response(body, { headers: { ...pageHeaders(host, `/p/${m[1]}/`), "Content-Type": typeOf(path), "Cache-Control": "private, max-age=3600, immutable" } });
}

const brief = (project, id, x, pins, done) => ({ project, id, kind: x.kind, title: x.title, version: x.v, at: x.at, by: x.by, thumb: !!x.thumb, open: pins.filter((p) => !p.closed && !done.has(p.id)).length });
function versionedJson(url, v, make) {
  return ctx.json(url.searchParams.get("v") === v ? { v, same: true } : { v, data: make() });
}

async function answer(req, url) {
  if (url.pathname.startsWith("/p/")) return servePage(req, url);
  const { json } = ctx;
  if (!ctx.validSession(req)) return json({ error: MSG.login, login: true }, 401);
  const post = req.method === "POST";
  if (post && !ctx.sameOrigin(req, url)) return json({ error: MSG.origin }, 403);
  if (!post && req.method !== "GET") return json({ error: MSG.none }, 405);
  const [, , , project, id, what, one, two] = url.pathname.split("/");

  if (project === undefined && !post) {
    const of = url.searchParams.get("project");
    if (of !== null && !SLUG.test(of)) return json({ error: MSG.none }, 404);
    const all = projectNames(of).flatMap((p) => idsOf(p.slug).map((x) => ({ project: p.slug, id: x })));
    const v = createHash("sha256").update([stamp(pinFile()), ...all.map((p) => `${p.project}/${p.id} ${stamp(at(p.project, p.id, "versions.jsonl"))} ${stamp(doneIn(p.project, p.id))}`)].join("|")).digest("base64url").slice(0, 16);
    return versionedJson(url, v, () => {
      const pins = pinsAll();
      return all.flatMap((p) => {
        const last = versionsOf(p.project, p.id).at(-1);
        return last ? [brief(p.project, p.id, last, objects(pins[`${p.project}/${p.id}`]), doneOf(p.project, p.id))] : [];
      }).sort((a, b) => (a.at < b.at ? 1 : -1));
    });
  }

  if (!SLUG.test(project ?? "") || !SLUG.test(id ?? "") || !projectNames(project).length) return json({ error: MSG.none }, 404);
  const versions = versionsOf(project, id);
  const last = versions.at(-1);
  if (!last) return json({ error: MSG.none }, 404);
  const key = `${project}/${id}`;
  const pick = (n) => versions.find((x) => String(x.v) === n);

  if (!what && !post) {
    const of = url.searchParams.get("at");
    const x = of ? pick(of) : last;
    if (!x) return json({ error: MSG.version }, 404);
    const base = `/p/${tokenFor(project, id, x.v)}/`;
    const v = createHash("sha256").update([base, stamp(at(project, id, "versions.jsonl")), stamp(doneIn(project, id)), stamp(pinFile()), busy(project, last.by)].join("|")).digest("base64url").slice(0, 16);
    return versionedJson(url, v, () => {
      const pins = objects(pinsAll()[key]), done = doneOf(project, id);
      return {
        ...brief(project, id, last, pins, done), busy: busy(project, last.by), shown: { v: x.v, at: x.at, by: x.by, note: x.note, title: x.title, base, views: x.views },
        versions: versions.map((y) => ({ v: y.v, at: y.at, by: y.by, note: y.note, thumb: !!y.thumb })).reverse(),
        downloads: [...x.downloads.map(({ file, ...d }) => d), ...(x.source.size > 1 || !x.downloads.length ? [{ id: "zip", name: "ZIP" }] : [])],
        pins: pins.map((p) => ({ ...p, done: done.get(p.id) ?? null })),
      };
    });
  }
  if (what === "thumb" && !post) {
    const x = pick(one);
    const body = x?.thumb && content(project, id, x.thumb);
    if (!body || body.toString("latin1", 0, 4) !== "RIFF" || body.toString("latin1", 8, 12) !== "WEBP") return json({ error: MSG.none }, 404);
    return new Response(body, { headers: { "Content-Type": "image/webp", "Content-Security-Policy": "default-src 'none'; sandbox", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=86400, immutable" } });
  }
  if (what === "file" && !post) {
    const x = pick(one);
    const d = x?.downloads.find((y) => y.id === two);
    const files = two === "zip" && x ? [...x.source].map(([path, hash]) => [path, content(project, id, hash)]) : null;
    const body = d ? content(project, id, d.file) : files?.every(([, b]) => b) ? zip(files) : null;
    if (!body) return json({ error: MSG.none }, 404);
    const ext = two.replace(/-\d+$/, "");
    const name = `${x.title}${d && /-\d+$/.test(two) ? ` ${d.name.split(", ").at(-1)}` : ""} v${x.v}`.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim();
    return new Response(body, { headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="${id}-v${x.v}.${ext}"; filename*=UTF-8''${encodeURIComponent(`${name}.${ext}`)}`, "Content-Security-Policy": "default-src 'none'; sandbox", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" } });
  }

  if (post && ["pin", "restore"].includes(what)) {
    const body = await ctx.smallJson(req);
    if (!body) return json({ error: MSG.spot }, 400);
    if (what === "pin" && one) {
      const pins = objects(pinsAll()[key]);
      if (!pins.some((p) => p.id === one)) return json({ error: MSG.none }, 404);
      if (!savePins(key, pins.map((p) => (p.id === one ? { ...p, closed: body.closed === true } : p)))) return json({ error: MSG.store }, 503);
      return json({ ok: true });
    }
    if (projectNames(project)[0].status !== "active") return json({ error: MSG.closed }, 400);
    const x = pick(String(num(body.v)));
    if (!x) return json({ error: MSG.version }, 400);
    // Whoever made this version changes it; when they are gone, the lead gets the message.
    const maker = ctx.members().find((m) => m.key === last.by && m.agent && !m.gone);
    if (!maker && !ctx.lead()) return json({ error: MSG.closed }, 400);
    const bucket = `#${project} pieces`;
    const limit = ctx.overLimit(bucket, PINS_PER_HOUR, MSG.hour);
    if (limit) return json({ error: limit }, 429);
    const send = (text) => ctx.drop({ type: "channel", project, to: maker ? [maker.key] : [], text });
    if (what === "restore") {
      if (!send(`> ${x.title} v${x.v} · pieces/${id}\n\nMake version ${x.v} the newest one again: piece.mjs restore ${id} ${x.v}`)) return json({ error: MSG.outbox }, 503);
      ctx.countSent(bucket);
      return json({ ok: true }, 202);
    }
    const spot = spotOf(body);
    const view = x.views.find((w) => keyOf(w) === body.view);
    const note = plainText(str(body.note, 4000)).trim();
    if (!spot || !view) return json({ error: MSG.spot }, 400);
    if (!note || note.length > 1200) return json({ error: MSG.note }, 400);
    const pins = objects(pinsAll()[key]);
    const pin = { id: [...randomBytes(6)].map((b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join(""), file: view.source, view: keyOf(view), v: x.v, note, at: new Date().toISOString(), ...spot };
    if (!savePins(key, [...pins, pin])) return json({ error: MSG.store }, 503);
    if (!send(messageFor({ id, title: x.title, v: x.v, pin, code: /\.js$/i.test(view.source), board: x.kind === "design" && x.views.length > 1 ? view : null }))) {
      savePins(key, pins);
      return json({ error: MSG.outbox }, 503);
    }
    ctx.countSent(bucket);
    return json({ ok: true, pin: { ...pin, done: null } }, 202);
  }
  return json({ error: MSG.none }, 404);
}

export async function pieces(req, url, more) {
  ctx ??= more;
  try {
    return await answer(req, url);
  } catch (e) {
    console.error("pieces:", e);
    return plain("Server error.", 500);
  }
}
