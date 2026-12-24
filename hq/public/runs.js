"use strict";
// The agents' work as the owner sees it: one quiet line per run (who, what, how long), at the end of a chat while it goes
// on and where it ended afterwards; what is behind the line, step by step; a whole work log; and the rounds that fold
// once they are over. Uses app.js's helpers.

// ---------- a line of work ----------
// Opening a line happens in place, and an open line keeps its element, so its steps stay scrolled where they are.
const ROWS = new Map();
const startOf = (x) => Date.parse(fileTime(x.file)) || 0;
const runId = (x) => `${x.agent}/${x.file}`;
function workRow(w) {
  const k = `${S.chKey}#${w.id}`;
  const n = ROWS.get(k) ?? el("div", {});
  ROWS.set(k, n);
  n.w = w; // the button may be from an earlier paint
  const open = !!w.steps && S.open.has(k);
  n.className = `run ${w.alone ? "alone" : ""} ${w.bad ? "bad" : ""}`;
  // What it changed is a way of its own, to the diff of this run.
  const ch = w.run?.changed?.files ? w.run.changed : null;
  patchKids(n, [
    el("div", { class: "run-line" }, el(
      w.steps ? "button" : "div",
      { class: "run-head", type: w.steps ? "button" : null, "aria-expanded": w.steps ? String(open) : null, onclick: w.steps && (() => (open ? S.open.delete(k) : S.open.add(k), workRow(n.w), pollRuns())) },
      w.alone ? null : [avatar(w.key, 20), el("span", { class: "run-name" }, member(w.key).name)],
      w.live ? shimmer(w.what, "run-what") : el("span", { class: "run-what" }, w.what),
      w.since ? elapsed(w.since) : w.ms ? el("span", { class: "run-took" }, dur(w.ms)) : null,
      w.steps ? icon("chevR", "ico-12 chev") : null,
    ), ch ? el("a", { class: "run-diff", href: sourceHref(w.run.project, `run:${runId(w.run)}`) }, el("span", {}, tr(L.code.nFiles, { n: ch.files })), plusMinus(ch.add, ch.del)) : null),
    open ? (n.box ??= el("div", { class: "steps" })) : null,
  ]);
  if (open) tailing(n.box, () => patchKids(n.box, w.steps()));
  if (w.run) LOGDATA.set(n, w.run);
  return n;
}
// Fills a scrolling box and keeps it at the end if that is where the reader was.
function tailing(box, paint) {
  const stick = !box.childElementCount || box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  paint();
  if (stick) box.scrollTop = box.scrollHeight;
}
// In a direct message there is no one else it could be, so its line goes without the name (`alone`).
const busyRow = (key, what, since, alone) => workRow({ key, id: `busy:${key}`, what, since, live: true, alone });
const stepsOf = (x) => () => logRows(RUNS.get(runId(x)));
const liveRow = (x, alone) => workRow({ alone, key: x.agent, id: `run:${runId(x)}`, what: stepPhrase(x.step), since: x.since, live: true, steps: x.file ? stepsOf(x) : null, run: x });
const doneRow = (x) => workRow({ key: x.agent, id: `run:${runId(x)}`, what: didText(x), ms: x.ms, bad: x.ok === false, steps: stepsOf(x), run: x });
// More than three lines together keep three in sight and say how many more there are.
function runBlock(rows, id, end) {
  if (rows.length <= 4) return rows;
  const k = `${S.chKey}#more:${id}`;
  const open = S.open.has(k);
  const n = rows.length - 3;
  const more = el("button", { type: "button", class: "run-more", "aria-expanded": String(open), onclick: () => (open ? S.open.delete(k) : S.open.add(k), paintChannel()) }, open ? L.less : tr(L.nMore, { n }), icon("chevR", "ico-12 chev"));
  return end ? [rows.slice(0, 3), open ? rows.slice(3) : null, more] : [more, open ? rows.slice(0, n) : null, rows.slice(n)];
}
// Everyone at work right now, at the end of the chat.
const liveBlock = (runs, alone) => runBlock(runs.map((x) => liveRow(x, alone)), "live", true);
// In a feed, runs that ended one after another make one block.
function joinLines(list) {
  const out = [];
  let lines = [];
  const flush = () => {
    if (lines.length) out.push(...[runBlock(lines.map(doneRow), runId(lines[0]))].flat());
    lines = [];
  };
  for (const x of list) x?.line ? lines.push(x.line) : (flush(), out.push(x));
  flush();
  return out;
}
// A project's messages with its finished runs between them, each where it ended.
function withRuns(list, slug) {
  const runs = runsOf(slug)
    .filter((x) => !x.running && x.end && !liveIn(slug).some((y) => y.file === x.file && y.agent === x.agent))
    .map((run) => ({ at: run.end, run }))
    .sort((a, b) => (a.at < b.at ? -1 : 1));
  const first = list[0]?.at;
  const out = [];
  let i = 0;
  // Work from before the oldest message shown belongs to messages that aren't here any more.
  while (first && i < runs.length && Date.parse(runs[i].at) < Date.parse(first)) i++;
  for (const e of list) {
    while (i < runs.length && Date.parse(runs[i].at) <= Date.parse(e.at)) out.push(runs[i++]);
    out.push(e);
  }
  return [...out, ...runs.slice(i)];
}
// "Ran 3 commands, read 2 files", from a run's calls counted by name.
const KIND = (n) =>
  n === "Bash"
    ? "commands"
    : n === "Read"
      ? "reads"
      : /^(Edit|MultiEdit|Write|NotebookEdit)$/.test(n)
        ? "edits"
        : /^(Grep|Glob|WebSearch)$/.test(n)
          ? "searches"
          : n === "WebFetch"
            ? "pages"
            : n === "Task" || n === "Agent"
              ? "tasks"
              : n === "TodoWrite"
                ? "plans"
                : "other";
