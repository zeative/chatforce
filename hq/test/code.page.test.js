// What the page makes of a patch and of code, before any of it is on screen (public/diff.js), and the addresses that lead
// to it. Run with `bun test test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (f) => readFileSync(join(import.meta.dir, "../public", f), "utf8");
const D = new Function(`${read("diff.js")};return { splitPatch, patchRows, sideRows, changedWords, codeColors, codePieces, langOf, spotsText, readSpots };`)();
const patch = (...files) => `${files.join("\n")}\n`;
const EDIT = `diff --git a/web/cart.ts b/web/cart.ts
index 1..2 100644
--- a/web/cart.ts
+++ b/web/cart.ts
@@ -4,5 +4,6 @@ export function totals() {
   let items = 0;
-  let cents = 0;
+  let cents = 1;
+  let tax = 0;
   for (const x of lines) {
     items++;
   }
@@ -40,2 +41,2 @@
-diff --git a/x b/x
+@@ not a header
 end`;

describe("a patch", () => {
  test("is cut into its files, whatever their names and their text", () => {
    const parts = D.splitPatch(patch(EDIT, "diff --git a/old name.txt b/new name.txt\nsimilarity index 100%\nrename from old name.txt\nrename to new name.txt", 'diff --git "a/caf\\303\\251.txt" "b/caf\\303\\251.txt"\nnew file mode 100644\n--- /dev/null\n+++ "b/caf\\303\\251.txt"\n@@ -0,0 +1 @@\n+hi', "diff --git a/gone.txt b/gone.txt\ndeleted file mode 100644\n--- a/gone.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-hi", "diff --git a/pic.png b/pic.png\nBinary files a/pic.png and b/pic.png differ"));
    expect(parts.map((p) => p.path)).toEqual(["web/cart.ts", "new name.txt", "café.txt", "gone.txt", "pic.png"]);
    expect(D.splitPatch("")).toEqual([]);
  });
  test("has its lines counted on both sides, and what it leaves out as gaps", () => {
    const { rows } = D.patchRows(EDIT);
    expect(rows.map((r) => [r.t, r.a ?? null, r.b ?? null, r.n ?? null])).toEqual([
      ["gap", 1, 1, 3], ["same", 4, 4, null], ["del", 5, null, null], ["add", null, 5, null], ["add", null, 6, null], ["same", 6, 7, null], ["same", 7, 8, null], ["same", 8, 9, null],
      ["gap", 9, 10, 31], ["del", 40, null, null], ["add", null, 41, null], ["same", 41, 42, null],
    ]);
    expect(rows.find((r) => r.t === "del").pair).toBe(rows.find((r) => r.t === "add"));
    expect(rows.at(-3).s).toBe("diff --git a/x b/x");
    expect(D.patchRows("diff --git a/a b/a\nBinary files a/a and b/a differ\n")).toEqual({ rows: [], binary: true });
    expect(D.patchRows("diff --git a/a b/a\n@@ -0,0 +1,2 @@\n+one\n+two\n\\ No newline at end of file\n").rows.map((r) => [r.t, r.b])).toEqual([["add", 1], ["add", 2], ["end", undefined]]);
  });
  test("folds a long stretch of unchanged lines and keeps three on each side of a change", () => {
    const same = (n, from) => Array.from({ length: n }, (_, i) => ` line ${from + i}`);
    const { rows } = D.patchRows(["diff --git a/a b/a", "@@ -1,41 +1,42 @@", ...same(20, 1), "+new", ...same(21, 21)].join("\n"));
    expect(rows.map((r) => r.t).join(" ")).toBe("gap same same same add same same same gap");
    expect([rows[0].n, rows[0].rows.length, rows.at(-1).n, rows[1].b, rows.at(-1).b]).toEqual([17, 17, 18, 18, 25]);
  });
  test("side by side, a removed line is next to the one that took its place", () => {
    const two = D.sideRows(D.patchRows(EDIT).rows);
    expect(two.map((x) => (x.gap ? "gap" : [x.l?.a ?? null, x.r?.b ?? null]))).toEqual(["gap", [4, 4], [5, 5], [null, 6], [6, 7], [7, 8], [8, 9], "gap", [40, 41], [41, 42]]);
  });
  test("20,000 lines take a moment, not seconds", () => {
    const long = `diff --git a/a.json b/a.json\n@@ -1,10000 +1,10000 @@\n${"-  { \"id\": 1, \"wind\": 2 },\n".repeat(10_000)}${"+  { \"id\": 1, \"gust\": 2 },\n".repeat(10_000)}`;
    const t = performance.now();
    expect(D.patchRows(D.splitPatch(long)[0].text).rows.length).toBe(20_000);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

describe("code", () => {
  const cut = (s, list) => list?.map(([a, b]) => s.slice(a, b));
  test("the words that changed in a line are marked, unless nearly all of it did", () => {
    const [a, b] = ["<Stepper value={n} onChange={(x) => set(id, x)} />", "<Stepper value={n} max={9} onChange={(x) => set(id, x)} />"];
    const [gone, come] = D.changedWords(a, b);
    expect([cut(a, gone), cut(b, come)]).toEqual([[], ["max={9} "]]);
    expect(D.changedWords("return 1;", "throw new Error(\"no\");")).toBe(null);
    expect(D.changedWords("same", "same")).toBe(null);
    const [x, y] = D.changedWords("let größe = 1;", "let größe = 22;");
    expect([cut("let größe = 1;", x), cut("let größe = 22;", y)]).toEqual([["1"], ["22"]]);
  });
  test("colors know words, texts, numbers and comments, and a comment over several lines", () => {
    const js = D.langOf("a/b.ts");
    const of = (line, lang, st) => D.codeColors(line, lang, st).out.map(([a, b, c]) => `${c}:${line.slice(a, b)}`);
    expect(of('const n = 12; // it\'s "one"', js)).toEqual(["k:const", "n:12", "c:// it's \"one\""]);
    expect(of("return call(a.type, 'x')", js)).toEqual(["k:return", "f:call", "s:'x'"]);
    expect(of("x = /[\"/]+/g.test(y)", js)).toEqual(['s:/["/]+/g', "f:test"]);
    const { state } = D.codeColors("a /* start", js);
    expect(of("still */ let b", js, state)).toEqual(["c:still */", "k:let"]);
    expect(D.codeColors("still */ let b", js, state).state).toBe(null);
    expect(of("  color: #fff; /* x */", D.langOf("a.css"))).toEqual(["f:color", "n:#fff", "c:/* x */"]);
    expect(of("name: CI # every push", D.langOf("ci.yml"))).toEqual(["f:name", "c:# every push"]);
    expect([D.langOf("Dockerfile") === D.langOf("run.sh"), D.langOf("LICENSE")]).toEqual([true, null]);
  });
  test("every letter of a line comes out once, whatever is colored or marked", () => {
    for (const s of ["", "const a = `x${b}`; // c", '"unclosed', "<b>é</b> \t𝒳 /* */", "'\\", "a".repeat(3000)]) for (const f of ["x.ts", "x.css", "x.html", "x.py", "x.sql", "x.go", "x.md"]) expect(D.codePieces(s, D.codeColors(s, D.langOf(f)).out, s.length > 4 ? [[1, 3]] : null).map((p) => p[0]).join("")).toBe(s);
  });
});

describe("lines in a message", () => {
  const spots = [{ path: "web/a b.ts", from: 12, to: 14, what: "changes", lines: ["- old", "+ new", ""] }, { path: "README.md", from: null, to: null, what: "file", lines: [] }, { path: "x.py", from: 3, to: 3, what: "before", lines: ["- gone"] }];
  test("come back as they went, with the words after them", () => {
    const text = D.spotsText(spots, "Fix this.\n\n> not a spot", 8000);
    expect(text.split("\n").slice(0, 3)).toEqual(["> web/a b.ts:12-14 · changes", "> - old", "> + new"]);
    expect(D.readSpots(text)).toEqual({ spots, note: "Fix this.\n\n> not a spot" });
  });
  test("a long quote is cut so that the message still fits", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ path: `src/file${i}.ts`, from: 1, to: 40, what: "changes", lines: Array(40).fill("+ const something = somewhere.over.the(rainbow);") }));
    const note = "n".repeat(3000);
    const text = D.spotsText(many, note, 8000);
    expect(text.length).toBeLessThanOrEqual(8000);
    const back = D.readSpots(text);
    expect([back.spots.length, back.note, back.spots[0].lines.at(-1)]).toEqual([10, note, "…"]);
  });
  test("other messages stay messages", () => {
    for (const s of ["hello", "> a quote\nyes", "> @ceo: see cart.ts:3 for the changes\nok then", "> Landing v2 · pieces/landing/index.html · comment abc123\n> at \"x\"\n\nBigger", null]) expect(D.readSpots(s)).toBe(null);
  });
});

test("addresses say what is open in a tab", () => {
  const src = read("app.js");
  const take = (name) => src.match(new RegExp(`^function ${name}\\([\\s\\S]*?^\\}`, "m"))[0];
  const at = (hash) => new Function("location", "S", `${take("parseRoute")};return parseRoute()`)({ hash }, {});
  const href = new Function("CMD_HREF", "HOME_HREF", `${take("href")};return href`)("", "");
  expect(at(href("store", "changes", "run", "qa", "2026-01-02__store.jsonl"))).toEqual({ server: "store", view: "chat", tab: "changes", rest: ["run", "qa", "2026-01-02__store.jsonl"] });
  expect(at("#/p/store/files/web/src/a%20b%23.ts:3-9").rest.join("/")).toBe("web/src/a b#.ts:3-9");
});
