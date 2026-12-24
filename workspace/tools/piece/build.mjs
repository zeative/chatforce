// build.mjs — from the files of a piece to the pages that are shown. The folder keeps what the team wrote; what comes
// out here is what a browser gets: each page with the bridge in it, Markdown as a page, slides as pages, code as a 3D model.

import { lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "./vendor/marked.js";
import { baseEnv } from "../os.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const KINDS = { design: "Design", page: "Page", document: "Document", slides: "Slides", model: "3D model" };
export const SLIDE = { w: 1280, h: 720 };
const MAX_FILES = 300;
const MAX_BYTES = 30 * 1024 * 1024;
const TYPES = {
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", json: "application/json",
  svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon",
  woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf", glb: "model/gltf-binary", gltf: "model/gltf+json", bin: "application/octet-stream", hdr: "application/octet-stream", stl: "model/stl",
  mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav", mp4: "video/mp4", webm: "video/webm", md: "text/plain; charset=utf-8", txt: "text/plain; charset=utf-8", csv: "text/plain; charset=utf-8", wasm: "application/wasm",
};
const ext = (path) => extname(path).slice(1).toLowerCase();
export const typeOf = (path) => TYPES[ext(path)] ?? "application/octet-stream";

// What a page of a piece may do: run its own scripts and load its own files, nothing else. No origin (so no cookies, no
// storage, no session), no network, no other pages, no forms, no windows. The web app sends the same (hq/pieces.mjs).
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

// ---------- reading a folder ----------
const SEGMENT = /^[\w@()+,&'-][\w .@()+,&'-]{0,120}$/;
export function readFolder(dir) {
  const files = new Map();
  const notes = [];
  let bytes = 0;
  const walk = (at, prefix) => {
    for (const name of readdirSync(at).sort()) {
      const rel = prefix + name;
      if (name.startsWith(".") || name === "node_modules" || rel === "comments.jsonl") continue;
      const s = lstatSync(join(at, name));
      if (s.isSymbolicLink()) notes.push(`${rel} is a link, so it is left out.`);
      else if (!SEGMENT.test(name) || rel === "_piece") notes.push(`${rel} has a name that can't be used; it is left out.`);
      else if (s.isDirectory()) walk(join(at, name), `${rel}/`);
      else if (s.isFile()) {
        if (!TYPES[ext(name)]) {
          notes.push(`${rel} is left out: .${ext(name)} files don't belong in a piece.`);
          continue;
        }
        bytes += s.size;
        if (files.size >= MAX_FILES || bytes > MAX_BYTES) throw new Error(`a piece can have ${MAX_FILES} files and ${MAX_BYTES / 1048576} MB; this one has more`);
        files.set(rel, readFileSync(join(at, name)));
      }
    }
  };
  walk(dir, "");
  return { files, notes };
}

// ---------- pages ----------
const own = (name) => readFileSync(join(HERE, name));
const up = (path) => "../".repeat(path.split("/").length - 1);
const isPage = (path) => /\.html?$/i.test(path);
const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// Right after the doctype, so it is there before anything of the page's own.
function inject(html, more) {
  const m = /^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i.exec(html);
  return m ? m[0] + more + html.slice(m[0].length) : `<!DOCTYPE html>${more}${html}`;
}
// A board that is as tall as its content has no window whose height "100vh" could mean; there it means the usual screen.
const SCREENS = (w) => (w < 600 ? 844 : w < 1000 ? 1112 : 900);
const SCREEN = `<script>if (location.search === "?auto") document.documentElement.style.setProperty("--piece-vh", (${SCREENS})(innerWidth) / 100 + "px")</script>`;
const vh = (css) => css.replace(/(?<![\w-])(\d*\.?\d+)[sld]?vh\b/g, "calc($1 * var(--piece-vh, 1vh))");
const vhInPage = (html) => html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_, a, css, b) => a + vh(css) + b).replace(/(\sstyle\s*=\s*)("[^"]*"|'[^']*')/gi, (_, a, v) => a + vh(v));

const marked = new Marked({
  gfm: true,
  renderer: {
    table(t) {
      return `<div class="wide">${tableOf.call(this, t)}</div>`;
    },
  },
});
function tableOf(t) {
  const cell = (c, tag, i) => `<${tag}${t.align[i] ? ` style="text-align:${t.align[i]}"` : ""}>${this.parser.parseInline(c.tokens)}</${tag}>`;
  return `<table><thead><tr>${t.header.map((c, i) => cell(c, "th", i)).join("")}</tr></thead><tbody>${t.rows.map((r) => `<tr>${r.map((c, i) => cell(c, "td", i)).join("")}</tr>`).join("")}</tbody></table>`;
}
const documentPage = (title, md, css) => `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title><link rel="stylesheet" href="${css}"></head>
<body><main>
${marked.parse(md.replace(/^---\n[\s\S]*?\n---\n/, ""))}
</main></body>
</html>
`;
const slidePage = (title, body, css) => `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>${escape(title)}</title>
<style>html, body { margin: 0; width: ${SLIDE.w}px; height: ${SLIDE.h}px; overflow: hidden; } body > section { box-sizing: border-box; position: relative; width: ${SLIDE.w}px; height: ${SLIDE.h}px; overflow: hidden; }</style>
${css ? `<link rel="stylesheet" href="${css}">` : ""}</head>
<body>
${body}
</body>
</html>
`;

export const viewKey = (v) => (v.w ? `${v.file}@${v.w}` : v.file);
const text = (v, max = 80) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "");
const number = (v, min, max) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : null);
const titleOf = (path) => {
  const n = posix.basename(path).replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
  return n.charAt(0).toUpperCase() + n.slice(1);
};