function didText({ did, ok, changed }) {
  const c = {};
  for (const [name, n] of Object.entries(did ?? {})) c[KIND(name)] = (c[KIND(name)] || 0) + n;
  const parts = Object.keys(L.did)
    .filter((k) => c[k] && !(k === "edits" && changed?.files)) // how many files, it says already
    .map((k) => tr(L.did[k], { n: c[k] }));
  const text = parts.slice(0, 3).join(", ") || L.worked;
  return ok === false ? `${L.failed} · ${text}` : text.charAt(0).toUpperCase() + text.slice(1);
}
// Steps mirrored into a direct message, as one line.
const countNames = (steps) => steps.reduce((c, s) => ((c[s.name] = (c[s.name] || 0) + 1), c), Object.create(null));
function stepsRow(g, live) {
  const last = g.steps.at(-1);
  return workRow({
    alone: true,
    key: g.from,
    id: `act:${g.id}`,
    live,
    bad: g.bad,
    what: live ? stepPhrase(last.out == null ? { kind: "tool", ...last } : { kind: "think" }) : didText({ did: countNames(g.steps), ok: !g.bad }),
    since: live ? Date.parse(g.at) : null,
    ms: g.ms,
    steps: g.steps.length ? () => g.steps.map((s) => stepRow(s, `${S.chKey}#step:${s.id}`, live && s === last)) : null,
  });
}

