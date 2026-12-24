"use strict";
// The panel on the right: a project's tasks, work, files and whatever else registers a tab, or the profile of whoever a
// direct message is with. It is closed until asked for, remembers that, and lies over the chat on a narrow window.
//
// A tab of your own, from any script loaded after this one:
//
//   window.__cf.panelTab({
//     id: "changes",                 // its address is #/p/<slug>/changes
//     title: "Changes",
//     order: 40,                     // Tasks 10, Work 20, Files 30; left out: 50
//     has: (project) => boolean,     // whether there is anything to show; the tab isn't there without it
//     render: (el, project) => {},   // fills el
//   });
//
// `project` is an entry of the team's state: { slug, name, status, counts, … }. `render` gets the same `el` for as long as
// the tab stays open and is called again after every change of the team's state; the panel scrolls, el doesn't have to.
// When something of yours arrives in between (a request that ended), call window.__cf.paintPanel().

const PANEL = { open: store.get("cf.panel.v1", false), last: "tasks", peek: null, key: null, body: null, board: { slug: null, v: null, data: null } };
const TABS = [];
function panelTab(t) {
  TABS.push({ order: 50, ...t });
  TABS.sort((a, b) => a.order - b.order);
  renderPanel();
}
const panelWide = () => innerWidth > 1180;
const panelProject = () => (S.route?.view === "chat" ? project(S.route.server) : null);
// What the panel can show here: a project's tabs that have something in them, or one profile.
function panelTabs() {
  const p = panelProject();
  if (p) return TABS.filter((t) => t.has(p));
  const key = S.route?.view === "dm" ? S.route.a : S.route?.view === "commands" ? "manager" : null;
  return key ? [{ id: "profile", title: L.profile, render: (el) => patchKids(el, [profileCard(key, 64)]) }] : [];
}
const panelOpen = () => (panelWide() ? PANEL.open : PANEL.peek === viewKey());
function setPanel(open) {
  if (panelWide()) store.set("cf.panel.v1", (PANEL.open = open));
  else PANEL.peek = open ? viewKey() : null;
}
// An address that names a tab opens the panel on it.
function panelRoute() {
  if (S.route.tab) setPanel(true), (PANEL.last = S.route.tab);
}
function togglePanel() {
  setPanel(!panelOpen());
  if (!panelOpen() && S.route.tab) {
    history.replaceState(null, "", href(S.route.server, "chat"));
    S.route = parseRoute();
  }
  renderPanel();
  loadPanel();
}
function renderPanel() {
  if (!S.st || !S.route) return;
  const tabs = panelTabs();
  const open = panelOpen() && tabs.length > 0;
  $(".app").classList.toggle("panel-open", open);
  $("#panel").hidden = !open;
  $("#panel-toggle").hidden = !tabs.length;
  $("#panel-toggle").setAttribute("aria-pressed", String(open));
  if (!open) return void ((PANEL.key = null), fill($("#panel")));
  const r = S.route;
  const cur = tabs.find((t) => t.id === (r.tab ?? PANEL.last)) ?? tabs[0];
  const key = `${viewKey()}|${cur.id}|${cur.id === "work" && r.run ? runId(r.run) : ""}`;
  const fresh = PANEL.key !== key;
  if (fresh) (PANEL.key = key), (PANEL.body = el("div", {}));
  if (!$("#panel .panel-head")) fill($("#panel"), el("header", { class: "panel-head", "data-tauri-drag-region": "deep" }, el("nav", { class: "tabs", "aria-label": L.panel }), el("button", { class: "icon-btn panel-x", type: "button", "aria-label": L.closePanel, onclick: togglePanel }, icon("x", "ico-18"))), el("div", { class: "panel-body" }));
  patchKids($("#panel .tabs"), tabs.length > 1 ? tabs.map((t) => tabLink(href(r.server, t.id === "work" ? "logs" : t.id), t.title, t === cur)) : [el("h2", {}, cur.title)]);
  const box = $("#panel .panel-body");
  if (fresh) fill(box, PANEL.body), (box.scrollTop = 0);
  const paint = () => cur.render(PANEL.body, panelProject());
  // A log at work stays at its end; anything else stays where it is.
  cur.id === "work" && r.run ? tailing(box, paint) : paint();
}
// What an open tab needs from the server beyond the team's state: the board, and the logs that are open.
async function loadPanel() {
  const slug = panelProject()?.slug;
  if (slug && panelOpen()) {
    const b = PANEL.board;
    try {
      const j = await api(`/api/board/${encodeURIComponent(slug)}?v=${encodeURIComponent(b.slug === slug ? (b.v ?? "") : "")}`);
      if (!j.same) (PANEL.board = { slug, v: j.v, data: j.data }), renderPanel();
    } catch {} // it is asked again
  }
  await pollRuns();
}

