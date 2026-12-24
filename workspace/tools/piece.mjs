#!/usr/bin/env bun
// piece.mjs — the things the team makes to be looked at: a design, a page, a document, slides, a 3D model. Each is a
// plain folder in the project, projects/<slug>/pieces/<id>/, that any agent can write and git can keep.
//
// Usage:
//   new <id> <design|page|document|slides|model> "<Title>"   make the folder, with a start that already works
//   look <id>                                pictures of it as the owner will see it, and what is wrong with it
//   show <id> ["<one sentence>"] [--fixes <comment,comment>]   put it in the project's channel as a new version
//   comments <id>                            what the owner pinned on it and is still open
//   font <id> "<Family>" ["400,700"] [--italic]   put a Google font into the folder (only files in the folder load)
//   restore <id> <version>                   make an earlier version the newest one again
//   list                                     the project's pieces
//   (--project <slug> when the command doesn't run in the project's folder)
//
// piece.json: { "kind", "title" } and
//   design     "boards": [{ "file", "title", "w", "h"?, "x"?, "y"? }]; without h a board is as tall as its content.
//                                          One page that adapts can be on several boards, each with its own w
//   page       "entry": "index.html"         document   "entry": "document.md" (Markdown; --- is a new page on paper)
//   slides     01.html, 02.html …: one <section> of 1280 x 720 each, all with deck.css
//   model      "entry": model.js (JSCAD) or a .glb; "camera": "35deg 65deg auto", "background": "#18181b"
//
// What was shown is kept in ~/agents/_pieces/<slug>/<id>/, by content: files/<sha256> and one line per version in
// versions.jsonl. The web app shows only that, so nobody sees a page while it is being changed.

import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { AGENTS, CHANNEL_LOG, ENGINE, PROJECTS, TOOLS, channelPost, die, discord, parseArgs, readJson, team, usage, whoami, writeJson } from "./lib.mjs";
import { BUN, replaceFile } from "./os.mjs";
import { KINDS, SLIDE, build, pageHeaders, readFolder, typeOf, viewKey } from "./piece/build.mjs";
import { findBrowser, withBrowser } from "./piece/browser.mjs";