// → { kind, title, files, built, plain, views, downloads, notes }
//   files   what the team wrote, by path          built   what is served instead of or besides it
//   plain   pages without the bridge, for export  views   the frames the app shows, in order
export async function build(dir) {
  const { files, notes } = readFolder(dir);
  let meta;
  try {
    meta = JSON.parse(files.get("piece.json")?.toString("utf8") ?? "");
  } catch {
    throw new Error("piece.json is missing or isn't valid JSON");
  }
  const kind = meta?.kind;
  if (!KINDS[kind]) throw new Error(`piece.json: kind must be one of ${Object.keys(KINDS).join(", ")}`);
  const title = text(meta.title) || titleOf(posix.basename(dir.replaceAll("\\", "/")));
  const built = new Map();
  const plain = new Map();
  let views = [];
  const downloads = [];
  // A page that adapts to its width can be on several boards, so a view is its file and its width.
  const need = (path, what) => {
    if (typeof path !== "string" || !files.has(path)) throw new Error(`${what}: there is no ${path || "such file"} in the folder`);
    return path;
  };
  const put = (path, html, more = "") => built.set(path, Buffer.from(inject(html, `<script src="${up(path)}_piece/bridge.js"></script>${more}`)));
  built.set("_piece/bridge.js", own("bridge.js"));

  if (kind === "design") {
    const boards = (Array.isArray(meta.boards) ? meta.boards : []).slice(0, 24);
    if (!boards.length) throw new Error('piece.json: a design has boards: [{ "file": "desktop.html", "title": "Desktop", "w": 1440 }]');
    let x = 0;
    for (const b of boards) {
      const file = need(b?.file, "piece.json, boards");
      const w = number(b.w, 120, 4000) ?? 1440;
      const h = number(b.h, 80, 12000);
      const screen = SCREENS(w);
      views.push({ file, title: text(b.title) || titleOf(file), x: number(b.x, -40000, 40000) ?? x, y: number(b.y, -40000, 40000) ?? 0, w, h: h ?? screen, ...(h ? {} : { auto: true, query: "?auto" }) });
      x = views.at(-1).x + w + 120;
    }
    for (const [path, body] of files) if (ext(path) === "css") built.set(path, Buffer.from(vh(body.toString("utf8"))));
  } else if (kind === "page") {
    const file = need(meta.entry ?? "index.html", "piece.json, entry");
    views = [{ file, title }];
  } else if (kind === "document") {
    const file = need(meta.entry ?? [...files.keys()].find((f) => /\.md$/i.test(f)), "piece.json, entry");
    const page = `${file}.html`;
    plain.set(page, documentPage(title, files.get(file).toString("utf8"), `${up(page)}_piece/document.css`));
    built.set("_piece/document.css", own("document.css"));
    built.set("_piece/dm-sans.woff2", own("vendor/dm-sans.woff2"));
    views = [{ file: page, source: file, title }];
    downloads.push({ id: "md", name: "Markdown", body: files.get(file) });
  } else if (kind === "slides") {
    const list = (Array.isArray(meta.slides) ? meta.slides : [...files.keys()].filter((f) => /^\d+[^/]*\.html?$/i.test(f)).sort((a, b) => parseInt(a) - parseInt(b) || a.localeCompare(b))).slice(0, 100);
    if (!list.length) throw new Error("no slides: name them 01.html, 02.html and so on");
    const css = files.has("deck.css") ? "deck.css" : "";
    views = list.map((file, i) => {
      const html = files.get(need(file, "piece.json, slides")).toString("utf8");
      if (!/<html[\s>]/i.test(html)) plain.set(file, slidePage(`${title} ${i + 1}`, html, css && up(file) + css));
      const head = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(html)?.[1].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
      return { file, title: text(head) || `Slide ${i + 1}`, ...SLIDE };
    });
  } else {
    const file = need(meta.entry ?? ["model.js", "scene.js", "model.glb", "scene.glb"].find((f) => files.has(f)), "piece.json, entry");
    let glb = file;
    let facts = "";
    if (/\.js$/i.test(file)) {
      const made = await solid(join(dir, file));
      glb = "model.glb";
      built.set(glb, made.glb);
      facts = `${made.size.join(" × ")} mm`;
      notes.push(...made.notes, `${facts}, ${made.triangles.toLocaleString("en")} triangles, parts: ${made.parts.join(", ")}`);
      downloads.push({ id: "stl", name: "STL", body: made.stl }, { id: "glb", name: "GLB", body: made.glb });
    } else {
      const b = files.get(file);
      if (b.length < 12 || b.readUInt32LE(0) !== 0x46546c67) throw new Error(`${file} isn't a GLB file (binary glTF 2.0)`);
      const json = JSON.parse(b.toString("utf8", 20, 20 + b.readUInt32LE(12)));
      const odd = (json.extensionsRequired ?? []).filter((e) => /draco|basisu|meshopt/i.test(e));
      if (odd.length) throw new Error(`${file} is compressed with ${odd.join(", ")}; export it without compression`);
      downloads.push({ id: "glb", name: "GLB", body: b });
    }
    for (const f of ["model.html", "model.js"]) built.set(`_piece/${f}`, own(f));
    built.set("_piece/model-viewer.js", own("vendor/model-viewer.js"));
    put("_piece/model.html", built.get("_piece/model.html").toString("utf8"));
    const look = { src: `../${glb.split("/").map(encodeURIComponent).join("/")}` };
    for (const k of ["camera", "background", "exposure", "shadow"]) if (["string", "number"].includes(typeof meta[k])) look[k] = String(meta[k]).slice(0, 60);
    views = [{ file: "_piece/model.html", query: `?${new URLSearchParams(look)}`, source: file, title, ...(facts ? { facts } : {}) }];
  }

  for (const [path, html] of plain) put(path, html);
  for (const [path, body] of files)
    if (isPage(path) && !built.has(path)) {
      const html = body.toString("utf8");
      put(path, kind === "design" ? vhInPage(html) : html, kind === "design" ? SCREEN : "");
    }
  // One file that opens anywhere.
  if (kind === "slides") downloads.push({ id: "html", name: "HTML", body: Buffer.from(deck(title, views.map((v) => alone(v.file, files, plain, built)))) });
  else if (kind !== "model") {
    const pages = views.filter((v, i) => views.findIndex((o) => o.file === v.file) === i);
    pages.forEach((v, i) => downloads.push({ id: pages.length > 1 ? `html-${i + 1}` : "html", name: pages.length > 1 ? `HTML, ${v.title}` : "HTML", body: Buffer.from(alone(v.file, files, plain, built)) }));
  }
  return { kind, title, files, built, plain, views, downloads, notes: [...new Set(notes)] };
}