// ---------- what a run did, step by step ----------
const TOOLDATA = new WeakMap();
const LOGDATA = new WeakMap();
function stepRow(s, k, pending, opening) {
  const open = S.open.has(k);
  const wait = pending && s.out == null;
  const text = s.desc || s.sum;
  const row = el(
    "div",
    { class: `step ${s.err ? "bad" : ""}` },
    el(
      "button",
      { class: "step-head", type: "button", "aria-expanded": String(open), onclick: () => (open ? S.open.delete(k) : S.open.add(k), row.replaceWith(stepRow(s, k, pending, !open))) },
      el("span", { class: "step-tool" }, s.name.startsWith("mcp__") ? s.name.split("__").pop() : s.name),
      wait ? shimmer(text, "step-sum") : el("span", { class: "step-sum" }, text),
      icon("chevR", "ico-12 chev"),
    ),
    open ? el("div", { class: `step-body ${opening ? "enter" : ""}` }, el("pre", { "aria-label": L.input }, s.input), el("pre", { class: s.err ? "err" : "", "aria-label": s.err ? L.error : L.output }, s.out ?? (wait ? L.waitingResult : L.noOutput))) : null,
  );
  TOOLDATA.set(row, s);
  return row;
}
// A work log as rows: the tasks it started with, what the agent wrote, its tool calls, and how it ended.
function logRows(c) {
  const d = c?.data;
  if (!d) return [el("p", { class: "log-note" }, c?.failed ? L.logGone : shimmer(L.loading))];
  const id = `${d.agent}/${d.file}`;
  const out = [];
  if (d.trimmed && !S.q) out.push(el("p", { class: "log-note" }, tr(L.earlierSteps, { n: d.trimmed })));
  // The text being written streams in; when it is done it becomes a message that carries on from what was shown.
  const pk = `p:${id}`;
  const was = REVEAL.get(pk);
  if (!d.partial) REVEAL.delete(pk);
  const seenBefore = c.n ?? d.items.length;
  c.n = d.items.length;
  let at = null;
  const said = (kid, text, key) => {
    const n = el("div", { class: "msg plain" }, kid);
    if (text) MSGDATA.set(n, { key, at, text });
    return n;
  };
  d.items.forEach((it, i) => {
    if (it.at) at = it.at;
    const k = `log:${id}#${d.trimmed + i}`;
    if (it.t === "start") {
      if (S.q) return;
      for (const t of it.tasks ?? []) out.push(el("p", { class: "log-task" }, typeof t === "object" ? [el("span", { class: "num" }, `#${t.id}`), t.title ?? ""] : String(t)));
    } else if (it.t === "text") {
      if (!matches(it.text)) return;
      // Only text that was streaming live carries on streaming; a step that arrives whole just appears.
      const seed = i >= seenBefore && was && it.text.startsWith(was.text.slice(0, 40)) ? was.shown : 0;
      out.push(said(seed || revealing(k) ? streamed(k, it.text, { fresh: !!seed, seed }) : el("div", { class: "txt", html: md(it.text) }), it.text, d.agent));
    } else if (it.t === "tool") {
      if (matches(it.name, it.sum, it.input, it.out)) out.push(stepRow(it, k, d.running));
    } else if (it.t === "result" && !S.q) {
      const facts = [it.ms ? dur(it.ms) : null, it.turns ? tr(L.steps, { n: it.turns }) : null, it.cost ? `$${Number(it.cost).toFixed(2)}` : null].filter(Boolean);
      out.push(el("p", { class: `log-note ${it.ok ? "" : "bad"}` }, [it.ok ? L.finished : L.failed, ...facts].join(" · ")));
    } else if (it.t === "end" && !S.q && !d.items.some((x) => x.t === "result")) out.push(el("p", { class: "log-note" }, tr(L.runEnded, { code: it.code })));
  });
  if (S.q) return out.length ? out : [noResults()];
  if (d.partial) out.push(said(streamed(pk, d.partial, { live: true, fresh: !was && !!c.shown })));
  else if (d.running && !d.items.some((x) => x.t === "tool" && x.out == null)) out.push(el("p", { class: "log-note" }, shimmer(L.live.thinking)));
  c.shown = true;
  return out;
}
// ---------- the logs that are open ----------
const RUNS = new Map(); // `${agent}/${file}` → { v, data, failed }
const openRuns = () => {
  const pre = `${S.chKey}#run:`;
  return [...new Set([...[...S.open].filter((k) => k.startsWith(pre)).map((k) => k.slice(pre.length)), ...(S.route.run && panelOpen() ? [runId(S.route.run)] : [])])];
};
let pollingRuns = false;
async function pollRuns() {
  if (pollingRuns) return;
  pollingRuns = true;
  let news = false;
  for (const id of openRuns()) {
    const c = RUNS.get(id) ?? {};
    if (c.failed || (c.data && !c.data.running)) continue; // a finished log never changes
    const [agent, file] = id.split("/");
    try {
      const j = await api(`/api/run/${encodeURIComponent(agent)}/${encodeURIComponent(file)}?v=${encodeURIComponent(c.v ?? "")}`);
      if (j.same) continue;
      Object.assign(c, { v: j.v, data: j.data });
    } catch (err) {
      if (err.status !== 404) continue;
      c.failed = true;
    }
    RUNS.set(id, c);
    news = true;
  }
  if (RUNS.size > 40) for (const id of [...RUNS.keys()].slice(0, RUNS.size - 40)) if (!openRuns().includes(id)) RUNS.delete(id);
  pollingRuns = false;
  if (news) paintChannel(), renderPanel();
}

