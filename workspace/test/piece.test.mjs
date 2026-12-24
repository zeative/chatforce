// tools/piece.mjs: designs, pages, documents, slides and 3D models as folders in a project. The tests that look at one
// need a browser (Chrome, Edge or Chromium) and are left out where there is none.
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tempHome } from "./helpers.mjs";
import { build, readFolder } from "../tools/piece/build.mjs";
import { solids, toGlb, toStl } from "../tools/piece/solid.mjs";
import { findBrowser } from "../tools/piece/browser.mjs";
import { createRequire } from "node:module";

setDefaultTimeout(120_000);
const TOOL = join(import.meta.dir, "../tools/piece.mjs");
const exe = findBrowser({});
const homes = [];
afterEach(() => homes.splice(0).forEach((h) => h.end()));

function site(browser = "/none") {
  const h = tempHome();
  homes.push(h);
  const root = join(h.home, "projects/site");
  const git = (...a) => spawnSync("git", ["-C", root, "-c", "user.name=T", "-c", "user.email=t@example.com", ...a], { encoding: "utf8" }).stdout.trim();
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-qm", "start");
  return {
    ...h, root, git,
    dir: (id) => join(root, "pieces", id),
    write(id, files) {
      for (const [f, text] of Object.entries(files)) mkdirSync(join(root, "pieces", id, f, ".."), { recursive: true }), writeFileSync(join(root, "pieces", id, f), typeof text === "string" || Buffer.isBuffer(text) ? text : JSON.stringify(text));
    },
    run(...args) {
      const r = spawnSync("bun", [TOOL, ...args], { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH, HOME: h.home, CF_HOME: h.home, CF_WORKSPACE: join(h.home, "workspace"), CF_AGENT: "designer", ...(browser ? { PLAYWRIGHT_MCP_EXECUTABLE_PATH: browser } : {}), ...(process.env.PLAYWRIGHT_BROWSERS_PATH ? { PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH } : {}) } });
      return { code: r.status, out: r.stdout + r.stderr };
    },
    versions: (id) => readFileSync(join(h.home, "agents/_pieces/site", id, "versions.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)),
    channel: () => readFileSync(join(h.home, "agents/_channel.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)),
  };
}

describe("the command", () => {
  test("every kind starts as something that already works", () => {
    const s = site();
    for (const kind of ["design", "page", "document", "slides", "model"]) {
      expect(s.run("new", `my-${kind}`, kind, `My ${kind}`).code).toBe(0);
      expect(s.run("show", `my-${kind}`).out).toContain(`My ${kind} v1 is in #site`);
      expect(s.channel().at(-1)).toMatchObject({ from: "designer", project: "site", text: `My ${kind}, version 1`, piece: { project: "site", id: `my-${kind}`, title: `My ${kind}`, kind, version: 1 } });
    }
    expect(s.run("list").out).toMatch(/my-page\s+page\s+v1 · My page/);
    expect(s.run("new", "my-page", "page", "Again").out).toContain("already there");
    expect(s.run("new", "../x", "page", "X").code).toBe(1);
    expect(s.run("show", "nope").out).toContain("There is no nope");
    expect(s.run("list", "--project", "../..").out).toContain("Which project?");
  });

  test("with a browser on the computer, nothing is shown that nobody looked at", () => {
    const s = site(TOOL); // any file will do: it isn't started
    s.run("new", "home", "page", "Home");
    const r = s.run("show", "home", "Here");
    expect(r.code).toBe(1);
    expect(r.out).toContain("REFUSED: look at it first");
    expect(existsSync(join(s.home, "agents/_channel.jsonl"))).toBe(false);
  });

  test("a version is a commit of that folder alone", () => {
    const s = site();
    s.run("new", "home", "page", "Home");
    writeFileSync(join(s.root, "other.txt"), "someone else's work");
    s.git("add", "other.txt");
    expect(s.run("show", "home", "A first look").code).toBe(0);
    expect(s.git("log", "-1", "--format=%s")).toBe("Home v1: A first look");
    expect(s.git("show", "--name-only", "--format=").split("\n").every((f) => f.startsWith("pieces/home/"))).toBe(true);
    expect(s.git("diff", "--cached", "--name-only")).toBe("other.txt");
  });

  test("an earlier version comes back as a new one, and nothing else changes", () => {
    const s = site();
    s.run("new", "home", "page", "Home");
    s.write("home", { "index.html": "<!doctype html><p>one</p>" });
    s.run("show", "home");
    s.write("home", { "index.html": "<!doctype html><p>two</p>", "extra.css": "p{}", "comments.jsonl": '{"done":"aaaaaa"}\n' });
    s.run("show", "home");
    writeFileSync(join(s.root, "draft.txt"), "not committed");
    expect(s.run("restore", "home", "1").out).toContain("v3 is version 1 again");
    expect(readFileSync(join(s.dir("home"), "index.html"), "utf8")).toContain("one");
    expect(existsSync(join(s.dir("home"), "extra.css"))).toBe(false);
    expect(existsSync(join(s.dir("home"), "comments.jsonl"))).toBe(true);
    expect(readFileSync(join(s.root, "draft.txt"), "utf8")).toBe("not committed");
    expect(s.versions("home").map((v) => [v.v, v.note])).toEqual([[1, ""], [2, ""], [3, "Back to version 1"]]);
    expect(s.versions("home")[2].files).toEqual(s.versions("home")[0].files);
    expect(s.run("restore", "home", "9").out).toContain("there is no version 9");
  });

  test("comments are the owner's messages about it, until they are fixed", () => {
    const s = site();
    s.run("new", "home", "page", "Home");
    s.run("show", "home");
    const text = '> Home v1 · pieces/home/index.html · comment k3f9a2\n> at 62%, 18%: a.cta "Start"\n\nBigger';
    for (const e of [{ from: "owner", project: "site", text }, { from: "qa", project: "site", text: text.replace("k3f9a2", "zzzzzz") }, { from: "owner", project: "other", text: text.replace("k3f9a2", "yyyyyy") }, { from: "owner", project: "site", text: "Looks good" }]) appendFileSync(join(s.home, "agents/_channel.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), ...e })}\n`);
    const r = s.run("comments", "home").out;
    expect(r).toContain('k3f9a2  index.html  v1  62%, 18%: a.cta "Start"');
    expect(r).toContain("Bigger");
    expect(r).not.toMatch(/zzzzzz|yyyyyy/);
    s.write("home", { "index.html": "<!doctype html><p>bigger</p>" });
    expect(s.run("show", "home", "Bigger", "--fixes", "nope00").out).toContain("there is no comment nope00");
    expect(s.versions("home").length).toBe(1);
    expect(s.run("show", "home", "Bigger", "--fixes", "k3f9a2").code).toBe(0);
    expect(s.versions("home")[1].fixes).toEqual(["k3f9a2"]);
    expect(s.run("comments", "home").out).toContain("No open comments.");
    expect(JSON.parse(readFileSync(join(s.dir("home"), "comments.jsonl"), "utf8"))).toMatchObject({ done: "k3f9a2", by: "designer", v: 2 });
  });
});

describe("from files to pages", () => {
  test("one page on three boards, each with the height of its screen", async () => {
    const s = site();
    s.write("d", { "piece.json": { kind: "design", title: "D", boards: [{ file: "a.html", title: "Desktop", w: 1440 }, { file: "a.html", title: "Phone", w: 390 }, { file: "a.html", w: 800, h: 600, x: 5000 }] }, "a.html": '<!DOCTYPE html>\n<style>.h{min-height:100vh;width:50vw}</style><p style="height: 50.5svh">100vh</p>', "s.css": ".x{top:calc(100vh - 2px)}" });
    const b = await build(s.dir("d"));
    expect(b.views).toMatchObject([{ x: 0, w: 1440, h: 900, auto: true, query: "?auto" }, { x: 1560, w: 390, h: 844, auto: true }, { x: 5000, w: 800, h: 600 }]);
    expect(b.views[2].auto).toBeUndefined();
    const html = b.built.get("a.html").toString();
    expect(html).toStartWith('<!DOCTYPE html><script src="_piece/bridge.js"></script>');
    expect(html).toContain("min-height:calc(100 * var(--piece-vh, 1vh));width:50vw");
    expect(html).toContain("height: calc(50.5 * var(--piece-vh, 1vh))");
    expect(html).toContain(">100vh</p>");
    expect(b.built.get("s.css").toString()).toBe(".x{top:calc(calc(100 * var(--piece-vh, 1vh)) - 2px)}");
    expect(b.downloads.map((d) => d.id)).toEqual(["html"]);
  });

  test("a document, with its tables, and as one file that opens anywhere", async () => {
    const s = site();
    s.write("d", { "piece.json": { kind: "document", title: "Q & A" }, "document.md": "# Title\n\n| A | B |\n| --- | ---: |\n| 1 | **2** |\n\n![x](img/p.png)", "img/p.png": Buffer.from([0x89, 0x50]) });
    const b = await build(s.dir("d"));
    expect(b.views).toEqual([{ file: "document.md.html", source: "document.md", title: "Q & A" }]);
    expect(b.built.get("document.md.html").toString()).toContain('<div class="wide"><table><thead><tr><th>A</th><th style="text-align:right">B</th>');
    const one = b.downloads.find((d) => d.id === "html").body.toString();
    expect(one).toContain("<title>Q &amp; A</title>");
    expect(one).toContain('<img src="data:image/png;base64,iVA="');
    expect(one).not.toContain("bridge.js");
    expect(Buffer.from(one.match(/data:text\/css;charset=utf-8;base64,([^"]+)/)[1], "base64").toString()).toContain('url("data:font/woff2;base64,');
  });

  test("slides in the order of their numbers", async () => {
    const s = site();
    const slide = (t) => `<section><h2>${t}</h2></section>`;
    s.write("d", { "piece.json": { kind: "slides", title: "Deck" }, "deck.css": "h2{color:red}", "10.html": slide("Ten"), "2.html": slide("Two <em>and</em> more"), "01.html": slide("One"), "notes.html": "<p>no slide</p>" });
    const b = await build(s.dir("d"));
    expect(b.views.map((v) => [v.file, v.title, v.w, v.h])).toEqual([["01.html", "One", 1280, 720], ["2.html", "Two and more", 1280, 720], ["10.html", "Ten", 1280, 720]]);
    expect(b.built.get("2.html").toString()).toContain('<link rel="stylesheet" href="deck.css">');
    expect(b.downloads.find((d) => d.id === "html").body.toString().match(/<iframe [^>]*sandbox="allow-scripts"/g).length).toBe(3);
  });

  test("only files of the folder, and what is wrong is said plainly", async () => {
    const s = site();
    s.write("d", { "piece.json": { kind: "page", title: "P" }, "index.html": "<p>hi", "run.sh": "rm", ".env": "KEY=1", "node_modules/x/a.js": "1" });
    symlinkSync("/etc/hostname", join(s.dir("d"), "host.txt"));
    const { files, notes } = readFolder(s.dir("d"));
    expect([...files.keys()]).toEqual(["index.html", "piece.json"]);
    expect(notes.join(" ")).toMatch(/host\.txt is a link.*run\.sh is left out/);
    for (const [json, says] of [["nope", "isn't valid JSON"], [{ kind: "video" }, "kind must be one of"], [{ kind: "design" }, "a design has boards"], [{ kind: "design", boards: [{ file: "../../project.json" }] }, "there is no ../../project.json"], [{ kind: "page", entry: "x.html" }, "there is no x.html"], [{ kind: "slides" }, "name them 01.html"]]) {
      s.write("d", { "piece.json": json });
      await expect(build(s.dir("d"))).rejects.toThrow(says);
    }
  });
});

describe("3D from code", () => {
  const { primitives, colors, geometries } = createRequire(import.meta.url)("../tools/piece/vendor/jscad.js");
  test("a GLB in metres with Y up, an STL in millimetres", () => {
    const lid = Object.assign(colors.colorize([1, 0, 0], primitives.cuboid({ size: [10, 20, 30] })), { name: "Lid" });
    const only = Object.assign(primitives.sphere({ radius: 5 }), { print: false });
    const { parts, notes } = solids([lid, [only, primitives.circle({ radius: 1 })]]);
    expect(parts.map((p) => p.name)).toEqual(["Lid", "Part 2"]);
    expect(notes[0]).toContain("Extrude it first");
    const glb = toGlb(parts);
    expect(glb.readUInt32LE(8)).toBe(glb.length);
    const json = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)));
    expect(json.materials[0]).toMatchObject({ name: "Lid", pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } });
    const box = json.accessors[json.meshes[0].primitives[0].attributes.POSITION];
    expect(box.max.map((x) => Math.round(x * 1000))).toEqual([5, 15, 10]);
    expect(json.buffers[0].byteLength % 4).toBe(0);
    const stl = toStl(parts.filter((p) => p.print));
    expect(stl.readUInt32LE(80)).toBe(12);
    expect(stl.length).toBe(84 + 12 * 50);
    expect(geometries.geom3.isA(lid)).toBe(true);
  });

  test("a script that goes wrong says where, and can't reach out of its folder", async () => {
    const s = site();
    const make = (js) => (s.write("m", { "piece.json": { kind: "model", title: "M" }, "model.js": js }), build(s.dir("m")));
    await expect(make("const main = () => {\n  nope();\n};\nmodule.exports = { main };")).rejects.toThrow("nope is not defined (model.js:2)");
    await expect(make('import x from "y";')).rejects.toThrow("instead of import and export");
    await expect(make('const x = require("node:fs"); module.exports = { main: () => x };')).rejects.toThrow("only @jscad/modeling");
    await expect(make('const x = require("../../project"); module.exports = { main: () => x };')).rejects.toThrow("only @jscad/modeling");
    await expect(make("module.exports = {};")).rejects.toThrow("has no main");
    s.write("m", { "size.js": "module.exports = 4;" });
    const b = await make('const n = require("./size"); const { cuboid } = require("@jscad/modeling").primitives; module.exports = { main: () => cuboid({ size: [n, n, n] }) };');
    expect(b.views[0]).toMatchObject({ source: "model.js", facts: "4 × 4 × 4 mm" });
    expect(b.downloads.map((d) => d.id)).toEqual(["stl", "glb"]);
  });
});

describe("looking", () => {
  test.skipIf(!exe)("gives pictures, and says what is wrong with the page", () => {
    const s = site(exe);
    s.run("new", "home", "design", "Home");
    s.write("home", {
      "piece.json": { kind: "design", title: "Home", boards: [{ file: "index.html", title: "Phone", w: 390 }, { file: "fixed.html", title: "Card", w: 400, h: 300 }] },
      "index.html": '<!doctype html><body style="margin:0"><div class="hero" style="width:700px;height:1300px">wide</div><img src="gone.png"><script src="https://cdn.example.com/x.js"></script><script>localStorage.x = 1</script>',
      "fixed.html": '<!doctype html><body style="margin:0"><p class="last" style="margin:290px 0 0;line-height:40px">too low</p>',
    });
    const r = s.run("look", "home");
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/index\.html {2}390 x 13\d\d /);
    expect(r.out).toContain("too wide, div.hero reaches 700 of 390");
    expect(r.out).toContain("cut off at the bottom, p.last ends at 330 of 300");
    expect(r.out).toContain("gone.png doesn't load");
    expect(r.out).toContain("Blocked: https://cdn.example.com/x.js. Only files in the piece's own folder load.");
    expect(r.out).toContain("localStorage");
    const dir = join(s.home, "agents/_pieces/site/home/look");
    for (const f of ["all.png", "index.png", "fixed.png"]) expect(readFileSync(join(dir, f)).toString("latin1", 1, 4)).toBe("PNG");
    expect(readdirSync(join(s.home, "agents/_pieces")).includes(".browser")).toBe(false);
    // Seen, so it can be shown, with its picture and its real height.
    expect(s.run("show", "home", "Look").code).toBe(0);
    const [v] = s.versions("home");
    expect(v.thumb).toMatch(/^[0-9a-f]{64}$/);
    expect(v.views[0].h).toBeGreaterThan(1300);
    s.write("home", { "fixed.html": "<!doctype html><p>changed" });
    expect(s.run("show", "home").out).toContain("REFUSED");
  });

  test.skipIf(!exe)("a document and slides also become a PDF", () => {
    const s = site(exe);
    s.run("new", "deck", "slides", "Deck");
    expect(s.run("look", "deck").out).toContain("2 pages as a PDF");
    s.run("show", "deck");
    const pdf = s.versions("deck")[0].downloads.find((d) => d.id === "pdf");
    expect(readFileSync(join(s.home, "agents/_pieces/site/deck/files", pdf.file)).toString("latin1", 0, 5)).toBe("%PDF-");
  });
});
