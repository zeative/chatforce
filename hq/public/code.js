"use strict";
// A project's code beside its chat: the panel's tab Changes (what is different, commit by commit or run by run, and Git
// at its head) and its tab Files (the folders, search, a file to read or to edit). Lines of either can be put into the
// next message. The server's side is /api/code/<slug>/… (hq/code.mjs, docs/code.md); diff.js reads patches and colors.
// Everything in it was written by agents, so it goes on the page as text.
//
// Addresses: #/p/<slug>/changes, …/changes/<uncommitted | branch | commit>, …/changes/run/<agent>/<file>,
// #/p/<slug>/files, …/files/<path>, …/files/<path>:<line>-<line>.

Object.assign(ICONS, {
  commit: '<circle cx="12" cy="12" r="3"/><path d="M3 12h6M15 12h6"/>',
  pull: '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7M6 9v12"/>',
  unfold: '<path d="m7 15 5 5 5-5M7 9l5-5 5 5"/>',
  lines: '<path d="M4 6h16M4 12h10M4 18h13"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
});
const C = L.code;
const LOOK = { side: true, space: false, wrap: true, ...store.get("cf.code.v1", {}) };
const setView = (k, v) => ((LOOK[k] = v), store.set("cf.code.v1", LOOK));
const nameOfPath = (p) => String(p).split("/").pop();
const dirOfPath = (p) => String(p).slice(0, String(p).length - nameOfPath(p).length);
const plusMinus = (add, del) => el("span", { class: "pm num" }, add ? el("span", { class: "plus" }, `+${add}`) : null, del ? el("span", { class: "minus" }, `−${del}`) : null);