// ---------- what an agent waits for ----------
// A yes or no on something it wants to do, or questions. It stands right above the composer of its project's chat and of
// the direct message with it, one at a time, and the element stays the same until it is answered: what was typed or
// picked is in it.
const asksHere = ({ project: slug, key } = {}) => (S.st.asks ?? []).filter((a) => (!slug && !key) || (slug && a.project === slug) || (key && a.agent === key));
const ASK_CARDS = new Map();
function askCard(asks) {
  const a = asks[0];
  if (!a) return ASK_CARDS.clear(), null;
  let n = ASK_CARDS.get(a.id);
  if (!n) ASK_CARDS.set(a.id, (n = el("section", { class: "ask", "aria-label": tr(L.ask.from, { name: member(a.agent).name }) }, el("header", {}, avatar(a.agent, 20), el("b", {}, member(a.agent).name), el("span", { class: "ask-why" }, a.kind === "question" ? null : a.reason), el("span", { class: "ask-n num" })), a.kind === "question" ? questions(a) : approval(a))));
  n.querySelector(".ask-n").textContent = asks.length > 1 ? tr(L.ask.count, { n: asks.length }) : "";
  return n;
}
// Once sent, the card waits for its end; if the answer didn't get through it can be given again.
async function answer(a, from, args) {
  const box = from.closest(".ask");
  const off = (yes) => box.querySelectorAll("button, input").forEach((x) => (x.disabled = yes));
  off(true);
  if (await applySetting({ op: "run.answer", args: { id: a.id } }, args, `ask:${a.id}`)) setTimeout(() => box.isConnected && off(false), 10_000);
  else off(false);
}
function approval(a) {
  const b = (cls, text, args) => el("button", { type: "button", class: cls, onclick: (e) => answer(a, e.currentTarget, args) }, text);
  return [el("pre", {}, a.text), el("footer", {}, b("btn-plain", L.ask.no, { ok: false }), b("set-btn grey", L.ask.always, { ok: true, always: true }), b("set-btn", L.ask.yes, { ok: true }))];
}
function questions(a) {
  const qs = a.questions ?? [];
  const got = new Map(qs.map((q) => [q.id, new Set()]));
  // One question with one choice is answered by the click; anything else by the button.
  const quick = qs.length === 1 && !qs[0].multi && qs[0].options.length > 0;
  const go = el("button", { type: "submit", class: "set-btn", disabled: true }, L.ask.answer);
  const form = el("form", { onsubmit: (e) => (e.preventDefault(), answer(a, form, { answers: Object.fromEntries(qs.map((q) => [q.id, value(q)])) })) });
  const own = (q) => form.querySelector(`[data-q="${CSS.escape(q.id)}"]`).value.trim();
  const value = (q) => (q.multi ? [...got.get(q.id), ...(own(q) ? [own(q)] : [])] : own(q) || [...got.get(q.id)][0]);
  const ready = () => (go.disabled = !qs.every((q) => value(q)?.length));
  const option = (q, o) => {
    const b = el("button", { type: "button", class: "ask-opt", "aria-pressed": "false", "data-tip": o.description || null }, o.label);
    b.addEventListener("click", () => {
      if (quick) return answer(a, b, { answers: { [q.id]: o.label } });
      const mine = got.get(q.id);
      const on = !mine.has(o.label);
      if (!q.multi) mine.clear();
      on ? mine.add(o.label) : mine.delete(o.label);
      for (const x of b.parentNode.children) x.setAttribute("aria-pressed", String(mine.has(x.textContent)));
      ready();
    });
    return b;
  };
  form.append(
    ...qs.map((q) => el("div", { class: "ask-q" }, el("p", {}, q.question), q.options.length ? el("div", { class: "ask-opts" }, q.options.map((o) => option(q, o))) : null, el("input", { type: "text", "data-q": q.id, "aria-label": q.question, placeholder: q.options.length ? L.ask.else : L.ask.answer, autocomplete: "off", maxlength: 2000, oninput: ready }))),
    el("footer", {}, go),
  );
  return form;
}