export const STORE = join(AGENTS, "_pieces");
const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const KEEP = 60; // versions of one piece; the oldest go first
const hashOf = (b) => createHash("sha256").update(b).digest("hex");
const folder = (p) => join(PROJECTS, p.project, "pieces", p.id);
const store = (p) => join(STORE, p.project, p.id);
const lines = (file) => {
  try {
    return readFileSync(file, "utf8").split("\n").flatMap((l) => {
      try {
        const v = JSON.parse(l);
        return v && typeof v === "object" ? [v] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
};
export const versions = (p) => lines(join(store(p), "versions.jsonl")).filter((x) => Number.isInteger(x.v));
// What a piece is made of, as one value: the same files give the same one.
const stampOf = (files) => hashOf([...files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, body]) => `${path}\0${hashOf(body)}`).join("\n"));

// ---------- the owner's comments ----------
// They come as messages in the project's channel (written by hq/pieces.mjs):
//   > Landing page v3 · pieces/landing/desktop.html · comment k3f9a2
//   > at 62%, 18%: main > a.cta "Start free trial"
//
//   Bigger
const COMMENT = /^> (.{1,120}) v(\d+) · pieces\/([a-z0-9-]+)\/(.{1,200}) · comment ([a-z0-9]{6})\n(?:> at (.*)\n)?\n?([\s\S]*)$/;
export function readComment(text) {
  const m = COMMENT.exec(String(text ?? ""));
  return m ? { id: m[5], piece: m[3], file: m[4], v: Number(m[2]), at: m[6] ?? "", note: m[7].trim() } : null;
}
const closed = (p) => new Map(lines(join(folder(p), "comments.jsonl")).filter((x) => typeof x.done === "string").map((x) => [x.done, x]));
export function comments(p) {
  const done = closed(p);
  return lines(CHANNEL_LOG)
    .filter((e) => e.from === "owner" && e.project === p.project)
    .map((e) => readComment(e.text))
    .filter((c) => c?.piece === p.id)
    .map((c) => ({ ...c, done: done.has(c.id) }));
}

// ---------- looking ----------
const FACTS = `(() => {
  const r = document.scrollingElement, W = innerWidth, H = innerHeight;
  const name = (n) => n.localName + (n.id ? "#" + n.id : [...n.classList].slice(0, 2).map((c) => "." + c).join(""));
  const words = (n) => [...n.childNodes].some((c) => c.nodeType === 3 && c.data.trim());
  const out = { h: r.scrollHeight, wide: [], cut: [], images: [] };
  if (r.scrollWidth > W + 1) for (const n of document.body.querySelectorAll("*")) {
    const b = n.getBoundingClientRect();
    if (b.width && b.right > W + 1 && b.left < W && out.wide.length < 3 && getComputedStyle(n).position !== "fixed") out.wide.push(name(n) + " reaches " + Math.round(b.right));
  }
  for (const n of document.body.querySelectorAll("*")) {
    const b = n.getBoundingClientRect();
    if (b.height && b.bottom > H + 3 && b.top < r.scrollHeight && words(n) && out.cut.length < 3) out.cut.push(name(n) + " ends at " + Math.round(b.bottom));
  }
  for (const i of document.images) if (i.complete && !i.naturalWidth) out.images.push(i.getAttribute("src") || "(no src)");
  return out;
})()`;
const escape = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
// Several pictures on one: what the owner sees first, and what an agent opens first.
function sheet(items, W, H, { cover = false, columns = 0 } = {}) {
  const box = (i, x, y, w, h) => `<figure style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"><img src="/${i.src}"></figure>${i.label ? `<figcaption style="left:${x}px;top:${y - 21}px;width:${w}px">${escape(i.label)}</figcaption>` : ""}`;
  let html = "", height = H;
  if (cover) html = box(items[0], 0, 0, W, H);
  else if (columns) {
    const gap = 28, w = (W - gap * (columns + 1)) / columns;
    let y = gap + 20;
    for (let i = 0; i < items.length; i += columns) {
      const row = items.slice(i, i + columns);
      row.forEach((x, j) => (html += box(x, gap + j * (w + gap), y, w, (w * x.h) / x.w)));
      y += Math.max(...row.map((x) => (w * x.h) / x.w)) + gap + 20;
    }
    height = y - 20;
  } else {
    const pad = 56, gap = 40;
    const k = (W - pad * 2 - gap * (items.length - 1)) / items.reduce((n, i) => n + i.w, 0);
    let x = pad;
    for (const i of items) (html += box(i, x, pad, i.w * k, i.h * k)), (x += i.w * k + gap);
  }
  return { height: Math.round(height), html: `<!DOCTYPE html><meta charset="utf-8"><style>body{margin:0;background:#1f1f23;overflow:hidden}figure{position:absolute;margin:0;overflow:hidden;border-radius:${cover ? 0 : 8}px}img{display:block;width:100%;height:${cover ? "100%" : "auto"};object-fit:cover;object-position:top}figcaption{position:absolute;font:500 14px system-ui,sans-serif;color:#b9b9c2;white-space:nowrap;overflow:hidden}</style>${html}` };
}

export async function look(p, { exe }) {
  const made = await build(folder(p));
  const { kind, views } = made;
  const dir = join(store(p), "look");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const out = { hash: stampOf(made.files), at: new Date().toISOString(), sizes: {}, lines: [], notes: [...made.notes] };
  const extra = new Map(); // pictures and sheets, for the pages that put them together
  const keep = (name, body) => {
    writeFileSync(join(dir, name), body);
    extra.set(name, body);
    return join(dir, name);
  };
  const base = `/${randomUUID()}/`;
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0, idleTimeout: 30,
    fetch(req) {
      const path = decodeURIComponent(new URL(req.url).pathname);
      const host = `127.0.0.1:${server.port}`;
      if (req.headers.get("host") !== host) return new Response("", { status: 403 });
      const mine = path.startsWith(base) ? path.slice(base.length) : null;
      const body = mine === null ? extra.get(path.slice(1)) : (made.built.get(mine) ?? made.files.get(mine));
      if (!body) return new Response("Not found", { status: 404 });
      return new Response(body, { headers: { "Content-Type": typeOf(path), "Cache-Control": "no-store", ...(mine === null ? {} : pageHeaders(host, base)) } });
    },
  });
  const url = (v) => `http://127.0.0.1:${server.port}${base}${v.file.split("/").map(encodeURIComponent).join("/")}${v.query ?? ""}`;
  const twice = new Set(views.map((v) => v.file)).size < views.length;
  const name = (v, more = "") => `${(twice ? v.title.toLowerCase() : (v.source ?? v.file).replace(/\.[^.]+$/, "")).replace(/[^\w-]+/g, "-")}${more}.png`;
  try {
    await withBrowser({ exe, lock: join(STORE, ".browser") }, async ({ open }) => {
      const compose = async (file, items, w, h, o = {}) => {
        const s = sheet(items, w, h, o);
        extra.set("sheet.html", s.html);
        const page = await open(`http://127.0.0.1:${server.port}/sheet.html`, { width: w, height: s.height, settle: 0 });
        const at = keep(file, await page.shot(file.endsWith(".webp") ? { type: "webp", quality: 84 } : {}));
        await page.close();
        return at;
      };
      const tell = (page, v, facts, fixed) => {
        const at = twice ? `${v.file}, ${v.title}` : (v.source ?? v.file);
        for (const s of page.said) out.notes.push(`${at}: ${s}`);
        for (const s of facts?.images ?? []) out.notes.push(`${at}: the image ${s} doesn't load.`);
        for (const s of facts?.wide ?? []) out.notes.push(`${at}: too wide, ${s} of ${fixed?.w}.`);
        if (fixed?.h) for (const s of facts?.cut ?? []) out.notes.push(`${at}: cut off at the bottom, ${s} of ${fixed.h}.`);
      };
      const pics = [];
      if (kind === "design" || kind === "slides") {
        for (const v of views) {
          const page = await open(url(v), { width: v.w, height: v.h });
          const facts = await page.run(FACTS);
          let h = v.h;
          if (v.auto) {
            h = out.sizes[viewKey(v)] = Math.min(12000, Math.max(120, facts.h));
            await page.size(v.w, h);
            await page.ready();
          }
          pics.push({ src: name(v), w: v.w, h, label: v.title });
          out.lines.push([`${twice ? v.title : v.file}  ${v.w} x ${h}`, keep(name(v), await page.shot())]);
          tell(page, v, facts, { w: v.w, h: v.auto ? 0 : v.h });
          await page.close();
        }
        if (views.length > 1) out.lines.unshift(["all together", await compose("all.png", pics, 1600, 1000, kind === "slides" ? { columns: views.length < 5 ? 2 : 3 } : { columns: views.length })]);
        await compose("thumb.webp", pics, 1200, 750, { cover: kind === "slides" });
      } else if (kind === "page" || kind === "document") {
        const [v] = views;
        for (const [w, h, more] of kind === "page" ? [[1440, 900, ""], [390, 844, "-phone"]] : [[900, 1200, ""]]) {
          const page = await open(url(v), { width: w, height: h, touch: w < 600 });
          const facts = await page.run(FACTS);
          const all = Math.min(12000, facts.h);
          if (!more) pics.push({ src: "first.png", w, h }), keep("first.png", await page.shot());
          // A long page in parts, so its words can still be read in a picture.
          const step = w < 600 ? 1700 : 1500;
          const n = Math.ceil((all - 200) / step) || 1;
          for (let i = 0; i < n; i++) {
            const y = i * step, height = i === n - 1 ? all - y : step;
            out.lines.push([`${w} wide${n > 1 ? `, part ${i + 1} of ${n}` : ""}`, keep(name(v, `${more}${n > 1 ? `-${i + 1}` : ""}`), await page.shot({ clip: { y, width: w, height } }))]);
          }
          tell(page, v, facts, { w });
          await page.close();
        }
        await compose("thumb.webp", pics, 1200, 750, { cover: true });
      } else {
        const page = await open(url(views[0]), { width: 1000, height: 760 });
        const loaded = await page.run(`new Promise((r) => { const t = Date.now(); const f = () => document.documentElement.dataset.loaded || Date.now() - t > 20000 ? r(document.documentElement.dataset.loaded ?? "") : setTimeout(f, 50); f(); })`);
        if (loaded !== "1") out.notes.push(`${views[0].source}: the model didn't load.`);
        for (const [label, orbit] of [["As shown", ""], ["Front", "0deg 80deg auto"], ["Back", "215deg 65deg auto"], ["Top", "0deg 8deg auto"]]) {
          await page.run(`(async () => { const v = document.querySelector("model-viewer"); if (${JSON.stringify(orbit)}) { v.cameraOrbit = ${JSON.stringify(orbit)}; await v.updateComplete; v.jumpCameraToGoal(); } await new Promise((r) => setTimeout(r, 500)); })()`);
          const file = `${label.toLowerCase().replace(/\W+/g, "-")}.png`;
          keep(file, await page.shot());
          pics.push({ src: file, w: 1000, h: 760, label });
        }
        tell(page, views[0]);
        await page.close();
        out.lines.push(["from four sides", await compose("all.png", pics, 1600, 1000, { columns: 2 })]);
        await compose("thumb.webp", pics, 1200, 750, { cover: true });
      }
      if (kind === "document" || kind === "slides") {
        const html = made.downloads.find((d) => d.id === "html").body;
        extra.set("print.html", html);
        const page = await open(`http://127.0.0.1:${server.port}/print.html`, { width: kind === "slides" ? SLIDE.w : 900, height: 1200, settle: kind === "slides" ? 600 : 100 });
        const pdf = await page.pdf();
        writeFileSync(join(dir, "print.pdf"), pdf);
        out.pages = (pdf.toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;
        await page.close();
      }
    });
  } finally {
    server.stop(true);
  }
  out.notes = [...new Set(out.notes)];
  const { lines: _, notes: __, ...rest } = out;
  writeJson(join(dir, "look.json"), rest);
  return { ...out, title: made.title };
}

// ---------- showing ----------
function locked(p, fn) {
  const lock = join(store(p), ".lock");
  mkdirSync(store(p), { recursive: true });
  for (let i = 0; ; i++) {
    try {
      mkdirSync(lock);
      break;
    } catch {
      if (Date.now() - (statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > 60_000) rmSync(lock, { recursive: true, force: true });
      if (i > 400) throw new Error("another version is being kept right now; try again");
      Bun.sleepSync(50);
    }
  }
  try {
    return fn();
  } finally {
    rmdirSync(lock);
  }
}
function keepFile(p, body) {
  const hash = hashOf(body);
  const at = join(store(p), "files", hash);
  if (!existsSync(at)) {
    mkdirSync(dirname(at), { recursive: true });
    const tmp = `${at}.${process.pid}.tmp`;
    writeFileSync(tmp, body);
    chmodSync(tmp, 0o644); // the web app reads it as another user in Docker
    replaceFile(tmp, at);
  }
  return hash;
}
const refs = (x) => [...Object.values(x.files ?? {}), ...Object.values(x.built ?? {}), ...(x.downloads ?? []).map((d) => d.file), x.thumb].filter(Boolean);
function addVersion(p, entry) {
  return locked(p, () => {
    const all = versions(p);
    const v = Math.max(0, ...all.map((x) => x.v)) + 1;
    const next = [...all, { v, at: new Date().toISOString(), ...entry }].slice(-KEEP);
    const file = join(store(p), "versions.jsonl");
    writeFileSync(`${file}.tmp`, next.map((x) => JSON.stringify(x)).join("\n") + "\n");
    chmodSync(`${file}.tmp`, 0o644);
    replaceFile(`${file}.tmp`, file);
    if (all.length >= KEEP) {
      const used = new Set(next.flatMap(refs));
      for (const f of readdirSync(join(store(p), "files"))) if (!used.has(f)) rmSync(join(store(p), "files", f), { force: true });
    }
    return v;
  });
}
// Only this piece's folder goes into the commit, whatever else is being worked on in the project.
function commit(p, message) {
  const dir = join(PROJECTS, p.project);
  const git = (...a) => spawnSync("git", ["-C", dir, ...a], { encoding: "utf8", windowsHide: true, timeout: 30_000 });
  if (git("rev-parse", "--git-dir").status !== 0) return "";
  const path = `pieces/${p.id}`;
  const as = process.env.GIT_AUTHOR_NAME ? [] : ["-c", "user.name=Manager", "-c", "user.email=manager@chatforce.local"];
  for (let i = 0; i < 20; i++) {
    const add = git("add", "-A", "--", path);
    const r = add.status === 0 ? git(...as, "commit", "-q", "--no-verify", "-m", message, "--", path) : add;
    const said = `${r.stderr}${r.stdout}`;
    if (r.status === 0 || /nothing to commit|no changes added/i.test(said)) return "";
    if (!/index\.lock|unable to create/i.test(said)) return said.trim().split("\n")[0];
    Bun.sleepSync(250);
  }
  return "git was busy";
}
function announce(p, me, x, v, text) {
  channelPost({ from: me, project: p.project, text, piece: { project: p.project, id: p.id, title: x.title, kind: x.kind, version: v } });
  // Discord can't show the card, so it gets the picture.
  if (!discord()) return;
  const pic = ["all.png", "first.png"].map((f) => join(store(p), "look", f)).find(existsSync);
  spawnSync(BUN, [join(TOOLS, "discord.mjs"), "say", me, text, "--channel", p.project, "--no-hq", ...(pic ? ["--file", pic] : [])], { stdio: "ignore", windowsHide: true, timeout: 60_000 });
}
function fix(p, me, ids, v) {
  if (!ids.length) return;
  const known = new Map(comments(p).map((c) => [c.id, c]));
  const wrong = ids.filter((id) => !known.has(id));
  if (wrong.length) throw new Error(`there is no comment ${wrong.join(", ")} (see: comments ${p.id})`);
  appendFileSync(join(folder(p), "comments.jsonl"), ids.map((id) => JSON.stringify({ done: id, by: me, at: new Date().toISOString(), ...(v ? { v } : {}), note: known.get(id).note }) + "\n").join(""));
}
const said = (v) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, " ").trim().slice(0, 600);

export async function show(p, me, note, { ids = [], exe } = {}) {
  const made = await build(folder(p));
  const hash = stampOf(made.files);
  const seen = readJson(join(store(p), "look", "look.json"), {});
  const looked = seen.hash === hash;
  if (!looked && exe) throw new Error(`look at it first, it has changed since the last time:\n  bun "${join(TOOLS, "piece.mjs")}" look ${p.id}`);
  fix(p, me, ids, Math.max(0, ...versions(p).map((x) => x.v)) + 1);
  const put = (m) => Object.fromEntries([...m].map(([path, body]) => [path, keepFile(p, body)]));
  const pic = (f) => (looked && existsSync(join(store(p), "look", f)) ? readFileSync(join(store(p), "look", f)) : null);
  const pdf = pic("print.pdf");
  const thumb = pic("thumb.webp");
  const x = {
    by: me, kind: made.kind, title: made.title, note: said(note),
    views: made.views.map((v) => (looked && seen.sizes?.[viewKey(v)] ? { ...v, h: seen.sizes[viewKey(v)], auto: undefined } : v)),
    files: put(made.files), built: put(made.built),
    downloads: [...(pdf ? [{ id: "pdf", name: "PDF", body: pdf }] : []), ...made.downloads].map((d) => ({ id: d.id, name: d.name, file: keepFile(p, d.body), size: d.body.length })),
    ...(thumb ? { thumb: keepFile(p, thumb) } : {}), ...(looked && seen.pages ? { pages: seen.pages } : {}), ...(ids.length ? { fixes: ids } : {}),
  };
  const v = addVersion(p, x);
  const trouble = commit(p, `${x.title} v${v}${x.note ? `: ${x.note.split("\n")[0].slice(0, 100)}` : ""}`);
  announce(p, me, x, v, x.note || `${x.title}, version ${v}`);
  return { v, title: x.title, trouble };
}

export function restore(p, me, from) {
  const old = versions(p).find((x) => x.v === from);
  if (!old) throw new Error(`there is no version ${from} (there are ${versions(p).map((x) => x.v).join(", ") || "none"})`);
  const read = (hash) => readFileSync(join(store(p), "files", hash));
  const files = Object.entries(old.files).map(([path, hash]) => [path, read(hash)]); // all of it, before anything changes
  mkdirSync(folder(p), { recursive: true });
  for (const path of readFolder(folder(p)).files.keys()) if (!(path in old.files)) rmSync(join(folder(p), path), { force: true });
  for (const [path, body] of files) {
    mkdirSync(dirname(join(folder(p), path)), { recursive: true });
    writeFileSync(join(folder(p), path), body);
  }
  const { v: _, at: __, fixes: ___, ...rest } = old;
  const v = addVersion(p, { ...rest, by: me, note: `Back to version ${from}`, from });
  rmSync(join(store(p), "look"), { recursive: true, force: true });
  const trouble = commit(p, `${old.title} v${v}: back to version ${from}`);
  announce(p, me, old, v, `Back to version ${from}`);
  return { v, title: old.title, trouble };
}

// ---------- a start ----------
const page = (title, body, css = "styles.css") => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<link rel="stylesheet" href="${css}">
</head>
<body>
${body}
</body>
</html>
`;
const STARTS = {
  design: (t) => ({
    "piece.json": { kind: "design", title: t, boards: [{ file: "index.html", title: "Desktop", w: 1440 }, { file: "index.html", title: "Tablet", w: 834 }, { file: "index.html", title: "Phone", w: 390 }] },
    "styles.css": "* { box-sizing: border-box; }\nbody { margin: 0; font: 16px/1.5 system-ui, sans-serif; }\n",
    "index.html": page(t, `<h1>${escape(t)}</h1>`),
  }),
  page: (t) => ({ "piece.json": { kind: "page", title: t }, "styles.css": "* { box-sizing: border-box; }\nbody { margin: 0; font: 16px/1.5 system-ui, sans-serif; }\n", "index.html": page(t, `<h1>${escape(t)}</h1>`) }),
  document: (t) => ({ "piece.json": { kind: "document", title: t }, "document.md": `# ${t}\n\nOne sentence that says what this is about.\n\n## First heading\n\nText.\n` }),
  slides: (t) => ({
    "piece.json": { kind: "slides", title: t },
    "deck.css": "section { padding: 72px 80px; background: #fff; color: #16161a; font: 28px/1.4 system-ui, sans-serif; }\nh1 { margin: 0; font-size: 76px; line-height: 1.05; letter-spacing: -.03em; }\nh2 { margin: 0 0 32px; font-size: 48px; line-height: 1.1; letter-spacing: -.02em; }\n",
    "01.html": `<section>\n  <h1>${escape(t)}</h1>\n</section>\n`, "02.html": "<section>\n  <h2>What this slide says, as a sentence</h2>\n</section>\n",
  }),
  model: (t) => ({
    "piece.json": { kind: "model", title: t },
    "model.js": `// Millimetres, Z up. main() gives one solid or a list. On a solid: name, metalness, roughness, clearcoat, emissive.
const { primitives, booleans, transforms, colors } = require("@jscad/modeling");
const { roundedCuboid, cylinder } = primitives;
const { subtract } = booleans;
const { translate } = transforms;
const { colorize } = colors;

const main = () => {
  const block = subtract(roundedCuboid({ size: [60, 40, 20], roundRadius: 3, segments: 32 }), translate([0, 0, 5], cylinder({ radius: 12, height: 20, segments: 64 })));
  return [Object.assign(colorize([1, 0.48, 0.17], block), { name: "Block", roughness: 0.5 })];
};
module.exports = { main };
`,
  }),
};
async function font(p, family, weights, italic) {
  const id = String(family).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!id) die('Usage: font <id> "<Family>" ["400,700"] [--italic]');
  const style = italic ? "italic" : "normal";
  const get = async (path) => {
    const r = await fetch(`https://cdn.jsdelivr.net/fontsource/fonts/${path}`, { signal: AbortSignal.timeout(30_000) });
    return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
  };
  const got = [];
  const all = await get(`${id}:vf@latest/latin-wght-${style}.woff2`);
  if (all) got.push([all, "100 900", ""]);
  else for (const w of String(weights || "400,700").split(",").map((x) => x.trim()).filter((x) => /^[1-9]00$/.test(x))) {
    const one = await get(`${id}@latest/latin-${w}-${style}.woff2`);
    if (one) got.push([one, w, `-${w}`]);
  }
  if (!got.length) die(`FAILED: there is no Google font called "${family}".`);
  const css = [];
  mkdirSync(join(folder(p), "fonts"), { recursive: true });
  for (const [body, w, more] of got) {
    const file = `fonts/${id}${more}${italic ? "-italic" : ""}.woff2`;
    writeFileSync(join(folder(p), file), body);
    css.push(`@font-face { font-family: "${family}"; src: url("${file}") format("woff2"); font-weight: ${w}; font-style: ${style}; font-display: block; }`);
  }
  const at = join(folder(p), "fonts.css");
  const now = existsSync(at) ? readFileSync(at, "utf8") : "";
  writeFileSync(at, now + css.filter((c) => !now.includes(c)).map((c) => `${c}\n`).join(""));
  console.log(`OK: ${family} (${all ? "every weight" : got.map((g) => g[1]).join(", ")}) is in fonts/. Put this first in your stylesheet: @import "fonts.css";`);
}

