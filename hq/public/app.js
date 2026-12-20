"use strict";
// Chatforce HQ client. No framework: versioned polling against /api, re-rendering only when data changes.

const $ = (s, r = document) => r.querySelector(s);
function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "html") n.innerHTML = v; // only for md() output, which is escaped first
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "style") n.style.cssText = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) n.append(c instanceof Node ? c : String(c));
  return n;
}
const fill = (node, ...kids) => node.replaceChildren(...kids.flat(Infinity).filter((x) => x != null && x !== false));

// One family of line icons (Lucide shapes, ISC license), stroke 1.75.
const ICONS = {
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  table: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  radio: '<circle cx="12" cy="12" r="2"/><path d="M4.93 19.07a10 10 0 0 1 0-14.14M7.76 16.24a6 6 0 0 1 0-8.49M16.24 7.76a6 6 0 0 1 0 8.49M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  at: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  send: '<path d="m3 3 3 9-3 9 19-9Z"/><path d="M6 12h16"/>',
  chevR: '<path d="m9 18 6-6-6-6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  play: '<path d="M6 3l14 9-14 9V3z"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  loader: '<path d="M21 12a9 9 0 1 1-6.22-8.56"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
};
function icon(name, cls = "") {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", `ico ${cls}`);
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = ICONS[name];
  return s;
}

// ---------- language ----------
let META = { brand: "Chatforce", company: "Chatforce", owner: "Owner", lang: "en" };
let L = window.I18N.en;
const tr = (v, args) => (typeof v === "function" ? v(args || {}) : v);
function applyMeta(m) {
  META = { ...META, ...m };
  L = window.I18N[META.lang] ?? window.I18N.en;
  document.documentElement.lang = META.lang;
  document.title = META.brand;
  $("#login-brand").textContent = META.brand;
  $("#login-title").textContent = L.login.title;
  $("#login-sub").textContent = L.login.sub;
  $("#pw-label").textContent = L.login.password;
  $("#login-btn").textContent = L.login.submit;
  $("#me-name").textContent = META.owner;
  $("#me-initial").firstChild.nodeValue = monogram(META.owner);
  for (const [id, label] of [["logout", L.logout], ["nav-toggle", L.openChannels], ["members-toggle", L.memberList]]) {
    $(`#${id}`).setAttribute("aria-label", label);
    $(`#${id}`).title = label;
  }
  $("#rail").setAttribute("aria-label", L.projects);
  $("#sidebar").setAttribute("aria-label", L.channels);
  $("#popout").setAttribute("aria-label", L.profile);
}

