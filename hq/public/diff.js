"use strict";
// Reading code for the panel (code.js): a patch as rows, the words that changed inside a line, and colors for code.
// Everything here is text in, data out; what it returns is put on the page as text.

// ---------- a patch ----------
// Git's patch of many files, cut into one part per file: { path, text }. A line that starts with "diff --git" is always a
// header, since every line of a file's text has a space, + or - in front of it.
function splitPatch(patch) {
  const out = [];
  const heads = [...String(patch).matchAll(/^diff --git .*$/gm)].map((m) => m.index);
  heads.forEach((from, i) => {
    const text = patch.slice(from, heads[i + 1] ?? patch.length);
    const end = text.search(/^@@ /m);
    const head = end < 0 ? text : text.slice(0, end);
    const name = (re) => gitName(re.exec(head)?.[1]);
    out.push({ path: name(/^rename to (.*)$/m) ?? name(/^\+\+\+ (?!\/dev\/null)(.*?)\t?$/m) ?? name(/^--- (?!\/dev\/null)(.*?)\t?$/m) ?? name(/^diff --git a\/.* (b\/.*)$/m) ?? name(/^diff --git "a\/.*" ("b\/.*")$/m), text });
  });
  return out;
}
// Git writes a name with odd characters in quotes, its bytes as \303\251.
function gitName(s) {
  if (s == null) return null;
  if (s.startsWith('"')) {
    const bytes = [];
    const plain = { n: 10, t: 9, r: 13, '"': 34, "\\": 92, a: 7, b: 8, f: 12, v: 11 };
    for (const m of s.slice(1, -1).matchAll(/\\([0-7]{3})|\\(.)|([^\\]+)/g)) m[1] ? bytes.push(parseInt(m[1], 8)) : m[2] ? bytes.push(plain[m[2]] ?? m[2].charCodeAt(0)) : bytes.push(...new TextEncoder().encode(m[3]));
    s = new TextDecoder().decode(new Uint8Array(bytes));
  }
  return s.replace(/^[ab]\//, "");
}
// One file's part as rows: { t: "same" | "add" | "del", a, b, s } with its number before (a) and after (b), { t: "gap", n,
// a, b, rows? } for unchanged lines left out (`rows` when the patch has them), { t: "end" } where a last line has no line
// break. A removed line and the added one that took its place know each other (`pair`). `binary` when it isn't text.
const KEEP = 3; // unchanged lines that stay around a change
const FOLD = 12; // a longer stretch of them folds
function patchRows(text) {
  const rows = [];
  let a = 0;
  let b = 0;
  let nextB = 1; // where the last hunk stopped
  let dels = [];
  let adds = [];
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const settle = () => {
    for (let i = 0; i < Math.min(dels.length, adds.length); i++) (dels[i].pair = adds[i]), (adds[i].pair = dels[i]);
    dels = [];
    adds = [];
  };
  let i = lines.findIndex((l) => l.startsWith("@@ "));
  if (i < 0) return { rows, binary: /^(Binary files |GIT binary patch)/m.test(text) };
  for (; i < lines.length; i++) {
    const l = lines[i];
    const c = l[0];
    const s = l.slice(1).replace(/\r$/, "");
    if (c === "@") {
      settle();
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
      if (!m) continue;
      a = +m[1] + (m[2] === "0" ? 1 : 0);
      b = +m[3] + (m[4] === "0" ? 1 : 0);
      if (b > nextB) rows.push({ t: "gap", n: b - nextB, a: a - (b - nextB), b: nextB });
    } else if (c === "-") {
      if (adds.length) settle();
      const r = { t: "del", a: a++, b: null, s };
      dels.push(r);
      rows.push(r);
    } else if (c === "+") {
      const r = { t: "add", a: null, b: b++, s };
      adds.push(r);
      rows.push(r);
    } else if (c === "\\") rows.push({ t: "end" });
    else {
      settle();
      rows.push({ t: "same", a: a++, b: b++, s });
    }
    nextB = b;
  }
  settle();
  return { rows: foldSame(rows), binary: false };
}
// A long stretch of unchanged lines inside a hunk becomes a gap that still has them.
function foldSame(rows) {
  const out = [];
  for (let i = 0; i < rows.length; ) {
    let j = i;
    while (rows[j]?.t === "same") j++;
    if (j - i > FOLD) {
      const from = i ? i + KEEP : i;
      const to = j < rows.length ? j - KEEP : j;
      out.push(...rows.slice(i, from), { t: "gap", n: to - from, a: rows[from].a, b: rows[from].b, rows: rows.slice(from, to) }, ...rows.slice(to, j));
    } else out.push(...rows.slice(i, j));
    if (j < rows.length) out.push(rows[j]);
    i = j + 1;
  }
  return out;
}
// The same rows side by side: { l, r } with the removed and the added lines of one change next to each other.
function sideRows(rows) {
  const out = [];
  let dels = [];
  let adds = [];
  const flush = () => {
    for (let i = 0; i < Math.max(dels.length, adds.length); i++) out.push({ l: dels[i] ?? null, r: adds[i] ?? null });
    dels = [];
    adds = [];
  };
  for (const r of rows) {
    if (r.t === "del") adds.length && flush(), dels.push(r);
    else if (r.t === "add") adds.push(r);
    else if (r.t !== "end") flush(), out.push(r.t === "gap" ? { gap: r } : { l: r, r });
  }
  flush();
  return out;
}

// ---------- the words that changed ----------
// What differs between a line and the one that took its place: two lists of [start, end], or null when they have too
// little in common for that to help.
const WORDS = /[\p{L}\p{N}_$]+|\s+|[^\p{L}\p{N}_$\s]/gu;
function changedWords(a, b) {
  if (a === b || a.length > 1000 || b.length > 1000) return null;
  const x = a.match(WORDS) ?? [];
  const y = b.match(WORDS) ?? [];
  let s = 0;
  while (s < x.length && s < y.length && x[s] === y[s]) s++;
  let e = 0;
  while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const n = x.length - s - e;
  const m = y.length - s - e;
  const inX = x.map((_, i) => i < s || i >= x.length - e);
  const inY = y.map((_, i) => i < s || i >= y.length - e);
  if (n && m && n * m < 60_000) {
    // The longest run of words both have in the middle, in order.
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[s + i] === y[s + j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    for (let i = 0, j = 0; i < n && j < m; ) {
      if (x[s + i] === y[s + j]) (inX[s + i++] = true), (inY[s + j++] = true);
      else L[i + 1][j] >= L[i][j + 1] ? i++ : j++;
    }
  }
  const word = (w) => /[\p{L}\p{N}]/u.test(w);
  const common = x.reduce((k, w, i) => k + (inX[i] && word(w) ? w.length : 0), 0);
  const most = Math.max(...[x, y].map((l) => l.reduce((k, w) => k + (word(w) ? w.length : 0), 0)));
  if (common < most * 0.4) return null;
  const spans = (list, same) => {
    const out = [];
    let at = 0;
    list.forEach((w, i) => {
      const last = out.at(-1);
      if (!same[i]) last && at - last[1] <= 1 ? (last[1] = at + w.length) : out.push([at, at + w.length]);
      at += w.length;
    });
    return out;
  };
  return [spans(x, inX), spans(y, inY)];
}

// ---------- colors ----------
// A small reader for the languages a team writes in. It goes line by line; `state` carries a comment or a text that runs
// over several lines. Classes: k word of the language, s text, n number or constant, c comment, f name being called or
// set, t tag or type.
const words = (s) => new Set(s.split(" "));
const JS = words("as async await break case catch class const continue debugger declare default delete do else enum export extends finally for from function get if implements import in instanceof interface let new of private protected public readonly return satisfies set static super switch this throw try type typeof var void while with yield");
const PY = words("and as assert async await break class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return try while with yield self");
const CISH = words("abstract as async auto await base bool boolean break byte case catch chan char class const constexpr continue crate data def default defer delete do double dyn echo else elseif enum except extends extern final finally float fn for foreach fun func function go goto guard if impl implements import in init inline int interface internal is lateinit let long loop map match mod mut namespace new object open operator override package private protected protocol pub public range readonly ref return sealed select self short signed sizeof static string struct super suspend switch template this throw throws trait try type typedef typename uint union unless unsafe unsigned use using val var virtual void volatile when where while yield");
const SH = words("if then else elif fi for in do done case esac while until function return export local set unset source exit echo cd exec trap FROM RUN CMD COPY ADD ENV ARG WORKDIR EXPOSE ENTRYPOINT USER VOLUME HEALTHCHECK LABEL ONBUILD SHELL AS");
const SQL = words("add all alter and as asc begin between by case check column commit constraint create cross default delete desc distinct drop else end exists foreign from full group having if in index inner insert interval into is join key left like limit not null offset on or order outer primary references returning right rollback select set table then union unique update using values view when where with");
const RB = words("alias and begin break case class def defined do else elsif end ensure false for if in include module next nil not or redo require rescue retry return self super then true undef unless until when while yield attr_accessor attr_reader private protected puts");
const CONST = words("true false null undefined NaN Infinity None True False nil TRUE FALSE NULL");
const Q = /"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?/y;
const CODE_LANG = {
  js: { kw: JS, line: "//", open: { "/*": ["*/", "c"], "`": ["`", "s"] }, q: Q, more: [[/<\/?[A-Za-z][\w.]*(?=[\s/>]|$)/y, "t", /[\w)\]]$/], [/\/(?![/*])(?:[^/\\[\n]|\\.|\[(?:[^\]\\]|\\.)*\])+\/[a-z]*/y, "s", /[\w)\]}"'`]\s*$/]] },
  json: { kw: new Set(), line: "//", open: {}, q: Q, more: [[/"(?:[^"\\]|\\.)*"(?=\s*:)/y, "f"]] },
  css: { kw: new Set(), line: null, open: { "/*": ["*/", "c"] }, q: Q, more: [[/--?[\w-]+(?=\s*:)|[a-z][\w-]*(?=\s*:\s)/y, "f"], [/@[\w-]+/y, "k"], [/#[0-9a-fA-F]{3,8}\b/y, "n"], [/-?(?:\d*\.)?\d+(?:[a-z]+|%)?/y, "n", /[\w-]$/], [/[a-zA-Z][\w-]*/y, null]] },
  html: { kw: new Set(), line: null, open: { "<!--": ["-->", "c"] }, q: /"[^"]*"/y, more: [[/<\/?[A-Za-z][\w:.-]*|\/?>/y, "t"], [/[@:]?[A-Za-z_][\w:.-]*(?==)/y, "f"], [/[A-Za-z][\w'-]*/y, null]] },
  py: { kw: PY, line: "#", open: { '"""': ['"""', "s"], "'''": ["'''", "s"] }, q: Q, more: [[/@[\w.]+/y, "f"]] },
  c: { kw: CISH, line: "//", open: { "/*": ["*/", "c"] }, q: Q, more: [[/#\[?[a-z]+/y, "k", /\S/], [/`[^`]*`?/y, "s"]] },
  sh: { kw: SH, line: "#", open: {}, q: Q, more: [[/\$(?:\{[^}]*\}|\w+)/y, "f"], [/--?[\w-]+/y, null]] },
  yaml: { kw: new Set(), line: "#", open: {}, q: Q, more: [[/[\w./-]+(?=\s*[:=](?:\s|$))/y, "f"], [/\[+[\w." -]+\]+/y, "k", /\S/], [/[A-Za-z][\w./@-]*/y, null]] },
  sql: { kw: SQL, any: true, line: "--", open: { "/*": ["*/", "c"] }, q: /'(?:[^']|'')*'?/y, more: [] },
  rb: { kw: RB, line: "#", open: {}, q: Q, more: [[/:[a-z_]\w*/y, "n", /[\w:]$/], [/@{1,2}\w+/y, "f"]] },
  lua: { kw: words("and break do else elseif end for function if in local not or repeat return then until while"), line: "--", open: { "--[[": ["]]", "c"], "[[": ["]]", "s"] }, q: Q, more: [] },
};
const CODE_EXT = {
  js: "js jsx mjs cjs ts tsx mts cts vue svelte astro", json: "json jsonc json5 webmanifest", css: "css scss sass less", html: "html htm xml svg plist xaml",
  py: "py pyi", c: "c h cc cpp hpp cs java kt kts go rs swift php dart scala m mm proto glsl wgsl zig sol gradle groovy tf prisma graphql gql", sh: "sh bash zsh fish dockerfile makefile mk ps1",
  yaml: "yml yaml toml ini cfg conf env properties editorconfig gitignore gitattributes npmrc lock", sql: "sql", rb: "rb gemfile rakefile ex exs", lua: "lua",
};
const LANG_OF = new Map(Object.entries(CODE_EXT).flatMap(([lang, exts]) => exts.split(" ").map((x) => [x, lang])));
const langOf = (path) => {
  const name = String(path).split("/").pop().toLowerCase();
  return CODE_LANG[LANG_OF.get(name.includes(".") ? name.split(".").pop() : name) ?? (/^dockerfile/.test(name) ? "sh" : null)] ?? null;
};
const NUM = /0[xXbBoO][\da-fA-F_]+n?|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?[a-zA-Z%]*/y;
const NAME = /[\p{L}_$][\p{L}\p{N}_$]*/uy;
// A line's colors: [[start, end, class]], and the state for the next line.
function codeColors(line, lang, state = null) {
  const out = [];
  if (!lang || line.length > 2000) return { out, state };
  const put = (a, b, c) => c && b > a && out.push([a, b, c]);
  const until = (from, at) => {
    const i = line.indexOf(state[0], at);
    const end = i < 0 ? line.length : i + state[0].length;
    put(from, end, state[1]);
    if (i >= 0) state = null;
    return end;
  };
  const hit = (re, i) => ((re.lastIndex = i), re.exec(line)?.[0]);
  const opens = Object.keys(lang.open).sort((a, b) => b.length - a.length);
  let i = 0;
  if (state) i = until(0, 0);
  next: while (i < line.length) {
    if (/\s/.test(line[i])) {
      i++;
      continue;
    }
    for (const o of opens)
      if (line.startsWith(o, i)) {
        state = lang.open[o];
        i = until(i, i + o.length);
        continue next;
      }
    if (lang.line && line.startsWith(lang.line, i) && (lang.line !== "#" || !i || /\s/.test(line[i - 1]))) {
      put(i, line.length, "c");
      break;
    }
    for (const [re, c, not] of lang.more) {
      const m = !(not && not.test(line.slice(0, i))) && hit(re, i);
      if (m) {
        put(i, i + m.length, c);
        i += m.length;
        continue next;
      }
    }
    let m = hit(lang.q, i);
    if (m) {
      put(i, i + m.length, "s");
      i += m.length;
      continue;
    }
    if (/\d/.test(line[i]) && (m = hit(NUM, i))) {
      put(i, i + m.length, "n");
      i += m.length;
      continue;
    }
    if ((m = hit(NAME, i))) {
      const word = lang.any ? m.toLowerCase() : m;
      const called = /^\s*\(/.test(line.slice(i + m.length, i + m.length + 3));
      put(i, i + m.length, CONST.has(m) ? "n" : lang.kw.has(word) && line[i - 1] !== "." ? "k" : called ? "f" : /^[A-Z][a-z]/.test(m) ? "t" : null);
      i += m.length;
      continue;
    }
    i++;
  }
  return { out, state };
}
// Colors and changed words together, as pieces to put on the page: [text, class].
function codePieces(line, colors, marks) {
  const cuts = new Set([0, line.length]);
  for (const [a, b] of [...colors, ...(marks ?? [])]) cuts.add(a), cuts.add(b);
  const at = [...cuts].sort((a, b) => a - b);
  const out = [];
  let c = 0;
  let m = 0;
  for (let i = 0; i < at.length - 1; i++) {
    const [a, b] = [at[i], at[i + 1]];
    while (c < colors.length && colors[c][1] <= a) c++;
    while (marks && m < marks.length && marks[m][1] <= a) m++;
    const cls = [colors[c]?.[0] <= a ? colors[c][2] : "", marks?.[m]?.[0] <= a ? "w" : ""].filter(Boolean).join(" ");
    const last = out.at(-1);
    last && last[1] === cls ? (last[0] += line.slice(a, b)) : out.push([line.slice(a, b), cls]);
  }
  return out;
}

// ---------- pointing at lines ----------
// A message can point at lines of code. Each spot is a block of quoted lines in front of what the owner wrote, so an
// agent reads where it is and what it said:
//
//   > web/src/cart.ts:28-30 · changes
//   > - const a = 1;
//   > + const a = 2;
//
// "file" is the file as it is, "changes" a diff (lines counted in the new version), "before" lines that are gone. A long
// quote is cut to what still fits in the message.
const SPOT = /^> (.{1,400}?)(?::(\d{1,7})(?:-(\d{1,7}))?)? · (file|changes|before)\n((?:>(?: .*)?\n)*)\n?/;
function spotsText(spots, note, max) {
  const heads = spots.map((x) => `> ${x.path}${x.from ? `:${x.from}${x.to > x.from ? `-${x.to}` : ""}` : ""} · ${x.what}\n`);
  let left = max - note.length - heads.reduce((n, h) => n + h.length + 1, 0);
  return (
    spots
      .map((x, i) => {
        let share = Math.floor(left / (spots.length - i));
        let quote = "";
        for (const l of x.lines) {
          const line = `> ${l}\n`;
          if (quote.length + line.length > share - 4) {
            if (share >= 4) quote += "> …\n";
            break;
          }
          quote += line;
        }
        left -= quote.length;
        return heads[i] + quote + "\n";
      })
      .join("") + note
  );
}
function readSpots(text) {
  const spots = [];
  let note = String(text ?? "");
  for (let m; (m = SPOT.exec(note)); note = note.slice(m[0].length))
    spots.push({ path: m[1], from: m[2] ? +m[2] : null, to: m[2] ? +(m[3] ?? m[2]) : null, what: m[4], lines: m[5].split("\n").slice(0, -1).map((l) => l.slice(2)) });
  return spots.length ? { spots, note } : null;
}