// ---------- asking ----------
const DESKS = new Map(); // slug → what is known about the project's code
function deskOf(slug) {
  let d = DESKS.get(slug);
  if (!d) DESKS.set(slug, (d = { slug, repo: "", git: null, sig: null, at: 0, freshAt: 0, off: false, starting: false, note: null, doing: null, commit: null, commits: null, branches: null, diff: null, diffKey: null, boxes: new Map(), dirs: new Map(), open: new Set(), find: { q: "", text: false, hits: null }, file: null, drafts: new Map(), chat: true }));
  return d;
}
const codeUrl = (slug, what, q) => `/api/code/${encodeURIComponent(slug)}${what ? `/${what}` : ""}${q ? `?${new URLSearchParams(q)}` : ""}`;
const rawUrl = (slug, path, more) => codeUrl(slug, "raw", { path, ...more });
// Work of a while says what it is doing, and is asked again until it is done.
async function codeWork(slug, body, step) {
  let j = await api(codeUrl(slug), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  while (j.waiting) {
    if (j.step) step?.(j.step);
    j = await api(codeUrl(slug, "wait", { id: j.waiting }));
  }
  return j;
}
const pathIn = (d, path) => (d.repo ? `${d.repo}/${path}` : path);
// The repository as it is now. A server without this answers 404, and then its tabs aren't there. An answer that is on its
// way when something changes is an old one, so it is waited for and asked for again.
async function loadGit(d, fresh, again) {
  if (d.asking && !again) return;
  while (d.asking) await d.asking;
  await (d.asking = askGit(d, fresh).finally(() => (d.asking = null)));
}
async function askGit(d, fresh) {
  try {
    const g = await api(codeUrl(d.slug, "git", { repo: d.repo, ...(fresh ? { fresh: 1 } : {}) }));
    const sig = JSON.stringify(g);
    d.news = sig !== d.sig;
    Object.assign(d, { git: g, sig, starting: false, off: false, failed: null });
    if (d.repo !== g.repo && g.repos.includes(g.repo)) d.repo = g.repo;
    if (d.commit) for (const p of d.commit.off) if (!g.files.some((f) => f.path === p)) d.commit.off.delete(p);
    if (!g.files.length && !d.doing) d.commit = null;
  } catch (e) {
    if (e.message === "401") throw e;
    if (e.status === 404 && !d.git) d.off = true;
    d.starting = !!e.data?.starting;
    d.failed = d.git || d.starting ? null : e.message;
    d.news = true;
  }
  d.at = Date.now();
}
// While a tab of these is open: often when an agent works here, seldom otherwise; what the remote says, now and then.
async function codeTick(d, then) {
  if (d.ticking) return;
  d.ticking = true;
  try {
    let news = false;
    // What is here comes first; what the remote says is asked right after it, and then every two minutes.
    const fresh = !!d.git?.remote && Date.now() - d.freshAt > 120_000;
    if (!d.git || fresh || Date.now() - d.at > (liveIn(d.slug).length ? 2500 : 7000)) {
      if (fresh) d.freshAt = Date.now();
      await loadGit(d, fresh);
      if ((news = d.news)) renderPanel();
      d.news = false;
    }
    if (d.git) await then(news);
  } catch {} // signed out, or the server is away: the next round tells
  d.ticking = false;
  if (d.starting || (d.git?.remote && !d.freshAt)) setTimeout(loadPanel, d.starting ? 1200 : 0);
}

// ---------- code, drawn where it is seen ----------
// A file of 20,000 lines is a column of stretches that know how tall they are; only those near the window have rows in
// them. So the height of a row is worked out first and measured once it is drawn: the font is fixed, and a long line
// breaks between words.
const STRETCH = 60;
const LINE = 18;
const GAP = 28;
let letter = 0;
function letterWidth() {
  if (letter) return letter;
  const n = el("code", { class: "cx-probe" }, "0".repeat(100));
  document.body.append(n);
  letter = n.getBoundingClientRect().width / 100 || 7.2;
  n.remove();
  return letter;
}
const widthOf = (s) => (s.includes("\t") ? s.length + 3 * (s.split("\t").length - 1) : s.length);
function wrapped(s, cols) {
  if (widthOf(s) <= cols) return 1;
  let n = 1;
  let at = 0;
  for (const w of s.match(/\s+|\S+/g)) {
    const long = widthOf(w);
    if (at + long <= cols || !w.trim()) at = Math.min(cols, at + long);
    else {
      if (at) n++;
      n += Math.ceil(long / cols) - 1;
      at = long % cols || cols;
    }
  }
  return n;
}
const seenIn = (scroller) => (scroller.seen ??= new IntersectionObserver((es) => es.forEach((e) => e.target.body[e.isIntersecting ? "draw" : "clear"](e.target)), { root: scroller, rootMargin: "900px 0px" }));
class CodeBody {
  // scroller: what it scrolls in, `width` wide; path: in the project; what: how a message about its lines calls them.
  // `quick`: opened by a click, so what is short is there at once instead of with the next frame.
  constructor({ scroller, width, path, what, label, quick, onGap }) {
    Object.assign(this, { scroller, width, path, what, quick, onGap, lang: langOf(path), rows: [], items: [], parts: [], two: false, wrap: true, upto: 0 });
    this.node = el("div", { class: "cx-body", tabindex: "0", role: "group", "aria-label": label });
    this.node.body = this;
    this.seen = seenIn(scroller);
    this.node.addEventListener("keydown", (e) => this.key(e));
    this.node.addEventListener("pointerdown", (e) => this.press(e));
  }
  set(rows, { two = false, wrap = true } = {}) {
    Object.assign(this, { rows, two, wrap: wrap || two });
    this.recolor(0);
    this.layout();
  }
  recolor(from) {
    this.upto = Math.min(this.upto, from);
    for (let i = from; i < this.rows.length; i++) Object.assign(this.rows[i], { k: i, c: null });
  }
  layout() {
    const last = this.rows.findLast((r) => r.b ?? r.a);
    const digits = Math.max(2, String(Math.max(last?.a ?? 0, last?.b ?? 0)).length);
    const width = (this.laid = this.width());
    this.cols = Math.max(12, Math.floor((width / (this.two ? 2 : 1) - (digits * letterWidth() + 31) - 8) / letterWidth()));
    this.items = this.two ? sideRows(this.rows) : this.rows;
    this.node.style.setProperty("--digits", digits);
    this.node.classList.toggle("two", this.two);
    this.node.classList.toggle("wrap", this.wrap);
    if (!this.wrap) this.node.style.setProperty("--longest", `${Math.ceil(this.rows.reduce((n, r) => Math.max(n, r.s ? widthOf(r.s) : 0), 0) * letterWidth()) + 24}px`);
    const n = Math.ceil(this.items.length / STRETCH);
    while (this.parts.length > n) this.seen.unobserve(this.parts.at(-1)), this.parts.pop().remove();
    while (this.parts.length < n) {
      const p = el("div", { class: "cx-part" });
      p.i = this.parts.length;
      p.body = this;
      this.parts.push(p);
      this.node.append(p);
      this.seen.observe(p);
    }
    for (const p of this.parts) p.on ? this.draw(p, true) : (p.style.height = `${this.tall(p)}px`);
    if (this.quick && n <= 3) this.parts.forEach((p) => this.draw(p));
  }
  tall(p) {
    const one = (r) => (!r ? 0 : r.t === "gap" ? GAP : this.wrap && r.s ? wrapped(r.s, this.cols) * LINE : LINE);
    let h = 0;
    for (const it of this.items.slice(p.i * STRETCH, (p.i + 1) * STRETCH)) h += this.two ? (it.gap ? GAP : Math.max(one(it.l), one(it.r))) : one(it);
    return h;
  }
  draw(p, again) {
    if (p.on && !again) return;
    p.on = true;
    p.style.height = "";
    p.replaceChildren(...this.items.slice(p.i * STRETCH, (p.i + 1) * STRETCH).map((it) => (this.two ? this.pair(it) : this.line(it))));
    if (PICKED.body === this) paintPicked(p);
  }
  clear(p) {
    if (!p.on || (this.quick && this.parts.length <= 3)) return;
    p.style.height = `${p.getBoundingClientRect().height || this.tall(p)}px`;
    p.on = false;
    p.replaceChildren();
  }
  // A comment may start many lines earlier, so colors are worked out from the top, once.
  colors(r) {
    if (r.c || !this.lang) return r.c ?? [];
    if (!Object.keys(this.lang.open).length) return (r.c = codeColors(r.s, this.lang).out);
    for (; this.upto <= r.k; this.upto++) {
      const x = this.rows[this.upto];
      const was = this.rows[this.upto - 1];
      let { sa = null, sb = null } = was && was.t !== "gap" ? was : {};
      if (x.s != null) {
        const got = codeColors(x.s, this.lang, x.t === "del" ? sa : sb);
        x.c = got.out;
        if (x.t !== "add") sa = got.state;
        if (x.t !== "del") sb = got.state;
      }
      Object.assign(x, { sa, sb });
    }
    return r.c ?? [];
  }
  cell(r, side) {
    if (r && r.t !== "same" && r.marks === undefined) {
      const m = r.pair && changedWords(r.t === "del" ? r.s : r.pair.s, r.t === "del" ? r.pair.s : r.s);
      r.marks = m?.[r.t === "del" ? 0 : 1] ?? null;
      if (r.pair) r.pair.marks = m?.[r.t === "del" ? 1 : 0] ?? null;
    }
    const pieces = r ? codePieces(r.s, this.colors(r), r.marks) : [];
    return [el("i", { "data-n": r ? (side === "a" ? r.a : r.b) ?? r.a : null, "data-s": r?.t === "add" ? "+" : r?.t === "del" ? "−" : null }), el("code", {}, pieces.map(([s, c]) => (c ? el("span", { class: c }, s) : s)))];
  }
  line(r) {
    if (r.t === "gap") return this.gap(r);
    if (r.t === "end") return el("div", { class: "ln end" }, C.noEnd);
    return el("div", { class: `ln ${r.t}`, "data-k": r.k }, this.cell(r, "b"));
  }
  pair({ gap, l, r }) {
    if (gap) return this.gap(gap);
    const half = (x, side) => el("div", { class: `ln ${x?.t ?? "none"}`, "data-k": x?.k, "data-side": side }, this.cell(x, side));
    return el("div", { class: "ln-two" }, half(l, "a"), half(r, "b"));
  }
  gap(r) {
    return el("button", { type: "button", class: "ln gap", onclick: () => this.onGap?.(this, r) }, icon("unfold", "ico-14"), tr(C.nLines, { n: r.n }));
  }
  // The rows on screen again, after the ones behind them changed.
  replace(gap, rows) {
    const at = this.rows.indexOf(gap);
    if (at < 0) return;
    this.rows.splice(at, 1, ...rows);
    this.recolor(at);
    this.layout();
  }
  show(k, block = "nearest") {
    const i = this.two ? this.items.findIndex((it) => it.l?.k === k || it.r?.k === k) : k;
    const p = this.parts[Math.floor(i / STRETCH)];
    if (!p) return;
    this.draw(p);
    this.node.querySelector(`[data-k="${k}"]`)?.scrollIntoView({ block });
  }
  fit() {
    if (this.laid !== this.width()) this.layout();
  }
  end() {
    this.parts.forEach((p) => this.seen.unobserve(p));
    if (PICKED.body === this) unpickLines();
  }

  // ---------- picking lines ----------
  // Over the numbers with the pointer, or with the arrow keys: Shift takes more lines, Enter comments on them.
  press(e) {
    const n = e.target.closest?.(".ln[data-k] > i")?.parentNode;
    if (!n || e.button) return;
    const k = +n.dataset.k;
    const side = n.dataset.side ?? null;
    const same = PICKED.body === this && PICKED.side === side && !PICKED.words;
    if (e.pointerType === "touch") return void (same && PICKED.from !== k ? pickLines(this, PICKED.from, k, side) : pickLines(this, k, k, side));
    e.preventDefault();
    this.node.focus({ preventScroll: true });
    const from = same && e.shiftKey ? PICKED.from : k;
    pickLines(this, from, k, side);
    const move = (ev) => {
      const over = document.elementFromPoint(this.node.getBoundingClientRect().left + (side === "b" ? this.node.clientWidth / 2 : 0) + 12, ev.clientY)?.closest?.(".ln[data-k]");
      if (over && this.node.contains(over)) pickLines(this, from, +over.dataset.k, side);
    };
    const up = () => (removeEventListener("pointermove", move), removeEventListener("pointerup", up), removeEventListener("pointercancel", up));
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  }
  key(e) {
    if (e.target !== this.node) return;
    const mine = PICKED.body === this && !PICKED.words;
    if (e.key === "Escape" && PICKED.body === this) unpickLines();
    else if (e.key === "Enter" && mine) sayPicked();
    else if (["ArrowDown", "ArrowUp", "PageDown", "PageUp"].includes(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const step = (e.key.startsWith("Page") ? 20 : 1) * (e.key.endsWith("Down") ? 1 : -1);
      const ok = (r) => r?.s != null;
      let k = mine ? PICKED.to + step : Math.max(0, this.rows.findIndex((r) => r.t === "add" || r.t === "del"));
      k = Math.min(this.rows.length - 1, Math.max(0, k));
      while (this.rows[k] && !ok(this.rows[k])) k += Math.sign(step);
      if (!ok(this.rows[k])) return;
      pickLines(this, mine && e.shiftKey ? PICKED.from : k, k, null);
      this.show(k);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
}
const PICKED = { body: null, from: 0, to: 0, side: null, words: false };
const SAY = el("button", { type: "button", class: "cx-say", onpointerdown: (e) => (e.preventDefault(), e.stopPropagation()), onclick: (e) => (e.stopPropagation(), sayPicked()) }, C.comment);
function pickLines(body, from, to, side, words = false) {
  const was = PICKED.body;
  Object.assign(PICKED, { body, from, to, side, words });
  if (was && was !== body) paintPicked(was.node, true);
  paintPicked(body.node);
}
function unpickLines() {
  const was = PICKED.body;
  PICKED.body = null;
  SAY.remove();
  if (was) paintPicked(was.node, true);
}
function paintPicked(root, none) {
  const [a, b] = [Math.min(PICKED.from, PICKED.to), Math.max(PICKED.from, PICKED.to)];
  for (const n of root.querySelectorAll(".ln[data-k]")) {
    const k = +n.dataset.k;
    const on = !none && k >= a && k <= b && (!PICKED.side || PICKED.side === n.dataset.side);
    n.classList.toggle("picked", on && !PICKED.words);
    if (on && k === PICKED.to) n.append(SAY);
  }
}
// Selecting the code itself works as well.
document.addEventListener("selectionchange", () => {
  const sel = getSelection();
  const rowAt = (n) => (n?.nodeType === 1 ? n : n?.parentElement)?.closest?.(".ln[data-k]");
  const [a, b] = [rowAt(sel.anchorNode), rowAt(sel.focusNode)];
  const body = a?.closest(".cx-body")?.body;
  if (sel.isCollapsed || !b || !body || b.closest(".cx-body").body !== body || !String(sel).trim()) return void (PICKED.words && unpickLines());
  pickLines(body, +a.dataset.k, +b.dataset.k, a.dataset.side ?? null, true);
});

// ---------- lines in a message ----------
const spotsOf = (ck) => (S.spots ??= {})[ck] ?? [];
function sayPicked() {
  const { body, from, to, side } = PICKED;
  if (!body) return;
  const [a, b] = [Math.min(from, to), Math.max(from, to)];
  const rows = body.rows.slice(a, b + 1).filter((r) => r.s != null && (!side || r.t === "same" || (side === "a") === (r.t === "del")));
  if (!rows.length) return;
  // Counted in the file as it is now; in the old one when every line picked is gone.
  const gone = rows.every((r) => r.b == null);
  const at = rows.map((r) => (gone ? r.a : r.b)).filter(Boolean);
  const sign = { add: "+ ", del: "- ", same: "  " };
  addSpot({ path: body.path, from: at[0], to: at.at(-1), what: gone ? "before" : body.what, lines: rows.slice(0, 40).map((r) => (body.what === "file" ? "" : sign[r.t]) + r.s.slice(0, 300)) });
  getSelection().removeAllRanges();
  unpickLines();
}
function addSpot(spot) {
  const ck = chanKey(S.route.server);
  const have = spotsOf(ck).filter((x) => !(x.path === spot.path && x.from === spot.from && x.to === spot.to && x.what === spot.what));
  S.spots[ck] = [...have, spot].slice(-10);
  paintSpots();
  if (composerSeen()) COMP.ta.focus();
}
const composerSeen = () => COMP.node?.isConnected && !PANEL.full && panelWide();
const linesOf = (x) => (x.from ? (x.to > x.from ? `${x.from}-${x.to}` : String(x.from)) : null);
const spotHref = (slug, x) => (x.what === "before" ? href(slug, "changes") : fileHref(slug, x.path, x.from ? x : null));
// The file and its lines, on a composer (with a way to drop it) and under a message that was sent.
function spotChip(slug, x, drop) {
  const chip = el("a", { class: "pc-chip", href: spotHref(slug, x), "data-tip": x.path }, icon("lines", "ico-14"), el("span", {}, nameOfPath(x.path)), linesOf(x) ? el("small", { class: "num" }, linesOf(x)) : null);
  if (!drop) return chip;
  const name = [nameOfPath(x.path), linesOf(x)].filter(Boolean).join(" ");
  return el("span", { class: "spot" }, chip, el("button", { type: "button", class: "spot-x", "aria-label": tr(C.dropComment, { name }), onclick: drop }, icon("x", "ico-12")));
}
function paintSpots() {
  const ck = COMP.key;
  if (COMP.spots) {
    const list = spotsOf(ck);
    COMP.spots.hidden = !list.length;
    patchKids(COMP.spots, list.map((x) => spotChip(ck.slice(1), x, () => ((S.spots[ck] = spotsOf(ck).filter((y) => y.path !== x.path || y.from !== x.from || y.to !== x.to || y.what !== x.what)), paintSpots(), COMP.ta.focus()))));
  }
  // Where the panel covers the composer, its foot says how many wait there and takes you to them.
  const n = panelProject() ? spotsOf(chanKey(S.route.server)).length : 0;
  const foot = $("#panel .panel-foot");
  if (!foot) return;
  foot.hidden = !n || composerSeen();
  patchKids(foot, foot.hidden ? [] : [el("span", {}, tr(C.nComments, { n })), el("button", { type: "button", class: "set-btn", onclick: toComposer }, C.write)]);
}
function toComposer() {
  if (PANEL.full) setFull(false);
  if (!panelWide()) togglePanel();
  paintSpots();
  COMP.ta?.focus();
}

// ---------- changes: which ones ----------
// What the address names, or else what there is: what isn't committed yet, then what the branch brings.
function sourceOf(d) {
  const at = S.route.tab === "changes" ? (S.route.rest ?? []) : [];
  if (at[0] === "run" && at[2]) return `run:${at[1]}/${at[2]}`;
  if (at[0] === "uncommitted") return "changes";
  if (at[0]) return at[0];
  return d.git?.files.length || d.git?.main || !d.git?.sha || !d.git?.branch ? "changes" : "branch";
}
const sourceHref = (slug, of) => (of.startsWith("run:") ? href(slug, "changes", "run", ...of.slice(4).split("/")) : href(slug, "changes", of === "changes" ? "uncommitted" : of));
async function loadDiff(d, again) {
  if (!d.git?.is) return;
  const of = sourceOf(d);
  const key = [d.repo, of, LOOK.space ? 1 : 0].join("|");
  if (d.diffKey === key && !again) return;
  if (d.diffKey !== key) d.diffErr = null;
  d.diffKey = key;
  try {
    const j = await api(codeUrl(d.slug, "diff", { repo: d.repo, of, ...(LOOK.space ? { space: 1 } : {}) }));
    if (d.diffKey !== key) return;
    d.diffErr = null;
    if (d.diff?.key === key && d.diff.patch === j.patch && d.diff.files.length === j.files.length) return;
    d.diff = { ...j, key };
    boxesOf(d);
  } catch (e) {
    if (e.message === "401" || d.diffKey !== key) return;
    if (e.data?.starting) return void (d.diffKey = null);
    if (d.diff?.key !== key) (d.diff = null), (d.diffErr = e.message);
  }
  renderPanel();
}
// One box per changed file. One that hasn't changed keeps its own: open, scrolled and picked as it was.
function boxesOf(d) {
  const { files, patch, of, key } = d.diff;
  const parts = splitPatch(patch);
  const by = new Map(parts.map((p) => [p.path, p.text]));
  const small = files.length <= 6 && files.reduce((n, f) => n + f.add + f.del, 0) <= 400;
  const had = d.boxesKey === key ? d.boxes : new Map();
  for (const b of d.boxes.values()) if (!had.has(b.f.path)) b.body?.end();
  const next = new Map();
  for (const f of files) {
    const text = by.get(f.path) ?? null;
    const old = had.get(f.path);
    if (old && old.text === text && old.f.kind === f.kind) {
      (old.f = f), next.set(f.path, old), paintBoxHead(old);
      if (text == null) old.open ? askBox(old) : (old.rows = null);
    } else {
      old?.body?.end();
      next.set(f.path, makeBox(d, f, text, of, old?.open ?? (d.opened?.has(`${key}|${f.path}`) || small)));
    }
  }
  for (const [p, b] of had) if (!next.has(p)) b.body?.end();
  Object.assign(d, { boxes: next, boxesKey: key, drawn: null });
}
function makeBox(d, f, text, of, open) {
  const b = { d, f, text, of, open, body: null, rows: null };
  b.head = el("header", { class: "cf-head" });
  b.node = el("section", { class: "cf", "data-path": f.path }, b.head);
  ROWMENU.set(b.node, () => boxItems(b));
  paintBoxHead(b);
  if (open) openBox(b, true);
  return b;
}
function paintBoxHead(b) {
  const { d, f } = b;
  const c = d.commit && b.of === "changes" ? d.commit : null;
  patchKids(b.head, [
    c ? el("input", { type: "checkbox", class: "tick", checked: !c.off.has(f.path), "aria-label": tr(C.include, { name: f.path }), "data-on": String(!c.off.has(f.path)), disabled: !!d.doing, onchange: (e) => (e.target.checked ? d.commit.off.delete(f.path) : d.commit.off.add(f.path), paintChanges(d)) }) : null,
    el(
      "button",
      { type: "button", class: "cf-name", "aria-expanded": String(b.open), onclick: () => openBox(b, !b.open), onkeydown: (e) => boxKeys(b, e) },
      icon("chevR", "ico-12 chev"),
      el("span", { class: "cf-path" }, f.from ? el("span", { class: "cf-from" }, `${f.kind.startsWith("rename") && dirOfPath(f.from) === dirOfPath(f.path) ? nameOfPath(f.from) : f.from} → `) : null, el("span", { class: "cf-dir" }, el("bdi", {}, dirOfPath(f.path))), el("b", {}, nameOfPath(f.path))),
      C.kinds[f.kind] ? el("span", { class: "cf-kind" }, C.kinds[f.kind]) : null,
      plusMinus(f.add, f.del),
    ),
    el("button", { type: "button", class: "icon-btn cf-more", "aria-label": L.act.more, "aria-haspopup": "menu", onclick: (e) => menuAt(e.currentTarget, boxItems(b), f.path) }, icon("more")),
  ]);
}
function boxKeys(b, e) {
  const heads = [...b.d.list.querySelectorAll(".cf-name")];
  const go = (n) => (heads[Math.min(heads.length - 1, Math.max(0, n))]?.focus(), e.preventDefault());
  const i = heads.indexOf(e.currentTarget);
  if (e.key === "ArrowDown") go(i + 1);
  else if (e.key === "ArrowUp") go(i - 1);
  else if (e.key === "Home") go(0);
  else if (e.key === "End") go(heads.length - 1);
  else if (e.key === "ArrowRight" && !b.open) openBox(b, true), e.preventDefault();
  else if (e.key === "ArrowLeft" && b.open) openBox(b, false), e.preventDefault();
}
const boxItems = (b) => {
  const { d, f } = b;
  const path = pathIn(d, f.path);
  return [
    f.kind !== "deleted" ? { label: C.openFile, icon: "file", run: go(fileHref(d.slug, path)) } : null,
    f.kind !== "deleted" ? { label: C.addToMessage, icon: "message", run: () => addSpot({ path, from: null, to: null, what: "changes", lines: [] }) } : null,
    { label: C.copyPath, icon: "copy", run: () => copyText(path) },
    SEP,
    b.of === "changes" ? { label: C.discard, icon: "undo", danger: true, run: () => discard(d, [f.path]) } : null,
  ];
};
const sideBySide = (d) => LOOK.side && d.width >= 860;
function openBox(b, open, quick = true) {
  b.open = open;
  const { d, f } = b;
  (d.opened ??= new Set())[open ? "add" : "delete"](`${d.diff.key}|${f.path}`);
  b.node.classList.toggle("open", open);
  paintBoxHead(b);
  if (!open) {
    b.body?.end();
    b.body = null;
    b.inside?.remove();
    // Closed while its text filled the window: its name is where you look now.
    if (b.node.getBoundingClientRect().top < d.list.getBoundingClientRect().top) b.node.scrollIntoView({ block: "start" });
    return;
  }
  if (b.text != null) b.rows ??= patchRows(b.text);
  fillBox(b, quick);
}
// The whole patch has room for so much; a file it left out is asked for by itself, when its box comes into view.
const LANES = Array.from({ length: 4 }, () => Promise.resolve());
let lane = 0;
function askBox(b) {
  const { d, f } = b;
  if (b.asking) return;
  const here = () => b.open && d.boxes.get(f.path) === b;
  lane = (lane + 1) % LANES.length;
  b.asking = LANES[lane] = LANES[lane].then(async () => {
    try {
      if (!here()) return;
      const j = await api(codeUrl(d.slug, "diff", { repo: d.repo, of: b.of, path: f.path, ...(f.from ? { from: f.from } : {}), ...(LOOK.space ? { space: 1 } : {}) }));
      if (!here() || (b.rows && b.own === j.patch)) return;
      Object.assign(b, { own: j.patch, rows: j.patch || !j.cut ? patchRows(j.patch) : { rows: [], large: true } });
    } catch (e) {
      if (e.message === "401" || !here() || b.rows) return;
      b.rows = { rows: [], says: e.message };
    } finally {
      b.asking = null;
    }
    fillBox(b, true);
  });
}
function fillBox(b, quick) {
  const { d, f } = b;
  b.body?.end();
  b.body = null;
  b.inside?.remove();
  const path = pathIn(d, f.path);
  if (!b.rows) {
    b.inside = el("div", { class: "cf-none" }, shimmer(L.loading));
    b.inside.body = { draw: () => b.rows ?? askBox(b), clear() {} };
    b.node.append(b.inside);
    seenIn(d.list).observe(b.inside);
  } else if (b.rows.rows.length) {
    b.body = new CodeBody({ scroller: d.list, width: () => d.width, path, what: "changes", label: path, quick, onGap: (body, gap) => fillGap(b, body, gap) });
    b.inside = b.body.node;
    b.node.append(b.inside);
    if (d.width) b.body.set(b.rows.rows, { two: sideBySide(d), wrap: LOOK.wrap });
  } else {
    const pic = b.rows.binary && f.kind !== "deleted" && IMAGE.test(f.path) && b.of === "changes";
    b.inside = el("div", { class: "cf-none" }, pic ? imageTile({ url: rawUrl(d.slug, path), name: nameOfPath(path) }) : b.rows.large ? C.tooLarge : (b.rows.says ?? (b.rows.binary ? C.binary : (C.kinds[f.kind] ?? C.none))));
    b.node.append(b.inside);
  }
}
// The lines between two changes aren't in the patch; they come from the file, if it still is the one compared.
const SOME = 40;
async function fillGap(b, body, gap) {
  let rows = gap.rows;
  if (!rows) {
    try {
      const j = await api(codeUrl(b.d.slug, "file", { path: body.path }));
      const now = (j.text ?? "").split(/\r?\n/);
      if (!b.rows.rows.every((r) => r.s == null || r.b == null || now[r.b - 1] === r.s)) return toast(C.moved, "x");
      rows = Array.from({ length: gap.n }, (_, i) => ({ t: "same", a: gap.a + i, b: gap.b + i, s: now[gap.b + i - 1] ?? "" }));
    } catch (e) {
      return e.message !== "401" && toast(e.message, "x");
    }
  }
  const rest = rows.length > SOME * 2.5 ? rows.slice(SOME, -SOME) : null;
  body.replace(gap, rest ? [...rows.slice(0, SOME), { t: "gap", n: rest.length, a: rest[0].a, b: rest[0].b, rows: rest }, ...rows.slice(-SOME)] : rows);
}

// ---------- Git, one step at a time ----------
async function gitDo(d, body, said) {
  if (d.doing) return null;
  Object.assign(d, { doing: { step: body.op }, note: null });
  renderPanel();
  let r = null;
  try {
    r = await codeWork(d.slug, { repo: d.repo, ...body }, (step) => ((d.doing.step = step), renderPanel()));
    said?.(r);
    if (r.note) d.note = r.note;
  } catch (e) {
    if (e.message !== "401") d.note = e.message;
  }
  d.doing = null;
  await loadGit(d, ["push", "pr", "pull", "publish"].includes(body.op) || body.push || body.pr, true).catch(() => {});
  d.commits = d.branches = null;
  d.news = false;
  await loadDiff(d, true);
  d.dirsAt = 0;
  renderPanel();
  loadPanel();
  return r;
}
// The step that makes sense now, or none.
function nextStep(d) {
  const g = d.git;
  if (g.files.length) return "commit";
  if (!g.sha || !g.branch) return null;
  if (!g.remote) return "publish";
  if (g.behind) return "pull";
  if (g.ahead) return "push";
  if (g.pr?.state === "open") return "viewPr";
  if (g.main) return g.upstream ? null : "push";
  // A branch that brings nothing yet has nothing to push or to ask for.
  if (g.pr || (d.diff?.of === "branch" && !d.diff.files.length)) return null;
  return g.upstream ? "pr" : "push";
}
function gitStep(d, what) {
  const g = d.git;
  const pr = (r) => r.pr && toast(tr(C.said.pr, { n: r.pr.number ?? "" }), "pull");
  if (what === "commit" || what === "commitPush" || what === "commitPr") {
    d.commit = { off: new Set(), message: "", ...(d.commit ?? {}), then: what };
    if (sourceOf(d) !== "changes") location.hash = sourceHref(d.slug, "changes");
    d.focusCommit = true;
    return renderPanel();
  }
  if (what === "push") gitDo(d, { op: "push" }, () => toast(C.said.push));
  else if (what === "pull") gitDo(d, { op: "pull" }, (r) => toast(r.pulled ? C.said.pull : C.said.upToDate));
  else if (what === "pr") gitDo(d, { op: "pr" }, pr);
  else if (what === "viewPr") openOut(g.pr.url);
  else if (what === "publish") publish(d);
  else if (what === "send") {
    const c = d.commit;
    const files = c.off.size ? g.files.map((f) => f.path).filter((p) => !c.off.has(p)) : null;
    const more = { commitPush: { push: true }, commitPr: { push: true, pr: true, ...(g.main ? { branch: true } : {}) } }[c.then] ?? {};
    gitDo(d, { op: "commit", message: c.message.trim(), files, ...more }, (r) => (r.pr ? pr(r) : r.commit && toast(tr(C.said.commit, { s: r.commit.subject })))).then((r) => r && ((d.commit = null), renderPanel()));
  }
}
const openOut = (url) => /^https:\/\//.test(url ?? "") && window.open(url, "_blank", "noopener");
function discard(d, files) {
  gitDo(d, { op: "discard", files }, (r) => r.undo && toast(C.said.discard, "undo", { label: C.undo, run: () => gitDo(d, { op: "undo", id: r.undo }, () => toast(C.said.undo)) }));
}
function newBranch(d) {
  openForm({ title: C.newBranch, submit: L.ws.create, inputs: [{ key: "name", label: C.name, type: "text", max: 200 }], send: async ({ name }) => {
    const r = await codeWork(d.slug, { op: "branch", repo: d.repo, name });
    gitChanged(d);
    return tr(C.said.switch, { b: r.branch });
  } });
}
function gitChanged(d) {
  Object.assign(d, { at: 0, commits: null, branches: null, note: null });
  loadGit(d, false, true).then(() => (renderPanel(), loadDiff(d, true)), () => {});
}
// Without a GitHub account in Settings the way there comes first.
async function publish(d) {
  await loadSettings("once");
  const row = Object.values(SET.data?.sections ?? {}).flat().flatMap((c) => c?.rows ?? []).find((r) => r.id === "github");
  if (row && row.status !== "ok") return void (location.hash = "#/settings/connections");
  openForm({ title: C.publishTitle, submit: C.publish, inputs: [{ key: "name", label: C.name, type: "text", value: d.repo ? nameOfPath(d.repo) : d.slug, max: 100 }, { key: "private", label: C.private, type: "toggle", value: true }], send: async (v) => {
    await codeWork(d.slug, { op: "publish", repo: d.repo, ...v });
    gitChanged(d);
    return C.said.publish;
  } }, { face: { logo: "github" } });
}
const remoteLogo = (g) => (["github", "gitlab"].includes(g.remote?.kind) ? { logo: g.remote.kind } : { icon: "external" });
function gitItems(d) {
  const g = d.git;
  const step = (what, icon, more) => ({ label: C[what], icon, run: () => gitStep(d, what), ...more });
  const files = g.files.length > 0;
  const open = g.pr?.state === "open";
  return [
    files ? step("commit", "commit") : null,
    files && g.remote ? step("commitPush", "arrowUp") : null,
    files && g.remote && !open ? step("commitPr", "pull") : null,
    SEP,
    g.remote && g.branch ? step("pull", "arrowDown") : null,
    g.remote && g.branch && (g.ahead || !g.upstream) ? step("push", "arrowUp") : null,
    g.remote && !g.main && !open && g.branch ? step("pr", "pull") : null,
    !g.remote && g.sha ? step("publish", null, { icon: null, logo: "github" }) : null,
    SEP,
    { label: C.newBranch, icon: "branch", run: () => newBranch(d) },
    g.pr?.url ? { label: `${C.viewPr} #${g.pr.number}`, ...remoteLogo(g), run: () => openOut(g.pr.url) } : null,
    g.remote?.url ? { label: tr(C.openOn, { name: g.remote.name }), ...remoteLogo(g), run: () => openOut(g.remote.url) } : null,
    SEP,
    files ? { label: C.discardAll, icon: "undo", danger: true, run: () => discard(d, null) } : null,
  ];
}

// ---------- the tab Changes ----------
function changesPane(d) {
  if (d.view) return d.view;
  d.list = el("div", { class: "cx-list" });
  d.view = el("div", { class: "cx" }, el("div", { class: "cx-bar" }), el("div", { class: "cx-commit-at" }), el("div", { class: "cx-bar2" }), d.list);
  keepPlace(d.list);
  new ResizeObserver(() => {
    const w = d.list.clientWidth;
    if (!w || w === d.width) return;
    const was = sideBySide(d);
    const first = !d.width;
    d.width = w;
    for (const b of d.boxes.values()) if (b.body) first || was !== sideBySide(d) ? b.body.set(b.rows.rows, { two: sideBySide(d), wrap: LOOK.wrap }) : b.body.layout();
    if (was !== sideBySide(d) || first) paintChanges(d);
  }).observe(d.list);
  return d.view;
}
// An element that leaves the page comes back scrolled to where it was.
function keepPlace(n) {
  n.addEventListener("scroll", () => n.clientHeight && (n.at = n.scrollTop), { passive: true });
}
const backInPlace = (n) => n.at && n.scrollTop !== n.at && (n.scrollTop = n.at);
function sourceControl(d) {
  const g = d.git;
  const of = sourceOf(d);
  const runs = runsOf(d.slug).filter((r) => r.changed).slice(0, 8);
  const runName = (agent, at) => `${member(agent).name}, ${fmtShort(at)}`;
  const commits = d.commits ?? [];
  const options = [
    { value: "changes", label: C.uncommitted, icon: "pencil" },
    g.branch && !g.main && g.sha ? { value: "branch", label: C.branch, icon: "branch" } : null,
    ...runs.map((r) => ({ value: `run:${runId(r)}`, label: runName(r.agent, r.end), avatar: r.agent, group: C.runs })),
    ...commits.map((c) => ({ value: c.sha, label: c.subject || c.sha.slice(0, 7), note: fmtShort(c.at), icon: "commit", group: C.commits })),
  ].filter(Boolean);
  if (!options.some((o) => o.value === of)) {
    const run = of.startsWith("run:") ? of.slice(4).split("/") : null;
    options.push(run ? { value: of, label: runName(run[0], fileTime(run[1])), avatar: run[0], group: C.runs } : { value: of, label: d.diff?.title || of.slice(0, 7), icon: "commit", group: C.commits });
  }
  return pickButton(options, of, { id: "ctl:source", label: C.show, cls: "ctl", onPick: (v) => (location.hash = sourceHref(d.slug, v)) });
}
function branchControl(d) {
  const g = d.git;
  const here = (list) => [{ value: "+", label: C.newBranch, icon: "plus" }, ...list.map((b) => ({ value: b.name, label: b.name, icon: "branch", ...(b.remote ? { group: tr(C.remoteBranches, { name: g.remote?.name ?? "" }) } : {}) }))];
  const now = g.branch ?? g.sha?.slice(0, 7) ?? "";
  const list = d.branches?.branches ?? [];
  const mine = list.some((b) => b.name === now) ? list : [{ name: now }, ...list];
  const search = d.branches?.more ? async (q) => here((await api(codeUrl(d.slug, "branches", { repo: d.repo, q }))).branches) : null;
  return pickButton(here(mine), now, { id: "ctl:branch", label: C.branch, cls: "ctl", off: !!d.doing, search, onPick: (v) => (v === "+" ? newBranch(d) : gitDo(d, { op: "switch", name: v }, (r) => toast(tr(C.said.switch, { b: r.branch })))) });
}
function paintChanges(d) {
  const g = d.git;
  const root = changesPane(d);
  const [bar, at, bar2] = root.children;
  const said = (kid) => (patchKids(bar, []), patchKids(at, []), patchKids(bar2, []), (d.drawn = null), patchKids(d.list, [el("div", { class: "cx-none" }, kid)]));
  if (!g) return said(d.failed ? el("p", {}, d.failed) : shimmer(d.starting ? C.starting : L.loading));
  if (!g.is && !g.repos.length) return said([el("button", { type: "button", class: "set-btn grey", disabled: !!d.doing, onclick: () => gitDo(d, { op: "init" }) }, icon("branch"), d.doing ? C.steps.init : C.init), d.note ? el("p", { class: "cx-err" }, d.note) : null]);
  const next = nextStep(d);
  const busy = d.doing ? (C.steps[d.doing.step] ?? L.loading) : null;
  const sync = tr(C.sync, { up: g.ahead, down: g.behind });
  patchKids(bar, [
    g.repos.length > 1 ? pickButton(g.repos.map((r) => ({ value: r, label: r || projectName(d.slug), icon: "folder" })), d.repo, { id: "ctl:repo", label: C.repo, cls: "ctl", onPick: (r) => (Object.assign(d, { repo: r, git: null, at: 0, commit: null, commits: null, branches: null, note: null, diff: null, diffKey: null }), loadPanel()) }) : null,
    branchControl(d),
    sync ? el("span", { class: "cx-sync num", "data-tip": sync, role: "img", "aria-label": sync }, g.ahead ? [icon("arrowUp", "ico-12"), String(g.ahead)] : null, g.behind ? [icon("arrowDown", "ico-12"), String(g.behind)] : null) : null,
    el("span", { class: "gap-x" }),
    // While the box for the message is open, its button is the next step.
    d.commit ? null : busy ? el("button", { type: "button", class: "set-btn grey", disabled: true }, shimmer(busy)) : next ? el("button", { type: "button", class: "set-btn grey", onclick: () => gitStep(d, nextStep(d)) }, next === "viewPr" ? (remoteLogo(g).logo ? logo(remoteLogo(g).logo, "ico-16") : null) : next === "publish" ? logo("github", "ico-16") : null, C[next]) : null,
    el("button", { type: "button", class: "icon-btn", "aria-label": C.actions, "data-tip": C.actions, "aria-haspopup": "menu", disabled: !!d.doing, onclick: (e) => menuAt(e.currentTarget, gitItems(d), C.actions) }, icon("more")),
  ]);
  paintCommit(d, at);
  const j = d.diff?.key === d.diffKey || d.diff?.of === sourceOf(d) ? d.diff : null;
  const files = j?.files ?? [];
  patchKids(bar2, [
    sourceControl(d),
    files.length ? el("span", { class: "cx-sum num" }, tr(C.nFiles, { n: j.count })) : null,
    files.length ? plusMinus(j.add, j.del) : null,
    el("span", { class: "gap-x" }),
    el("button", { type: "button", class: "icon-btn", "aria-label": C.view, "data-tip": C.view, "aria-haspopup": "menu", onclick: (e) => menuAt(e.currentTarget, viewItems(d), C.view) }, icon("sliders")),
  ]);
  const key = [d.diff?.key, S.q, j ? "" : (d.diffErr ?? "…")].join("|");
  if (d.ticks !== commitKey(d)) (d.ticks = commitKey(d)), d.boxes.forEach(paintBoxHead);
  if (d.drawn === key) return;
  d.drawn = key;
  if (!j) return patchKids(d.list, [el("div", { class: "cx-none" }, d.diffErr ? el("p", {}, d.diffErr) : shimmer(L.loading))]);
  const shown = [...d.boxes.values()].filter((b) => matches(b.f.path));
  patchKids(d.list, shown.length ? [shown.map((b) => b.node), j.count > files.length ? el("p", { class: "cx-cut" }, tr(C.andMore, { n: j.count - files.length })) : null] : [el("div", { class: "cx-none" }, S.q && files.length ? noResults() : el("p", {}, C.none))]);
}
const commitKey = (d) => (d.commit ? `${[...d.commit.off]}|${!!d.doing}` : "");
function viewItems(d) {
  const again = () => (d.boxes.forEach((b) => b.body?.set(b.rows.rows, { two: sideBySide(d), wrap: LOOK.wrap })), renderPanel());
  const all = (open) => () => d.boxes.forEach((b) => b.open !== open && openBox(b, open, false));
  const files = d.boxes.size > 0;
  return [
    d.width >= 860 ? { label: C.side, on: LOOK.side, run: () => (setView("side", !LOOK.side), again()) } : null,
    { label: C.wrap, on: LOOK.wrap, run: () => (setView("wrap", !LOOK.wrap), again()) },
    { label: C.space, on: LOOK.space, run: () => (setView("space", !LOOK.space), loadDiff(d)) },
    SEP,
    files ? { label: C.openAll, icon: "unfold", run: all(true) } : null,
    files ? { label: C.closeAll, icon: "minus", run: all(false) } : null,
  ];
}
// The message, how many files go in, and the button. It keeps its element, so the caret stays while the panel repaints.
function paintCommit(d, at) {
  const c = d.commit;
  if (!c || !d.git.files.length) {
    d.form = null;
    return patchKids(at, d.note ? [errorNote(d)] : []);
  }
  if (!d.form) {
    const ta = el("textarea", { rows: 1, placeholder: C.message, "aria-label": C.message, maxlength: 5000 });
    ta.value = c.message;
    const send = () => !d.doing && d.commit && d.commit.off.size < d.git.files.length && gitStep(d, "send");
    ta.addEventListener("input", () => ((d.commit.message = ta.value), autosize(ta)));
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) e.preventDefault(), send();
      else if (e.key === "Escape") e.preventDefault(), e.stopPropagation(), (d.commit = null), renderPanel();
    });
    d.form = el("form", { class: "cx-commit", onsubmit: (e) => (e.preventDefault(), send()) }, ta, el("footer", {}));
    d.form.ta = ta;
  }
  const listed = d.git.files.length;
  const all = d.git.count;
  // Everything goes in, or what is ticked in the list: a file beyond its end can't be ticked.
  const n = c.off.size ? listed - c.off.size : all;
  const every = el("input", { type: "checkbox", class: "tick", checked: n > 0, "data-on": String(n > 0), disabled: !!d.doing, onchange: () => ((d.commit.off = n > 0 ? new Set(d.git.files.map((f) => f.path)) : new Set()), renderPanel()) });
  every.indeterminate = n > 0 && n < all;
  d.form.ta.disabled = !!d.doing;
  patchKids(d.form.lastChild, [
    el("label", {}, every, el("span", { class: "num" }, tr(C.ofFiles, { n, all }))),
    el("span", { class: "gap-x" }),
    d.doing ? null : el("button", { type: "button", class: "btn-plain", onclick: () => ((d.commit = null), renderPanel()) }, C.cancel),
    el("button", { type: "submit", class: "set-btn", disabled: !!d.doing || !n }, d.doing ? shimmer(C.steps[d.doing.step] ?? C.steps.commit) : C[c.then]),
  ]);
  patchKids(at, [d.form, d.note ? errorNote(d) : null]);
  if (d.focusCommit) (d.focusCommit = false), d.form.ta.focus();
}
const errorNote = (d) => el("div", { class: "note err cx-note", role: "alert" }, el("span", {}, d.note), el("button", { type: "button", "aria-label": L.closePanel, onclick: () => ((d.note = null), renderPanel()) }, icon("x", "ico-14")));
const codeHere = (p) => p.status === "active" && !deskOf(p.slug).off;
panelTab({
  id: "changes",
  title: C.changes,
  order: 25,
  fill: true,
  wide: () => true,
  has: codeHere,
  render(box, p) {
    const d = deskOf(p.slug);
    const root = changesPane(d);
    if (root.parentNode !== box) box.replaceChildren(root), backInPlace(d.list);
    paintChanges(d);
  },
  load(p) {
    const d = deskOf(p.slug);
    codeTick(d, async (news) => {
      await loadDiff(d, news || (d.git?.busy && sourceOf(d) === "changes" && (d.diff?.patch.length ?? 0) < 300_000 && Date.now() - (d.lookedAt ?? 0) > 5000 && ((d.lookedAt = Date.now()), true)));
      if (d.git?.sha && (!d.commits || news)) d.commits = (await api(codeUrl(d.slug, "commits", { repo: d.repo })).catch(() => null))?.commits ?? d.commits ?? [];
      else return;
      d.branches = await api(codeUrl(d.slug, "branches", { repo: d.repo })).catch(() => d.branches);
      renderPanel();
    });
  },
});

// ---------- the tab Files ----------
const fileHref = (slug, path, at) => `${href(slug, "files")}/${path.split("/").map(encodeURIComponent).join("/")}${at ? `:${at.from}${at.to > at.from ? `-${at.to}` : ""}` : ""}`;
// Which file the address names, and which lines of it.
function fileAt() {
  const rest = S.route.tab === "files" ? (S.route.rest ?? []).join("/") : "";
  const m = /^(.+?)(?::(\d+)(?:-(\d+))?)?$/.exec(rest);
  return m ? { path: m[1], from: m[2] ? +m[2] : null, to: m[2] ? +(m[3] ?? m[2]) : null } : null;
}
async function loadDir(d, path) {
  const was = d.dirs.get(path);
  try {
    const j = await api(codeUrl(d.slug, "files", { path }));
    const next = { entries: j.entries, more: j.more };
    if (was && JSON.stringify(was) === JSON.stringify(next)) return;
    d.dirs.set(path, next);
  } catch (e) {
    if (e.message === "401" || e.data?.starting) return;
    if (e.status === 404 && path) d.dirs.delete(path), d.open.delete(path);
    else d.dirs.set(path, { entries: was?.entries ?? [], more: false, err: e.message });
  }
  renderPanel();
}
const FIND_ICON = { file: "file", image: "image", audio: "music", video: "film" };
const fileIcon = (path) => icon(TEXTISH.test(path) || /\.(tsx?|jsx|mjs|cjs|go|rs|rb|php|java|kt|swift|c|h|cpp|cs|sql|toml|vue|svelte)$/i.test(path) ? "fileText" : FIND_ICON[kindOfFile({ name: path })], "ico-14");
function treeRow(d, e, depth) {
  const folder = e.kind === "folder";
  const open = folder && d.open.has(e.path);
  const at = d.file?.path === e.path;
  const n = el(
    "button",
    { type: "button", class: `fx-row ${e.ignored ? "faint" : ""} ${at ? "on" : ""}`, role: "treeitem", "aria-expanded": folder ? String(open) : null, "aria-level": depth + 1, "aria-current": at ? "true" : null, tabindex: "-1", "data-path": e.path, "data-kind": e.kind, style: `--depth:${depth}` },
    folder ? icon("chevR", "ico-12 chev") : fileIcon(e.path),
    el("span", {}, nameOfPath(e.path)),
    d.drafts.has(e.path) ? el("i", { class: "dot", role: "img", "aria-label": C.unsaved }) : null,
  );
  ROWMENU.set(n, () => fileItems(d, e.path, folder));
  return n;
}
function treeRows(d, path, depth, out) {
  const dir = d.dirs.get(path);
  if (!dir) return void out.push(el("p", { class: "fx-say", style: `--depth:${depth}` }, shimmer(d.starting ? C.starting : L.loading)));
  for (const e of dir.entries) {
    out.push(treeRow(d, e, depth));
    if (e.kind === "folder" && d.open.has(e.path)) treeRows(d, e.path, depth + 1, out);
  }
  if (dir.more || dir.err || !dir.entries.length) out.push(el("p", { class: "fx-say", style: `--depth:${depth}` }, dir.err ?? (dir.more ? C.moreFiles : C.empty)));
}
const fileItems = (d, path, folder) => [
  folder ? null : { label: C.openFile, icon: "file", run: go(fileHref(d.slug, path)) },
  folder ? null : { label: C.addToMessage, icon: "message", run: () => addSpot({ path, from: null, to: null, what: "file", lines: [] }) },
  { label: C.copyPath, icon: "copy", run: () => copyText(path) },
  folder ? null : { label: L.upload.download, icon: "download", run: () => el("a", { href: rawUrl(d.slug, path, { download: 1 }), download: nameOfPath(path) }).click() },
];
function toggleDir(d, path, open = !d.open.has(path)) {
  open ? d.open.add(path) : d.open.delete(path);
  if (open) loadDir(d, path);
  renderPanel();
  d.tree.querySelector(`[data-path="${CSS.escape(path)}"]`)?.focus({ preventScroll: true });
}
function treeKeys(d, e) {
  const rows = [...d.tree.querySelectorAll(".fx-row, .fx-hit")];
  const i = rows.indexOf(document.activeElement);
  if (i < 0) return;
  const n = rows[i];
  const { path, kind } = n.dataset;
  const to = (x) => x && (x.focus(), x.scrollIntoView({ block: "nearest" }));
  if (e.key === "ArrowDown") to(rows[i + 1]);
  else if (e.key === "ArrowUp") i ? to(rows[i - 1]) : d.findBox.focus();
  else if (e.key === "Home") to(rows[0]);
  else if (e.key === "End") to(rows.at(-1));
  else if (e.key === "ArrowRight" && kind === "folder") d.open.has(path) ? to(rows[i + 1]) : toggleDir(d, path, true);
  else if (e.key === "ArrowLeft") kind === "folder" && d.open.has(path) ? toggleDir(d, path, false) : to(rows.find((x) => x.dataset.path === path?.split("/").slice(0, -1).join("/")));
  else return;
  e.preventDefault();
}
// Names or the text inside, asked for a moment after the last letter.
let findTimer = 0;
function findFiles(d, now) {
  clearTimeout(findTimer);
  const f = d.find;
  if (!f.q.trim()) return (f.hits = null), renderPanel();
  findTimer = setTimeout(async () => {
    const [q, text] = [f.q, f.text];
    const j = await api(codeUrl(d.slug, "find", { q, in: text ? "text" : "names" })).catch((e) => ({ err: e.message }));
    if (f.q !== q || f.text !== text || j.err === "401") return;
    f.hits = { ...j, text };
    renderPanel();
  }, now ? 0 : 180);
}
function hitRows(d) {
  const h = d.find.hits;
  if (h.err) return [el("p", { class: "fx-say" }, h.err)];
  const list = h.text ? h.matches : h.entries;
  if (!list.length) return [nothing(tr(L.noResults, { q: d.find.q.trim() }))];
  const out = [];
  let last = null;
  for (const e of list) {
    if (!h.text) {
      const n = el("button", { type: "button", class: `fx-hit ${d.file?.path === e.path ? "on" : ""}`, tabindex: "-1", "data-path": e.path, "data-kind": e.kind }, e.kind === "folder" ? icon("folder", "ico-14") : fileIcon(e.path), el("span", { class: "fx-name" }, nameOfPath(e.path)), el("small", {}, el("bdi", {}, dirOfPath(e.path).slice(0, -1))));
      ROWMENU.set(n, () => fileItems(d, e.path, e.kind === "folder"));
      out.push(n);
      continue;
    }
    if (last !== e.path) out.push(el("p", { class: "fx-in", "data-tip": e.path }, el("b", {}, nameOfPath(e.path)), el("small", {}, el("bdi", {}, dirOfPath(e.path).slice(0, -1)))));
    last = e.path;
    // The words that were looked for stay in sight, however long the line is.
    const [a = 0, b = 0] = e.ranges[0] ?? [];
    const from = Math.max(e.text.length - e.text.trimStart().length, a > 60 ? a - 30 : 0);
    out.push(el("button", { type: "button", class: "fx-hit text", tabindex: "-1", "data-path": e.path, "data-line": e.line }, el("span", { class: "num" }, String(e.line)), el("code", {}, from && a > 60 ? "…" : null, e.text.slice(from, a), el("mark", {}, e.text.slice(a, b)), e.text.slice(b, b + 200))));
  }
  if (h.more) out.push(el("p", { class: "fx-say" }, C.moreFiles));
  return out;
}

// ---------- one file ----------
async function loadFile(d, path, again) {
  if (!again) {
    d.file?.body?.end();
    d.file = { path, j: null, mode: null };
    // The folders above it open, so it shows where it is.
    path.split("/").slice(0, -1).reduce((at, x) => {
      const dir = at ? `${at}/${x}` : x;
      d.open.add(dir);
      if (!d.dirs.has(dir)) loadDir(d, dir);
      return dir;
    }, "");
    renderPanel();
  }
  const f = d.file;
  let news = !again;
  try {
    const j = await api(codeUrl(d.slug, "file", { path }));
    if (d.file !== f) return;
    if (j.text?.startsWith("%PDF-")) Object.assign(j, { text: null, binary: true, type: "application/pdf" }); // a small one can be all text
    const draft = d.drafts.get(path);
    if (f.j && f.j.hash === j.hash && f.j.size === j.size && !f.err) return;
    news = true;
    Object.assign(f, { err: null, clash: !!(draft && j.hash !== draft.was) });
    if (!(draft && f.j)) f.j = j;
    f.mode ??= draft ? "edit" : previewOf(j) ? "preview" : "code";
    f.drawn = null;
  } catch (e) {
    if (e.message === "401" || d.file !== f) return;
    if (e.data?.starting) return void setTimeout(() => d.file === f && loadFile(d, path, again), 1300);
    if (!again || e.status === 404) (f.err = e.message), (f.drawn = null), (news = true);
  }
  if (news) renderPanel();
}
const previewOf = (j) => (j.binary ? null : /\.(md|markdown|mdx)$/i.test(j.path) ? "md" : /\.svg$/i.test(j.path) ? "svg" : null);
const canEdit = (j) => !j.binary && !j.readOnly && !j.cut && j.text.length < 600_000;
function fileView(d) {
  const f = d.file;
  const j = f.j;
  const draft = d.drafts.get(f.path);
  const kind = j && previewOf(j);
  const seg = (mode, text) => el("button", { type: "button", "aria-pressed": String(f.mode === mode), onclick: () => ((f.mode = mode), (f.drawn = null), renderPanel()) }, text);
  patchKids(f.head ??= el("header", { class: "fx-head" }), [
    el("a", { class: "icon-btn fx-back", href: href(d.slug, "files"), "aria-label": C.back, "data-tip": C.back }, icon("chevL", "ico-18")),
    el("span", { class: "fx-title", "data-tip": f.path }, el("span", { class: "cf-dir" }, el("bdi", {}, dirOfPath(f.path))), el("b", {}, nameOfPath(f.path))),
    draft ? el("i", { class: "dot", role: "img", "aria-label": C.unsaved, "data-tip": C.unsaved }) : null,
    el("span", { class: "gap-x" }),
    kind && f.mode !== "edit" ? el("div", { class: "pc-seg", role: "group" }, seg("preview", C.preview), seg("code", C.code)) : null,
    j && f.mode === "edit" ? [el("button", { type: "button", class: "btn-plain", onclick: () => leaveEdit(d) }, C.cancel), el("button", { type: "button", class: "set-btn", disabled: !draft || f.saving, "aria-keyshortcuts": IS_MAC ? "Meta+S" : "Control+S", onclick: () => saveFile(d) }, C.save)] : null,
    j && f.mode !== "edit" && canEdit(j) ? el("button", { type: "button", class: "icon-btn", "aria-label": C.edit, "data-tip": C.edit, onclick: () => startEdit(d) }, icon("pencil")) : null,
    el("button", { type: "button", class: "icon-btn", "aria-label": L.act.more, "aria-haspopup": "menu", onclick: (e) => menuAt(e.currentTarget, openItems(d), f.path) }, icon("more")),
  ]);
  f.note ??= el("div", { class: "fx-note" });
  patchKids(f.note, [
    f.clash ? el("div", { class: "note act" }, el("span", {}, C.changed), el("button", { type: "button", class: "set-btn grey", onclick: () => (d.drafts.delete(f.path), Object.assign(f, { clash: false, mode: null, j: null, drawn: null }), loadFile(d, f.path, true)) }, C.reload), el("button", { type: "button", class: "set-btn grey", onclick: () => saveFile(d, true) }, C.overwrite)) : null,
    f.said ? el("p", { class: "note err" }, f.said) : null,
    j?.cut ? el("p", { class: "note" }, C.cut) : null,
  ]);
  f.main ??= el("div", { class: "fx-main" });
  const key = `${f.mode}|${j?.hash ?? j?.size ?? ""}|${f.err ?? ""}|${LOOK.wrap}`;
  if (f.drawn !== key) (f.drawn = key), drawFile(d);
  return [f.head, f.note, f.main];
}
const openItems = (d) => {
  const f = d.file;
  const g = d.git;
  const inRepo = g?.is && (!d.repo || f.path.startsWith(`${d.repo}/`)) && g.files.some((x) => pathIn(d, x.path) === f.path);
  return [
    ...fileItems(d, f.path).slice(1),
    inRepo ? { label: C.seeChanges, icon: "commit", run: () => ((d.opened ??= new Set()).add(`${[d.repo, "changes", LOOK.space ? 1 : 0].join("|")}|${f.path}`), (location.hash = sourceHref(d.slug, "changes"))) } : null,
    SEP,
    f.j && !f.j.binary && f.mode === "code" ? { label: C.wrap, on: LOOK.wrap, run: () => (setView("wrap", !LOOK.wrap), renderPanel()) } : null,
  ];
};
function drawFile(d) {
  const f = d.file;
  const { j, main } = f;
  f.body?.end();
  f.body = null;
  main.className = "fx-main";
  if (f.err) return fill(main, el("div", { class: "cx-none" }, el("p", {}, f.err)));
  if (!j) return fill(main, el("div", { class: "cx-none" }, shimmer(L.loading)));
  const src = rawUrl(d.slug, f.path);
  if (j.binary) {
    if (j.type?.startsWith("image/")) return fill(main, el("div", { class: "fx-pic" }, imageTile({ url: src, name: nameOfPath(f.path) })));
    if (j.type === "application/pdf" && navigator.pdfViewerEnabled !== false) return main.classList.add("still"), fill(main, el("iframe", { class: "fx-pdf", src, title: nameOfPath(f.path) }));
    return fill(main, el("div", { class: "cx-none" }, fileCard({ url: rawUrl(d.slug, f.path, { download: 1 }), name: nameOfPath(f.path), size: j.size }, kindOfFile({ name: f.path }))));
  }
  if (f.mode === "edit") return drawEditor(d);
  if (f.mode === "preview" && previewOf(j) === "svg") return fill(main, el("div", { class: "fx-pic" }, imageTile({ url: src, name: nameOfPath(f.path) })));
  if (f.mode === "preview") return fill(main, documentView(d, f.path, j.text));
  if (!j.text) return fill(main, el("div", { class: "cx-none" }, el("p", {}, C.empty)));
  f.body = new CodeBody({ scroller: main, width: () => main.clientWidth, path: f.path, what: "file", label: f.path, quick: true });
  fill(main, f.body.node);
  f.body.set(fileRows(j.text), { wrap: LOOK.wrap });
  revealLines(d);
}
const fileRows = (text) => {
  const lines = text.split(/\r?\n/);
  if (lines.length > 1 && lines.at(-1) === "") lines.pop();
  return lines.map((s, i) => ({ t: "same", a: i + 1, b: i + 1, s }));
};
function revealLines(d) {
  const at = fileAt();
  const f = d.file;
  if (!at?.from || at.path !== f.path || f.shown === location.hash) return;
  if (f.mode === "preview") return (f.mode = "code"), renderPanel();
  if (!f.body?.rows.length) return;
  f.shown = location.hash;
  const last = f.body.rows.length - 1;
  pickLines(f.body, Math.min(at.from - 1, last), Math.min(at.to - 1, last), null);
  requestAnimationFrame(() => f.body?.show(Math.min(at.from - 1, last), "center"));
}

// ---------- editing ----------
// A plain text field over the colored text: what you type is the browser's, what you see is drawn.
function startEdit(d) {
  const f = d.file;
  const top = f.main.scrollTop;
  f.mode = "edit";
  renderPanel();
  f.main.scrollTop = top;
  // The caret starts on the first line in sight.
  const ta = f.main.querySelector("textarea");
  const at = ta?.value.split("\n", Math.ceil(top / LINE)).join("\n").length ?? 0;
  ta?.setSelectionRange(at && at + 1, at && at + 1);
  ta?.focus({ preventScroll: true });
}
function leaveEdit(d) {
  const f = d.file;
  const draft = d.drafts.get(f.path);
  d.drafts.delete(f.path);
  Object.assign(f, { mode: previewOf(f.j) ? "preview" : "code", clash: false, said: null });
  if (draft) toast(C.dropped, "undo", { label: C.undo, run: () => (d.drafts.set(f.path, draft), d.file === f && ((f.mode = "edit"), (f.drawn = null)), renderPanel()) });
  renderPanel();
  loadFile(d, f.path, true);
}
function drawEditor(d) {
  const f = d.file;
  const ta = el("textarea", { class: "fx-type", spellcheck: "false", autocapitalize: "off", autocomplete: "off", autocorrect: "off", wrap: "off", "aria-label": f.path });
  const saved = () => f.j.text.replace(/\r\n/g, "\n");
  ta.value = d.drafts.get(f.path)?.text ?? saved();
  const body = (f.body = new CodeBody({ scroller: f.main, width: () => f.main.clientWidth, path: f.path, what: "file", label: f.path, quick: true }));
  body.node.tabIndex = -1;
  body.node.setAttribute("aria-hidden", "true");
  let rows = [];
  const draw = () => {
    const lines = ta.value.split("\n");
    // The lines before the one that changed keep their colors.
    let same = 0;
    while (same < rows.length && same < lines.length && rows[same].s === lines[same]) same++;
    rows = [...rows.slice(0, same), ...lines.slice(same).map((s, i) => ({ t: "same", a: same + i + 1, b: same + i + 1, s }))];
    Object.assign(body, { rows, two: false, wrap: false });
    body.recolor(same);
    body.layout();
    ta.style.height = `${lines.length * LINE + 80}px`;
    ta.style.left = `calc(${body.node.style.getPropertyValue("--digits")}ch + 30px)`;
  };
  ta.addEventListener("input", () => {
    const was = d.drafts.has(f.path);
    ta.value === saved() ? d.drafts.delete(f.path) : d.drafts.set(f.path, { text: ta.value, was: d.drafts.get(f.path)?.was ?? f.j.hash });
    draw();
    if (was !== d.drafts.has(f.path)) renderPanel();
  });
  ta.addEventListener("keydown", (e) => {
    const put = (s) => (e.preventDefault(), document.execCommand("insertText", false, s));
    const line = ta.value.slice(ta.value.lastIndexOf("\n", ta.selectionStart - 1) + 1, ta.selectionStart);
    // Escape first, and Tab moves on to the next control again.
    if (e.key === "Escape") (ta.free = true), e.stopPropagation();
    else if (e.key === "Tab" && !e.shiftKey && !ta.free && !e.ctrlKey && !e.altKey) put(/^\t/m.test(ta.value) ? "\t" : "  ");
    else if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && /^[ \t]+/.test(line)) put(`\n${/^[ \t]+/.exec(line)[0]}`);
    else if (e.key !== "Tab" && e.key !== "Shift") ta.free = false;
  });
  fill(f.main, el("div", { class: "fx-page" }, body.node, ta));
  draw();
}
async function saveFile(d, force) {
  const f = d.file;
  const draft = d.drafts.get(f.path);
  if (!draft || f.saving) return;
  Object.assign(f, { saving: true, said: null });
  renderPanel();
  try {
    const r = await codeWork(d.slug, { op: "save", path: f.path, text: draft.text, was: draft.was ?? null, force: !!force });
    // What was typed while it was on its way is unsaved again.
    const now = d.drafts.get(f.path);
    if (now?.text === draft.text) d.drafts.delete(f.path);
    else if (now) now.was = r.hash;
    f.j = { ...f.j, text: draft.text, hash: r.hash, size: new Blob([draft.text]).size };
    f.drawn = `edit|${r.hash}||${LOOK.wrap}`; // the field on screen has this text already
    f.clash = false;
    toast(C.saved);
  } catch (e) {
    if (e.data?.changed) f.clash = true;
    else if (e.message !== "401") f.said = e.message;
  }
  f.saving = false;
  d.at = 0;
  renderPanel();
  loadPanel();
}
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s" || $("#app").hidden) return;
  const p = panelProject();
  const d = p && DESKS.get(p.slug);
  if (!d?.file || d.file.mode !== "edit" || !d.file.main?.isConnected) return;
  e.preventDefault();
  saveFile(d);
});
const unsavedFiles = () => [...DESKS.values()].some((d) => d.drafts.size > 0);
window.addEventListener("beforeunload", (e) => unsavedFiles() && e.preventDefault());