// ---------- rounds ----------
// A round is an order and everything it set off, up to the next order or a long silence. Once it is over, what lies
// between the order and the last word on it folds into one line. `msgs` are { at, from, id } (at in milliseconds), oldest
// first; `runs` the times runs started; `live` whether anyone is still at work. Returns what to fold: everything after
// `from` up to `to`, except the message `keep`.
const SILENCE = 6 * 3_600_000;
function roundsOf(msgs, runs, live) {
  const rounds = [];
  let r = null;
  for (const m of msgs) {
    const order = m.from === "owner" || m.from === "founder" || m.from === "manager";
    if (!r || (order && r.keep) || m.at - r.to > SILENCE) rounds.push((r = { from: m.at - 1, to: m.at, keep: null, n: 0 }));
    if (order && !r.keep) r.from = m.at; // the order itself stays in sight
    else if (m.from !== "system") (r.keep = m.id), r.n++;
    r.to = m.at;
  }
  return rounds
    .filter((x, i) => x.keep && (i < rounds.length - 1 || !live))
    .filter((x) => x.n - 1 + runs.filter((t) => t > x.from && t <= x.to).length >= 3)
    .map(({ from, to, keep }) => ({ from, to, keep }));
}
const foldKey = (f) => `${S.chKey}#fold:${f.from}`;
// "Worked 42m · 14 messages", with who took part. Time counts once where runs overlapped.
function foldRow(f, items, open) {
  const spans = items.filter((x) => x.run).map((x) => [startOf(x.run), Date.parse(x.run.end)]).sort((a, b) => a[0] - b[0]);
  let ms = 0;
  let end = 0;
  for (const [a, b] of spans) if (b > end) (ms += b - Math.max(a, end)), (end = b);
  const said = items.filter((x) => !x.run && x.kind !== "system");
  const keys = [...new Set(items.map((x) => (x.run ? x.run.agent : x.from)))].filter((k) => k !== "system" && !isOwner(k));
  const k = foldKey(f);
  return el(
    "button",
    { type: "button", class: "fold", "aria-expanded": String(open), onclick: () => (open ? S.open.delete(k) : S.open.add(k), paintChannel()) },
    el("span", { class: "faces" }, keys.slice(0, 5).map((x) => avatar(x, 16))),
    el("span", {}, [ms >= 60_000 ? tr(L.workedFor, { d: dur(ms) }) : null, said.length ? tr(L.nMessages, { n: said.length }) : null].filter(Boolean).join(" · ") || L.worked),
    icon("chevR", "ico-12 chev"),
  );
}

// ---------- work logs ----------
function logRow(x) {
  const n = el(
    "a",
    { class: "lrow", href: runHref(x) },
    avatar(x.agent, 20),
    el("span", { class: "lrow-name" }, member(x.agent).name),
    x.running ? shimmer(stepPhrase((S.st.running || []).find((y) => y.file === x.file && y.agent === x.agent)?.step), "lrow-what") : el("span", { class: `lrow-what ${x.ok === false ? "bad" : ""}` }, didText(x)),
    el("time", { class: "lrow-at", "data-tip": fullDate(fileTime(x.file)) }, fmtTime(new Date(fileTime(x.file)))),
  );
  LOGDATA.set(n, x);
  return n;
}
function logList(runs, withProject) {
  const out = [];
  let day = null;
  for (const x of runs.filter((r) => matches(member(r.agent).name, r.project, projectName(r.project)))) {
    const [dv, nd] = dayRow(fileTime(x.file), day);
    day = nd;
    if (dv) out.push(dv);
    const n = logRow(x);
    if (withProject && x.project !== "general") n.querySelector(".lrow-name").after(el("span", { class: "lrow-in" }, projectName(x.project)));
    out.push(n);
  }
  return out.length ? out : [S.q ? noResults() : nothing(L.noLogs)];
}
// Everyone's work, on the Team page.
const viewWork = (runs) => keepScroll(() => patchView(part("page", logList(runs, true))));
// A run outside the projects, on a page of its own.
function viewRun(d) {
  const c = (RUNS.get(`${d.agent}/${d.file}`) ?? {});
  RUNS.set(`${d.agent}/${d.file}`, Object.assign(c, { data: d }));
  S.hot = !!d.running;
  keepScroll(() => patchView(scroller(logRows(c))));
}