// ---------- state ----------
const S = { st: null, stV: null, route: null, chKey: null, chV: null, ch: null, open: new Set(), pending: {}, firstPaint: true, showAllDone: false };
const isOwner = (key) => key === "owner" || key === "founder";
// Muted avatar colors: equal lightness, low saturation, so the member list doesn't turn into a rainbow.
const HUES = ["#4f5b8f", "#3d6b5e", "#75603f", "#674f74", "#3e6380", "#755050", "#55683c", "#5b5580"];
const hueOf = (key) => {
  if (isOwner(key)) return "#8f6a22";
  let h = 0;
  for (const c of String(key)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
};
const member = (key) =>
  isOwner(key) ? { key: "owner", name: META.owner, role: L.ownerRole, agent: false } : (S.st?.members.find((m) => m.key === key) ?? { key, name: key, role: "", agent: false });
const runningOf = (key) => (S.st?.running || []).filter((r) => r.agent === key);
function statusOf(m) {
  if (isOwner(m.key) || m.key === "manager") return "online";
  if (runningOf(m.key).length) return "working";
  return m.agent ? "idle" : "offline";
}

// ---------- formatting (the browser's own time zone) ----------
const fmtTime = (d) => new Intl.DateTimeFormat(L.locale, { hour: "2-digit", minute: "2-digit" }).format(d);
const dayKey = (d) => new Intl.DateTimeFormat("en-CA").format(d);
function fmtWhen(at) {
  const d = new Date(at);
  if (isNaN(d)) return "";
  const k = dayKey(d);
  if (k === dayKey(new Date())) return tr(L.todayAt, { t: fmtTime(d) });
  if (k === dayKey(new Date(Date.now() - 86_400_000))) return tr(L.yesterdayAt, { t: fmtTime(d) });
  return `${new Intl.DateTimeFormat(L.locale, { day: "numeric", month: "short" }).format(d)} ${fmtTime(d)}`;
}
const fmtDay = (d) => new Intl.DateTimeFormat(L.locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(d);
function ago(at) {
  const s = Math.max(0, (Date.now() - new Date(at).getTime()) / 1000);
  if (s < 60) return L.ago.now;
  if (s < 3600) return `${Math.floor(s / 60)}${L.ago.m}`;
  if (s < 86400) return `${Math.floor(s / 3600)}${L.ago.h}`;
  return `${Math.floor(s / 86400)}${L.ago.d}`;
}
const fileTime = (f) => String(f).slice(0, String(f).indexOf("__")).replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z/, "T$1:$2:$3.$4Z");
const fileProject = (f) => String(f).split("__")[1]?.replace(/\.jsonl$/, "") ?? "";
function dur(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return tr(L.dur.s, { s });
  if (s < 3600) return tr(L.dur.m, { m: Math.floor(s / 60), s: s % 60 });
  return tr(L.dur.h, { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) });
}
function monogram(name) {
  const words = String(name).replace(/[^\p{L}\p{N}\s-]/gu, "").split(/[\s-]+/).filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) {
    const w = words[0];
    if (/^[A-Z]{2,3}$/.test(w)) return w;
    const caps = w.match(/[A-Z]/g);
    if (caps && caps.length >= 2) return caps.slice(0, 2).join("");
    const cons = w.slice(1).match(/[bcdfghjklmnpqrstvwxyz]/i);
    return (w[0] + (cons ? cons[0] : w[1] || "")).toUpperCase();
  }
  const last = words[words.length - 1];
  if (/^\d+$/.test(last)) return `${words[0][0].toUpperCase()}${last}`;
  return (words[0][0] + words[1][0]).toUpperCase();
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function md(text) {
  let s = esc(text);
  const blocks = [];
  s = s.replace(/```[\w-]*\n?([\s\S]*?)```/g, (_, c) => `\u0000${blocks.push(c) - 1}\u0000`);
  const inl = [];
  s = s.replace(/`([^`\n]+)`/g, (_, c) => `\u0001${inl.push(c) - 1}\u0001`);
  s = s
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/^#{1,3} (.+)$/gm, "<h3>$1</h3>")
    .replace(/^&gt; ?(.*)$/gm, "<blockquote>$1</blockquote>")
    .replace(/\bhttps?:\/\/[^\s<\u0000\u0001]+[^\s<.,;:!?)\]\u0000\u0001]/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`)
    .replace(/(^|[^\w/])@([a-z][a-z0-9]{1,20})\b/g, (all, pre, k) =>
      S.st?.members.some((m) => m.key === k) ? `${pre}<span class="mention" data-key="${k}">@${esc(member(k).name)}</span>` : all,
    );
  s = s.replace(/\u0001(\d+)\u0001/g, (_, i) => `<code>${inl[i]}</code>`);
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<pre><code>${blocks[i].replace(/\n$/, "")}</code></pre>`);
  return s;
}
// Messages between teammates often start with the sender's name ("Manager: …"); the name is already on the row.
const stripSelf = (from, text) => {
  const m = member(from);
  return String(text).replace(new RegExp(`^\\s*(${[m.name, m.key].map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\s*:\\s*`, "i"), "");
};

function avatar(key, size = 24, withStatus = false) {
  const m = member(key);
  const mg = monogram(m.name);
  const a = el("span", { class: `av av-${size} ${isOwner(key) ? "owner" : ""}`, "data-key": key, style: `--hue:${hueOf(key)}`, "aria-hidden": "true" }, el("span", { class: mg.length > 2 ? "mg3" : null }, mg));
  if (withStatus) a.append(el("span", { class: `st ${statusOf(m)}` }));
  return a;
}
const who = (key) => el("span", { class: `who ${isOwner(key) ? "owner" : ""}`, "data-key": key, role: "button", tabindex: "0" }, member(key).name);
const mention = (key) => el("span", { class: "mention", "data-key": key, role: "button", tabindex: "0" }, `@${member(key).name}`);

// ---------- api ----------
async function api(path, opts) {
  const r = await fetch(path, { credentials: "same-origin", ...opts });
  if (r.status === 401) {
    const j = await r.json().catch(() => ({}));
    showLogin(j.login ? "" : j.error);
    throw new Error("401");
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || tr(L.serverReplied, { status: r.status })), { status: r.status });
  return j;
}
function showLogin(msg) {
  $("#app").hidden = true;
  $("#login").hidden = false;
  $("#login-err").textContent = msg || "";
  $("#pw").focus();
}
$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("#login-btn");
  $("#login-err").textContent = "";
  if (!$("#pw").value) return void ($("#login-err").textContent = L.login.empty);
  btn.disabled = true;
  btn.textContent = L.login.checking;
  try {
    const r = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: $("#pw").value }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || L.login.failed);
    $("#pw").value = "";
    $("#login").hidden = true;
    S.stV = S.chV = null;
    start();
  } catch (err) {
    $("#login-err").textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = L.login.submit;
  }
});
$("#logout").append(icon("logout"));
$("#logout").addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST" });
  location.hash = "";
  showLogin();
});

// ---------- routing ----------
function parseRoute() {
  const p = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (p[0] === "p" && p[1]) return { server: p[1], view: p[2] || "chat", a: p[3], b: p[4] };
  return { server: "home", view: p[1] || "activity", a: p[2], b: p[3] };
}
const href = (server, view, a, b) => `#/${server === "home" ? "home" : `p/${server}`}/${[view, a, b].filter(Boolean).map(encodeURIComponent).join("/")}`;
window.addEventListener("hashchange", () => {
  S.route = parseRoute();
  S.chV = null;
  S.ch = null;
  S.showAllDone = false;
  if (runsCache.key !== S.route.server) loadRuns().then(() => S.st && (renderSidebar(), renderMembers()));
  $(".app").classList.remove("nav-open");
  closePop();
  renderAll();
  loadChannel();
});

// ---------- rail + sidebar ----------
const activeProjects = () => (S.st?.projects || []).filter((p) => p.status === "active").sort((a, b) => String(b.created).localeCompare(String(a.created)));
function renderRail() {
  const r = S.route;
  fill(
    $("#rail"),
    el("a", { class: `srv ${r.server === "home" ? "on" : ""}`, href: href("home", "activity"), title: META.company, "aria-label": META.company }, el("span", { class: "pill" }), "HQ"),
    el("div", { class: "rail-sep" }),
    activeProjects().map((p) => {
      const n = (S.st.running || []).filter((x) => x.project === p.slug).length;
      return el(
        "a",
        { class: `srv ${r.server === p.slug ? "on" : ""} ${n ? "live" : ""}`, href: href(p.slug, "chat"), title: p.name, "aria-label": `${p.name}${n ? `, ${tr(L.workingCount, { n })}` : ""}` },
        el("span", { class: "pill" }),
        monogram(p.slug.replace(/-/g, " ")),
        n ? el("span", { class: "live-badge" }, n) : null,
      );
    }),
  );
}
function chLink(view, a, b, lead, label, opt = {}) {
  const r = S.route;
  const on = opt.on ?? (r.view === view && (r.a || null) === (a || null) && (r.b || null) === (b || null));
  return el(
    "a",
    { class: `ch ${on ? "on" : ""} ${opt.cls || ""}`, href: href(r.server, view, a, b), "aria-current": on ? "page" : null, title: opt.title || null },
    lead,
    el("span", { class: "ch-label" }, el("span", { class: "ch-name" }, label), opt.sub ? el("span", { class: "ch-sub" }, opt.sub) : null),
    opt.right || null,
  );
}
const cat = (text) => el("h2", { class: "cat" }, text);
const badge = (n, title) => (n ? el("span", { class: "badge", title }, n) : null);
function dayLabel(at) {
  const d = new Date(at);
  if (isNaN(d)) return "";
  const k = dayKey(d);
  if (k === dayKey(new Date())) return L.today;
  if (k === dayKey(new Date(Date.now() - 86_400_000))) return L.yesterday;
  return new Intl.DateTimeFormat(L.locale, { weekday: "short", day: "numeric", month: "short" }).format(d);
}

let runsCache = { key: null, v: null, data: [] };
async function loadRuns() {
  const key = S.route.server;
  const q = key === "home" ? "" : `project=${encodeURIComponent(key)}&`;
  try {
    const j = await api(`/api/runs?${q}v=${runsCache.key === key ? encodeURIComponent(runsCache.v || "") : ""}`);
    if (!j.same || runsCache.key !== key) runsCache = { key, v: j.v, data: j.data ?? runsCache.data };
  } catch {}
}
// A project's work logs: running ones on top, the rest grouped by day with the time on the right.
function runList(runs) {
  const out = [];
  let last = null;
  for (const x of runs) {
    const at = fileTime(x.file);
    if (!x.running) {
      const label = dayLabel(at);
      if (label !== last) out.push(el("div", { class: "ch-day" }, label)), (last = label);
    }
    out.push(
      chLink("run", x.agent, x.file, avatar(x.agent, 20, x.running), member(x.agent).name, {
        right: el("span", { class: `ch-time ${x.running ? "live" : ""}` }, x.running ? L.running : fmtTime(new Date(at))),
        cls: x.running ? "" : "past",
      }),
    );
  }
  return out;
}
// Who can be messaged from the web: the agents, in team.json order.
const dmMembers = () => S.st.members.filter((m) => m.agent);
function renderSidebar() {
  const r = S.route;
  if (r.server === "home") {
    fill($("#side-head"), el("span", {}, META.company));
    fill(
      $("#channels"),
      chLink("activity", null, null, icon("hash"), L.ch.activity),
      chLink("overview", null, null, icon("table"), L.ch.overview),
      cat(L.directMessages),
      dmMembers().map((m) => {
        const run = runningOf(m.key)[0];
        return chLink("dm", m.key, null, avatar(m.key, 24, true), m.name, {
          sub: run ? tr(L.workingOn, { p: run.project }) : null,
          cls: run ? "two" : "",
          on: (r.view === "dm" || r.view === "work") && r.a === m.key,
        });
      }),
    );
  } else {
    const p = (S.st.projects || []).find((x) => x.slug === r.server);
    fill($("#side-head"), el("span", { title: p?.name ?? r.server }, p?.name ?? r.server));
    const runs = runsCache.key === r.server ? runsCache.data : null;
    const blocked = p?.counts?.blocked || 0;
    fill(
      $("#channels"),
      cat(L.channels),
      chLink("chat", null, null, icon("hash"), L.ch.chat),
      chLink("board", null, null, icon("list"), L.ch.board, { right: badge(blocked, tr(L.blockedTasks, { n: blocked })) }),
      cat(L.workLogs),
      !runs ? el("p", { class: "ch-empty" }, L.loading) : runs.length ? runList(runs) : el("p", { class: "ch-empty" }, L.noLogs),
    );
  }
}

// ---------- right panel ----------
// Home: "Active now" plus projects with blocked tasks. A project: only the members involved in it.
function personRow(m, act) {
  return el("button", { class: "mrow", "data-key": m.key, type: "button" }, avatar(m.key, 32, true), el("span", { class: "mrow-text" }, el("span", { class: "mrow-name" }, m.name), act ? el("span", { class: "mrow-act" }, act) : null));
}
function renderMembers() {
  const r = S.route;
  if (r.server === "home") {
    const live = (S.st.running || []).slice().sort((a, b) => String(a.since).localeCompare(String(b.since)));
    const stuck = activeProjects().filter((p) => p.counts?.blocked);
    fill(
      $("#members"),
      el("h2", { class: "aside-title" }, L.activeNow),
      live.length
        ? live.map((x) =>
            el(
              "a",
              { class: "card", href: href("home", "work", x.agent, x.file) },
              avatar(x.agent, 32, true),
              el("span", { class: "card-text" }, el("b", {}, member(x.agent).name), el("span", {}, tr(L.workingOn, { p: x.project })), el("small", {}, tr(L.startedAt, { when: fmtWhen(x.since) }))),
            ),
          )
        : el("div", { class: "card quiet" }, el("b", {}, L.quiet), el("span", {}, L.quietText)),
      stuck.length
        ? [
            el("h2", { class: "aside-title" }, L.blocked),
            stuck.map((p) => el("a", { class: "ch", href: href(p.slug, "board") }, icon("list"), el("span", { class: "ch-label" }, el("span", { class: "ch-name" }, p.slug)), badge(p.counts.blocked, tr(L.blockedTasks, { n: p.counts.blocked })))),
          ]
        : null,
    );
    return;
  }
  const here = new Map();
  for (const x of S.st.running || []) if (x.project === r.server) here.set(x.agent, x);
  const seen = new Set(runsCache.key === r.server ? runsCache.data.map((x) => x.agent) : []);
  const working = [...here.keys()].map(member);
  const involved = S.st.members.filter((m) => !here.has(m.key) && seen.has(m.key));
  fill(
    $("#members"),
    working.length ? [el("h2", { class: "mgroup" }, tr(L.workingGroup, { n: working.length })), working.map((m) => personRow(m, tr(L.startedAt, { when: fmtTime(new Date(here.get(m.key).since)) })))] : null,
    involved.length ? [el("h2", { class: "mgroup" }, tr(L.involvedGroup, { n: involved.length })), involved.map((m) => personRow(m))] : null,
    !working.length && !involved.length ? el("p", { class: "ch-empty" }, runsCache.key === r.server ? L.nobodyYet : L.loading) : null,
  );
}

// ---------- topbar ----------
function renderTopbar() {
  const r = S.route;
  let ic = "hash";
  let title = r.view;
  let topic = "";
  if (r.server === "home") {
    if (r.view === "activity") (title = L.ch.activity), (topic = L.topic.activity);
    else if (r.view === "overview") (ic = "table"), (title = L.ch.overview), (topic = L.topic.overview);
    else if (r.view === "dm") (ic = "at"), (title = member(r.a).name), (topic = member(r.a).role);
    else if (r.view === "work") (ic = "radio"), (title = member(r.a).name), (topic = r.b ? tr(L.topic.runIn, { p: fileProject(r.b), when: fmtWhen(fileTime(r.b)) }) : "");
  } else {
    if (r.view === "chat") (title = L.ch.chat), (topic = L.topic.chat);
    else if (r.view === "board") (ic = "list"), (title = L.ch.board), (topic = L.topic.board);
    else if (r.view === "run") (ic = "radio"), (title = member(r.a).name), (topic = r.b ? tr(L.topic.run, { when: fmtWhen(fileTime(r.b)) }) : "");
  }
  fill($("#topbar-title"), icon(ic), el("span", {}, title));
  $("#topbar-topic").textContent = topic;
}
function renderAll() {
  if (!S.st) return;
  renderRail();
  renderSidebar();
  renderMembers();
  renderTopbar();
}

// ---------- channel views ----------
const chEl = () => $("#channel");
function keepScroll(build) {
  const old = chEl().querySelector(".scroller, .list");
  const atBottom = !old || old.scrollHeight - old.scrollTop - old.clientHeight < 80;
  const top = old?.scrollTop ?? 0;
  const ta = chEl().querySelector("textarea");
  const draft = ta?.value;
  const focused = ta && document.activeElement === ta;
  build();
  const sc = chEl().querySelector(".scroller");
  if (sc) sc.scrollTop = atBottom || S.firstPaint ? sc.scrollHeight : top;
  const li = chEl().querySelector(".list");
  if (li && !S.firstPaint) li.scrollTop = top;
  const nta = chEl().querySelector("textarea");
  if (nta && draft != null) {
    nta.value = draft;
    autosize(nta);
    if (focused) nta.focus();
  }
  S.firstPaint = false;
}
const startBlock = (ic, title, text) => el("div", { class: "start" }, el("span", { class: "start-ico" }, typeof ic === "string" ? icon(ic, "ico-20") : ic), el("div", {}, el("h2", {}, title), el("p", {}, text)));
function dayRow(at, last) {
  const d = new Date(at);
  if (isNaN(d)) return [null, last];
  const k = dayKey(d);
  return k === last ? [null, last] : [el("div", { class: "day", role: "separator" }, fmtDay(d)), k];
}
const stamp = (at, cls = "stamp") => (at ? el("time", { class: cls, datetime: at, title: fmtWhen(at) }, fmtTime(new Date(at))) : null);
const sysIcon = (name, tone = "") => el("span", { class: `sys-ico ${tone}` }, icon(name, "ico-14"));
const skeleton = () => el("div", { class: "skel", "aria-label": L.loading }, [72, 54, 88, 40, 66, 80, 50].map((w) => el("i", { style: `width:${w}%` })));
// Discord-style message: a head row (avatar, name, time), then follow-up rows that show the time on hover.
function msgRow({ key, at, head, extra, body, cls = "" }) {
  return el(
    "div",
    { class: `msg ${head ? "head" : ""} ${cls}` },
    el("div", { class: "gut" }, head ? avatar(key, 32) : stamp(at, "hover-time")),
    el("div", { class: "body" }, head ? el("div", { class: "meta" }, who(key), extra || null, stamp(at)) : null, body),
  );
}
const sysRow = (ic, tone, at, ...content) => el("div", { class: "msg sys" }, el("div", { class: "gut" }, sysIcon(ic, tone)), el("div", { class: "body" }, el("span", { class: "sys-text" }, content), stamp(at)));
const GROUP_MS = 7 * 60_000;
const CLIP = 139; // _edges.jsonl cuts text at 140 characters

function renderFeed(list, home) {
  const out = [];
  let prev = null;
  let day = null;
  for (const e of list) {
    const [dv, nd] = dayRow(e.at, day);
    day = nd;
    if (dv) out.push(dv), (prev = null);
    const t = new Date(e.at).getTime();
    const head = !(prev && prev.from === e.from && (!home || prev.project === e.project) && t - prev.t < GROUP_MS);
    const raw = String(e.text ?? "");
    out.push(
      msgRow({
        key: e.from,
        at: e.at,
        head,
        extra: home && e.project ? el("span", { class: "where" }, `${L.in} `, el("a", { href: href(e.project, "chat") }, `#${e.project}`)) : null,
        body: el("div", { class: "txt" }, e.to ? [mention(e.to), " "] : null, el("span", { html: md(stripSelf(e.from, raw)) }), raw.length >= CLIP ? el("span", { class: "clip", title: L.clipped }, "…") : null),
      }),
    );
    prev = { ...e, t };
  }
  return out;
}
function viewFeed(data, project) {
  keepScroll(() =>
    fill(
      chEl(),
      el(
        "div",
        { class: "scroller" },
        startBlock("hash", project ? L.feedTitle.chat : L.feedTitle.activity, project ? tr(L.feedText.chat, { p: project }) : L.feedText.activity),
        data.length ? renderFeed(data, !project) : el("p", { class: "empty" }, el("b", {}, L.noMessages), L.noMessagesText),
      ),
    ),
  );
}

const GROUPS = [
  ["blocked", "var(--red)"],
  ["todo", "var(--faint)"],
  ["doing", "var(--amber)"],
  ["done", "var(--green)"],
];
function taskRow(t, slug, done) {
  const working = !done && runningOf(t.owner).some((x) => x.project === slug);
  return el(
    "div",
    { class: "task" },
    el("span", { class: "task-id" }, `#${t.id}`),
    el(
      "span",
      { class: "task-title" },
      t.title,
      t.note && !done ? el("span", { class: "task-note", title: t.note }, t.note) : null,
      t.deps.length && !done ? el("span", { class: "task-note" }, tr(L.waitingFor, { list: t.deps.map((x) => `#${x}`).join(", ") })) : null,
    ),
    el("span", { class: "task-owner", "data-key": t.owner }, avatar(t.owner, 16), el("span", {}, member(t.owner).name), working ? el("span", { class: "live-dot", title: L.workingOnIt }) : null),
    el("span", { class: "task-when" }, t.updated ? ago(t.updated) : ""),
  );
}
function viewBoard(d) {
  const by = {};
  for (const t of d.tasks) (by[t.status] ||= []).push(t);
  const known = new Set(GROUPS.map((g) => g[0]));
  const groups = [...GROUPS, ...Object.keys(by).filter((s) => !known.has(s)).map((s) => [s, "var(--accent)"])].filter(([k]) => by[k]?.length);
  keepScroll(() =>
    fill(
      chEl(),
      el(
        "div",
        { class: "list" },
        groups.length
          ? groups.map(([k, c]) => {
              let ts = by[k].slice().sort((a, b) => b.id - a.id);
              const hidden = k === "done" && !S.showAllDone ? Math.max(0, ts.length - 12) : 0;
              if (hidden) ts = ts.slice(0, 12);
              return [
                el("h2", { class: "group-head", style: `--c:${c}` }, el("span", { class: "sq" }), `${L.groups[k] ?? k} — ${by[k].length}`),
                ts.map((t) => taskRow(t, d.slug, k === "done")),
                hidden ? el("button", { class: "more-btn", type: "button", onclick: () => ((S.showAllDone = true), viewBoard(d)) }, tr(L.showMoreDone, { n: hidden })) : null,
              ];
            })
          : el("p", { class: "empty" }, el("b", {}, L.emptyBoard), L.emptyBoardText),
      ),
    ),
  );
}

function viewOverview() {
  const ps = activeProjects();
  const T = L.table;
  keepScroll(() =>
    fill(
      chEl(),
      el(
        "div",
        { class: "list" },
        ps.length
          ? el(
              "table",
              { class: "table" },
              el("thead", {}, el("tr", {}, el("th", {}, T.project), el("th", { class: "num" }, T.done), el("th", { class: "num" }, T.blocked), el("th", { class: "num hide-sm" }, T.queued), el("th", {}, T.working), el("th", { class: "hide-sm" }, T.created))),
              el(
                "tbody",
                {},
                ps.map((p) => {
                  const c = p.counts;
                  const total = Object.values(c).reduce((a, b) => a + b, 0);
                  const workers = (S.st.running || []).filter((x) => x.project === p.slug);
                  return el(
                    "tr",
                    {},
                    el("td", {}, el("a", { class: "pname", href: href(p.slug, "chat") }, p.name), el("span", { class: "slug" }, p.slug)),
                    el("td", { class: "num" }, `${c.done || 0}/${total}`),
                    el("td", { class: `num ${c.blocked ? "warn" : "zero"}` }, c.blocked || 0),
                    el("td", { class: `num hide-sm ${c.todo ? "" : "zero"}` }, c.todo || 0),
                    el("td", {}, workers.length ? el("span", { class: "stack" }, workers.map((w) => el("span", { "data-key": w.agent, title: member(w.agent).name }, avatar(w.agent, 20)))) : el("span", { class: "zero" }, L.nobody)),
                    el("td", { class: "hide-sm zero" }, p.created ? fmtWhen(p.created) : ""),
                  );
                }),
              ),
            )
          : el("p", { class: "empty" }, el("b", {}, L.noProjects), L.noProjectsText),
      ),
    ),
  );
}

function toolRow(item, idx, running, head, agent) {
  const key = `${S.chKey}#${idx}`;
  const open = S.open.has(key);
  const pending = running && item.out == null;
  const state = pending ? icon("loader", "ico-12 wait") : item.err ? icon("x", "ico-12 bad") : item.out != null ? icon("check", "ico-12 ok") : null;
  const wrap = msgRow({
    key: agent,
    head,
    cls: "tool-row",
    body: [
      el(
        "button",
        {
          class: "tool",
          type: "button",
          "aria-expanded": open ? "true" : "false",
          onclick: () => {
            S.open.has(key) ? S.open.delete(key) : S.open.add(key);
            wrap.replaceWith(toolRow(item, idx, running, head, agent));
          },
        },
        icon("chevR", "ico-12 chev"),
        el("span", { class: "tool-name" }, item.name),
        el("span", { class: "tool-sum" }, item.sum),
        state,
      ),
      open
        ? el(
            "div",
            { class: "tool-detail" },
            el("h4", {}, L.input),
            el("pre", {}, item.input),
            el("h4", {}, item.err ? L.error : L.output),
            el("pre", { class: item.err ? "err" : "" }, item.out ?? (pending ? L.waitingResult : L.noOutput)),
          )
        : null,
    ],
  });
  return wrap;
}
function viewRun(d) {
  const agent = d.agent;
  const out = [];
  if (d.trimmed) out.push(el("div", { class: "day" }, tr(L.earlierSteps, { n: d.trimmed })));
  let open = false; // a group head has been shown since the last system row
  let lastAt = null;
  d.items.forEach((it, i) => {
    const idx = d.trimmed + i;
    if (it.at) lastAt = it.at;
    if (it.t === "start") {
      const tasks = it.tasks?.length ? it.tasks.map((t) => (typeof t === "object" ? `#${t.id} ${t.title ?? ""}` : `#${t}`)) : [];
      const proj = d.meta.project;
      out.push(sysRow("play", "", it.at, who(agent), L.startedWorkIn, el("a", { class: "where-link", href: href(proj || "home", proj ? "chat" : "activity") }, `#${proj || L.general}`), tasks.length ? el("span", { class: "sys-tasks" }, tasks.join("\n")) : null));
      open = false;
    } else if (it.t === "text") {
      out.push(msgRow({ key: agent, at: open ? null : lastAt, head: !open, body: el("div", { class: "txt", html: md(it.text) }) }));
      open = true;
    } else if (it.t === "tool") {
      out.push(toolRow(it, idx, d.running, !open, agent));
      open = true;
    } else if (it.t === "result") {
      const parts = [it.ms ? tr(L.inDur, { d: dur(it.ms) }) : null, it.turns ? tr(L.steps, { n: it.turns }) : null, it.cost != null ? tr(L.cost, { c: Number(it.cost).toFixed(2) }) : null].filter(Boolean).join(", ");
      out.push(sysRow(it.ok ? "check" : "x", it.ok ? "" : "red", null, it.ok ? L.finished : L.failed, parts));
      open = false;
    } else if (it.t === "end") {
      out.push(sysRow("stop", "grey", it.at, tr(L.runEnded, { code: it.code })));
      open = false;
    }
  });
  if (d.partial) out.push(msgRow({ key: agent, head: !open, cls: "partial", body: el("div", { class: "txt", html: md(d.partial) }) }));
  const m = member(agent);
  keepScroll(() =>
    fill(
      chEl(),
      el(
        "div",
        { class: "scroller" },
        startBlock(avatar(agent, 32), tr(L.workLogOf, { name: m.name }), L.workLogText),
        out.length ? out : el("p", { class: "empty" }, el("b", {}, L.runStarted), L.runStartedText),
      ),
      el("div", { class: "foot" }, el("div", { class: "typing", "aria-live": "polite" }, d.running ? [el("span", { class: "dots" }, el("i"), el("i"), el("i")), el("b", {}, m.name), d.partial ? L.isWriting : L.isWorking] : null)),
    ),
  );
}

function autosize(ta) {
  ta.style.height = "auto";
  ta.style.height = `${Math.min(ta.scrollHeight, window.innerHeight * 0.4)}px`;
}
function viewDM(d, key) {
  const m = member(key);
  const msgs = d.messages.slice();
  const pend = (S.pending[key] || []).filter((p) => !msgs.some((x) => isOwner(x.from) && x.text === p.text && new Date(x.at) >= new Date(p.at) - 5000));
  S.pending[key] = pend;
  const out = [];
  let prev = null;
  let day = null;
  for (const e of [...msgs, ...pend.map((p) => ({ ...p, pending: true }))]) {
    const [dv, nd] = dayRow(e.at, day);
    day = nd;
    if (dv) out.push(dv), (prev = null);
    if (e.from === "system") {
      out.push(sysRow("message", "grey", e.at, e.text));
      prev = null;
      continue;
    }
    const t = new Date(e.at).getTime();
    const head = !(prev && prev.from === e.from && t - prev.t < GROUP_MS);
    out.push(msgRow({ key: e.from, at: e.at, head, cls: e.pending ? "partial" : "", body: el("div", { class: "txt", html: md(e.text) }) }));
    prev = { from: e.from, t };
  }
  const note = !d.canChat
    ? el("p", { class: "note" }, tr(L.noWebChat, { name: m.name }))
    : !d.bridge?.ok
      ? el("p", { class: `note ${d.bridge?.reason === "outbox" ? "err" : ""}` }, d.bridge?.reason === "outbox" ? L.outboxErr : tr(L.bridgeIdle, { n: d.bridge?.pending ?? 0 }))
      : null;
  const ta = el("textarea", { rows: 1, placeholder: d.canChat ? tr(L.messageTo, { name: m.name }) : L.dmUnavailable, maxlength: 2000, disabled: !d.canChat, "aria-label": tr(L.messageFor, { name: m.name }) });
  ta.addEventListener("input", () => autosize(ta));
  const send = async () => {
    const text = ta.value.trim();
    if (!text) return;
    ta.value = "";
    autosize(ta);
    const p = { from: "owner", text, at: new Date().toISOString() };
    (S.pending[key] ||= []).push(p);
    S.chV = null;
    try {
      await api(`/api/dm/${key}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    } catch (err) {
      S.pending[key] = (S.pending[key] || []).filter((x) => x !== p);
      ta.value = text;
      S.dmError = err.message;
    }
    loadChannel();
  };
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send();
    }
  });
  const err = S.dmError ? el("p", { class: "note err", role: "alert" }, S.dmError) : null;
  S.dmError = null;
  const run = runningOf(key)[0];
  keepScroll(() =>
    fill(
      chEl(),
      el("div", { class: "scroller" }, startBlock(avatar(key, 32), m.name, tr(L.dmStart, { name: m.name, role: m.role })), out),
      el(
        "div",
        { class: "foot" },
        note,
        err,
        el(
          "form",
          {
            class: "composer",
            onsubmit: (e) => {
              e.preventDefault();
              send();
            },
          },
          ta,
          el("button", { class: "send", type: "submit", "aria-label": L.send, disabled: !d.canChat }, icon("send", "ico-20")),
        ),
        el(
          "div",
          { class: "typing", "aria-live": "polite" },
          run
            ? [el("span", { class: "dots" }, el("i"), el("i"), el("i")), el("b", {}, m.name), tr(L.workingIn, { p: run.project }), el("a", { href: href("home", "work", key, run.file) }, L.viewWorkLog)]
            : d.working
              ? [el("span", { class: "dots" }, el("i"), el("i"), el("i")), el("b", {}, m.name), L.isWorking]
              : null,
        ),
      ),
    ),
  );
}

// ---------- loading ----------
function channelEndpoint() {
  const r = S.route;
  const run = (a, b) => `/api/run/${encodeURIComponent(a)}/${encodeURIComponent(b)}`;
  if (r.server === "home") {
    if (r.view === "activity") return "/api/feed";
    if (r.view === "dm" && r.a) return `/api/dm/${encodeURIComponent(r.a)}`;
    if (r.view === "work" && r.a && r.b) return run(r.a, r.b);
  } else {
    if (r.view === "chat") return `/api/feed?project=${encodeURIComponent(r.server)}`;
    if (r.view === "board") return `/api/board/${encodeURIComponent(r.server)}`;
    if (r.view === "run" && r.a && r.b) return run(r.a, r.b);
  }
  return null;
}
const isOverview = () => S.route.server === "home" && S.route.view === "overview";
function paintChannel() {
  const r = S.route;
  if (isOverview()) return S.st && viewOverview();
  if (!S.ch) return;
  if (r.view === "activity" || r.view === "chat") viewFeed(S.ch, r.server === "home" ? null : r.server);
  else if (r.view === "board") viewBoard(S.ch);
  else if (r.view === "dm") viewDM(S.ch, r.a);
  else if (r.view === "work" || r.view === "run") viewRun(S.ch);
}
let loadingCh = false;
async function loadChannel() {
  if (loadingCh) return;
  loadingCh = true;
  try {
    const ep = channelEndpoint();
    const key = location.hash;
    if (S.chKey !== key) {
      S.chKey = key;
      S.chV = null;
      S.ch = null;
      S.firstPaint = true;
      fill(chEl(), skeleton());
    }
    if (!ep) {
      if (isOverview()) paintChannel();
      else fill(chEl(), el("p", { class: "empty" }, el("b", {}, L.channelNotFound), L.channelNotFoundText));
      return;
    }
    const j = await api(`${ep}${ep.includes("?") ? "&" : "?"}v=${encodeURIComponent(S.chV || "")}`);
    if (S.chKey !== location.hash) return;
    if (!j.same) {
      S.chV = j.v;
      S.ch = j.data;
      paintChannel();
    }
  } catch (err) {
    if (err.message !== "401" && S.chKey === location.hash && !S.ch) fill(chEl(), el("p", { class: "empty" }, el("b", {}, L.channelFailed), tr(L.channelFailedText, { msg: err.message })));
  } finally {
    loadingCh = false;
  }
}
async function loadState() {
  const j = await api(`/api/state?v=${encodeURIComponent(S.stV || "")}`);
  const before = runsCache.v;
  await loadRuns();
  if (!j.same) {
    S.stV = j.v;
    S.st = j.data;
  }
  if (!j.same || before !== runsCache.v) {
    renderAll();
    if (isOverview()) viewOverview();
  }
}

// ---------- profile ----------
function closePop() {
  $("#popout").hidden = true;
}
function openPop(key, anchor) {
  const m = member(key);
  const run = runningOf(key);
  const pop = $("#popout");
  fill(
    pop,
    el("div", { class: "pop-banner", style: `--hue:${hueOf(key)}` }),
    el(
      "div",
      { class: "pop-body" },
      avatar(key, 64, true),
      el("p", { class: "pop-name" }, m.name),
      el("p", { class: "pop-key" }, `${key}, ${L.status[statusOf(m)].toLowerCase()}`),
      el(
        "div",
        { class: "pop-card" },
        run.length ? el("div", { class: "pop-sec" }, el("h3", {}, L.status.working), el("p", {}, run.map((x) => tr(L.sinceWhen, { p: x.project, when: fmtWhen(x.since) })).join("\n"))) : null,
        m.role ? el("div", { class: "pop-sec" }, el("h3", {}, L.role), el("p", {}, m.role)) : null,
        m.model ? el("div", { class: "pop-sec" }, el("h3", {}, L.model), el("p", {}, m.model)) : null,
      ),
      m.agent || run[0]
        ? el(
            "div",
            { class: "pop-actions" },
            m.agent ? el("a", { class: "btn", href: href("home", "dm", key) }, L.sendMessage) : null,
            run[0] ? el("a", { class: "btn grey", href: href("home", "work", key, run[0].file) }, L.viewWorkLog) : null,
          )
        : null,
    ),
  );
  pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  const w = 280;
  const h = pop.offsetHeight;
  let left = r.left < window.innerWidth / 2 ? r.right + 8 : r.left - w - 8;
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
  pop.style.left = `${left}px`;
  pop.style.top = `${Math.max(8, Math.min(r.top, window.innerHeight - h - 8))}px`;
}
function popTrigger(target) {
  const t = target.closest("[data-key]");
  if (!t || target.closest("#popout") || target.closest("a")) return null;
  return t.matches(".who, .mention, .mrow, .av, .task-owner") || t.closest(".members, .stack") ? t : null;
}
document.addEventListener("click", (e) => {
  const t = popTrigger(e.target);
  if (t && !isOwner(t.dataset.key)) {
    e.preventDefault();
    openPop(t.dataset.key, t);
    return;
  }
  if (!e.target.closest("#popout")) closePop();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closePop();
  if ((e.key === "Enter" || e.key === " ") && e.target.matches(".who, .mention") && !isOwner(e.target.dataset.key)) {
    e.preventDefault();
    openPop(e.target.dataset.key, e.target);
  }
});
$("#nav-toggle").append(icon("menu", "ico-20"));
$("#members-toggle").append(icon("users", "ico-20"));
$("#nav-toggle").addEventListener("click", () => $(".app").classList.toggle("nav-open"));
$("#scrim").addEventListener("click", () => $(".app").classList.remove("nav-open", "show-members"));
$("#members-toggle").addEventListener("click", () => {
  const app = $(".app");
  const wide = window.innerWidth > 1100;
  app.classList.toggle(wide ? "no-members" : "show-members");
  const shown = wide ? !app.classList.contains("no-members") : app.classList.contains("show-members");
  $("#members-toggle").classList.toggle("on", shown);
  $("#members-toggle").setAttribute("aria-pressed", String(shown));
});

// ---------- loop ----------
let timer = null;
async function tick() {
  clearTimeout(timer);
  try {
    await loadState();
    await loadChannel();
  } catch (err) {
    if (err.message === "401") return;
  }
  timer = setTimeout(tick, document.hidden ? 15000 : 2500);
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !$("#app").hidden) tick();
});
async function start() {
  S.route = parseRoute();
  try {
    await loadState();
  } catch {
    return;
  }
  $("#app").hidden = false;
  if (window.innerWidth <= 1100) $("#members-toggle").classList.remove("on");
  renderAll();
  tick();
}
fetch("/api/meta")
  .then((r) => r.json())
  .catch(() => ({}))
  .then((m) => {
    applyMeta(m);
    start();
  });