// ---------- tasks ----------
const POSTDATA = new WeakMap();
const GROUPS = ["blocked", "doing", "todo", "done"];
function taskRow(t, slug) {
  const k = `task:${slug}:${t.id}`;
  const open = S.open.has(k);
  const done = t.status === "done";
  const live = t.status === "doing" && runningOf(t.owner).find((x) => x.project === slug);
  const n = el(
    "div",
    { class: `task ${t.status}` },
    el(
      "button",
      { type: "button", class: "task-head", "aria-expanded": String(open), onclick: () => (open ? S.open.delete(k) : S.open.add(k), renderPanel()) },
      el("span", { class: "task-id" }, `#${t.id}`),
      el("span", { class: "task-title" }, t.title),
      avatar(t.owner, 20),
    ),
    t.note && !done ? el("p", { class: "task-note" }, t.note) : null,
    live && !open ? el("p", { class: "task-live" }, shimmer(stepPhrase(live.step))) : null,
    open
      ? el(
          "div",
          { class: "task-more" },
          el("span", { class: "owner-link", "data-key": t.owner, role: "button", tabindex: "0" }, member(t.owner).name),
          t.deps.length && !done ? el("span", {}, tr(L.waitingFor, { list: t.deps.map((x) => `#${x}`).join(", ") })) : null,
          live ? el("a", { href: runHref(live) }, shimmer(stepPhrase(live.step))) : null,
          t.updated ? el("span", { "data-tip": fullDate(t.updated) }, ago(t.updated)) : null,
        )
      : null,
  );
  POSTDATA.set(n, { t, slug });
  return n;
}
panelTab({
  id: "tasks",
  title: L.tabs.tasks,
  order: 10,
  has: (p) => Object.keys(p.counts).length > 0,
  render(box, p) {
    const d = PANEL.board.slug === p.slug ? PANEL.board.data : null;
    if (!d) return patchKids(box, [el("p", { class: "log-note" }, shimmer(L.loading))]);
    const by = {};
    for (const t of d.tasks) if (matches(t.title, t.note, `#${t.id}`, member(t.owner).name)) (by[t.status] ||= []).push(t);
    const order = [...GROUPS, ...Object.keys(by).filter((s) => !GROUPS.includes(s))].filter((s) => by[s]);
    patchKids(
      box,
      order.length
        ? order.map((s) => {
            const k = `tasks:${p.slug}:${s}`;
            const list = by[s].sort((a, b) => b.id - a.id);
            const shut = s === "done" && !S.open.has(k) && !S.q;
            const text = L.groups[s] ?? s.charAt(0).toUpperCase() + s.slice(1);
            return [
              s === "done"
                ? el("button", { type: "button", class: "group", "aria-expanded": String(!shut), onclick: () => (shut ? S.open.add(k) : S.open.delete(k), renderPanel()) }, text, el("span", { class: "num" }, list.length), icon("chevR", "ico-12 chev"))
                : el("h3", { class: `group ${s}` }, text, el("span", { class: "num" }, list.length)),
              shut ? null : list.map((t) => taskRow(t, p.slug)),
            ];
          })
        : [noResults()],
    );
  },
});

// ---------- work ----------
panelTab({
  id: "work",
  title: L.tabs.work,
  order: 20,
  has: (p) => runsOf(p.slug).length > 0 || liveIn(p.slug).length > 0 || !!S.route.run,
  render(box, p) {
    const run = S.route.run;
    if (!run) return patchKids(box, logList(runsOf(p.slug)));
    const c = RUNS.get(runId(run));
    patchKids(box, [
      el("div", { class: "log-top" }, el("a", { class: "icon-btn", href: href(p.slug, "logs"), "aria-label": L.tabs.work, "data-tip": L.tabs.work }, icon("chevL", "ico-18")), avatar(run.agent, 20), el("b", {}, member(run.agent).name), stamp(fileTime(run.file), "lrow-at")),
      logRows(c),
    ]);
  },
});

// ---------- files ----------
// What was sent in the chat, newest first: pictures together, then the rest.
const chatFiles = (slug) => (S.chKey === `p/${slug}` && Array.isArray(S.ch) ? S.ch.flatMap((e) => (e.files ?? []).map((f) => ({ f, who: { key: e.from, at: e.at } }))).reverse() : []);
panelTab({
  id: "files",
  title: L.tabs.files,
  order: 30,
  has: (p) => chatFiles(p.slug).length > 0,
  render(box, p) {
    const all = chatFiles(p.slug).filter((x) => matches(x.f.name, member(x.who.key).name));
    const pics = all.filter((x) => kindOfFile(x.f) === "image" && x.f.file);
    const rest = all.filter((x) => !pics.includes(x));
    patchKids(box, all.length ? [pics.length ? el("div", { class: "pics" }, pics.map((x) => imageTile(x.f, x.who))) : null, rest.map((x) => fileCard(x.f, kindOfFile(x.f)))] : [noResults()]);
  },
});

window.__cf = Object.assign(window.__cf ?? {}, { panelTab, paintPanel: renderPanel });