// ---------- commands ----------
if (import.meta.main) {
  const { pos, flags } = parseArgs(process.argv.slice(2));
  const [cmd, id, ...rest] = pos;
  const who = whoami();
  const me = who.agent || "manager";
  const project = typeof flags.project === "string" ? flags.project : (who.project ?? here());
  // Without a member's name in the environment, the folder the command runs in says which project it is.
  function here() {
    const at = process.cwd().replaceAll("\\", "/"), root = `${PROJECTS.replaceAll("\\", "/")}/`;
    return at.startsWith(root) ? at.slice(root.length).split("/")[0] : null;
  }
  const p = { project, id };
  const known = () => existsSync(join(folder(p), "piece.json")) || die(`There is no ${id} in pieces/. See: bun "${join(TOOLS, "piece.mjs")}" list`);
  try {
    if (!["new", "look", "show", "comments", "font", "restore", "list"].includes(cmd)) {
      console.log(usage(import.meta.url));
      process.exit(cmd ? 1 : 0);
    }
    if (!project || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(project) || !existsSync(join(PROJECTS, project, "project.json"))) die("Which project? Run this in the project's folder or add --project <slug>.");
    if (cmd !== "list" && !ID.test(id ?? "")) die("A piece's id is lowercase letters, digits and dashes, like landing-page.");
    if (me !== "manager" && !team()[me]) die(`"${me}" is not on the team.`);
    if (cmd === "new") {
      const [kind, title] = rest;
      if (!KINDS[kind] || !title) die(`Usage: new <id> <${Object.keys(KINDS).join("|")}> "<Title>"`);
      if (existsSync(folder(p))) die(`pieces/${id} is already there.`);
      mkdirSync(folder(p), { recursive: true });
      for (const [file, body] of Object.entries(STARTS[kind](title.slice(0, 80)))) writeFileSync(join(folder(p), file), typeof body === "string" ? body : JSON.stringify(body, null, 2) + "\n");
      console.log(`OK: ${folder(p)}\nWrite the files there, then: look ${id}, and when it is right: show ${id} "<one sentence>".\nOnly files in this folder load: no CDN, no links to elsewhere, paths without a leading /. Fonts: font ${id} "Inter".`);
    } else if (cmd === "font") {
      known();
      await font(p, rest[0], rest[1], flags.italic);
    } else if (cmd === "look") {
      known();
      const exe = findBrowser({ engine: ENGINE });
      if (!exe) {
        const made = await build(folder(p));
        for (const n of made.notes) console.log(`- ${n}`);
        console.log("No browser here to look with (Chrome, Edge or Chromium). It can be shown without.");
      } else {
        const r = await look(p, { exe });
        const wide = Math.max(...r.lines.map(([a]) => a.length));
        for (const [a, at] of r.lines) console.log(`${a.padEnd(wide)}  ${at}`);
        if (r.pages) console.log(`${r.pages} ${r.pages === 1 ? "page" : "pages"} as a PDF`);
        console.log(r.notes.length ? r.notes.map((n) => `- ${n}`).join("\n") : "Nothing went wrong in the page. Open the pictures and judge them yourself.");
      }
    } else if (cmd === "show") {
      known();
      const ids = typeof flags.fixes === "string" ? flags.fixes.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) : [];
      const r = await show(p, me, rest.join(" "), { ids, exe: findBrowser({ engine: ENGINE }) });
      const open = comments(p).filter((c) => !c.done);
      console.log(`OK: ${r.title} v${r.v} is in #${project}.${r.trouble ? ` (git: ${r.trouble})` : ""}${open.length ? ` Still open: ${open.map((c) => c.id).join(", ")}` : ""}`);
    } else if (cmd === "comments") {
      known();
      if (typeof flags.done === "string") fix(p, me, flags.done.split(",").map((s) => s.trim()).filter(Boolean));
      const open = comments(p).filter((c) => flags.all || !c.done);
      console.log(open.length ? open.map((c) => `${c.id}  ${c.file}  v${c.v}  ${c.at}${c.done ? "  (done)" : ""}\n        ${c.note.replace(/\n/g, "\n        ")}`).join("\n") : "No open comments.");
    } else if (cmd === "restore") {
      const r = restore(p, me, Number(rest[0]));
      console.log(`OK: ${r.title} v${r.v} is version ${rest[0]} again.${r.trouble ? ` (git: ${r.trouble})` : ""}`);
    } else {
      const root = join(PROJECTS, project, "pieces");
      const ids = existsSync(root) ? readdirSync(root).filter((x) => ID.test(x) && existsSync(join(root, x, "piece.json"))) : [];
      for (const x of ids) {
        const at = { project, id: x };
        const last = versions(at).at(-1);
        const open = comments(at).filter((c) => !c.done).length;
        const meta = readJson(join(root, x, "piece.json"), {});
        console.log(`${x.padEnd(24)} ${String(meta.kind).padEnd(9)} ${last ? `v${last.v}` : "not shown yet"}${open ? ` · ${open} open` : ""} · ${meta.title ?? ""}`);
      }
      if (!ids.length) console.log("Nothing yet.");
    }
  } catch (e) {
    die(`${/look at it first/.test(e.message) ? "REFUSED" : "FAILED"}: ${e.message}`);
  }
}