// ---------- one file ----------
function alone(page, files, plain, built) {
  const get = (path) => files.get(path) ?? (path.startsWith("_piece/") ? built.get(path) : undefined);
  const at = (from, ref) => {
    if (/^(#|[a-z][a-z0-9+.-]*:|\/)/i.test(ref)) return null;
    try {
      const path = decodeURIComponent(new URL(ref, `http://x/${from}`).pathname.slice(1));
      return get(path) && !isPage(path) ? path : null;
    } catch {
      return null;
    }
  };
  const data = (path, depth) => {
    const body = ext(path) === "css" ? Buffer.from(sheet(path, get(path).toString("utf8"), depth + 1)) : get(path);
    return `data:${typeOf(path).replace("; ", ";")};base64,${body.toString("base64")}`;
  };
  const sheet = (path, css, depth = 0) =>
    depth > 6 ? css : css.replace(/@import\s+(["'])([^"']+)\1/g, (all, _, ref) => (at(path, ref) ? `@import url("${data(at(path, ref), depth)}")` : all)).replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (all, _, ref) => (at(path, ref.trim()) ? `url("${data(at(path, ref.trim()), depth)}")` : all));
  const html = plain.get(page) ?? files.get(page).toString("utf8");
  return html
    .replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_, a, css, b) => a + sheet(page, css) + b)
    .replace(/(\s(?:src|href|poster|xlink:href)\s*=\s*)("([^"]*)"|'([^']*)')/gi, (all, a, _, x, y) => (at(page, x ?? y) ? `${a}"${data(at(page, x ?? y), 0)}"` : all))
    .replace(/(\sstyle\s*=\s*)("[^"]*"|'[^']*')/gi, (_, a, v) => a + v[0] + sheet(page, v.slice(1, -1)).replaceAll('"', v[0] === '"' ? "'" : '"') + v[0]);
}
const deck = (title, pages) => `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=${SLIDE.w}"><title>${escape(title)}</title>
<style>@page { size: ${SLIDE.w}px ${SLIDE.h}px; margin: 0; } body { margin: 0; background: #0f0f11; } iframe { display: block; width: ${SLIDE.w}px; height: ${SLIDE.h}px; margin: 0 auto 24px; border: 0; background: #fff; } @media print { iframe { margin: 0; break-after: page; } iframe:last-child { break-after: auto; } }</style></head>
<body>
${pages.map((p, i) => `<iframe title="${i + 1}" sandbox="allow-scripts" src="data:text/html;charset=utf-8;base64,${Buffer.from(p).toString("base64")}"></iframe>`).join("\n")}
</body>
</html>
`;

async function solid(file) {
  const out = mkdtempSync(join(tmpdir(), "chatforce-solid-"));
  try {
    const p = Bun.spawn([process.execPath, join(HERE, "solid.mjs"), file, out], { env: baseEnv(), stdout: "pipe", stderr: "pipe", windowsHide: true, timeout: 60_000, killSignal: "SIGKILL" });
    const [said, wrong] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
    if (p.exitCode !== 0) throw new Error(wrong.trim() || "the model took longer than a minute");
    return { ...JSON.parse(said.trim().split("\n").at(-1)), glb: readFileSync(join(out, "model.glb")), stl: readFileSync(join(out, "model.stl")) };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}
