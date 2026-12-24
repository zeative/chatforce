"use strict";
// The panel on the right: a project's tasks, work and whatever else registers a tab (its files and changes are in code.js),
// or the profile of whoever a direct message is with. It is closed until asked for, remembers that, and lies over the chat
// on a narrow window. Its left edge drags, and it can take the whole width beside the sidebar.
//
// A tab of your own, from any script loaded after this one:
//
//   window.__cf.panelTab({
//     id: "changes",                 // its address is #/p/<slug>/changes
//     title: "Changes",
//     order: 40,                     // Made 5, Tasks 10, Work 20, Changes 25, Files 30; left out: 50
//     has: (project) => boolean,     // whether there is anything to show; the tab isn't there without it
//     render: (el, project) => {},   // fills el
//     load: (project) => {},         // optional: asked again and again while the tab is open; it decides how often to look
//     fill: true,                    // optional: el is as tall as the panel and scrolls by itself, without a margin
//     wide: (project) => boolean,    // optional: whether what it shows now needs more room than a list
//   });
//
// `project` is an entry of the team's state: { slug, name, status, counts, … }. `render` gets the same `el` for as long as
// the tab stays open and is called again after every change of the team's state; the panel scrolls, el doesn't have to.
// When something of yours arrives in between (a request that ended), call window.__cf.paintPanel().

const PANEL = { open: store.get("cf.panel.v1", false), full: false, width: store.get("cf.panel.w.v1", {}), last: "tasks", peek: null, key: null, body: null, board: { slug: null, v: null, data: null } };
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
const panelTabNow = (tabs = panelTabs()) => tabs.find((t) => t.id === (S.route.tab ?? PANEL.last)) ?? tabs[0];
function setFull(on) {
  PANEL.full = on;
  renderPanel();
}
// A list needs little room and a diff a lot, so the panel remembers a width for each.
const panelRoom = () => ($("#panel").classList.contains("wide") ? "wide" : "list");
function setPanelWidth(px) {
  const most = innerWidth - (panelWide() ? $("#sidebar").offsetWidth + 380 : 40);
  px == null ? delete PANEL.width[panelRoom()] : (PANEL.width[panelRoom()] = Math.round(Math.max(340, Math.min(most, px))));
  store.set("cf.panel.w.v1", PANEL.width);
  paintPanelWidth();
}
function paintPanelWidth() {
  for (const k of ["list", "wide"]) PANEL.width[k] ? $(".app").style.setProperty(`--panel-${k}`, `${PANEL.width[k]}px`) : $(".app").style.removeProperty(`--panel-${k}`);
}
function panelEdge() {
  const now = () => $("#panel").getBoundingClientRect().width;
  return el("div", {
    class: "panel-edge",
    role: "separator",
    tabindex: "0",
    "aria-orientation": "vertical",
    "aria-label": L.code.width,
    ondblclick: () => setPanelWidth(null),
    onkeydown: (e) => {
      const by = { ArrowLeft: 24, ArrowRight: -24 }[e.key];
      if (by) e.preventDefault(), setPanelWidth(now() + by);
    },
    onpointerdown: (e) => {
      if (e.button) return;
      e.preventDefault();
      const grip = e.currentTarget;
      const off = $("#panel").getBoundingClientRect().left - e.clientX;
      grip.setPointerCapture(e.pointerId);
      document.body.classList.add("sizing");
      grip.onpointermove = (m) => setPanelWidth(innerWidth - m.clientX - off);
      grip.onpointerup = grip.onpointercancel = () => ((grip.onpointermove = grip.onpointerup = grip.onpointercancel = null), document.body.classList.remove("sizing"));
    },
  });
}
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !PANEL.full || !panelOpen() || e.defaultPrevented || settingsOpen() || e.target.closest?.("input, textarea")) return;
  setFull(false);
});
function renderPanel() {
  if (!S.st || !S.route) return;
  const tabs = panelTabs();
  const open = panelOpen() && tabs.length > 0;
  $(".app").classList.toggle("panel-open", open);
  $(".app").classList.toggle("panel-full", open && PANEL.full);
  $("#panel").hidden = !open;
  $("#panel-toggle").hidden = !tabs.length;
  $("#panel-toggle").setAttribute("aria-pressed", String(open));
  if (!open) return void ((PANEL.key = null), fill($("#panel")));
  const r = S.route;
  const cur = panelTabNow(tabs);
  const key = `${viewKey()}|${cur.id}|${cur.id === "work" && r.run ? runId(r.run) : ""}`;
  const fresh = PANEL.key !== key;
  if (fresh) (PANEL.key = key), (PANEL.body = el("div", {}));
  if (!$("#panel .panel-head")) {
    const full = el("button", { class: "icon-btn panel-wide", type: "button", onclick: () => setFull(!PANEL.full) });
    fill($("#panel"), panelEdge(), el("header", { class: "panel-head", "data-tauri-drag-region": "deep" }, el("nav", { class: "tabs", "aria-label": L.panel }), full, el("button", { class: "icon-btn panel-x", type: "button", "aria-label": L.closePanel, "data-tip": L.closePanel, onclick: () => ((PANEL.full = false), togglePanel()) }, icon("x", "ico-18"))), el("div", { class: "panel-body" }), el("footer", { class: "panel-foot", hidden: true }));
  }
  const full = $("#panel .panel-wide");
  if (full.dataset.full !== String(PANEL.full)) fill(full, icon(PANEL.full ? "shrink" : "expand", "ico-16")), Object.assign(full.dataset, { full: PANEL.full, tip: PANEL.full ? L.code.leaveFull : L.code.full }), full.setAttribute("aria-label", full.dataset.tip);
  $("#panel").classList.toggle("wide", !!cur.wide?.(panelProject()));
  patchKids($("#panel .tabs"), tabs.length > 1 ? tabs.map((t) => tabLink(href(r.server, t.id === "work" ? "logs" : t.id), t.title, t === cur)) : [el("h2", {}, cur.title)]);
  if (fresh) $("#panel .tabs [aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  const box = $("#panel .panel-body");
  box.classList.toggle("fill", !!cur.fill);
  if (fresh) fill(box, PANEL.body), (box.scrollTop = 0);
  const paint = () => cur.render(PANEL.body, panelProject());
  // A log at work stays at its end; anything else stays where it is.
  cur.id === "work" && r.run ? tailing(box, paint) : paint();
  paintSpots();
}
// What an open tab needs from the server beyond the team's state: the board, and the logs that are open.
async function loadPanel() {
  const slug = panelProject()?.slug;
  if (slug && panelOpen()) {
    panelTabNow()?.load?.(panelProject());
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

// What was sent in the chat, newest first; the tab Files (code.js) has it below the project's own files.
const chatFiles = (slug) => (S.chKey === `p/${slug}` && Array.isArray(S.ch) ? S.ch.flatMap((e) => (e.files ?? []).map((f) => ({ f, who: { key: e.from, at: e.at } }))).reverse() : []);
paintPanelWidth();
window.__cf = Object.assign(window.__cf ?? {}, { panelTab, paintPanel: renderPanel });