// ---------- a Markdown file as a document ----------
// Its blocks are elements of our own; the words in them go through md() like a message. Links and pictures of the
// project open here; nothing is loaded from elsewhere.
function documentView(d, path, text) {
  const dir = dirOfPath(path);
  const local = (to) => {
    if (/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(to)) return null;
    let p = to.split(/[?#]/)[0];
    try {
      p = decodeURIComponent(p);
    } catch {}
    const out = [];
    for (const x of `${p.startsWith("/") ? "" : dir}${p}`.split("/")) x === ".." ? out.pop() : x && x !== "." && out.push(x);
    return out.join("/") || null;
  };
  const inline = (s) => {
    const kept = [];
    const keep = (html) => `\uE000${kept.push(html) - 1}\uE001`;
    const marked = String(s).replace(/[\uE000\uE001]/g, "").split(/(`[^`\n]+`)/).map((x, i) => (i % 2 ? x : x
      .replace(/(^|[\s("'])([*_])(?=\S)([^*_\n]+?)\2(?![\w*])/g, (_, pre, m, t) => `${pre}${keep("<em>")}${t}${keep("</em>")}`)
      .replace(/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?[^)]*\)/g, (_, alt, to) => (local(to) ? keep(`<img src="${esc(rawUrl(d.slug, local(to)))}" alt="${esc(alt)}" loading="lazy">`) : alt))
      .replace(/\[([^\]]+)\]\(\s*<?([^)\s>]+)>?[^)]*\)/g, (_, t, to) => (/^https?:\/\//i.test(to) ? keep(`<a href="${esc(to)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`) : local(to) ? keep(`<a href="${esc(fileHref(d.slug, local(to)))}">${esc(t)}</a>`) : t)))).join("");
    let html = md(marked);
    for (let i = 0; i < 3 && /\uE000/.test(html); i++) html = html.replace(/\uE000(\d+)\uE001/g, (_, n) => kept[n] ?? "");
    return html;
  };
  const out = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) out.push(codeBlock(lines.slice(1, end).join("\n"), "x.yml")), lines.splice(0, end + 1);
  }
  const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  for (let i = 0; i < lines.length; ) {
    const l = lines[i];
    let m;
    if (!l.trim()) i++;
    else if ((m = /^\s*(```|~~~)\s*([\w+-]*)/.exec(l))) {
      const code = [];
      while (++i < lines.length && !lines[i].trim().startsWith(m[1])) code.push(lines[i]);
      i++;
      out.push(codeBlock(code.join("\n"), `x.${{ javascript: "js", typescript: "ts", python: "py", shell: "sh", console: "sh", bash: "sh", ruby: "rb", rust: "rs", golang: "go" }[m[2].toLowerCase()] ?? m[2]}`));
    } else if ((m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(l))) out.push(el(`h${m[1].length}`, { html: inline(m[2]) })), i++;
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) out.push(el("hr", {})), i++;
    else if (/^\s*\|.*\|/.test(l) && /^\s*\|?[\s:|-]+$/.test(lines[i + 1] ?? "")) {
      const cells = (x) => x.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim());
      const body = [];
      const head = cells(l);
      for (i += 2; i < lines.length && lines[i].includes("|"); i++) body.push(cells(lines[i]));
      out.push(el("div", { class: "fx-table" }, el("table", {}, el("thead", {}, el("tr", {}, head.map((c) => el("th", { html: inline(c) })))), el("tbody", {}, body.map((r) => el("tr", {}, r.map((c) => el("td", { html: inline(c) }))))))));
    } else if (/^\s*>/.test(l)) {
      const q = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) q.push(lines[i].replace(/^\s*> ?/, ""));
      out.push(el("blockquote", { html: inline(q.join("\n")) }));
    } else if (item.test(l)) {
      const list = [];
      for (; i < lines.length && lines[i].trim(); i++) (m = item.exec(lines[i])) ? list.push({ in: Math.floor(m[1].replace(/\t/g, "  ").length / 2), mark: /\d/.test(m[2]) ? m[2] : "•", text: m[3] }) : list.length && (list.at(-1).text += ` ${lines[i].trim()}`);
      out.push(el("ul", {}, list.map((x) => el("li", { style: `--in:${x.in}` }, el("span", { class: "num" }, x.mark), el("span", { html: inline(x.text) })))));
    } else {
      const p = [];
      for (; i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*```|\s*>|\s*\|.*\|)/.test(lines[i]) && !(p.length && item.test(lines[i])); i++) p.push(lines[i].replace(/\s+$/, (x) => (x.length > 1 ? "\n" : "")));
      if (!p.length) p.push(lines[i++]);
      out.push(el("p", { html: inline(p.join(" ").replace(/\n /g, "\n")) }));
    }
  }
  return el("article", { class: "fx-doc txt" }, out);
}
function codeBlock(text, name) {
  const lang = langOf(name);
  let state = null;
  return el("pre", {}, el("code", {}, text.split("\n").map((l, i, all) => {
    const c = codeColors(l, lang, state);
    state = c.state;
    return [codePieces(l, c.out).map(([s, k]) => (k ? el("span", { class: k }, s) : s)), i < all.length - 1 ? "\n" : null];
  })));
}

// ---------- the tab itself ----------
function filesPane(d) {
  if (d.files) return d.files;
  const type = (e) => ((d.find.q = e.target.value), findFiles(d));
  d.findBox = el("input", { type: "search", autocomplete: "off", spellcheck: "false", oninput: type, onkeydown: (e) => {
    if (e.key === "Escape" && d.find.q) e.stopPropagation(), (d.findBox.value = d.find.q = ""), findFiles(d);
    else if (e.key === "ArrowDown") e.preventDefault(), d.tree.querySelector(".fx-row, .fx-hit")?.focus();
    else if (e.key === "Enter") d.tree.querySelector(".fx-hit")?.click();
  } });
  d.inText = el("button", { type: "button", class: "fx-in-text", "data-tip": C.inTextTip, "aria-label": C.inTextTip, onclick: () => ((d.find.text = !d.find.text), findFiles(d, true), renderPanel(), d.findBox.focus()) }, C.inText);
  d.tree = el("div", { class: "fx-tree", onkeydown: (e) => treeKeys(d, e), onclick: (e) => {
    const n = e.target.closest(".fx-row, .fx-hit");
    if (!n) return;
    const { path, kind, line } = n.dataset;
    if (kind !== "folder") return void (location.hash = fileHref(d.slug, path, line ? { from: +line, to: +line } : null));
    if (n.classList.contains("fx-hit")) {
      // A folder that was found opens in the tree, with everything above it.
      d.findBox.value = d.find.q = "";
      d.find.hits = null;
      path.split("/").reduce((at, x) => ((at = at ? `${at}/${x}` : x), d.open.add(at), loadDir(d, at), at), "");
      return renderPanel();
    }
    toggleDir(d, path);
  } }, el("div", { role: "tree", "aria-label": L.tabs.files }), el("div", {}));
  d.one = el("div", { class: "fx-one" });
  keepPlace(d.tree);
  new ResizeObserver(() => d.one.clientWidth && d.file?.body?.fit()).observe(d.one);
  d.files = el("div", { class: "fx" }, el("div", { class: "fx-side" }, el("div", { class: "fx-find" }, icon("search", "ico-14"), d.findBox, d.inText), d.tree), d.one);
  return d.files;
}
const chatGroup = (d) => {
  const all = chatFiles(d.slug).filter((x) => matches(x.f.name, member(x.who.key).name));
  if (!all.length) return [];
  const pics = all.filter((x) => kindOfFile(x.f) === "image" && x.f.file);
  const rest = all.filter((x) => !pics.includes(x));
  return [
    el("button", { type: "button", class: "group fx-chat", "aria-expanded": String(d.chat), onclick: () => ((d.chat = !d.chat), renderPanel()) }, C.fromChat, el("span", { class: "num" }, String(all.length)), icon("chevR", "ico-12 chev")),
    d.chat ? el("div", { class: "fx-sent" }, pics.length ? el("div", { class: "pics" }, pics.map((x) => imageTile(x.f, x.who))) : null, rest.map((x) => fileCard(x.f, kindOfFile(x.f)))) : null,
  ];
};
panelTab({
  id: "files",
  title: L.tabs.files,
  order: 30,
  fill: true,
  wide: (p) => !!fileAt(),
  has: (p) => codeHere(p) || chatFiles(p.slug).length > 0,
  render(box, p) {
    const d = deskOf(p.slug);
    const root = filesPane(d);
    if (root.parentNode !== box) box.replaceChildren(root), backInPlace(d.tree);
    const at = codeHere(p) ? fileAt() : null;
    if (!at && d.file) d.file.body?.end(), (d.file = null), fill(d.one);
    if (at && d.file?.path !== at.path) return void loadFile(d, at.path);
    root.classList.toggle("has-file", !!at);
    root.firstChild.firstChild.hidden = !codeHere(p);
    d.findBox.placeholder = d.find.text ? C.findText : C.findFile;
    d.findBox.setAttribute("aria-label", d.findBox.placeholder);
    d.inText.setAttribute("aria-pressed", String(d.find.text));
    const lost = document.activeElement === document.body; // what had the focus isn't there any more
    const rows = [];
    const finding = d.find.hits && d.find.q.trim();
    if (finding) rows.push(...hitRows(d));
    else if (codeHere(p)) treeRows(d, "", 0, rows);
    // One stop for the Tab key; the arrows go from row to row.
    (rows.find((n) => n.matches("[aria-current]")) ?? rows.find((n) => n.matches("button")))?.setAttribute("tabindex", "0");
    patchKids(d.tree.firstChild, rows);
    patchKids(d.tree.lastChild, finding ? [] : chatGroup(d));
    if (at) patchKids(d.one, fileView(d)), d.file.body?.fit(), revealLines(d);
    if (lost && at && d.file.body && d.was !== at.path) d.file.body.node.focus({ preventScroll: true });
    if (lost && !at && d.was) d.tree.querySelector(`[data-path="${CSS.escape(d.was)}"]`)?.focus({ preventScroll: true });
    if (!at || d.file.body) d.was = at?.path;
  },
  load(p) {
    if (!codeHere(p)) return;
    const d = deskOf(p.slug);
    codeTick(d, async (news) => {
      // One request per open folder, so they are only asked again when something here has changed.
      const busy = liveIn(p.slug).length > 0;
      if (d.starting || !(news || !d.dirsAt || Date.now() - d.dirsAt > (busy ? 15_000 : 60_000))) return;
      d.dirsAt = Date.now();
      await Promise.all(["", ...[...d.open].slice(0, 20)].map((x) => loadDir(d, x)));
      if (d.file?.j) await loadFile(d, d.file.path, true);
    });
  },
});
window.__cf = Object.assign(window.__cf ?? {}, { unsavedFiles });
