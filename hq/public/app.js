"use strict";
// Chatforce client. No framework: versioned polling against /api, re-rendering only when data changes.
// A sidebar (projects, direct messages), the open conversation, and a panel beside it. This file has the shell, the
// conversations and what every part uses; runs.js draws the agents' work, home.js the page a new order starts on,
// panel.js the panel on the right, code.js a project's files and changes in it. They share one global scope, in the order index.html loads them.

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
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>', // the server's lists of projects
  compose: '<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.4 2.6a2 2 0 0 1 2.9 2.9l-9 9a2 2 0 0 1-.9.5l-2.9.8.8-2.9a2 2 0 0 1 .5-.9z"/>',
  panel: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M15 3v18"/>',
  expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  shrink: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',
  terminal: '<path d="m4 17 6-6-6-6M12 19h8"/>',
  volume: '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6a1.4 1.4 0 0 1-1 .4H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="M16 9a5 5 0 0 1 0 6M19.4 18.4a9 9 0 0 0 0-12.8"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  chevD: '<path d="m6 9 6 6 6-6"/>',
  chevR: '<path d="m9 18 6-6-6-6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  checks: '<path d="M18 6 7 17l-5-5M22 10l-7.5 7.5L13 16"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  arrow: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  arrowUp: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  arrowDown: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  loader: '<path d="M21 12a9 9 0 1 1-6.22-8.56"/>',
  message: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  watch: '<path d="M10 7.75a.75.75 0 0 1 1.14-.64l3.67 2.25a.75.75 0 0 1 0 1.28l-3.67 2.25A.75.75 0 0 1 10 12.25z"/><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4M8 21h8"/>',
  pencil: '<path d="M21.17 6.81a1 1 0 0 0-3.98-3.98L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/>',
  shuffle: '<path d="m18 14 4 4-4 4M18 2l4 4-4 4"/><path d="M2 18h2a4 4 0 0 0 3.3-1.7l5.4-7.6A4 4 0 0 1 16 7h6M2 6h2a4 4 0 0 1 3.6 2.2M22 18h-6a4 4 0 0 1-3.3-1.8l-.4-.4"/>',
  undo: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  reply: '<path d="M9 17 4 12l5-5"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>',
  copy: '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  listChecks: '<path d="m3 17 2 2 4-4M3 7l2 2 4-4M13 6h8M13 12h8M13 18h8"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  at: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  messageDot: '<path d="M11.7 3H5a2 2 0 0 0-2 2v16l4-4h12a2 2 0 0 0 2-2v-2.7"/><circle cx="18" cy="6" r="3"/>',
  smilePlus: '<path d="M22 11v1a10 10 0 1 1-9-10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01M16 5h6M19 2v6"/>',
  forward: '<path d="m15 17 5-5-5-5"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
  pin: '<path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  pinOff: '<path d="M12 17v5M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89M2 2l20 20M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11"/>',
  volumeX: '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6a1.4 1.4 0 0 1-1 .4H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5zM22 9l-6 6M16 9l6 6"/>',
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  imagePlus: '<path d="M16 5h6M19 2v6M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/><circle cx="9" cy="9" r="2"/>',
  idCard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M16 10h2M16 14h2M6.17 15a3 3 0 0 1 5.66 0"/><circle cx="9" cy="11" r="2"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  zoomIn: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35M11 8v6M8 11h6"/>',
  zoomOut: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35M8 11h6"/>',
  chevL: '<path d="m15 18-6-6 6-6"/>',
  film: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M3 7.5h4M3 12h18M3 16.5h4M17 3v18M17 7.5h4M17 16.5h4"/>',
  fileText: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M10 9H8M16 13H8M16 17H8"/>',
};
function icon(name, cls = "") {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", `ico ${cls}`);
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = ICONS[name];
  return s;
}
// A brand's own logo (public/logos); icon() is for things that have none.
const logo = (name, cls = "ico-18") => el("img", { class: `logo ${cls}`, src: `/logos/${name}.svg`, alt: "", draggable: "false", onerror: (e) => e.target.replaceWith(icon("plug", cls)) });
function mark(cls = "") {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", `mark ${cls}`);
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = '<use href="#cf-mark"/>';
  return s;
}

// ---------- language ----------
let META = { brand: "Chatforce", company: "Chatforce", owner: "Owner" };
const L = window.I18N.en;
const tr = (v, args) => (typeof v === "function" ? v(args || {}) : v);
function label(id, text) {
  const n = $(`#${id}`);
  n.setAttribute("aria-label", text);
  n.dataset.tip = text;
}
function applyMeta(m) {
  META = { ...META, ...m };
  document.title = META.brand;
  $("#login-title").textContent = tr(L.login.title, { c: META.company });
  $("#pw-label").textContent = L.login.password;
  $("#login-btn").textContent = L.login.submit;
  label("nav-toggle", L.openNav);
  label("panel-toggle", L.panel);
  label("team-btn", L.ch.team);
  $("#sidebar").setAttribute("aria-label", L.nav);
  $("#popout").setAttribute("aria-label", L.profile);
  $("#q").placeholder = L.find;
  $("#q").setAttribute("aria-label", L.find);
}

// ---------- state ----------
const S = { st: null, stV: null, route: null, chKey: null, chV: null, ch: null, open: new Set(), pending: {}, firstPaint: true, folds: [], foldFor: null, q: "", newSince: null, newUntil: null, offline: false, hot: false, thinking: new Set(), thinkTimer: 0, reply: {}, holdUnread: null, focusComposer: false };
const store = {
  get(k, d) {
    try {
      return JSON.parse(localStorage.getItem(k)) ?? d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};
// What this browser prefers (Settings → Appearance, Chat, Notifications), kept in localStorage. settings.js applies it.
const PREF = { accent: "orange", text: "default", compact: false, motion: true, h24: true, enterSends: true, notify: !!window.chatforceDesktop, ...store.get("cf.prefs.v1", {}) };
S.ws = store.get("cf.ws.v1", "main"); // the workspace open in this browser
const isOwner = (key) => key === "owner" || key === "founder";
// Avatar backgrounds: bright and evenly spread, so teammates are told apart at a glance.
const HUES = ["#5b7cf0", "#e0a526", "#2f9e62", "#d9534f", "#9b6ae0", "#2aa6b8", "#e07a3f", "#d1609c"];
const seedOf = (key) => (isOwner(key) ? "owner" : String(key));
const defaultHue = (key) => {
  let h = 0;
  for (const c of seedOf(key)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
};
const lookOf = (key) => S.st?.avatars?.[seedOf(key)] ?? null;
const hueOf = (key) => lookOf(key)?.bg || defaultHue(key);
const member = (key) =>
  isOwner(key) ? { key: "owner", name: META.owner, role: L.ownerRole, agent: false } : (S.st?.members.find((m) => m.key === key) ?? { key, name: key === "manager" ? L.manager : key, role: "", agent: false });
const runningOf = (key) => (S.st?.running || []).filter((r) => r.agent === key);
function statusOf(m) {
  if (m.key === "manager") return { busy: "working", down: "idle" }[S.st?.commands?.manager?.state] ?? "online";
  if (isOwner(m.key)) return "online";
  if (runningOf(m.key).length) return "working";
  return "idle";
}

// ---------- unread (what is new since the owner last looked, kept in this browser) ----------
let SEEN = store.get("cf.seen.v1", null);
const seenAt = (k) => SEEN?.[k] ?? null;
const isUnread = (k, last) => !!last && !!SEEN && (!SEEN[k] || last > SEEN[k]);
function markSeen(k, at) {
  if (!at || !SEEN || (SEEN[k] && SEEN[k] >= at)) return false;
  SEEN[k] = at;
  store.set("cf.seen.v1", SEEN);
  return true;
}
const feedKey = (project) => (project ? `f:${project}` : "f:all");
const dmKey = (key) => `d:${key}`;
// The owner's line to the Manager, the same conversation as the Manager's channel on Discord.
const CMD = "c:commands";
const CMD_HREF = "#/commands";
// The Manager's session (busy, idle or down). The open conversation holds the newest copy.
const managerNow = () => (S.route?.view === "commands" && S.ch?.manager) || S.st?.commands?.manager || null;
const act = () => S.st?.activity ?? { all: null, projects: {}, dms: {} };
// On the very first visit everything counts as read, so the owner isn't greeted by a wall of unread markers.
function initSeen() {
  if (SEEN) return;
  const a = act();
  SEEN = { "f:all": a.all || new Date().toISOString() };
  for (const [p, at] of Object.entries(a.projects || {})) SEEN[feedKey(p)] = at;
  for (const [k, at] of Object.entries(a.dms || {})) if (at) SEEN[dmKey(k)] = at;
  store.set("cf.seen.v1", SEEN);
}
const projectUnread = (slug) => isUnread(feedKey(slug), act().projects?.[slug]);

// ---------- formatting (the browser's own time zone) ----------
const fmtTime = (d) => (isNaN(d) ? "" : new Intl.DateTimeFormat(L.locale, { hour: "2-digit", minute: "2-digit", hourCycle: PREF.h24 === false ? "h12" : "h23" }).format(d));
const dayKey = (d) => new Intl.DateTimeFormat("en-CA").format(d);
const isToday = (d) => dayKey(d) === dayKey(new Date());
const isYesterday = (d) => dayKey(d) === dayKey(new Date(Date.now() - 86_400_000));
// "Today at 19:47", "Yesterday at 19:47", then the full date.
function fmtWhen(at) {
  const d = new Date(at);
  if (isNaN(d)) return "";
  if (isToday(d)) return tr(L.todayAt, { t: fmtTime(d) });
  if (isYesterday(d)) return tr(L.yesterdayAt, { t: fmtTime(d) });
  return `${new Intl.DateTimeFormat(L.locale, { day: "2-digit", month: "2-digit", year: "numeric" }).format(d)} ${fmtTime(d)}`;
}
// Short form for the sidebar: the time today, "Yesterday", then a date.
function fmtShort(at) {
  const d = new Date(at);
  if (isNaN(d)) return "";
  if (isToday(d)) return fmtTime(d);
  if (isYesterday(d)) return L.yesterday;
  return new Intl.DateTimeFormat(L.locale, { day: "numeric", month: "short" }).format(d);
}
const fmtDay = (d) => new Intl.DateTimeFormat(L.locale, { day: "numeric", month: "long", year: "numeric" }).format(d);
function ago(at) {
  const s = Math.max(0, (Date.now() - new Date(at).getTime()) / 1000);
  if (s < 60) return L.ago.now;
  if (s < 3600) return tr(L.ago.m, { n: Math.floor(s / 60) });
  if (s < 86400) return tr(L.ago.h, { n: Math.floor(s / 3600) });
  return tr(L.ago.d, { n: Math.floor(s / 86400) });
}
const fileTime = (f) => String(f).slice(0, String(f).indexOf("__")).replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z/, "T$1:$2:$3.$4Z");
const fmtClock = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec) % 60).padStart(2, "0")}`;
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
  // \u0000 and \u0001 mark where code goes back in below, so the text itself can't have them.
  let s = esc(String(text ?? "").replace(/[\u0000\u0001]/g, ""));
  const blocks = [];
  s = s.replace(/```[\w-]*\n?([\s\S]*?)```/g, (_, c) => `\u0000${blocks.push(c) - 1}\u0000`);
  const inl = [];
  s = s.replace(/`([^`\n]+)`/g, (_, c) => `\u0001${inl.push(c) - 1}\u0001`);
  s = s
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/^( *)[-*] (?=\S)/gm, "$1• ")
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
const matches = (...parts) => {
  const q = S.q.trim().toLowerCase();
  return !q || parts.some((p) => String(p ?? "").toLowerCase().includes(q));
};

// ---------- avatars ----------
// Open Peeps faces (DiceBear, CC0), drawn in the browser from the member's key. A look picked in the avatar editor
// (public/avatar-editor.js) overrides it. Without the vendored renderer, initials stand in.
const PEEP = (() => {
  const d = window.DiceBear;
  if (!d) return null;
  const def = d.openPeeps;
  const names = (c) => Object.keys(def.components[c].variants);
  const tinted = (c) => names(c).filter((n) => JSON.stringify(def.components[c].variants[n]).includes('"headContrast"'));
  return {
    d,
    style: new d.Style(def),
    parts: { head: names("head"), expression: names("expression"), facialHair: names("facialHair"), accessories: names("accessories"), mask: names("mask") },
    colors: { skin: def.colors.skin.values, hair: def.colors.headContrast.values, clothing: def.colors.clothing.values, bg: HUES },
    hairTinted: new Set([...tinted("head"), ...tinted("facialHair")]),
  };
})();
const OPTIONAL_PARTS = ["facialHair", "accessories", "mask"];
function peepOptions(key, look) {
  const a = look || {};
  const o = { seed: seedOf(key) };
  if (PEEP.parts.head.includes(a.head)) o.headVariant = a.head;
  if (PEEP.parts.expression.includes(a.expression)) o.expressionVariant = a.expression;
  for (const c of OPTIONAL_PARTS) {
    if (a[c] === "none") o[`${c}Probability`] = 0;
    else if (PEEP.parts[c].includes(a[c])) (o[`${c}Variant`] = a[c]), (o[`${c}Probability`] = 100);
  }
  if (a.skin) o.skinColor = a.skin;
  if (a.hair) o.headContrastColor = a.hair;
  if (a.clothing) o.clothingColor = a.clothing;
  return o;
}
const peepCache = new Map();
function peepSrc(key, look) {
  const id = `${seedOf(key)}|${JSON.stringify(look || {})}`;
  let src = peepCache.get(id);
  if (!src) {
    src = new PEEP.d.Avatar(PEEP.style, peepOptions(key, look)).toDataUri();
    if (peepCache.size > 500) peepCache.clear();
    peepCache.set(id, src);
  }
  return src;
}
function face(key, look = lookOf(key)) {
  if (!PEEP) {
    const mg = monogram(member(key).name);
    return el("span", { class: mg.length > 2 ? "mg3" : null }, mg);
  }
  return el("span", { class: "av-img" }, el("img", { src: peepSrc(key, look), alt: "", draggable: "false", decoding: "async" }));
}
// Chatforce itself speaks with its mark, not with somebody's face.
const avatar = (key, size = 24) => key === "chatforce" ? el("span", { class: `av av-${size} av-mark`, "aria-hidden": "true" }, el("img", { src: "/favicon.svg", alt: "", draggable: "false" })) : el("span", { class: `av av-${size}`, "data-key": key, style: `--hue:${hueOf(key)}`, "aria-hidden": "true" }, face(key));
// The big avatar on a profile opens the avatar editor. Opened from a popout, focus returns to what opened the popout,
// since the popout itself closes.
let popAnchor = null;
const knownMember = (key) => isOwner(key) || !!S.st?.members.some((m) => m.key === key);
function editableAvatar(key, size) {
  if (!PEEP || !knownMember(key)) return avatar(key, size);
  return el(
    "button",
    {
      class: "av-edit",
      type: "button",
      "aria-label": tr(L.av.editFor, { name: member(key).name }),
      onclick: (e) => {
        e.stopPropagation();
        const from = e.currentTarget.closest("#popout") ? popAnchor : e.currentTarget;
        closePop();
        openAvatarEditor(key, from);
      },
    },
    avatar(key, size),
    el("span", { class: "av-edit-hint", "aria-hidden": "true" }, icon("pencil", "ico-18")),
  );
}
// `name` is for someone outside the team (a bot or person in the Manager's Discord channel): shown, never clickable.
const who = (key, name) =>
  name != null ? el("span", { class: "who ext" }, name) : el("span", { class: "who", "data-key": key, role: "button", tabindex: "0" }, member(key).name);

// ---------- api ----------
// Every request ends: with an answer, or with an error that says there was none.
async function api(path, opts) {
  const lost = () => {
    throw new Error(L.noAnswer);
  };
  const r = await fetch(path, { credentials: "same-origin", signal: AbortSignal.timeout(opts?.body instanceof FormData ? 120_000 : 30_000), ...opts }).catch(lost);
  if (r.status === 401) {
    const j = await r.json().catch(() => ({}));
    if (j.login === false) showSetup();
    else showLogin("");
    throw new Error("401");
  }
  const j = await r.json().catch(r.ok ? lost : () => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || tr(L.serverReplied, { status: r.status })), { status: r.status, data: j });
  return j;
}
function loginError(msg) {
  $("#login-err").textContent = msg || "";
  if (msg) $("#pw").setAttribute("aria-invalid", "true");
  else $("#pw").removeAttribute("aria-invalid");
}
function showLogin(msg) {
  if (settingsOpen()) (fmClose(true), hideSettings());
  $("#app").hidden = $("#setup").hidden = true;
  $("#login").hidden = false;
  loginError(msg);
  $("#pw").focus();
}
$("#pw").addEventListener("input", () => loginError(""));
$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("#login-btn");
  loginError("");
  if (!$("#pw").value) return void (loginError(L.login.empty), $("#pw").focus());
  btn.disabled = true;
  btn.textContent = L.login.checking;
  try {
    const r = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: $("#pw").value, desktop: !!window.chatforceDesktop }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || L.login.failed);
    $("#pw").value = "";
    $("#login").hidden = true;
    S.stV = S.chV = null;
    start();
  } catch (err) {
    loginError(err.message);
    $("#pw").select();
  } finally {
    btn.disabled = false;
    btn.textContent = L.login.submit;
  }
});
async function logout() {
  await fetch("/api/logout", { method: "POST" });
  location.hash = "";
  showLogin();
}

// ---------- the first visit: there is no password yet ----------
// The setup code is printed in the server's log at every start, so only whoever runs this server can finish this screen.
function showSetup() {
  $("#app").hidden = $("#login").hidden = true;
  const box = $("#setup");
  if (!box.hidden) return;
  const T = L.setup;
  const field = (key, props) => {
    const input = el("input", { id: `su-${key}`, "aria-describedby": `su-${key}-err`, ...props, oninput: () => say(key, "") });
    const err = el("p", { class: "login-err", id: `su-${key}-err`, role: "alert" });
    return { input, err };
  };
  const F = {
    code: field("code", { type: "text", class: "su-code", maxlength: 9, autocomplete: "one-time-code", autocapitalize: "characters", spellcheck: "false" }),
    password: field("password", { type: "password", autocomplete: "new-password" }),
    company: field("company", { type: "text", maxlength: 40, autocomplete: "organization" }),
    owner: field("owner", { type: "text", maxlength: 40, autocomplete: "name" }),
  };
  function say(key, text) {
    F[key].err.textContent = text;
    if (text) F[key].input.setAttribute("aria-invalid", "true");
    else F[key].input.removeAttribute("aria-invalid");
  }
  const eye = el("button", { class: "icon-btn su-eye", type: "button", "aria-label": T.show, onclick: () => {
    const p = F.password.input;
    p.type = p.type === "password" ? "text" : "password";
    eye.setAttribute("aria-label", p.type === "password" ? T.show : T.hide);
    fill(eye, icon(p.type === "password" ? "eye" : "eyeOff", "ico-16"));
  } }, icon("eye", "ico-16"));
  const submit = tr(T.submit, { b: META.brand });
  const go = el("button", { type: "submit" }, submit);
  const form = el(
    "form",
    { class: "login-card", novalidate: true, "aria-labelledby": "su-title" },
    el("p", { class: "login-mark" }, mark()),
    el("h1", { id: "su-title" }, tr(T.title, { b: META.brand })),
    el("div", { class: "su-label" }, el("label", { for: "su-code" }, T.code), el("button", { class: "su-cmd", type: "button", "data-tip": T.copy, "aria-label": `${T.copy}: ${T.command}`, onclick: () => copyText(T.command) }, el("code", {}, T.command), icon("copy", "ico-14"))),
    F.code.input,
    F.code.err,
    el("label", { for: "su-password" }, T.password),
    el("div", { class: "su-pw" }, F.password.input, eye),
    F.password.err,
    el("div", { class: "su-two" }, el("div", {}, el("label", { for: "su-company" }, T.company), F.company.input), el("div", {}, el("label", { for: "su-owner" }, T.owner), F.owner.input)),
    go,
  );
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(Object.entries(F).map(([k, x]) => [k, k === "password" ? x.input.value : x.input.value.trim()]));
    const bad = v.code.replace(/[^a-z0-9]/gi, "").length !== 8 ? ["code", T.codeEmpty] : v.password.length < 12 ? ["password", T.short] : null;
    if (bad) return say(...bad), F[bad[0]].input.focus();
    go.disabled = true;
    go.textContent = T.working;
    try {
      const r = await fetch("/api/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...v, desktop: !!window.chatforceDesktop }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 409) return (box.hidden = true), showLogin(j.error);
      if (!r.ok) throw Object.assign(new Error(j.error || L.login.failed), { field: j.field });
      box.hidden = true;
      fill(box);
      location.hash = HOME_HREF;
      applyMeta(await fetch("/api/meta").then((x) => x.json()).catch(() => ({})));
      start();
    } catch (err) {
      const k = F[err.field] ? err.field : "code";
      say(k, err.message);
      F[k].input.focus();
    } finally {
      go.disabled = false;
      go.textContent = submit;
    }
  });
  fill(box, form);
  box.hidden = false;
  F.code.input.focus();
}

// ---------- routing ----------
// #/ (a new order) · #/p/<slug>, #/p/<slug>/<panel tab>[/<what in it>], #/p/<slug>/run/<agent>/<file> · #/commands · #/dm/<key> ·
// #/team, #/team/list, #/team/activity, #/team/work · #/home/run/<agent>/<file> for work outside the projects.
// A message's link is its conversation's plus its id: #/p/slug/chat/<id>, #/team/activity/<id>, #/dm/key/<id>.
function parseRoute() {
  const p = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (p[0] === "p" && p[1]) {
    const at = { server: p[1], view: "chat" };
    if (p[2] === "run" && p[4]) return { ...at, tab: "work", run: { agent: p[3], file: p[4] } };
    if (p[2] && p[2] !== "chat") return { ...at, tab: p[2] === "logs" ? "work" : p[2], ...(p[3] ? { rest: p.slice(3) } : {}) };
    return { ...at, m: p[3] };
  }
  if (p[0] === "settings") return S.route || { server: "hq", view: "home" }; // settings.js draws it over the current view
  if (p[0] === "commands") return { server: "hq", view: "commands", m: p[1] };
  // #/home/… and #/hq/… are where the team's own places were once; links to them still work.
  const old = ["home", "hq"].includes(p[0]);
  if (p[0] === "dm" && p[1]) return { server: "dm", view: "dm", a: p[1], m: p[2] };
  if (old && p[1] === "dm" && p[2]) return { server: "dm", view: "dm", a: p[2] };
  if (old && ["run", "work"].includes(p[1]) && p[3]) return { server: "hq", view: "run", a: p[2], b: p[3] };
  if ((old || p[0] === "team") && p[1] === "activity") return { server: "hq", view: "activity", m: p[2] };
  if ((old && p[1] === "logs") || (p[0] === "team" && p[1] === "work")) return { server: "hq", view: "logs" };
  if (p[0] === "team" || p[0] === "dm") return { server: "dm", view: "team", mode: p[1] === "list" ? "list" : "graph" };
  return { server: "hq", view: "home" };
}
const HOME_HREF = "#/";
function href(server, view, a, b, c) {
  const at = (...xs) => `#/${xs.filter(Boolean).map(encodeURIComponent).join("/")}`;
  if (server === "dm") return view === "dm" && a ? at("dm", a) : at("team");
  if (server === "hq") return { home: HOME_HREF, commands: CMD_HREF, activity: at("team", "activity"), logs: at("team", "work") }[view] ?? at("home", view, a, b);
  return view === "chat" ? at("p", server) : at("p", server, view, a, b, c);
}
// A run of a project opens in the panel beside its chat; anything else has a page of its own.
const runHref = (x) => href(project(x.project) ? x.project : "hq", "run", x.agent, x.file);
// What the main column shows, by name. The panel can change without it.
function viewKey(r = S.route) {
  if (r.server === "dm") return r.view === "dm" ? `dm/${r.a}` : `team/${r.mode}`;
  return r.server === "hq" ? [r.view, r.a, r.b].filter(Boolean).join("/") : `p/${r.server}`;
}
window.addEventListener("hashchange", () => {
  // Settings is a layer over the current view: opening it, or closing it back to where you were, changes nothing below.
  if (/^#\/settings/.test(location.hash)) return;
  if (S.backFromSettings && S.backFromSettings === location.hash) return void (S.backFromSettings = null);
  S.backFromSettings = null;
  const was = S.route && viewKey();
  S.route = parseRoute();
  S.jumpTo = S.route.m || null;
  closePins();
  closeCtx(false);
  closePop();
  hideTip();
  closeJump(false);
  $(".app").classList.remove("nav-open");
  panelRoute();
  if (viewKey() === was) return renderAll(), jumpPending(), loadPanel();
  remember(location.hash);
  PANEL.full = false;
  S.chV = null;
  S.ch = null;
  S.hot = false;
  S.holdUnread = null;
  S.thinking = new Set();
  clearTimeout(S.thinkTimer);
  detachTools();
  closeFind(false);
  renderAll();
  if (runsKey() !== null && runsCache.key !== runsKey()) loadRuns().then(() => (renderPanel(), S.ch && paintChannel()));
  loadChannel();
  loadPanel();
});

// ---------- projects ----------
const allActive = () => (S.st?.projects || []).filter((p) => p.status === "active").sort((a, b) => String(b.created).localeCompare(String(a.created)));
// A workspace is a named group of projects; you look at one at a time. Everything else (the team, direct messages) is
// shared. Which one is open is this browser's own choice.
const spaces = () => S.st?.workspaces || [{ id: "main", name: META.company }];
const curSpace = () => spaces().find((w) => w.id === S.ws) || spaces()[0];
const spaceOf = (p) => p?.ws || "main";
const activeProjects = () => allActive().filter((p) => spaceOf(p) === curSpace().id);
function openSpace(id) {
  S.ws = id;
  store.set("cf.ws.v1", id);
  const open = project(S.route.server);
  if (open && spaceOf(open) !== id) location.hash = HOME_HREF;
  else renderAll();
}
// Opening a project that lives in another workspace (a link, a search, a notification) takes you there.
function followSpace() {
  if (S.spaceFor === location.hash) return;
  S.spaceFor = location.hash;
  const p = project(S.route.server);
  if (!p || spaceOf(p) === curSpace().id) return;
  S.ws = spaceOf(p);
  store.set("cf.ws.v1", S.ws);
}
const project = (slug) => (S.st?.projects || []).find((x) => x.slug === slug);
const projectName = (slug) => project(slug)?.name ?? slug;
const liveIn = (slug) => (S.st?.running || []).filter((x) => x.project === slug).sort((a, b) => sinceMs(a.since) - sinceMs(b.since)); // in the order they started
// A project's recent runs: its chat shows them where they ended, its panel lists them.
let runsCache = { key: null, v: null, data: [] };
const runsKey = () => (S.route.server === "hq" || S.route.server === "dm" ? null : S.route.server);
const runsOf = (slug) => (runsCache.key === slug ? runsCache.data : []);
async function loadRuns() {
  const key = runsKey();
  if (key === null) return;
  try {
    const j = await api(`/api/runs?project=${encodeURIComponent(key)}&v=${runsCache.key === key ? encodeURIComponent(runsCache.v || "") : ""}`);
    if (!j.same || runsCache.key !== key) runsCache = { key, v: j.v, data: j.data ?? runsCache.data };
  } catch {}
}

// ---------- sidebar ----------
// The workspace, search and a new order; the projects, each with who is at work in it; direct messages; and at the foot
// Settings, the team and what the app itself has to say. A row never changes its height, and projects keep their order.
const unreadDot = () => el("i", { class: "dot", role: "img", "aria-label": L.unread });
const sideRow = (to, { on, unread, cls = "", ...data }, ...kids) => el("a", { class: `ch ${cls} ${on ? "on" : ""} ${unread && !on ? "unread" : ""}`, href: to, "aria-current": on ? "page" : null, ...data }, kids);
// Who is at work, at most three faces, and what they are doing: the step itself for one, how many for more.
function workersLine(runs) {
  const keys = [...new Set(runs.map((x) => x.agent))];
  return [el("span", { class: "faces" }, keys.slice(0, 3).map((k) => avatar(k, 16))), shimmer(keys.length === 1 ? stepPhrase(runs[0].step) : tr(L.nWorking, { n: keys.length }))];
}
function doneLine(p) {
  const all = Object.values(p.counts).reduce((a, b) => a + b, 0);
  return el("span", {}, all ? tr(L.nDone, { n: p.counts.done || 0, all }) : L.emptyBoard);
}
function projectRow(p) {
  const on = S.route.server === p.slug;
  const unread = projectUnread(p.slug);
  const last = act().projects?.[p.slug];
  const here = liveIn(p.slug);
  return sideRow(
    href(p.slug, "chat"),
    { on, unread, cls: "proj", "data-chan": p.slug },
    el("span", { class: "ch-top" }, el("span", { class: "ch-name" }, p.name), unread && !on ? unreadDot() : last ? el("span", { class: "ch-time" }, fmtShort(last)) : null),
    el("span", { class: "ch-sub" }, here.length ? workersLine(here) : doneLine(p), asksHere({ project: p.slug }).length ? el("span", { class: "warn" }, L.ask.needs) : p.counts.blocked ? el("span", { class: "warn" }, tr(L.nBlocked, { n: p.counts.blocked })) : null),
  );
}
const personRow = (to, key, { on, unread, live, cls = "", ...data }) =>
  sideRow(to, { on, unread, cls: `dm ${cls}`, "data-key": key, ...data }, avatar(key, 20), el("span", { class: "ch-name" }, member(key).name), asksHere({ key }).length ? el("span", { class: "warn" }, L.ask.needs) : live ? shimmer(L.status.working, "ch-live") : unread && !on ? unreadDot() : null);
// Closing a direct message hides it until the agent writes again.
let closedDMs = store.get("cf.closed-dms.v1", {});
function closeDM(key) {
  closedDMs = { ...closedDMs, [key]: new Date().toISOString() };
  store.set("cf.closed-dms.v1", closedDMs);
  if (S.route.server === "dm" && S.route.a === key) location.hash = HOME_HREF;
  else renderSidebar();
}
// Who can be messaged from the web: the agents, in team.json order.
const dmMembers = () => S.st.members.filter((m) => m.agent && !m.gone);
function dmRows() {
  const r = S.route;
  const last = act().dms || {};
  const open = (k) => r.view === "dm" && r.a === k;
  const shut = (k) => closedDMs[k] && (!last[k] || closedDMs[k] >= last[k]);
  const list = dmMembers()
    .filter((m) => (last[m.key] && !shut(m.key)) || open(m.key) || S.pending[m.key]?.length || asksHere({ key: m.key }).some((a) => !a.project))
    .sort((x, y) => String(last[y.key] || "~").localeCompare(String(last[x.key] || "~")));
  return [
    S.st.commands ? personRow(CMD_HREF, "manager", { on: r.view === "commands", unread: isUnread(CMD, act().commands), live: managerNow()?.state === "busy", cls: "mgr" }) : null,
    list.map((m) => personRow(href("dm", "dm", m.key), m.key, { on: open(m.key), unread: isUnread(dmKey(m.key), last[m.key]), live: runningOf(m.key).length > 0 })),
  ];
}
const sideOpen = new Set(store.get("cf.open.v1", []));
function renderSidebar() {
  const r = S.route;
  const ws = curSpace();
  const ps = activeProjects();
  const listed = new Set(allActive().map((p) => p.slug));
  const closed = S.st.projects.filter((p) => p.status !== "active" && spaceOf(p) === ws.id);
  const elsewhere = (S.st.running || []).filter((x) => !listed.has(x.project)); // general chores, closed projects
  const showClosed = sideOpen.has("closed") || closed.some((p) => p.slug === r.server);
  patchKids($("#side-top"), [el("button", { type: "button", class: "ws-btn", "aria-haspopup": "menu", onclick: (e) => openSpaceMenu(e.currentTarget) }, mark(), el("span", {}, ws.name), icon("chevD", "ico-14"))]);
  patchKids($("#side-acts"), [
    el("button", { type: "button", class: "find-btn", "aria-haspopup": "dialog", "aria-keyshortcuts": IS_MAC ? "Meta+K" : "Control+K", onclick: (e) => openJump("", e.currentTarget) }, icon("search"), el("span", {}, L.search), el("kbd", {}, IS_MAC ? "⌘K" : "Ctrl K")),
    el("a", { class: `icon-btn ${r.view === "home" ? "on" : ""}`, href: HOME_HREF, "aria-label": L.newOrder, "data-tip": L.newOrder }, icon("compose")),
  ]);
  patchKids($("#channels"), [
    ps.map(projectRow),
    !ps.length && ws.id !== "main" ? el("button", { class: "ch add", type: "button", onclick: () => editSpace(ws) }, icon("plus"), el("span", { class: "ch-name" }, L.ws.addProjects)) : null,
    elsewhere.length ? sideRow(href("hq", "logs"), { on: r.view === "logs" || r.view === "run", cls: "proj" }, el("span", { class: "ch-top" }, el("span", { class: "ch-name" }, L.otherWork)), el("span", { class: "ch-sub" }, workersLine(elsewhere))) : null,
    el("div", { class: "side-h" }, el("h2", {}, L.dms), el("button", { class: "icon-btn", type: "button", "data-tip": L.newMessage, "aria-label": L.newMessage, onclick: (e) => openJump("@", e.currentTarget) }, icon("plus"))),
    dmRows(),
    closed.length
      ? [
          el("button", { class: "side-h", type: "button", "aria-expanded": showClosed ? "true" : "false", onclick: () => (sideOpen.has("closed") ? sideOpen.delete("closed") : sideOpen.add("closed"), store.set("cf.open.v1", [...sideOpen]), renderSidebar()) }, el("span", {}, tr(L.nClosed, { n: closed.length })), icon("chevR", "ico-12 chev")),
          showClosed ? closed.map((p) => sideRow(href(p.slug, "chat"), { on: r.server === p.slug, cls: "past", "data-chan": p.slug }, el("span", { class: "ch-name" }, p.name))) : null,
        ]
      : null,
  ]);
  $("#team-btn").classList.toggle("on", r.view === "team" || r.view === "activity" || r.view === "logs");
  fill($("#tb-status"), S.offline ? L.reconnecting : null);
  desktopBadge();
}
function markAllRead() {
  const a = act();
  markSeen("f:all", a.all);
  if (a.commands) markSeen(CMD, a.commands);
  for (const [p, at] of Object.entries(a.projects || {})) markSeen(feedKey(p), at);
  for (const [k, at] of Object.entries(a.dms || {})) markSeen(dmKey(k), at);
  renderSidebar();
}
// The workspaces of this server, and, when there are more, the other environments (see ENV in home.js).
function openSpaceMenu(btn) {
  const now = curSpace();
  const envs = envList();
  const unread = (w) => w.id !== now.id && allActive().some((p) => spaceOf(p) === w.id && projectUnread(p.slug));
  menuAt(
    btn,
    [
      envs.length > 1 ? { head: envs.find((x) => x.here)?.name ?? META.brand } : null,
      ...spaces().map((w) => ({ label: w.name, on: w.id === now.id, dot: unread(w), run: () => openSpace(w.id) })),
      SEP,
      { label: L.ws.add, icon: "plus", run: () => editSpace(null) },
      { label: L.ws.edit, icon: "pencil", run: () => editSpace(now) },
      { label: L.markAllRead, icon: "checks", run: markAllRead },
      SEP,
      ...envs.filter((x) => !x.here).map((x) => ({ label: x.name, icon: "server", run: x.open })),
      ENV?.add ? { label: L.addEnvironment, icon: "plus", run: ENV.add } : null,
    ],
    now.name,
  );
}

// ---------- header: where you are (a click shows what can be done with it), and the Team page's views ----------
const tabLink = (to, text, on) => el("a", { class: "tab", href: to, "aria-current": on ? "page" : null }, text);
const isTeamPage = (r = S.route) => r.view === "team" || r.view === "activity" || r.view === "logs";
function renderTopbar() {
  const r = S.route;
  const named = (lead, name) => el("button", { class: "title-btn", type: "button", "aria-haspopup": "menu", onclick: (e) => menuAt(e.currentTarget, titleItems(), name) }, lead, el("span", {}, name), icon("chevD", "ico-14"));
  let title = null;
  let tabs = null;
  if (isTeamPage()) {
    title = named(null, L.ch.team);
    tabs = [
      tabLink("#/team", L.graph.tab, r.mode === "graph"),
      tabLink("#/team/list", L.graph.list, r.mode === "list"),
      tabLink(href("hq", "activity"), L.ch.activity, r.view === "activity"),
      tabLink(href("hq", "logs"), L.tabs.work, r.view === "logs"),
      S.st.agent?.team ? el("a", { class: "tab hire", href: "#/settings/team", onclick: () => (SET.then = () => openCatalog("roles")) }, icon("plus", "ico-14"), L.graph.hire) : null,
    ];
  } else if (r.view === "dm") title = named(avatar(r.a, 24), member(r.a).name);
  else if (r.view === "commands") title = named(avatar("manager", 24), member("manager").name);
  else if (r.view === "run") title = [el("a", { class: "icon-btn", href: href("hq", "logs"), "aria-label": L.tabs.work, "data-tip": L.tabs.work }, icon("chevL", "ico-18")), avatar(r.a, 24), el("span", {}, member(r.a).name), el("span", { class: "title-at" }, fmtWhen(fileTime(r.b)))];
  else if (r.view === "chat") title = named(null, projectName(r.server));
  patchKids($("#topbar-title"), [title]);
  patchKids($("#topbar-tabs"), [tabs]);
  $("#topbar-tabs").hidden = !tabs;
}
function titleItems() {
  const r = S.route;
  const about = r.view === "dm" ? r.a : r.view === "commands" ? "manager" : null;
  return [
    seenKeyOfRoute() ? { label: L.pins.title, icon: "pin", run: openPins } : null,
    { label: L.find, icon: "search", run: openFind },
    SEP,
    about && PEEP && knownMember(about) ? { label: L.act.changeAvatar, icon: "pencil", run: () => openAvatarEditor(about, $(".title-btn")) } : null,
    ...linkItems(location.hash),
  ];
}
function renderAll() {
  if (!S.st) return;
  followSpace();
  renderSidebar();
  renderTopbar();
  renderPanel();
}

// ---------- jump to: Ctrl/Cmd+K, Search, or "+" next to direct messages ----------
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);
let recent = store.get("cf.recent.v1", []);
function remember(hash) {
  if (!hash || hash === "#") return;
  recent = [hash, ...recent.filter((h) => h !== hash)].slice(0, 6);
  store.set("cf.recent.v1", recent);
}
function jumpItems() {
  const ico = (name) => () => icon(name, "ico-18");
  const face = (key) => () => avatar(key, 20);
  const places = [
    S.st.commands ? { kind: "person", to: CMD_HREF, draft: CMD, name: member("manager").name, lead: face("manager") } : null,
    ...allActive().map((p) => ({ kind: "channel", to: href(p.slug, "chat"), draft: chanKey(p.slug), name: p.name, sub: p.slug === p.name.toLowerCase().replace(/\s+/g, "-") ? "" : p.slug, lead: ico("folder") })),
    { kind: "place", to: href("hq", "activity"), draft: chanKey(null), name: L.ch.activity, sub: L.ch.team, lead: ico("chat") },
    ...dmMembers().map((m) => ({ kind: "person", to: href("dm", "dm", m.key), draft: dmKey(m.key), name: m.name, lead: face(m.key) })),
  ].filter(Boolean);
  if (J.mode?.forward) return places;
  return [
    { kind: "place", to: HOME_HREF, name: L.newOrder, lead: ico("compose") },
    { kind: "place", to: href("dm", "team"), name: L.ch.team, lead: ico("users") },
    { kind: "place", to: href("hq", "logs"), name: L.tabs.work, sub: L.ch.team, lead: ico("listChecks") },
    ...places,
    ...(S.st.running || []).map((x) => ({ kind: "person", to: runHref(x), name: member(x.agent).name, sub: x.project === "general" ? "" : projectName(x.project), live: true, lead: face(x.agent) })),
  ];
}
function jumpScore(it, q) {
  const n = it.name.toLowerCase();
  if (n === q) return 100;
  if (n.startsWith(q)) return 80;
  if (n.split(/[\s\-—_]+/).some((w) => w.startsWith(q))) return 60;
  if (n.includes(q)) return 40;
  if ((it.sub || "").toLowerCase().includes(q)) return 20;
  return 0;
}
const J = { open: false, sel: 0, list: [], from: null, mode: null };
function jumpResults(raw) {
  const all = jumpItems();
  let q = raw.trim().toLowerCase();
  let pool = all;
  if (q.startsWith("@")) (pool = all.filter((x) => x.kind === "person")), (q = q.slice(1).trim());
  else if (q.startsWith("#")) (pool = all.filter((x) => x.kind === "channel")), (q = q.slice(1).trim());
  if (!q) {
    if (raw.trim() || J.mode) return [{ head: null, items: pool }];
    const seen = recent.map((h) => all.find((x) => x.to === h)).filter(Boolean);
    return seen.length ? [{ head: L.jump.recent, items: seen }] : [{ head: null, items: all.filter((x) => !x.live) }];
  }
  const hits = pool
    .map((x, i) => ({ x, s: jumpScore(x, q), i }))
    .filter((h) => h.s)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, 12)
    .map((h) => h.x);
  return [{ head: null, items: hits }];
}
function paintJump() {
  const box = $("#jump");
  const input = box.querySelector("input");
  const groups = jumpResults(input.value);
  J.list = groups.flatMap((g) => g.items);
  J.sel = Math.max(0, Math.min(J.sel, J.list.length - 1));
  let i = 0;
  const rows = groups.map((g) => [
    g.head ? el("p", { class: "jump-h", role: "presentation" }, g.head) : null,
    g.items.map((it) => {
      const n = i++;
      return el(
        "a",
        {
          class: "jump-row",
          id: `jump-o-${n}`,
          role: "option",
          href: it.to,
          tabindex: "-1",
          "aria-selected": n === J.sel ? "true" : "false",
          onmousemove: () => n !== J.sel && ((J.sel = n), markJump()),
          onclick: (e) => {
            if (J.mode) e.preventDefault();
            pickJump(it);
          },
        },
        el("span", { class: "jump-lead" }, it.lead()),
        el("span", { class: "jump-name" }, it.name),
        it.live ? shimmer(L.status.working, "jump-live") : null,
        it.sub ? el("span", { class: "jump-sub" }, it.sub) : null,
      );
    }),
  ]);
  fill(box.querySelector(".jump-list"), J.list.length ? rows : el("p", { class: "jump-none" }, tr(L.jump.none, { q: input.value.trim() })));
  markJump();
}
function markJump() {
  const box = $("#jump");
  box.querySelectorAll(".jump-row").forEach((n, k) => n.setAttribute("aria-selected", k === J.sel ? "true" : "false"));
  const cur = box.querySelector(`#jump-o-${J.sel}`);
  box.querySelector("input").setAttribute("aria-activedescendant", cur ? cur.id : "");
  cur?.scrollIntoView({ block: "nearest" });
}
// Going somewhere, or, forwarding a message, starting it there.
function pickJump(it, nav = false) {
  const mode = J.mode;
  closeJump(false);
  if (mode?.forward) forwardTo(mode.forward, it);
  else if (nav) location.hash = it.to;
}
function openJump(prefix = "", from = document.activeElement, mode = null) {
  if (J.open || avatarEditorOpen()) return;
  J.mode = mode;
  closePop();
  $(".app").classList.remove("nav-open");
  J.open = true;
  J.sel = 0;
  J.from = from;
  const input = el("input", { class: "jump-input", type: "text", role: "combobox", "aria-expanded": "true", "aria-controls": "jump-list", "aria-autocomplete": "list", "aria-label": mode ? L.act.forwardTo : L.jump.title, placeholder: mode ? L.act.forwardTo : L.jump.placeholder, autocomplete: "off", spellcheck: "false", value: prefix });
  input.addEventListener("input", () => ((J.sel = 0), paintJump()));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (J.list.length) (J.sel = (J.sel + (e.key === "ArrowDown" ? 1 : -1) + J.list.length) % J.list.length), markJump();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const it = J.list[J.sel];
      if (it) pickJump(it, true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeJump();
    } else if (e.key === "Tab") e.preventDefault();
  });
  const box = $("#jump");
  fill(box, el("div", { class: "jump", role: "dialog", "aria-modal": "true", "aria-label": L.jump.title }, input, el("div", { class: "jump-list", id: "jump-list", role: "listbox", "aria-label": L.jump.title })));
  box.hidden = false;
  paintJump();
  input.focus();
  input.setSelectionRange(prefix.length, prefix.length);
}
function closeJump(restore = true) {
  if (!J.open) return;
  J.open = false;
  J.mode = null;
  $("#jump").hidden = true;
  fill($("#jump"));
  if (restore && J.from?.isConnected) J.from.focus();
}
$("#jump").addEventListener("mousedown", (e) => e.target === e.currentTarget && closeJump());
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k" && !$("#app").hidden && !document.body.classList.contains("set-on")) {
    e.preventDefault();
    J.open ? closeJump() : openJump();
  }
});

// ---------- channel views ----------
const chEl = () => $("#channel");
// Rows that land while a channel is open animate in once; everything present on the first paint stays still.
const ARR = { key: null, ids: new Set(), ready: false };
function arrived(id) {
  if (ARR.key !== S.chKey) Object.assign(ARR, { key: S.chKey, ids: new Set(), ready: false });
  const fresh = ARR.ready && !ARR.ids.has(id);
  ARR.ids.add(id);
  return fresh;
}
// Repainting keeps what hasn't changed. A view is rebuilt as new nodes, then compared with what is on screen child by
// child: a row that reads the same stays (with its decoded avatar, its running animations, its hover state) and only
// rows that changed are swapped in. Polling a busy channel every 0.7 s then costs a row or two, not the whole list.
const STRIP = /animation-delay:\s*[^;"]*;?\s?|\s(?:arrive|enter|calm|flash|grow)(?=[\s"])/g;
const TICKS = /(class="elapsed"[^>]*>)[^<]*/g; // counts up by itself
const sigOf = (n) => (n.nodeType === 1 ? n.outerHTML : n.nodeType === 3 ? `#${n.data}` : "").replace(STRIP, "").replace(TICKS, "$1");
const isStreaming = (n) => n.nodeType === 1 && (n.classList.contains("streaming") || !!n.querySelector(".streaming"));
function patchKids(parent, kids) {
  const want = kids.flat(Infinity).filter((x) => x != null && x !== false).map((x) => (x instanceof Node ? x : document.createTextNode(String(x))));
  const pool = new Map();
  for (const o of parent.childNodes) {
    if (want.includes(o) || isStreaming(o)) continue;
    const k = sigOf(o);
    if (!pool.has(k)) pool.set(k, []);
    pool.get(k).push(o);
  }
  // A reply still typing out is always the new node: its reveal writes into that one.
  const final = want.map((n) => (n.parentNode === parent || isStreaming(n) ? n : (pool.get(sigOf(n))?.shift() ?? n)));
  const keep = new Set(final);
  for (const o of [...parent.childNodes]) if (!keep.has(o)) o.remove();
  let cur = parent.firstChild;
  for (const n of final) {
    if (n === cur) cur = cur.nextSibling;
    else parent.insertBefore(n, cur);
  }
}
// The channel's own containers (the scroller, the composer's place, a list) stay while the same view repaints, and are
// filled in place: nothing on screen leaves the page only to come back, so the caret and an open log stay as they are.
const part = (cls, ...kids) => ({ cls, kids });
function patchView(...parts) {
  const ch = chEl();
  const old = [...ch.children];
  const fits = ch.dataset.view === S.chKey && old.length === parts.length && parts.every((p, i) => old[i].className.replace(/\s?enter\b/, "") === p.cls);
  const tools = TOOLS.row;
  TOOLS.node.remove();
  PRECOPY.remove();
  if (!fits) {
    fill(ch, parts.map((p) => el("div", { class: p.cls }, p.kids)));
    ch.dataset.view = S.chKey;
  } else parts.forEach((p, i) => patchKids(old[i], p.kids));
  if (tools?.isConnected) tools.append(TOOLS.node);
  else TOOLS.row = null;
}
function keepScroll(build) {
  const old = chEl().querySelector(".scroller, .page");
  const atBottom = !old || fromEnd(old) < 80 || performance.now() < END.until;
  const top = old?.scrollTop ?? 0;
  const ta = chEl().querySelector("textarea");
  const draft = ta?.value;
  const focused = ta && document.activeElement === ta;
  const sel = ta ? [ta.selectionStart, ta.selectionEnd] : null;
  build();
  if (S.enter) chEl().firstElementChild?.classList.add("enter"), (S.enter = false);
  if (ARR.key !== S.chKey) Object.assign(ARR, { key: S.chKey, ids: new Set() });
  ARR.ready = true;
  const sc = chEl().querySelector(".scroller");
  if (sc) sc.scrollTop = atBottom || S.firstPaint ? sc.scrollHeight : top;
  const li = chEl().querySelector(".page");
  if (li && !S.firstPaint) li.scrollTop = top;
  // Another view, or the composer's first paint: what was being typed comes along.
  const nta = chEl().querySelector("textarea");
  if (nta && nta !== ta && draft != null) {
    nta.value = draft;
    autosize(nta);
  }
  if (nta && focused) {
    nta.focus({ preventScroll: true });
    if (nta === ta) nta.setSelectionRange(...sel);
  }
  // "Ask … about #98" from a task opens the chat with the question started.
  if (nta && S.focusComposer) {
    S.focusComposer = false;
    nta.focus({ preventScroll: true });
    nta.setSelectionRange(nta.value.length, nta.value.length);
    autosize(nta);
  }
  if (TIP.on && !TIP.on.isConnected) hideTip();
  S.firstPaint = false;
  paintEnd();
}

// ---------- back to the present: scrolled up, a button over the composer takes you to the latest message ----------
// It also counts the messages that have landed below since you left the end.
const END = { key: null, mark: 0, until: 0, raf: 0, node: el("button", { type: "button", class: "to-end", hidden: true, onclick: () => toEnd() }, icon("arrowDown", "ico-14"), el("span", {})) };
const fromEnd = (sc) => sc.scrollHeight - sc.scrollTop - sc.clientHeight;
const rowAt = (row) => Date.parse(row.querySelector("time")?.dateTime ?? "") || 0;
function newestAt(sc) {
  const rows = sc.querySelectorAll(".msg");
  for (let i = rows.length - 1; i >= 0; i--) if (rowAt(rows[i])) return rowAt(rows[i]);
  return 0;
}
function landedBelow(sc) {
  const rows = sc.querySelectorAll(".msg");
  let n = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const t = rowAt(rows[i]);
    if (!t) continue;
    if (t <= END.mark) break;
    n++;
  }
  return n;
}
function paintEnd() {
  END.raf = 0;
  const sc = chEl().querySelector(".scroller");
  if (END.key !== S.chKey) Object.assign(END, { key: S.chKey, mark: 0, until: 0 });
  if (!sc || !END.node.isConnected) return;
  const dist = fromEnd(sc);
  if (dist < 80 || !END.mark) END.mark = newestAt(sc);
  const n = dist < 80 ? 0 : landedBelow(sc);
  END.node.hidden = !(dist > 320 || n > 0);
  END.node.lastChild.textContent = n ? tr(L.toEnd.landed, { n }) : L.toEnd.latest;
  END.node.classList.toggle("landed", n > 0);
}
function toEnd(glide = !RM.matches) {
  const sc = chEl().querySelector(".scroller");
  if (!sc) return;
  // From far back, skip to the last two screens first: the glide covers those, not the whole history.
  if (glide && fromEnd(sc) > sc.clientHeight * 2) sc.scrollTop = sc.scrollHeight - sc.clientHeight * 2;
  END.until = glide ? performance.now() + 900 : 0;
  sc.scrollTo({ top: sc.scrollHeight, behavior: glide ? "smooth" : "auto" });
}
chEl().addEventListener("scroll", (e) => e.target.classList?.contains("scroller") && !END.raf && (END.raf = requestAnimationFrame(paintEnd)), { capture: true, passive: true });
// Text on its own in the middle: nothing here yet, nothing found, or why it can't be shown.
const nothing = (title, more) => el("div", { class: "empty" }, el("b", {}, title), more ?? null);
const noResults = () => nothing(tr(L.noResults, { q: S.q.trim() }));
function dayRow(at, last) {
  const d = new Date(at);
  if (isNaN(d)) return [null, last];
  const k = dayKey(d);
  return k === last ? [null, last] : [el("div", { class: "day", role: "separator" }, isToday(d) ? L.today : isYesterday(d) ? L.yesterday : fmtDay(d)), k];
}
const fullDate = (at) => {
  const d = new Date(at);
  return isNaN(d) ? "" : new Intl.DateTimeFormat(L.locale, { dateStyle: "full", timeStyle: "short" }).format(d);
};
const stamp = (at, cls = "stamp") => (at && !isNaN(new Date(at)) ? el("time", { class: cls, datetime: at, "data-tip": fullDate(at) }, fmtTime(new Date(at))) : null);
const skeleton = () =>
  el(
    "div",
    { class: "skel", "aria-label": L.loading },
    [
      [62, 84],
      [48, 70, 36],
      [56, 90],
    ].map((ws) => el("div", { class: "skel-row" }, el("i"), el("div", {}, ws.map((w) => el("i", { style: `width:${w}%` }))))),
  );
// A message. A teammate's starts with their face and name, then follows plain text on the page; the owner's is a bubble on
// the right, which needs neither. The time shows on hover. `to` says who it is for, `ref` what it answers. `data` (who
// sent it, what it says, whether it can be answered) feeds the hover toolbar and the right-click menu.
const MSGDATA = new WeakMap();
function msgRow({ key, at, head, extra, body, cls = "", id, fresh, ref, data, name, ext, to }) {
  const own = isOwner(key);
  const full = head || !!ref;
  const n = el(
    "div",
    { class: `msg ${own ? "own" : ""} ${full ? "head" : to ? "turn" : ""} ${cls} ${(fresh ?? (id != null && arrived(id))) ? "arrive" : ""}` },
    full && !own ? avatar(key, 24) : null,
    (full && !own) || to ? el("div", { class: "meta" }, own || !full ? null : who(key, name), to, extra, own ? null : stamp(at)) : null,
    ref || null,
    own ? el("div", { class: "line" }, stamp(at, "hover-time"), to ? null : extra, el("div", { class: "say" }, body)) : [full || to ? null : stamp(at, "hover-time"), body],
    data?.sid || ext?.length ? reactBar(data?.sid, ext) : null,
  );
  if (data) MSGDATA.set(n, { key, at, ...data });
  return n;
}
// "→ Designer", after the name of whoever wrote it.
const sentTo = (keys, wake) => (keys.length ? el("span", { class: "to", "data-tip": wake ? tr(L.wokeUp, { name: keys.map((k) => member(k).name).join(", ") }) : null }, icon("arrow", "ico-12"), keys.map((k) => who(k))) : null);
const sysRow = (text) => el("p", { class: "sys" }, text);
const newLine = () => el("div", { class: "new-line", role: "separator" }, el("span", {}, L.newTag));
const GROUP_MS = 7 * 60_000;
// The New line marks what arrived while you were away. What lands while you watch, or after you write, is already read.
const isNew = (e) => !S.q && !!S.newSince && e.at > S.newSince && (!S.newUntil || e.at <= S.newUntil);
function freezeNew(list) {
  if (S.firstPaint) S.newUntil = list[list.length - 1]?.at ?? new Date().toISOString();
}
const CLIP = 139; // _edges.jsonl cuts text at 140 characters

// ---------- files in messages ----------
// Images first (one at its own shape, several as a mosaic), then players for sound and video, then a card for anything
// else that downloads under the name it was sent with. A message still uploading shows its progress
// instead; once up, its files show from this browser until the bridge has them.
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
const AUDIO = /\.(ogg|oga|opus|mp3|m4a|wav)$/i;
const VIDEO = /\.(mp4|webm|mov)$/i;
const TEXTISH = /\.(txt|md|csv|json|log|ya?ml|xml|html?|css|js|ts|py|sh)$/i;
const fileUrl = (f) => f.url ?? `/api/file/${encodeURIComponent(f.file)}`;
// A name with half an emoji in it can't be part of an address; the file then keeps the name it is stored under.
const saveUrl = (f) => {
  if (f.url) return f.url;
  try {
    return `${fileUrl(f)}?name=${encodeURIComponent(f.name || f.file)}`;
  } catch {
    return fileUrl(f);
  }
};
const kindOfFile = (f) => {
  if (f.kind) return f.kind;
  if (f.type && f.type !== "file") return f.type;
  const n = f.file || f.name || "";
  return IMAGE.test(n) ? "image" : AUDIO.test(n) ? "audio" : VIDEO.test(n) ? "video" : "file";
};
function fmtSize(n) {
  if (!(n > 0)) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`;
}
// `who` ({ key, name?, at }) goes with each image, so the viewer can say who sent it and when.
function imageTile(f, who) {
  const img = el("img", { src: fileUrl(f), alt: f.name || "", loading: "lazy", decoding: "async", draggable: "false" });
  // An image that loads late grows the channel; stay at the bottom if that is where the reader was.
  img.addEventListener("load", () => {
    const sc = img.closest(".scroller");
    if (sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight - img.offsetHeight < 80) sc.scrollTop = sc.scrollHeight;
  });
  return el(
    "a",
    { class: "attach-img", href: fileUrl(f), target: "_blank", rel: "noopener", "data-view": "", "data-fname": f.name || "", "data-key": who?.key ?? "", "data-who": who?.name ?? "", "data-at": who?.at ?? "", "aria-label": f.name || L.commands.kind.image },
    img,
  );
}
function fileCard(f, kind) {
  const ic = icon(kind === "video" ? "film" : kind === "audio" ? "music" : TEXTISH.test(f.name || f.file || "") ? "fileText" : "file", "ico-28 af-ico");
  const size = fmtSize(f.size);
  const meta = el("span", { class: "af-meta" }, el("span", { class: "af-name" }, f.name || f.file), size ? el("span", { class: "af-size" }, size) : null);
  if (!f.file && !f.url) return el("div", { class: "attach-file gone", "data-tip": f.big ? L.commands.fileBig : L.commands.fileGone }, ic, meta);
  return el("a", { class: "attach-file", href: saveUrl(f), download: f.name || "", "data-tip": L.upload.download }, ic, meta, icon("download", "ico-20 af-dl"));
}
function soundView(f) {
  const voice = /^voice-message/.test(f.name || "");
  return el(
    "div",
    { class: "attach-audio" },
    el("span", { class: "aa-head" }, icon(voice ? "mic" : "music", "ico-16"), el("span", {}, voice ? L.commands.voice : f.name || f.file), f.dur ? el("span", { class: "aa-dur" }, fmtClock(f.dur)) : null),
    el("audio", { controls: true, preload: "none", src: fileUrl(f) }),
  );
}
function filesView(files, who) {
  if (!files?.length) return null;
  const list = files.map((f) => ({ f, kind: kindOfFile(f), here: !!(f.file || f.url) }));
  const imgs = list.filter((x) => x.kind === "image" && x.here);
  // Then video, sound, and the rest; what isn't here any more shows as a card in its place.
  const order = { video: 0, audio: 1 };
  const rest = list.filter((x) => !imgs.includes(x)).sort((a, b) => (a.here ? (order[a.kind] ?? 2) : 2) - (b.here ? (order[b.kind] ?? 2) : 2));
  return el(
    "div",
    { class: "attachments" },
    imgs.length === 1 ? imageTile(imgs[0].f, who) : imgs.length ? el("div", { class: `att-grid n${Math.min(imgs.length, 5)}` }, imgs.map((x) => imageTile(x.f, who))) : null,
    rest.map(({ f, kind, here }) =>
      !here ? fileCard(f, kind) : kind === "audio" ? soundView(f) : kind === "video" ? el("video", { class: "attach-video", controls: true, preload: "metadata", src: fileUrl(f) }) : fileCard(f, kind),
    ),
  );
}
// What a message carries under its text: its upload while it goes, then its files.
const attachedOf = (e, who) => (e.pending && e.upId && (e.progress ?? 0) < 1 ? uploadBar(e) : filesView(e.files, who));
function uploadBar(e) {
  const pct = `${Math.round((e.progress ?? 0) * 100)}%`;
  const one = e.files.length === 1 ? e.files[0] : null;
  return el(
    "div",
    { class: "upload", "data-up": e.upId },
    icon(one ? (one.kind === "image" ? "imagePlus" : one.kind === "video" ? "film" : "file") : "upload", "ico-28 up-ico"),
    el(
      "div",
      { class: "up-main" },
      el("div", { class: "up-top" }, el("span", { class: "up-name" }, one ? one.name : tr(L.upload.sending, { n: e.files.length })), el("span", { class: "up-pct" }, pct)),
      el("div", { class: "up-bar", role: "progressbar", "aria-label": tr(L.upload.sending, { n: e.files.length }), "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": parseInt(pct) }, el("i", { style: `width: ${pct}` })),
    ),
    el("button", { type: "button", class: "up-x", "aria-label": L.upload.cancel, "data-tip": L.upload.cancel, "data-cancel": e.upId }, icon("x", "ico-16")),
  );
}
function paintUpload(p) {
  const n = chEl().querySelector(`.upload[data-up="${p.upId}"]`);
  if (!n) return;
  const pct = Math.round(p.progress * 100);
  n.querySelector(".up-pct").textContent = `${pct}%`;
  n.querySelector(".up-bar i").style.width = `${pct}%`;
  n.querySelector(".up-bar").setAttribute("aria-valuenow", pct);
}

// ---------- sending, files and all ----------
// Without files a message is one small JSON request; with them it goes as a form, through XMLHttpRequest so its
// upload can show progress and be cancelled.
const UPLOADS = { n: 0, live: new Map() };
function deliver(path, body, files, p) {
  if (!files.length) return api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const fd = new FormData();
  fd.append("json", JSON.stringify(body));
  for (const x of files) fd.append("file", x.f, x.name);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const done = () => UPLOADS.live.delete(p.upId);
    UPLOADS.live.set(p.upId, xhr);
    xhr.open("POST", path);
    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      p.progress = Math.min(0.99, e.loaded / e.total); // 100% once the server has it
      paintUpload(p);
    };
    xhr.onload = () => {
      done();
      let j = {};
      try {
        j = JSON.parse(xhr.responseText || "{}");
      } catch {}
      if (xhr.status === 401) return showLogin(j.login ? "" : j.error), reject(new Error("401"));
      if (xhr.status >= 200 && xhr.status < 300) return (p.progress = 1), resolve(j);
      reject(Object.assign(new Error(j.error || (xhr.status === 413 ? L.upload.tooMuch : tr(L.serverReplied, { status: xhr.status }))), { status: xhr.status }));
    };
    xhr.onerror = () => (done(), reject(new Error(L.upload.failed)));
    xhr.onabort = () => (done(), reject(Object.assign(new Error(L.upload.cancelled), { aborted: true })));
    xhr.send(fd);
  });
}
// The owner's message as it shows while it goes: files as this browser has them, and the upload's progress.
function outgoing(p, files) {
  if (!files.length) return p;
  return Object.assign(p, { files: files.map(({ name, size, kind, url }) => ({ name, size, kind, url })), upId: `u${++UPLOADS.n}`, progress: 0 });
}
const released = (files) => setTimeout(() => files.forEach((x) => x.url && URL.revokeObjectURL(x.url)), 120_000);
// A message that didn't go: its words, its reply and its files go back to its composer. A cancelled upload just says so.
function unsent(ck, err, typed, reply, files) {
  const code = readSpots(typed);
  if (code) (typed = code.note), (S.spots[ck] = code.spots);
  if (COMP.key !== ck) COMP.drafts.get(ck) || COMP.drafts.set(ck, typed);
  else if (!COMP.ta.value) (COMP.ta.value = typed), autosize(COMP.ta);
  if (reply) S.reply[ck] = reply;
  if (files.length) putBack(ck, files);
  if (err.aborted) toast(L.upload.cancelled, "x");
  else S.sendError = err.message;
  paintChannel();
}

// ---------- a project's chat, and everything the team says (#/team/activity) ----------
// It mixes what agents sent each other (edges: one line, cut at the source) with the channel's own messages (posts: the
// owner's, the agents' replies), and, in a project, with their work: a finished run is a line where it ended.
// The owner's own message keeps one identity from "sending" to "sent", so it animates once; a streamed reply keeps its
// stream's id while it grows.
const sendsTo = (e) => (Array.isArray(e.to) ? e.to : e.to ? [e.to] : []);
const feedId = (e) => ((e.kind === "post" || e.pending) && isOwner(e.from) ? `own|${e.text}|${e.files?.length ?? 0}` : (e.id ?? `${e.at}|${e.from}|${sendsTo(e).join(",")}|${String(e.text ?? "").slice(0, 48)}`));
function renderFeed(list, slug) {
  const out = [];
  let prev = null;
  let day = null;
  let marked = false;
  let folded = null; // the round being skipped
  const mark = (yes) => yes && !marked && (out.push(newLine()), (marked = true), (prev = null));
  const dated = (at) => {
    const [row, k] = dayRow(at, day);
    day = k;
    if (row) out.push(row), (prev = null);
  };
  for (const it of slug ? withRuns(list, slug) : list) {
    const run = it.run;
    const e = run ? { at: it.at, from: run.agent } : it;
    const id = run ? null : feedId(e);
    const fold = !S.q && S.folds.find((f) => (run ? startOf(run) : Date.parse(e.at)) > f.from && (run ? startOf(run) : Date.parse(e.at)) <= f.to && id !== f.keep);
    if (fold) {
      if (id) arrived(id);
      if (folded?.fold !== fold) {
        dated(e.at);
        out.push((folded = { fold, items: [], open: S.open.has(foldKey(fold)) }));
      }
      folded.items.push(it);
      if (!folded.open) continue;
    }
    if (run) {
      if (S.q) continue;
      dated(e.at);
      out.push({ line: run });
      prev = null;
      continue;
    }
    const post = e.kind === "post" || e.pending;
    const own = post && isOwner(e.from);
    const to = sendsTo(e);
    if (!matches(e.text, member(e.from).name, ...to.map((k) => member(k).name), e.project, ...(e.files ?? []).map((f) => f.name))) {
      arrived(id);
      continue;
    }
    dated(e.at);
    if (e.kind === "system") {
      out.push(sysRow(e.text));
      prev = null;
      continue;
    }
    mark(isNew(e) && !own);
    const t = new Date(e.at).getTime();
    // The owner's reply quotes what it answers on its first line ("> @key: …"); that line becomes the reference above it.
    const rq = own ? parseReply(String(e.text ?? "")) : null;
    const spot = own ? window.Pieces?.comment(e.text, e.project) : null; // a comment on something the team made
    const code = own && !spot ? readSpots(rq ? rq.body : e.text) : null; // … or on lines of its code
    const raw = spot ? spot.note : code ? code.note : rq ? rq.body : String(e.text ?? "");
    // Who it is for, unless the text says so itself, it answers them, or it goes where an order goes anyway.
    const aim = post ? to.filter((k) => !new RegExp(`@${k}\\b`).test(raw) && k !== rq?.key && !(own && k === S.st.lead)) : to;
    const head = !(prev && prev.from === e.from && (slug || prev.project === e.project) && t - prev.t < GROUP_MS);
    const fresh = arrived(id);
    const agent = !isOwner(e.from) && e.from !== "system";
    const aimed = head || prev.aim !== aim.join() ? sentTo(aim, e.kind === "wake") : null;
    const where = !slug && e.project && head ? el("a", { class: "where", href: project(e.project) ? href(e.project, "chat") : href("hq", "activity") }, projectName(e.project)) : null;
    // An agent's reply streams only while the agent is writing it live; a reply that arrives whole just appears.
    const typed = post && agent && raw && (e.live || revealing(id));
    const text = post ? raw : stripSelf(e.from, raw);
    out.push(
      msgRow({
        key: e.from,
        at: e.at,
        head,
        fresh,
        to: aimed || (own && where) ? [aimed, where] : null,
        ref: rq ? replyRef(rq) : null,
        cls: `${e.pending ? "partial" : ""} ${fresh && S.thinking.has(e.from) ? "calm" : ""}`,
        extra: aimed || own ? null : where,
        body: [
          typed ? streamed(id, raw, { live: !!e.live, fresh }) : raw ? el("div", { class: "txt" }, el("span", { html: md(text) }), !post && raw.length >= CLIP ? el("span", { class: "clip", "data-tip": L.clipped }, "…") : null) : null,
          attachedOf(e, { key: e.from, at: e.at }),
          e.piece ? window.Pieces?.card(e.piece) : (spot?.chip ?? null),
          code ? el("div", { class: "spots" }, code.spots.map((x) => spotChip(e.project ?? slug, x))) : null,
        ],
        data: e.pending ? null : { text, canReply: agent && !!member(e.from).agent, sid: feedSid(e), conv: slug ? feedKey(slug) : feedKey(project(e.project) ? e.project : null) },
      }),
    );
    prev = { from: e.from, aim: aim.join(), project: e.project, t };
  }
  // Now that a round's length is known, its line can say it; what is new inside it is marked above.
  return joinLines(
    out.flatMap((x) => {
      if (!x.fold) return [x];
      const news = !x.open && !marked && x.items.some((it) => !it.run && isNew(it) && !isOwner(it.from));
      if (news) marked = true;
      return [news ? newLine() : null, foldRow(x.fold, x.items, x.open)];
    }),
  );
}
const feedSid = (e) => sidOf(`p|${e.id ?? `${e.at}|${e.from}|${sendsTo(e).join(",")}`}`);
// Who still owes the owner an answer: everyone the owner's latest message went to, until a word from them arrives.
// Not while they are running (their line shows their work then), and not after THINK_MS.
const THINK_MS = 90_000;
function awaiting(list, to, isRunning) {
  const mine = [...list].reverse().find((x) => isOwner(x.from) && !x.pending && (x.kind === "post" || x.kind == null));
  if (!mine) return [];
  const t = Date.parse(mine.at);
  const left = t + THINK_MS - Date.now();
  if (!(left > 0)) return [];
  const keys = to(mine).filter((k) => member(k).agent && !isRunning(k) && !list.some((x) => x.from === k && x.at > mine.at));
  S.thinkFor = mine.at;
  if (keys.length) {
    clearTimeout(S.thinkTimer);
    S.thinkTimer = setTimeout(() => paintChannel(), left + 50);
  }
  return keys.slice(0, 3);
}
function thinkingRows(keys) {
  S.thinking = new Set(keys);
  const alone = S.route.view !== "chat" && S.route.view !== "activity";
  return keys.map((k) => busyRow(k, L.live.thinking, null, alone));
}
const chanKey = (slug) => `#${slug ?? "team"}`;
const chanName = (slug) => (slug ? projectName(slug) : L.ch.activity);
// The agents a message @mentions, in the order written.
const mentionsIn = (text) =>
  [...new Set([...text.matchAll(/(?:^|[^\w/])@([a-z][a-z0-9-]{0,40})\b/g)].map((m) => m[1]))].filter((k) => dmMembers().some((x) => x.key === k)).slice(0, 5);
// What the bridge hasn't been able to deliver yet, as a note above the composer.
function bridgeNote(b) {
  if (!b || b.ok) return null;
  return el("p", { class: `note ${b.reason === "outbox" ? "err" : ""}` }, b.reason === "outbox" ? L.outboxErr : tr(L.bridgeIdle, { n: b.pending ?? 0 }));
}
function sendError() {
  const err = S.sendError ? el("p", { class: "note err", role: "alert" }, S.sendError) : null;
  S.sendError = null;
  return err;
}
// One thing that stops the team from working, and the one button that fixes it. `quiet` where the model control of the
// composer already asks for a provider.
function needNote(quiet) {
  const a = S.st?.agent;
  if (!a) return null;
  const N = L.need;
  const note = (text, label, run) => el("div", { class: "note act" }, el("span", {}, text), el("button", { class: "set-btn grey", type: "button", onclick: run }, label));
  if (a.down) return note(a.known ? N.stopped : N.notRunning, N.start, () => openCommand({ title: N.startTitle, command: a.start, done: () => S.st?.agent?.down === false }));
  if (!connected() && !quiet) return note(N.noProvider, L.home.addProvider, addProvider);
  return null;
}
// `ask` are the agents picked on the composer; a reply goes to whoever wrote what it answers, and @mentions add to both.
// Nobody at all means the lead.
async function sendToChannel(slug, typed, reply, files = [], ask = []) {
  const ck = chanKey(slug);
  const to = [...new Set([...(reply ? [reply.key] : []), ...ask, ...mentionsIn(typed)])].slice(0, 5);
  if (!to.length && !S.st?.lead) return unsent(ck, new Error(L.needMention), typed, reply, files);
  const text = reply ? `${quoteOf(reply)}\n${typed}` : typed;
  S.newSince = null;
  const p = outgoing({ from: "owner", kind: "post", text, to: to.length ? to : [S.st.lead], project: slug, at: new Date().toISOString() }, files);
  (S.pending[ck] ||= []).push(p);
  paintChannel();
  try {
    await deliver("/api/channel", { project: slug, text, to }, files, p);
    released(files);
  } catch (err) {
    S.pending[ck] = (S.pending[ck] || []).filter((x) => x !== p);
    unsent(ck, err, typed, reply, files);
  }
  S.chV = null;
  loadChannel();
}
const sameFiles = (a, b) => (a.files?.length ?? 0) === (b.files?.length ?? 0);
// A message just sent shows at once, dimmed, until the bridge has recorded it.
function stillPending(ck, landed) {
  return (S.pending[ck] = (S.pending[ck] || []).filter((p) => !landed.some((x) => isOwner(x.from) && x.text === p.text && sameFiles(x, p) && new Date(x.at) >= new Date(p.at) - 5000)));
}
// What the owner sees counts as read, unless they marked it unread themselves.
function seen(k, list) {
  const last = [...list].reverse().find((x) => !isOwner(x.from))?.at;
  if (!document.hidden && S.holdUnread !== S.chKey && markSeen(k, last)) renderSidebar();
}
const foot = (...kids) => part("foot", END.node, kids);
const scroller = (...kids) => part("scroller", el("div", { class: "air" }), kids);
function viewFeed(data, slug) {
  freezeNew(data);
  const ck = chanKey(slug);
  const pend = stillPending(ck, data.filter((x) => x.kind === "post"));
  const all = [...data, ...pend.map((p) => ({ ...p, pending: true }))];
  const live = slug ? liveIn(slug) : S.st.running || [];
  // Rounds that are over fold when the chat is opened, never while it is being read.
  if (S.foldFor !== S.chKey) (S.foldFor = S.chKey), (S.folds = slug && !S.jumpTo ? roundsOf(data.map((e) => ({ at: Date.parse(e.at), from: e.from, id: feedId(e) })), runsOf(slug).map(startOf), live.length > 0) : []);
  const rows = renderFeed(all, slug);
  const think = S.q ? [] : awaiting(all, sendsTo, (k) => runningOf(k).some((r) => !slug || r.project === slug));
  if (!S.q) rows.push(liveBlock(live), thinkingRows(think));
  S.hot = think.length > 0 || data.some((x) => x.live) || live.length > 0;
  const p = project(slug);
  if (slug && !p) return keepScroll(() => patchView(scroller(nothing(L.projectGone))));
  const closed = p && p.status !== "active";
  const name = chanName(slug);
  const to = asked(ck);
  keepScroll(() =>
    patchView(
      scroller(rows.flat(Infinity).some(Boolean) ? rows : S.q ? noResults() : nothing(L.noMessages)),
      foot(
        needNote() ?? (pend.length ? bridgeNote(S.st?.bridge) : null),
        sendError(),
        askCard(asksHere(slug ? { project: slug } : {})),
        composer({
          key: ck,
          mentions: true,
          disabled: closed,
          where: name,
          placeholder: closed ? L.projectClosed : slug ? tr(L.messageTo, { name }) : L.messageTeam,
          label: slug ? tr(L.messageTo, { name }) : L.messageTeam,
          left: closed ? null : whoControl(to ?? S.st.lead, (k) => ask(ck, k)),
          onSend: (text, reply, files) => sendToChannel(slug, text, reply, files, to && !reply ? [to] : []),
        }),
      ),
    ),
  );
  seen(feedKey(slug), data);
}
// Who the composer of a channel writes to: the lead, or whoever was picked on it.
const ASK = new Map();
const asked = (ck) => (ASK.has(ck) && dmMembers().some((m) => m.key === ASK.get(ck)) ? ASK.get(ck) : null);
function ask(ck, key) {
  ASK.set(ck, key);
  paintChannel();
  COMP.ta?.focus();
}

// ---------- the Manager ----------
// The same conversation as the Manager's channel on Discord, mirrored both ways by the bridge: what the owner writes
// there, on WhatsApp or here, the Manager's answers, and what the team posts there. Everything written here goes to
// the Manager, so there is no @mention list; a reply quotes the message it answers on Discord too.
const VIA = { discord: "Discord", wa: "WhatsApp" };
function jumpToCid(id) {
  const hit = chEl().querySelector(`.msg[data-cid="${CSS.escape(String(id))}"]`);
  hit ? showRow(hit) : toast(L.act.notFound, "x");
}
function cmdRef(r) {
  const name = r.from ? member(r.from).name : (r.name ?? null);
  const text = r.text || (r.att ? L.commands.kind[r.att] : name ? "" : L.commands.deleted);
  return refRow(name, text, () => r.id && jumpToCid(r.id));
}
function renderCommands(list) {
  const out = [];
  let prev = null;
  let day = null;
  let marked = false;
  for (const e of list) {
    const own = isOwner(e.from);
    const sys = e.from === "system";
    const name = sys ? (e.name ?? "?") : undefined;
    // The owner's message from here keeps one identity from "sending" to "sent", so it animates once.
    const id = own && e.via === "hq" ? `own|${e.text}|${e.files?.length ?? 0}` : `c|${e.id}`;
    if (!matches(e.text, name ?? member(e.from).name, ...(e.files ?? []).map((f) => f.name))) {
      arrived(id);
      continue;
    }
    const [dv, nd] = dayRow(e.at, day);
    day = nd;
    if (dv) out.push(dv), (prev = null);
    if (!marked && isNew(e) && !own) out.push(newLine()), (marked = true), (prev = null);
    const t = new Date(e.at).getTime();
    const head = !!e.reply || !(prev && prev.from === e.from && prev.name === name && prev.via === e.via && t - prev.t < GROUP_MS);
    const fresh = arrived(id);
    const row = msgRow({
      key: sys ? (name === "Chatforce" ? "chatforce" : "system") : e.from,
      name,
      at: e.at,
      head,
      fresh,
      ref: e.reply ? cmdRef(e.reply) : null,
      cls: `${e.pending ? "partial" : ""} ${fresh && S.thinking.has(e.from) ? "calm" : ""}`,
      extra: own && VIA[e.via] ? el("span", { class: "via", role: "img", "aria-label": tr(L.commands.viaTip, { where: VIA[e.via] }), "data-tip": tr(L.commands.viaTip, { where: VIA[e.via] }) }, logo(e.via === "wa" ? "whatsapp" : e.via, "ico-14")) : null,
      body: [
        // Answers here come whole from Discord, so they just appear: text streams only while an agent writes live.
        e.text ? el("div", { class: "txt" }, el("span", { html: md(e.text) }), e.edited ? el("span", { class: "edited" }, ` ${L.commands.edited}`) : null) : null,
        attachedOf(e, { key: sys ? "system" : e.from, name, at: e.at }),
        e.local ? el("p", { class: "msg-note" }, icon("x", "ico-14"), L.commands.notSent) : null,
      ],
      data: e.pending ? null : { text: e.text, canReply: true, sid: sidOf(`c|${e.id}`), conv: CMD, cid: e.id, ...(name ? { name } : {}) },
      ext: e.reacts,
    });
    if (e.id) row.dataset.cid = e.id;
    out.push(row);
    prev = { from: e.from, name, via: e.via, t };
  }
  return out;
}
// The Manager "thinks" after the owner's latest message until an answer comes, while its session sits idle.
function managerAwaited(all) {
  const mine = [...all].reverse().find((x) => isOwner(x.from) && !x.pending);
  if (!mine || managerNow()?.state !== "idle") return [];
  const left = Date.parse(mine.at) + THINK_MS - Date.now();
  if (!(left > 0) || all.some((x) => !isOwner(x.from) && x.at > mine.at)) return [];
  S.thinkFor = mine.at;
  clearTimeout(S.thinkTimer);
  S.thinkTimer = setTimeout(() => paintChannel(), left + 50);
  return ["manager"];
}
async function sendCommands(typed, reply, files = []) {
  S.newSince = null;
  const quoted = reply ? { id: reply.cid ?? "", from: isOwner(reply.key) ? "owner" : reply.key === "system" ? null : reply.key, ...(reply.name ? { name: reply.name } : {}), text: snippet(reply.text) } : null;
  const p = outgoing({ from: "owner", via: "hq", text: typed, at: new Date().toISOString(), pending: true, ...(quoted ? { reply: quoted } : {}) }, files);
  (S.pending[CMD] ||= []).push(p);
  paintChannel();
  try {
    await deliver("/api/commands", { text: typed, reply: reply?.cid ?? null }, files, p);
    released(files);
  } catch (err) {
    S.pending[CMD] = (S.pending[CMD] || []).filter((x) => x !== p);
    unsent(CMD, err, typed, reply, files);
  }
  S.chV = null;
  loadChannel();
}
function viewCommands(d) {
  const list = d.messages ?? [];
  freezeNew(list);
  const pend = stillPending(CMD, list.filter((x) => x.via === "hq"));
  const all = [...list, ...pend];
  const rows = renderCommands(all);
  const mg = managerNow();
  const think = S.q ? [] : managerAwaited(all);
  rows.push(...thinkingRows(think));
  if (mg?.state === "busy" && !S.q) rows.push(busyRow("manager", L.live.working, mg.since, true));
  S.hot = think.length > 0 || mg?.state === "busy";
  const name = member("manager").name;
  keepScroll(() =>
    patchView(
      scroller(rows.length ? rows : S.q ? noResults() : nothing(L.noMessages)),
      foot(
        d.sync && !d.sync.ok && !S.st?.agent?.down ? el("p", { class: "note err" }, d.sync.stale ? L.commands.syncStale : tr(L.commands.syncError, { msg: d.sync.error ?? "" })) : null,
        needNote(true) ?? [mg?.state === "down" ? el("p", { class: "note" }, L.commands.managerDown) : null, pend.length ? bridgeNote(d.bridge) : null],
        sendError(),
        askCard(asksHere({ key: "manager" })),
        composer({ key: CMD, where: name, placeholder: tr(L.messageTo, { name }), label: tr(L.messageTo, { name }), right: modelControl("manager"), onSend: sendCommands }),
      ),
    ),
  );
  seen(CMD, list);
}

// ---------- team: everyone, as a list or as a graph ----------
function teamRow(m) {
  const run = runningOf(m.key)[0];
  const kids = [avatar(m.key, 24), el("span", { class: "lrow-name" }, m.name), run ? shimmer(stepPhrase(run.step), "lrow-what") : null, run && run.project !== "general" ? el("span", { class: "lrow-in" }, projectName(run.project)) : null];
  return m.agent ? el("a", { class: "lrow", href: href("dm", "dm", m.key), "data-key": m.key }, kids) : el("button", { type: "button", class: "lrow", "data-key": m.key, onclick: (e) => (e.stopPropagation(), openPop(m.key, e.currentTarget.querySelector(".av"))) }, kids);
}
function viewTeam() {
  if (S.route.mode !== "list") return viewGraph();
  const everyone = S.st.members.filter((m) => !m.gone && matches(m.name, m.key, m.role));
  const groups = [
    [L.status.working, everyone.filter((m) => statusOf(m) === "working")],
    [L.status.idle, everyone.filter((m) => statusOf(m) !== "working")],
  ].filter(([, list]) => list.length);
  keepScroll(() => patchView(part("page", groups.length ? groups.map(([name, list]) => [el("h2", { class: "group" }, name, el("span", { class: "num" }, list.length)), list.map(teamRow)]) : noResults())));
}

// ---------- team graph: who leads whom, who is at work, who works with whom ----------
// The Team page's default view. The team is a tree read left to right: the owner, the Manager who passes the owner's
// orders on, the lead and any workspace leads, then the people they lead. A working agent's line back to the owner
// lights up and flows; a wake or message that lands while the graph is open travels between the two as an orange
// pulse. Selecting someone shows who they work with (agents/_edges.jsonl) and what they do. Narrow screens get the
// same tree as an indented outline. Calm when the team is idle: grey lines, quiet cards.
const GN = { w: 212, h: 42, gx: 56, gy: 8, gap: 14, ind: 22 };
const G = { root: null, world: null, edges: null, links: null, pulses: null, box: null, insp: null, nodes: new Map(), view: { x: 0, y: 0, k: 1 }, touched: false, narrow: null, sel: null, model: null, seen: null, ptrs: new Map(), drag: null };
const gk = (k) => (isOwner(k) ? "owner" : String(k));
function svgEl(tag, attrs = {}) {
  const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
  // style goes through the CSSOM: the page's CSP blocks style attributes.
  for (const [k, v] of Object.entries(attrs)) if (v != null) k === "style" ? (n.style.cssText = v) : n.setAttribute(k, v);
  return n;
}
const clampK = (k) => Math.min(1.6, Math.max(0.3, k));
// The first clause of a role, when it is a short title ("Tech Lead: …" → "Tech Lead"); the card cuts the rest.
function shortRole(r) {
  const s = String(r || "");
  const head = s.split(/[:.](?:\s|$)/)[0].trim();
  return head.length >= 3 && head.length <= 40 ? head : s;
}
const modelName = (id) => {
  const there = S.st?.models?.[id]; // on a provider that was added: "openrouter/z-ai/glm-5"
  if (there) return there.label;
  if (/^(opus|sonnet|haiku|fable)$/.test(id)) return id[0].toUpperCase() + id.slice(1);
  const m = String(id || "").match(/^claude-([a-z]+)-(\d+)(?:-(\d+))?/);
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ""}` : String(id || "");
};

function graphModel(narrow, width) {
  const ms = S.st.members.filter((m) => !m.gone && !m.merged && !isOwner(m.key));
  const keys = new Set(ms.map((m) => m.key));
  const mgr = keys.has("manager") ? "manager" : null;
  const lead = S.st.lead && keys.has(S.st.lead) && S.st.lead !== mgr ? S.st.lead : null;
  const top = mgr ?? "owner";
  const parent = new Map();
  for (const m of ms) {
    let p;
    if (m.key === mgr) p = "owner";
    else if (m.key === lead) p = top;
    else if (m.workspace && m.workspace !== m.key && keys.has(m.workspace) && m.workspace !== mgr) p = m.workspace;
    else if (m.workspace === m.key) p = top;
    else p = m.agent && lead ? lead : top;
    parent.set(m.key, p);
  }
  // Two workspaces naming each other would make a loop; it is cut at the Manager.
  for (const m of ms) {
    const seen = new Set();
    for (let k = m.key; k !== "owner"; k = parent.get(k)) {
      if (seen.has(k) || !parent.has(k)) {
        parent.set(m.key, top);
        break;
      }
      seen.add(k);
    }
  }
  const kids = new Map([["owner", []], ...ms.map((m) => [m.key, []])]);
  for (const m of ms) kids.get(parent.get(m.key)).push(m.key);
  // The lead first, then those who lead others, then the rest, each in the team's own order.
  const rank = (k) => (k === lead ? 0 : kids.get(k).length ? 1 : 2);
  for (const list of kids.values()) list.sort((a, b) => rank(a) - rank(b));

  const pos = new Map();
  let cur = 0;
  if (narrow) {
    // An outline: one row each, indented by depth, the lines running down the left.
    const walk = (k, d) => {
      pos.set(k, { x: d * GN.ind, y: cur, w: Math.max(150, width - d * GN.ind), d });
      cur += GN.h + GN.gy;
      for (const c of kids.get(k)) walk(c, d + 1);
    };
    walk("owner", 0);
  } else {
    const place = (k, d) => {
      const c = kids.get(k);
      const x = d * (GN.w + GN.gx);
      if (!c.length) {
        pos.set(k, { x, y: cur, w: GN.w, d });
        cur += GN.h + GN.gy;
        return;
      }
      for (const n of c) place(n, d + 1);
      pos.set(k, { x, y: (pos.get(c[0]).y + pos.get(c.at(-1)).y) / 2, w: GN.w, d });
      if (d > 0) cur += GN.gap; // a little air after each group
    };
    place("owner", 0);
  }
  let w = 0;
  let h = 0;
  for (const p of pos.values()) (w = Math.max(w, p.x + p.w)), (h = Math.max(h, p.y + GN.h));
  const up = new Map([...parent].filter(([k]) => pos.has(k)));
  // A working agent's line back to the owner is live: every edge on the way, named by its lower end.
  const live = new Set();
  for (const k of ["owner", ...ms.map((m) => m.key)]) {
    if (statusOf(member(k)) !== "working") continue;
    for (let c = k; up.has(c); c = up.get(c)) live.add(c);
  }
  return { pos, up, kids, live, size: { w, h }, narrow };
}

// Everyone a member wakes or writes to, or hears from, busiest first.
function worksWith(key) {
  const by = new Map();
  for (const l of S.st.links || []) {
    const a = gk(l.from);
    const b = gk(l.to);
    const other = a === key ? b : b === key ? a : null;
    if (!other || other === key || !G.model?.pos.has(other)) continue;
    const x = by.get(other) ?? { key: other, n: 0, last: l.last };
    x.n += l.n;
    if (l.last > x.last) x.last = l.last;
    by.set(other, x);
  }
  return [...by.values()].sort((p, q) => q.n - p.n);
}

// A line in the tree, from a parent's card to a child's: a right angle with round corners.
function treePath(P, C, narrow) {
  if (narrow) {
    const x = P.x + 14;
    const y1 = P.y + GN.h;
    const y2 = C.y + GN.h / 2;
    const r = Math.min(8, (y2 - y1) / 2);
    return `M${x} ${y1}V${y2 - r}Q${x} ${y2} ${x + r} ${y2}H${C.x}`;
  }
  const x1 = P.x + P.w;
  const y1 = P.y + GN.h / 2;
  const x2 = C.x;
  const y2 = C.y + GN.h / 2;
  const mx = x1 + GN.gx / 2;
  if (Math.abs(y2 - y1) < 1) return `M${x1} ${y1}H${x2}`;
  const s = Math.sign(y2 - y1);
  const r = Math.min(8, Math.abs(y2 - y1) / 2);
  return `M${x1} ${y1}H${mx - r}Q${mx} ${y1} ${mx} ${y1 + s * r}V${y2 - s * r}Q${mx} ${y2} ${mx + r} ${y2}H${x2}`;
}
// A link between two members who aren't next to each other in the tree: a curve between their cards, or, in the
// same column, an arc out to the right. Drawn from a to b, so a pulse can travel it.
function linkPath(A, B) {
  const ay = A.y + GN.h / 2;
  const by = B.y + GN.h / 2;
  if (A.d === B.d) {
    const x = A.x + A.w;
    const off = 26 + Math.min(110, Math.abs(by - ay) * 0.22);
    return `M${x} ${ay}C${x + off} ${ay} ${x + off} ${by} ${x} ${by}`;
  }
  const [x1, x2] = A.x < B.x ? [A.x + A.w, B.x] : [A.x, B.x + B.w];
  const dx = Math.max(36, Math.abs(x2 - x1) / 2) * Math.sign(x2 - x1);
  return `M${x1} ${ay}C${x1 + dx} ${ay} ${x2 - dx} ${by} ${x2} ${by}`;
}
const adjacent = (a, b) => G.model.up.get(a) === b || G.model.up.get(b) === a;

function graphRoot() {
  if (G.root) return G.root;
  G.edges = svgEl("g");
  G.links = svgEl("g", { class: "g-links" });
  G.pulses = svgEl("g", { class: "g-pulses" });
  const lines = svgEl("svg", { class: "g-lines", "aria-hidden": "true" });
  lines.append(G.edges, G.links, G.pulses);
  G.lines = lines;
  G.box = el("div", { class: "g-nodes" });
  G.world = el("div", { class: "g-world" }, lines, G.box);
  G.insp = el("aside", { class: "g-insp", hidden: true });
  const btn = (label, ic, f) => el("button", { type: "button", class: "g-btn", "data-tip": label, "aria-label": label, onclick: f }, icon(ic, "ico-16"));
  const ctl = el("div", { class: "g-ctl" }, btn(L.graph.zoomIn, "plus", () => zoomBy(1.25)), btn(L.graph.zoomOut, "minus", () => zoomBy(0.8)), btn(L.graph.fit, "scan", () => fitGraph(true)));
  G.root = el("div", { class: "graph", role: "group", "aria-label": L.graph.label }, G.world, ctl, G.insp);
  const R = G.root;
  R.addEventListener(
    "wheel",
    (e) => {
      if (e.target.closest(".g-insp")) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : 1;
      // A pinch on a trackpad arrives as a wheel with Ctrl held; a plain wheel or two-finger swipe pans.
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * unit * 0.01), e.clientX, e.clientY);
      else panBy(-e.deltaX * unit, -e.deltaY * unit);
    },
    { passive: false },
  );
  R.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.target.closest(".g-ctl, .g-insp")) return;
    G.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (G.ptrs.size === 1) G.drag = { moved: false, x: e.clientX, y: e.clientY };
  });
  R.addEventListener("pointermove", (e) => {
    const p = G.ptrs.get(e.pointerId);
    if (!p || !G.drag) return;
    if (G.ptrs.size === 2) {
      const [a, b] = [...G.ptrs.values()];
      const d0 = Math.hypot(a.x - b.x, a.y - b.y);
      const c0 = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      Object.assign(p, { x: e.clientX, y: e.clientY });
      const d1 = Math.hypot(a.x - b.x, a.y - b.y);
      const c1 = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      G.drag.moved = true;
      if (d0 > 0) zoomAt(d1 / d0, c1[0], c1[1]);
      panBy(c1[0] - c0[0], c1[1] - c0[1]);
      return;
    }
    if (!G.drag.moved) {
      if (Math.hypot(e.clientX - G.drag.x, e.clientY - G.drag.y) < 4) return;
      G.drag.moved = true;
      R.setPointerCapture(e.pointerId);
      R.classList.add("panning");
    }
    panBy(e.clientX - p.x, e.clientY - p.y);
    Object.assign(p, { x: e.clientX, y: e.clientY });
  });
  const lift = (e) => {
    G.ptrs.delete(e.pointerId);
    if (!G.ptrs.size) R.classList.remove("panning");
  };
  R.addEventListener("pointerup", lift);
  R.addEventListener("pointercancel", lift);
  R.addEventListener(
    "click",
    (e) => {
      // The end of a drag is not a click.
      if (G.drag?.moved) {
        G.drag = null;
        e.stopPropagation();
        e.preventDefault();
        return;
      }
      if (e.target.closest(".g-ctl, .g-insp")) return;
      const n = e.target.closest(".gnode");
      selectNode(n ? (n.dataset.key === G.sel ? null : n.dataset.key) : null);
    },
    true,
  );
  // Escape lets go of the selection wherever focus is, unless a menu, popout or dialog is open to close first.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !G.sel || !R.isConnected || document.querySelector("#ctx:not([hidden]), #popout:not([hidden]), #modal:not([hidden]), .viewer:not([hidden]), #settings:not([hidden])")) return;
    const back = G.nodes.get(G.sel);
    selectNode(null);
    back?.focus({ preventScroll: true });
  }, true); // before the page's own Escape, which closes popouts and menus first
  // Focus moving to a card out of sight scrolls the canvas; that becomes a pan instead.
  R.addEventListener("scroll", () => {
    if (!R.scrollTop && !R.scrollLeft) return;
    panBy(-R.scrollLeft, -R.scrollTop);
    R.scrollTop = R.scrollLeft = 0;
  });
  R.addEventListener("keydown", (e) => {
    if ((e.key === "+" || e.key === "=") && !e.target.closest("input, textarea")) zoomBy(1.25);
    else if (e.key === "-" && !e.target.closest("input, textarea")) zoomBy(0.8);
  });
  R.addEventListener("animationend", (e) => e.target === R && R.classList.remove("enter"));
  new ResizeObserver(() => {
    if (!R.isConnected || !S.st) return;
    const narrow = R.clientWidth < 640;
    if (narrow !== G.narrow || (narrow && G.model && Math.abs(G.model.width - R.clientWidth) > 1)) drawGraph();
    else if (!G.touched) fitGraph();
  }).observe(R);
  return R;
}

function applyView(glide = false) {
  const { x, y, k } = G.view;
  G.world.classList.toggle("glide", glide && !RM.matches);
  G.world.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
  G.root.style.setProperty("--gx", `${x}px`);
  G.root.style.setProperty("--gy", `${y}px`);
  G.root.style.setProperty("--gs", `${16 * k}px`);
}
function panBy(dx, dy) {
  G.view.x += dx;
  G.view.y += dy;
  G.touched = true;
  applyView();
}
function zoomAt(f, cx, cy, glide = false) {
  const r = G.root.getBoundingClientRect();
  const k = clampK(G.view.k * f);
  const s = k / G.view.k;
  const px = cx - r.left;
  const py = cy - r.top;
  G.view = { k, x: px - (px - G.view.x) * s, y: py - (py - G.view.y) * s };
  G.touched = true;
  applyView(glide);
}
function zoomBy(f) {
  const r = G.root.getBoundingClientRect();
  zoomAt(f, r.left + r.width / 2, r.top + r.height / 2, true);
}
function fitGraph(glide = false) {
  const m = G.model;
  const r = G.root?.getBoundingClientRect();
  if (!m || !r?.width) return;
  if (m.narrow) {
    G.view = { k: 1, x: 12, y: 12 };
  } else {
    const pad = 40;
    const k = clampK(Math.min(1, (r.width - 2 * pad) / m.size.w, (r.height - 2 * pad) / m.size.h));
    G.view = { k, x: (r.width - m.size.w * k) / 2, y: Math.max(pad / 2, (r.height - m.size.h * k) / 2) };
  }
  G.touched = false;
  applyView(glide);
}

function nodeKids(m, st, run) {
  const busy = st === "working";
  const sub = run ? shimmer(stepPhrase(run.step)) : busy ? shimmer(L.live.working) : shortRole(isOwner(m.key) ? L.ownerRole : m.role);
  return [
    avatar(m.key, 28),
    el(
      "span",
      { class: "gn-text" },
      el("span", { class: "gn-name" }, m.name),
      el("span", { class: "gn-sub" }, sub),
    ),
  ];
}
function drawGraph() {
  const R = G.root;
  const narrow = R.clientWidth < 640;
  const model = graphModel(narrow, R.clientWidth - 24);
  model.width = R.clientWidth;
  const fresh = !G.model || G.narrow !== narrow;
  const grew = G.model && (G.model.size.w !== model.size.w || G.model.size.h !== model.size.h);
  G.model = model;
  G.narrow = narrow;
  R.classList.toggle("narrow", narrow);
  G.world.style.width = `${model.size.w}px`;
  G.world.style.height = `${model.size.h}px`;
  G.lines.setAttribute("width", model.size.w);
  G.lines.setAttribute("height", model.size.h);
  if (G.sel && !model.pos.has(G.sel)) G.sel = null;

  const ws = G.sel ? worksWith(G.sel) : [];
  const shown = ws.slice(0, 6);
  const focus = new Set(G.sel ? [G.sel, ...(narrow ? ws : shown).map((x) => x.key)] : []);
  if (G.sel) for (const k of [model.up.get(G.sel), ...(model.kids.get(G.sel) || [])]) k && focus.add(k);

  // Cards: the same element per member across repaints, so focus, hover and the loops carry on.
  for (const [k, n] of G.nodes) if (!model.pos.has(k)) n.remove(), G.nodes.delete(k);
  for (const [k, p] of model.pos) {
    const m = member(k);
    const st = statusOf(m);
    const run = runningOf(k)[0];
    let n = G.nodes.get(k);
    if (!n) G.nodes.set(k, (n = el("button", { type: "button", class: "gnode", "data-key": k })));
    const sig = JSON.stringify([m.name, m.role, st, run ? stepPhrase(run.step) : "", hueOf(k), lookOf(k)]);
    if (n.dataset.sig !== sig) fill(n, nodeKids(m, st, run)), (n.dataset.sig = sig);
    n.style.cssText = `left:${p.x}px;top:${p.y}px;width:${p.w}px`;
    n.className = `gnode ${st} ${k === G.sel ? "sel" : ""} ${(G.sel && !focus.has(k)) || (S.q && !matches(m.name, m.key, m.role)) ? "dim" : ""}`;
    n.setAttribute("aria-pressed", k === G.sel ? "true" : "false");
    n.setAttribute("aria-label", `${m.name}, ${tr(L.status[st] ?? st)}`);
    if (n.parentNode !== G.box) G.box.append(n);
  }

  // Lines: faint, lit on the way to someone at work, lighter next to the one selected.
  const edges = [];
  const flows = [];
  for (const [c, p] of model.up) {
    const d = treePath(model.pos.get(p), model.pos.get(c), narrow);
    const on = G.sel && (c === G.sel || p === G.sel);
    const dim = (G.sel && !on) || (S.q && !matches(member(c).name, c, member(c).role));
    edges.push(svgEl("path", { d, class: `ge ${model.live.has(c) ? "live" : ""} ${on ? "on" : ""} ${dim ? "dim" : ""}` }));
    if (model.live.has(c) && !RM.matches) flows.push(inStep(svgEl("path", { d, class: "ge-flow" }), 1200));
  }
  // Live lines go on top, so a trunk shared with idle siblings is lit.
  edges.sort((a, b) => a.classList.contains("live") - b.classList.contains("live"));
  fill(G.edges, edges, flows);
  const arcs = [];
  if (G.sel && !narrow) {
    const max = shown[0]?.n || 1;
    for (const x of shown) {
      if (adjacent(G.sel, x.key)) continue;
      const d = linkPath(model.pos.get(G.sel), model.pos.get(x.key));
      arcs.push(svgEl("path", { d, class: "gl", style: `opacity:${(0.4 + 0.6 * (x.n / max)).toFixed(2)}` }));
    }
  }
  fill(G.links, arcs);

  if (G.sel) fill(G.insp, inspector(G.sel, ws.slice(0, 5)));
  G.insp.hidden = !G.sel;

  // Wakes and messages since the last look travel their line; the first look only takes note.
  const links = S.st.links || [];
  if (G.seen && !RM.matches) {
    const now = Date.now();
    for (const l of links) {
      const was = G.seen.get(`${l.from}>${l.to}`);
      if ((was && l.last <= was) || now - Date.parse(l.last) > 120000) continue;
      pulse(gk(l.from), gk(l.to));
    }
  }
  G.seen = new Map(links.map((l) => [`${l.from}>${l.to}`, l.last]));

  if (fresh) fitGraph();
  else if (grew && !G.touched) fitGraph();
}
function pulse(a, b) {
  const m = G.model;
  const A = m.pos.get(a);
  const B = m.pos.get(b);
  if (!A || !B || a === b) return;
  if (adjacent(a, b)) {
    // Along the tree line, which runs from parent to child; a reply upward travels it backwards.
    const down = m.up.get(b) === a;
    travel(treePath(down ? A : B, down ? B : A, m.narrow), !down);
  } else if (!m.narrow) travel(linkPath(A, B), false);
}
function travel(d, back) {
  const trail = svgEl("path", { d, class: "gp-trail" });
  const dot = svgEl("circle", { r: 3.5, class: "gp-dot" });
  G.pulses.append(trail, dot);
  const len = trail.getTotalLength();
  const t0 = performance.now();
  const T = 900;
  const step = (t) => {
    const f = Math.min(1, (t - t0) / T);
    const e = 1 - Math.pow(1 - f, 3);
    const pt = trail.getPointAtLength((back ? 1 - e : e) * len);
    dot.setAttribute("cx", pt.x);
    dot.setAttribute("cy", pt.y);
    if (f < 1) return requestAnimationFrame(step);
    trail.classList.add("out");
    dot.classList.add("out");
    setTimeout(() => (trail.remove(), dot.remove()), 420);
  };
  requestAnimationFrame(step);
}

function inspector(key, ws) {
  const m = member(key);
  const st = statusOf(m);
  const run = runningOf(key)[0];
  const go = m.agent ? href("dm", "dm", key) : null;
  const status = st === "working" ? shimmer(run ? stepPhrase(run.step) : L.live.working) : L.status[st];
  const facts = [run ? projectName(run.project) : null, m.model ? modelName(m.model) : null].filter(Boolean).join(" · ");
  return [
    el(
      "div",
      { class: "gi-head" },
      avatar(key, 40),
      el("div", { class: "gi-id" }, el("div", { class: "gi-name" }, m.name), el("div", { class: `gi-status ${st}` }, status)),
      el("button", { type: "button", class: "gi-x", "aria-label": L.graph.close, "data-tip": L.graph.close, onclick: () => selectNode(null) }, icon("x", "ico-16")),
    ),
    m.role ? el("p", { class: "gi-role" }, m.role) : null,
    facts ? el("p", { class: "gi-model" }, facts) : null,
    ws.length
      ? [
          el("h3", { class: "group" }, L.graph.worksWith),
          el(
            "div",
            { class: "gi-links" },
            ws.map((x) =>
              el(
                "button",
                { type: "button", class: "gi-link", onclick: () => (selectNode(x.key), G.nodes.get(x.key)?.focus({ preventScroll: true })) },
                avatar(x.key, 20),
                el("span", { class: "gi-link-name" }, member(x.key).name),
                el("span", { class: "gi-link-at", "data-tip": fullDate(x.last) }, ago(x.last)),
              ),
            ),
          ),
        ]
      : null,
    go || run ? el("div", { class: "gi-acts" }, go ? el("a", { class: "btn", href: go }, L.sendMessage) : null, run ? el("a", { class: "btn grey", href: runHref(run) }, L.act.openLog) : null) : null,
  ];
}
function selectNode(key) {
  G.sel = key;
  drawGraph();
  if (!key) return;
  // Keep the selected card clear of the inspector (top left, over the tree's empty corner; a sheet on a phone).
  requestAnimationFrame(() => {
    const n = G.nodes.get(key);
    if (!n || G.insp.hidden) return;
    const a = n.getBoundingClientRect();
    const b = G.insp.getBoundingClientRect();
    const r = G.root.getBoundingClientRect();
    if (a.right <= b.left - 12 || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom) return;
    if (G.narrow) G.view.y -= a.bottom - b.top + 12;
    else G.view.x += Math.min(b.right - a.left + 24, r.right - a.right - 12);
    G.touched = true;
    applyView(true);
  });
}
function viewGraph() {
  const ch = chEl();
  const R = graphRoot();
  if (ch.firstElementChild !== R || ch.children.length !== 1) {
    TOOLS.node.remove();
    fill(ch, R);
    ch.dataset.view = S.chKey;
    G.touched = false;
    G.model = null;
    G.seen = null;
  }
  if (S.enter) R.classList.add("enter"), (S.enter = false);
  drawGraph();
}

// ---------- composer ----------
function autosize(ta) {
  ta.style.height = "auto";
  ta.style.height = `${Math.min(ta.scrollHeight, window.innerHeight * 0.4)}px`;
}
// One composer per conversation, kept across repaints so the caret and an open @ list survive new messages. A draft
// stays with its conversation when you switch away and back: its words and its files. Files come from the + button, a
// paste (a screenshot, a copied file, or text too long for one message) or a drop anywhere on the window; they wait in
// a tray on top, and so do the lines of code the message points at (code.js). `left` and `right` are the controls of the conversation (see home.js), drawn anew with it.
const TEXT_MAX = 8000; // as the server has it
const COMP = { key: null, node: null, ta: null, btn: null, plus: null, opts: null, rbar: null, spots: null, tray: null, left: null, right: null, send: null, files: [], drafts: new Map(), fileDrafts: new Map() };
function composer(opts) {
  if (COMP.key !== opts.key || !COMP.node) {
    if (COMP.ta) COMP.drafts.set(COMP.key, COMP.ta.value);
    if (COMP.key && COMP.files.length) COMP.fileDrafts.set(COMP.key, COMP.files);
    COMP.files = COMP.fileDrafts.get(opts.key) ?? [];
    COMP.fileDrafts.delete(opts.key);
    const ta = el("textarea", { rows: opts.key === "home" ? 2 : 1, maxlength: TEXT_MAX });
    const btn = el("button", { class: "send", type: "submit", "aria-label": L.send, "data-tip": L.send }, icon("arrowUp", "ico-18"));
    const picker = opts.mentions ? mentionPicker(ta) : null;
    const rbar = el("div", { class: "reply-bar", hidden: true });
    const spots = el("div", { class: "spots", hidden: true });
    const tray = el("div", { class: "att-tray", hidden: true, role: "list", "aria-label": L.upload.attached });
    const pick = el("input", { type: "file", multiple: true, hidden: true, tabindex: "-1", onchange: (e) => (addFiles(e.target.files), (e.target.value = "")) });
    const plus = el("button", { class: "icon-btn", type: "button", "aria-label": L.upload.attach, "data-tip": L.upload.attach, onclick: () => pick.click() }, icon("plus", "ico-18"));
    const left = el("div", { class: "ctls" });
    const right = el("div", { class: "ctls" });
    const send = () => {
      const typed = ta.value.trim();
      const files = COMP.files.slice();
      if ((!typed && !files.length) || COMP.opts.disabled) return;
      const code = spotsOf(COMP.key);
      const text = code.length ? spotsText(code, typed, TEXT_MAX) : typed;
      if (code.length) S.spots[COMP.key] = [];
      paintSpots();
      const reply = S.reply[COMP.key] ?? null;
      delete S.reply[COMP.key];
      paintReply();
      ta.value = "";
      autosize(ta);
      ready();
      picker?.close();
      COMP.files = [];
      paintTray();
      toEnd(false);
      COMP.opts.onSend(text, reply, files);
    };
    const ready = () => form.classList.toggle("ready", !!ta.value.trim() || COMP.files.length > 0);
    ta.addEventListener("paste", (e) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) return void (e.preventDefault(), addFiles(files));
      // Text too long for one message comes along as a file instead.
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (text.length > TEXT_MAX - ta.value.length + (ta.selectionEnd - ta.selectionStart)) {
        e.preventDefault();
        addFiles([new File([text], "message.txt", { type: "text/plain" })]);
        toast(L.upload.longText, "fileText");
      }
    });
    ta.addEventListener("input", () => (autosize(ta), ready()));
    ta.addEventListener("keydown", (e) => {
      if (picker?.keydown(e)) return;
      if (e.key === "Escape" && S.reply[COMP.key]) {
        e.preventDefault();
        e.stopPropagation();
        delete S.reply[COMP.key];
        return paintReply();
      }
      // Settings → Chat: Enter sends (Shift+Enter is a new line), or Ctrl/Cmd+Enter sends and Enter is a new line.
      const sends = PREF.enterSends === false ? e.key === "Enter" && (e.ctrlKey || e.metaKey) : e.key === "Enter" && !e.shiftKey;
      if (sends && !e.isComposing) {
        e.preventDefault();
        send();
      }
    });
    const mic = dictateButton(ta, autosize);
    const form = el("form", { class: "composer", onsubmit: (e) => (e.preventDefault(), send()) }, rbar, tray, spots, ta, el("div", { class: "comp-row" }, plus, left, right, mic, btn));
    // A click anywhere on the card is a click on the text.
    form.addEventListener("mousedown", (e) => e.target.matches(".composer, .comp-row, .ctls") && (e.preventDefault(), ta.focus()));
    Object.assign(COMP, { key: opts.key, ta, btn, plus, rbar, spots, tray, left, right, send, ready, node: el("div", { class: "composer-wrap" }, picker?.box, form, pick) });
    ta.value = COMP.drafts.get(opts.key) ?? "";
    paintTray();
    requestAnimationFrame(() => autosize(ta));
  }
  COMP.opts = opts;
  COMP.ta.placeholder = opts.placeholder;
  COMP.ta.setAttribute("aria-label", opts.label);
  COMP.ta.disabled = COMP.btn.disabled = COMP.plus.disabled = !!opts.disabled;
  patchKids(COMP.left, [opts.left]);
  patchKids(COMP.right, [opts.right]);
  COMP.ready();
  paintReply();
  paintSpots();
  return COMP.node;
}
const MAX_FILES = 10;
const MAX_FILE = 25 * 1024 * 1024;
const MAX_UPLOAD = 50 * 1024 * 1024;
function addFiles(list) {
  if (!COMP.node || COMP.opts?.disabled) return;
  let why = null;
  for (const f of list) {
    const name = f.name || "file";
    const total = COMP.files.reduce((n, x) => n + x.size, 0);
    if (COMP.files.length >= MAX_FILES) why ??= L.upload.tooMany;
    else if (!f.size) why ??= tr(L.upload.empty, { name });
    else if (f.size > MAX_FILE) why ??= tr(L.upload.tooBig, { name });
    else if (total + f.size > MAX_UPLOAD) why ??= L.upload.tooMuch;
    else {
      const kind = /^image\/(png|jpeg|gif|webp)$/.test(f.type) ? "image" : f.type.startsWith("video/") ? "video" : f.type.startsWith("audio/") ? "audio" : "file";
      COMP.files.push({ f, name, size: f.size, kind, url: kind === "image" || kind === "video" ? URL.createObjectURL(f) : null });
    }
  }
  if (why) toast(why, "x");
  paintTray();
  COMP.ta?.focus();
}
// Files that were on their way come back to their conversation's tray (when it isn't open, to its draft).
function putBack(ck, files) {
  const here = ck === COMP.key;
  const list = [...files, ...(here ? COMP.files : (COMP.fileDrafts.get(ck) ?? []))].slice(0, MAX_FILES);
  if (here) (COMP.files = list), paintTray();
  else COMP.fileDrafts.set(ck, list);
}
function paintTray() {
  if (!COMP.tray) return;
  COMP.tray.hidden = !COMP.files.length;
  COMP.ready();
  fill(
    COMP.tray,
    COMP.files.map((x) =>
      el(
        "div",
        { class: `att-tile ${x.kind}`, role: "listitem", "data-tip": `${x.name} · ${fmtSize(x.size)}` },
        el(
          "div",
          { class: "att-prev" },
          x.kind === "image" ? el("img", { src: x.url, alt: "" }) : x.kind === "video" ? el("video", { src: x.url, muted: true, preload: "metadata" }) : icon(x.kind === "audio" ? "music" : TEXTISH.test(x.name) ? "fileText" : "file", "ico-28"),
          x.kind === "video" ? el("span", { class: "att-play" }, icon("film", "ico-14")) : null,
        ),
        el("span", { class: "att-name" }, x.name),
        el("span", { class: "att-size" }, fmtSize(x.size)),
        el(
          "button",
          {
            type: "button",
            class: "att-x",
            "aria-label": tr(L.upload.remove, { name: x.name }),
            "data-tip": tr(L.upload.remove, { name: x.name }),
            onclick: () => {
              if (x.url) URL.revokeObjectURL(x.url);
              COMP.files = COMP.files.filter((y) => y !== x);
              paintTray();
              COMP.ta?.focus();
            },
          },
          icon("x", "ico-14"),
        ),
      ),
    ),
  );
}
// "Replying to Backend Dev" on top of the composer, and a button (or Escape) to drop it.
function paintReply() {
  if (!COMP.rbar) return;
  const r = S.reply[COMP.key];
  COMP.rbar.hidden = !r;
  patchKids(COMP.rbar, r ? [el("span", {}, `${L.replyingTo} `, el("b", {}, r.name ?? member(r.key).name)), el("button", { type: "button", class: "icon-btn", "aria-label": L.cancelReply, onclick: () => (delete S.reply[COMP.key], paintReply(), COMP.ta.focus()) }, icon("x", "ico-14"))] : []);
}
function startReply(d) {
  if (!COMP.node?.isConnected) return;
  S.reply[COMP.key] = { key: d.key, text: d.text, ...(d.cid ? { cid: d.cid } : {}), ...(d.name ? { name: d.name } : {}) };
  paintReply();
  COMP.ta.focus();
}
function insertMention(key) {
  const ta = COMP.ta;
  if (!ta?.isConnected) return;
  const at = ta.selectionStart ?? ta.value.length;
  const before = ta.value.slice(0, at);
  ta.setRangeText(`${before && !/\s$/.test(before) ? " " : ""}@${key} `, at, ta.selectionEnd ?? at, "end");
  autosize(ta);
  ta.focus();
}
// A reply carries what it answers as its first line, "> @key: the first words…", so an agent reading it knows too.
const snippet = (t) => {
  const s = String(t).replace(/```[\s\S]*?```/g, " … ").replace(/[*`#>]/g, "").replace(/\s+/g, " ").trim();
  return s.length > 90 ? `${s.slice(0, 89)}…` : s;
};
const quoteOf = (r) => `> @${r.key}: ${snippet(r.text)}`;
function parseReply(raw) {
  const m = /^> @([a-z0-9-]+): ([^\n]*)\n([\s\S]*)$/.exec(raw);
  return m && knownMember(m[1]) ? { key: m[1], text: m[2], body: m[3] } : null;
}
// The reference above a reply: whom it answers and their first words. Clicking it scrolls to that message and lights it.
const refRow = (name, text, go) =>
  el(
    "div",
    { class: "ref", role: "button", tabindex: "0", "data-tip": L.jumpToReply, onclick: go, onkeydown: (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), go(e)) },
    icon("reply", "ico-12"),
    name ? el("b", {}, name) : null,
    el("span", {}, text),
  );
const replyRef = (rq) => refRow(member(rq.key).name, rq.text, (e) => jumpToQuoted(rq, e.currentTarget.closest(".msg")));
function jumpToQuoted(rq, from) {
  const want = rq.text.replace(/…$/, "").slice(0, 40);
  let hit = null;
  for (const n of chEl().querySelectorAll(".msg")) {
    if (n === from) break;
    const d = MSGDATA.get(n);
    if (d && d.key === rq.key && snippet(d.text).startsWith(want)) hit = n;
  }
  if (hit) showRow(hit);
}
// Typing @ opens a list of the agents to mention; ↑ ↓ choose, Enter or Tab inserts, Esc closes.
function mentionPicker(ta) {
  const box = el("div", { class: "mention-pop", role: "listbox", "aria-label": L.mentionHeading, hidden: true });
  const st = { items: [], i: 0, from: 0, to: 0 };
  const close = () => {
    box.hidden = true;
    st.items = [];
  };
  const choose = (i) => {
    const m = st.items[i];
    if (!m) return;
    ta.setRangeText(`@${m.key} `, st.from, st.to, "end");
    close();
    autosize(ta);
    ta.focus();
  };
  const paint = () =>
    fill(
      box,
      st.items.map((m, i) =>
        el(
          "div",
          {
            class: "mention-row",
            role: "option",
            "aria-selected": i === st.i ? "true" : "false",
            onmousedown: (e) => (e.preventDefault(), choose(i)),
            onmousemove: () => st.i !== i && ((st.i = i), paint()),
          },
          avatar(m.key, 20),
          el("span", { class: "mention-name" }, m.name),
          el("span", { class: "mention-key" }, `@${m.key}`),
        ),
      ),
    );
  const update = () => {
    const caret = ta.selectionStart;
    const m = caret === ta.selectionEnd ? ta.value.slice(0, caret).match(/(?:^|\s)@([a-z0-9-]{0,20})$/i) : null;
    if (!m) return close();
    const q = m[1].toLowerCase();
    const rank = (x) => (x.key.startsWith(q) || x.name.toLowerCase().startsWith(q) ? 0 : x.key.includes(q) || x.name.toLowerCase().includes(q) ? 1 : 2);
    const list = dmMembers()
      .filter((x) => rank(x) < 2)
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, 8);
    if (!list.length) return close();
    const keep = st.items[st.i]?.key;
    Object.assign(st, { items: list, i: Math.max(0, list.findIndex((x) => x.key === keep)), from: caret - m[1].length - 1, to: caret });
    box.hidden = false;
    paint();
  };
  ta.addEventListener("input", update);
  ta.addEventListener("click", update);
  ta.addEventListener("keyup", (e) => ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key) && update());
  ta.addEventListener("focusout", () => requestAnimationFrame(() => document.activeElement !== ta && close()));
  return {
    box,
    close,
    keydown(e) {
      if (box.hidden || !st.items.length || e.isComposing) return false;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") st.i = (st.i + (e.key === "ArrowDown" ? 1 : -1) + st.items.length) % st.items.length, paint();
      else if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") choose(st.i);
      else if (e.key === "Escape") e.stopPropagation(), close();
      else return false;
      e.preventDefault();
      return true;
    },
  };
}

// ---------- direct messages ----------
// A run the owner's message started is mirrored into the conversation step by step; the steps between two messages fold
// into one line of work, which says how long the run took once it is over.
function dmTimeline(all) {
  const out = [];
  let group = null; // the steps since the last message
  let last = null; // the newest group of the run still going
  for (const e of all) {
    if (e.kind === "tool") {
      if (!group) out.push((group = { steps: [], from: e.from, at: e.at, id: e.id }));
      group.steps.push(e);
      last = group;
    } else if (e.kind === "done") {
      if (last) Object.assign(last, { ms: e.ms, bad: !e.ok, over: true });
      else if (!e.ok) out.push({ steps: [], from: e.from, at: e.at, id: e.id, ms: e.ms, bad: true, over: true });
      group = last = null;
    } else {
      group = null;
      if (isOwner(e.from)) last = null;
      out.push(e);
    }
  }
  return out;
}
async function sendDM(key, typed, reply, files = []) {
  const text = reply ? `${quoteOf(reply)}\n${typed}` : typed;
  S.newSince = null;
  const p = outgoing({ from: "owner", text, at: new Date().toISOString() }, files);
  (S.pending[key] ||= []).push(p);
  S.chV = null;
  paintChannel();
  try {
    await deliver(`/api/dm/${key}`, { text }, files, p);
    released(files);
  } catch (err) {
    S.pending[key] = (S.pending[key] || []).filter((x) => x !== p);
    unsent(dmKey(key), err, typed, reply, files);
  }
  loadChannel();
}
function viewDM(d, key) {
  const m = member(key);
  const msgs = d.messages;
  freezeNew(msgs);
  const pend = stillPending(key, msgs);
  const run = runningOf(key)[0];
  const all = [...msgs, ...pend.map((p) => ({ ...p, pending: true }))];
  const items = dmTimeline(all);
  const now = run && items.findLast((x) => x.steps && !x.over && items.indexOf(x) === items.findLastIndex((y) => y.steps));
  const out = [];
  let prev = null;
  let day = null;
  let marked = false;
  for (const e of items) {
    const [dv, nd] = dayRow(e.at, day);
    if (e.steps) {
      if (S.q && !e.steps.some((s) => matches(s.name, s.sum, s.desc))) continue;
      day = nd;
      if (dv) out.push(dv);
      out.push(stepsRow(e, e === now));
      prev = null;
      continue;
    }
    // The owner's own message keeps one identity from "sending" to "sent", so it animates once.
    const id = isOwner(e.from) ? `own|${e.text}|${e.files?.length ?? 0}` : (e.id ?? `${e.at}|${e.from}|${String(e.text).slice(0, 48)}`);
    if (!matches(e.text, ...(e.files ?? []).map((f) => f.name))) {
      arrived(id);
      continue;
    }
    day = nd;
    if (dv) out.push(dv), (prev = null);
    if (e.from === "system") {
      out.push(sysRow(e.text));
      prev = null;
      continue;
    }
    if (!marked && isNew(e) && !isOwner(e.from)) out.push(newLine()), (marked = true), (prev = null);
    const t = new Date(e.at).getTime();
    const head = !(prev && prev.from === e.from && t - prev.t < GROUP_MS);
    const rq = isOwner(e.from) ? parseReply(String(e.text)) : null;
    const text = rq ? rq.body : String(e.text);
    const fresh = arrived(id);
    const typed = !isOwner(e.from) && (e.live || (!!text && revealing(id)));
    out.push(
      msgRow({
        key: e.from,
        at: e.at,
        head,
        fresh,
        ref: rq ? replyRef(rq) : null,
        cls: `${e.pending ? "partial" : ""} ${fresh && S.thinking.has(e.from) ? "calm" : ""}`,
        body: [typed ? streamed(id, text, { live: !!e.live, fresh }) : text ? el("div", { class: "txt", html: md(text) }) : null, attachedOf(e, { key: e.from, at: e.at })],
        data: e.pending ? null : { text, canReply: !isOwner(e.from) && !!d.canChat, sid: sidOf(`d|${key}|${e.id ?? `${e.at}|${e.from}`}`), conv: dmKey(key) },
      }),
    );
    prev = { from: e.from, t };
  }
  const think = S.q || !d.canChat ? [] : awaiting(all, () => [key], () => !!run);
  out.push(...thinkingRows(think));
  // At work on something this conversation doesn't show: its line comes last, as in a project's chat.
  if (run && !now && !S.q) out.push(liveBlock(runningOf(key), true));
  S.hot = think.length > 0 || !!run || all.some((x) => x.live);
  const note = !d.canChat ? el("p", { class: "note" }, tr(L.noWebChat, { name: m.name })) : (needNote(true) ?? (pend.length ? bridgeNote(d.bridge) : null));
  keepScroll(() =>
    patchView(
      scroller(out.length ? out : S.q ? noResults() : nothing(L.noMessages)),
      foot(
        note,
        sendError(),
        askCard(asksHere({ key })),
        composer({
          key: dmKey(key),
          disabled: !d.canChat,
          where: m.name,
          placeholder: d.canChat ? tr(L.messageTo, { name: m.name }) : L.dmUnavailable,
          label: tr(L.messageTo, { name: m.name }),
          right: d.canChat ? modelControl(key) : null,
          onSend: (text, reply, files) => sendDM(key, text, reply, files),
        }),
      ),
    ),
  );
  seen(dmKey(key), msgs);
}

// ---------- loading ----------
function channelEndpoint() {
  const r = S.route;
  if (r.view === "dm") return `/api/dm/${encodeURIComponent(r.a)}`;
  if (r.view === "chat") return `/api/feed?project=${encodeURIComponent(r.server)}`;
  if (r.view === "run") return `/api/run/${encodeURIComponent(r.a)}/${encodeURIComponent(r.b)}`;
  return { activity: "/api/feed", logs: "/api/runs", commands: "/api/commands" }[r.view] ?? null;
}
function seenKeyOfRoute() {
  const r = S.route;
  return { dm: dmKey(r.a), activity: "f:all", commands: CMD, chat: feedKey(r.server) }[r.view] ?? null;
}
function paintChannel() {
  const r = S.route;
  if (!S.st || S.chKey !== viewKey()) return;
  if (r.view === "home") return viewHome();
  if (r.view === "team") return viewTeam();
  if (!S.ch) return;
  if (r.view === "commands") viewCommands(S.ch);
  else if (r.view === "activity") viewFeed(S.ch, null);
  else if (r.view === "chat") viewFeed(S.ch, r.server);
  else if (r.view === "dm") viewDM(S.ch, r.a);
  else if (r.view === "run") viewRun(S.ch);
  else if (r.view === "logs") viewWork(S.ch);
}
let loadingCh = false;
async function loadChannel() {
  if (loadingCh) return;
  loadingCh = true;
  const key = viewKey();
  try {
    const ep = channelEndpoint();
    if (S.chKey !== key) {
      S.chKey = key;
      S.chV = null;
      S.ch = null;
      S.firstPaint = true;
      S.enter = true;
      S.foldFor = null;
      ROWS.clear();
      const sk = seenKeyOfRoute();
      S.newSince = sk ? seenAt(sk) : null;
      S.newUntil = null;
      if (ep) fill(chEl(), skeleton());
    }
    if (!ep) return paintChannel();
    const j = await api(`${ep}${ep.includes("?") ? "&" : "?"}v=${encodeURIComponent(S.chV || "")}`);
    if (viewKey() !== key) return;
    if (!j.same) {
      S.chV = j.v;
      S.ch = j.data;
      paintChannel();
      renderPanel(); // its Files come from the chat
      jumpPending();
    }
  } catch (err) {
    // Also when the answer came but couldn't be drawn: anything is better than a page that keeps loading.
    if (err.message !== "401" && viewKey() === key && (!S.ch || chEl().querySelector(".skel"))) fill(chEl(), nothing(L.channelFailed, tr(L.channelFailedText, { msg: err.message })));
  } finally {
    loadingCh = false;
  }
  // Somewhere else was opened while this was loading.
  if (viewKey() !== key) loadChannel();
}
async function loadState() {
  const j = await api(`/api/state?v=${encodeURIComponent(S.stV || "")}`);
  const before = runsCache.v;
  await loadRuns();
  if (!j.same) {
    const prev = S.st;
    S.stV = j.v;
    S.st = j.data;
    initSeen();
    hqStateChanged(prev, S.st);
  }
  if (!j.same || before !== runsCache.v) {
    renderAll();
    paintChannel();
  }
  commandLanded();
  homeReady();
  serverBuild(j.build);
}

// ---------- profiles ----------
// One card, in the panel beside a direct message and as a popout wherever a name or a face is clicked.
function profileCard(key, size) {
  const m = member(key);
  const [mlogo, mname] = m.model ? modelFace(m.model) : [];
  return el(
    "div",
    { class: "profile" },
    el("div", { class: "prof-head" }, editableAvatar(key, size), el("div", {}, el("p", { class: "prof-name" }, m.name), m.agent ? el("p", { class: "prof-key" }, `@${m.key}`) : null)),
    m.role ? el("p", { class: "prof-role" }, m.role) : null,
    mname ? el("p", { class: "prof-line" }, mlogo ? logo(mlogo, "ico-16") : null, mname) : null,
    runningOf(key).map((x) => el("a", { class: "prof-line live", href: runHref(x) }, shimmer(stepPhrase(x.step)), el("span", { class: "prof-at" }, x.project === "general" ? null : projectName(x.project)), icon("chevR", "ico-14"))),
  );
}
function closePop() {
  $("#popout").hidden = true;
}
function openPop(key, anchor) {
  popAnchor = anchor;
  const m = member(key);
  const pop = $("#popout");
  const here = S.route.view === "dm" && S.route.a === key;
  fill(pop, profileCard(key, 56), m.agent && !here ? el("a", { class: "btn", href: href("dm", "dm", key) }, L.sendMessage) : null);
  pop.hidden = false;
  pop.style.animation = "none";
  void pop.offsetWidth;
  pop.style.animation = "";
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth;
  const h = pop.offsetHeight;
  const right = r.left < window.innerWidth / 2;
  pop.style.setProperty("--ox", right ? "left" : "right");
  const left = right ? r.right + 10 : r.left - w - 10;
  pop.style.left = `${Math.max(8, Math.min(left, window.innerWidth - w - 8))}px`;
  pop.style.top = `${Math.max(8, Math.min(r.top, window.innerHeight - h - 8))}px`;
}
function popTrigger(target) {
  const t = target.closest(".who, .mention, .av, .owner-link");
  return !t?.dataset.key || target.closest("#popout, a, .run-head, .gnode, .g-insp, .ctl, .title-btn, .menu, .set-pop, .mention-pop, .profile") ? null : t;
}
document.addEventListener("click", (e) => {
  if (e.target.closest("#ctx, #ctx-sub, #pins")) return;
  const t = popTrigger(e.target);
  if (t) {
    e.preventDefault();
    openPop(t.dataset.key, t);
    return;
  }
  if (!e.target.closest("#popout")) closePop();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !avatarEditorOpen()) closePop();
  if ((e.key === "Enter" || e.key === " ") && e.target.matches(".who, .mention, .owner-link")) {
    e.preventDefault();
    openPop(e.target.dataset.key, e.target);
  }
});

// ---------- find: filters what is already on screen ----------
// Ctrl/Cmd+F opens it in the header; pressed again, the browser's own search opens instead.
const finding = () => !$("#find").hidden;
function openFind() {
  $("#find").hidden = false;
  $("#q").focus();
  $("#q").select();
}
function closeFind(repaint = true) {
  if (!finding()) return;
  $("#find").hidden = true;
  $("#q").value = "";
  setFind("", repaint);
}
function setFind(q, repaint = true) {
  if (S.q === q) return;
  S.q = q;
  if (!repaint) return;
  S.firstPaint = true;
  paintChannel();
  renderPanel();
}
$("#find").append(icon("search", "ico-14"), $("#q"), el("button", { type: "button", "aria-label": L.closeFind, "data-tip": L.closeFind, onclick: () => closeFind() }, icon("x", "ico-14")));
$("#q").addEventListener("input", () => setFind($("#q").value));
$("#q").addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  e.preventDefault();
  e.stopPropagation();
  closeFind();
  COMP.ta?.isConnected && COMP.ta.focus();
});
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "f" || $("#app").hidden || settingsOpen() || J.open || document.activeElement === $("#q") || S.route.view === "home") return;
  e.preventDefault();
  openFind();
});

$("#nav-toggle").append(icon("menu", "ico-20"));
$("#nav-toggle").addEventListener("click", () => $(".app").classList.toggle("nav-open"));
$("#team-btn").append(icon("users", "ico-18"));
$("#panel-toggle").append(icon("panel", "ico-18"));
$("#panel-toggle").addEventListener("click", () => togglePanel());
$("#scrim").addEventListener("click", () => ($(".app").classList.remove("nav-open"), panelOpen() && innerWidth <= 1180 && togglePanel()));

// ---------- live: what the agents are doing this moment ----------
const RM = matchMedia("(prefers-reduced-motion: reduce)");
// A looping effect restarts whenever its list is repainted. Starting each one at the same point of one shared clock
// keeps the light moving smoothly through repaints, and keeps every shimmer on screen in step.
function inStep(node, period) {
  node.style.animationDelay = `${-(performance.now() % period)}ms`;
  return node;
}
// Text that is happening right now ("Thinking…", "Reading server.mjs") carries a band of light that sweeps across it.
const shimmer = (text, cls = "") => inStep(el("span", { class: `shimmer ${cls}` }, text), 2200);
const baseName = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || String(p);
const hostOf = (u) => {
  try {
    return new URL(u).host;
  } catch {
    return String(u).slice(0, 40);
  }
};
// The command doing the work, without "cd somewhere &&" in front of it.
const shortCmd = (c) =>
  (String(c).split(/\s*(?:&&|;|\|\|)\s*/).filter((x) => x.trim() && !/^cd\s/.test(x.trim())).pop() ?? "").trim().split("\n")[0].slice(0, 48);
const clipTo = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
// A step in plain words, for someone who doesn't read tool names: "Reading server.mjs", "Running npm test".
function stepPhrase(s) {
  const T = L.live;
  if (!s) return T.working;
  if (s.kind === "write") return T.writing;
  if (s.kind !== "tool") return T.thinking;
  const n = String(s.name || "");
  const sum = String(s.sum || "");
  if (n === "Bash") return s.desc ? clipTo(s.desc, 60) : tr(T.running, { x: shortCmd(sum) });
  if (n === "Read") return tr(T.reading, { x: clipTo(baseName(sum), 40) });
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(n)) return tr(T.editing, { x: clipTo(baseName(sum), 40) });
  if (n === "Grep" || n === "Glob") return tr(T.searchingFor, { x: clipTo(sum, 32) });
  if (n === "WebFetch") return tr(T.browsing, { x: hostOf(sum) });
  if (n === "WebSearch") return tr(T.searchingWeb, { x: clipTo(sum, 32) });
  if (n === "Task" || n === "Agent") return s.desc ? clipTo(s.desc, 60) : T.delegating;
  if (n === "TodoWrite") return T.planning;
  return tr(T.using, { x: n.startsWith("mcp__") ? n.split("__").pop().replace(/_/g, " ") : n });
}
// How long someone has been at it, counting up: seconds for the first minute, then minutes.
const sinceMs = (since) => (typeof since === "number" ? since : Number(since) || Date.parse(since));
const fmtElapsed = (since) => {
  const ms = Math.max(0, Date.now() - sinceMs(since));
  return since == null || isNaN(ms) ? "" : ms < 60_000 || ms >= 3_600_000 ? dur(ms) : tr(L.dur.min, { m: Math.floor(ms / 60_000) });
};
const elapsed = (since) => el("span", { class: "elapsed", "data-since": since, "aria-hidden": "true" }, fmtElapsed(since));
setInterval(() => {
  if (document.hidden) return;
  for (const n of document.querySelectorAll("[data-since]")) n.textContent = fmtElapsed(n.dataset.since);
  if (TIP.on && !TIP.on.isConnected) hideTip();
}, 1000);

// ---------- streaming text ----------
// Only text an agent is writing live streams; a message that arrives whole just appears. Live text arrives a word at a time and each word fades in out of a slight blur, so the reply settles
// into place instead of ticking out letter by letter. What arrives at once (a few chunks) is let out over about a
// second. With reduced motion the text simply appears.
const REVEAL = new Map(); // message id → { shown, text, live, node, raf, len, waves }
const FADE_MS = 560;
function streamed(id, text, { live = false, fresh = false, seed = 0 } = {}) {
  let r = REVEAL.get(id);
  if (!r) REVEAL.set(id, (r = { shown: fresh && !RM.matches ? Math.min(seed, text.length) : text.length, raf: 0, len: 0, waves: [] }));
  if (RM.matches || r.shown > text.length) r.shown = text.length;
  Object.assign(r, { text, live, node: el("div", { class: "txt" }) });
  paintReveal(r);
  if (r.shown < text.length) r.raf ||= requestAnimationFrame(() => revealStep(id, r));
  else if (!live && !fading(r)) REVEAL.delete(id);
  return r.node;
}
const revealing = (id) => REVEAL.has(id);
const fading = (r) => r.waves.some((w) => performance.now() - w.t < FADE_MS);
function paintReveal(r) {
  const done = r.shown >= r.text.length;
  r.node.innerHTML = md(done ? r.text : r.text.slice(0, r.shown));
  r.len = r.node.textContent.length;
  fadeWaves(r);
  if (r.live || !done) r.node.append(inStep(el("span", { class: "caret", "aria-hidden": "true" }), 1100));
  r.node.classList.toggle("streaming", r.live || !done);
}
// Each step of the reveal is a wave: the words it let out, from where the text on screen ended, fading in together.
// The page is rebuilt every frame, so a word still fading is given its animation again with the time it has already
// run as a negative delay; it carries on instead of starting over.
function fadeWaves(r) {
  const now = performance.now();
  r.waves = r.waves.filter((w) => now - w.t < FADE_MS);
  if (!r.waves.length) return;
  const start = r.waves[0].from;
  const walk = document.createTreeWalker(r.node, NodeFilter.SHOW_TEXT);
  const hit = [];
  for (let o = 0; walk.nextNode(); ) {
    const n = walk.currentNode;
    const a = o;
    o += n.data.length;
    if (o > start && n.data.trim()) hit.push([n, a]);
  }
  for (const [n, a] of hit) {
    let cur = n;
    let at = a;
    const end = a + n.data.length;
    for (let i = 0; i < r.waves.length && cur; i++) {
      const from = Math.max(r.waves[i].from, at);
      const to = Math.min(r.waves[i + 1]?.from ?? Infinity, end);
      if (to <= from) continue;
      if (from > at) (cur = cur.splitText(from - at)), (at = from);
      const rest = to < end ? cur.splitText(to - at) : null;
      const word = document.createElement("span");
      word.className = "fade-in";
      word.style.animationDelay = `${Math.round(r.waves[i].t - now)}ms`;
      cur.replaceWith(word);
      word.append(cur);
      cur = rest;
      at = to;
    }
  }
}
function revealStep(id, r) {
  r.raf = 0;
  if (!r.node.isConnected) {
    // The channel was left: no one is watching, so it is simply done.
    r.shown = r.text.length;
    r.waves = [];
    if (!r.live) REVEAL.delete(id);
    return;
  }
  const sc = r.node.closest(".scroller, .steps, .panel-body");
  const stick = sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight < 80;
  const left = r.text.length - r.shown;
  // Fast at first, easing into a reading pace: about a second for any length, always up to the end of a word.
  let next = Math.min(r.text.length, r.shown + Math.max(2, Math.ceil(left / 24)));
  while (next < r.text.length && !/\s/.test(r.text[next])) next++;
  r.waves.push({ from: r.len, t: performance.now() });
  r.shown = next;
  paintReveal(r);
  if (stick) sc.scrollTop = sc.scrollHeight;
  if (r.shown < r.text.length) r.raf = requestAnimationFrame(() => revealStep(id, r));
  else if (!r.live && !fading(r)) REVEAL.delete(id);
}

// ---------- copying, and the toast that confirms it ----------
const TOAST = el("div", { class: "toast", role: "status", "aria-live": "polite", hidden: true });
let toastTimer = 0;
// `act` is one thing to do about it: { label, run }. It then stays long enough to reach.
function toast(text, ic = "check", act) {
  fill(TOAST, icon(ic, "ico-16"), el("span", {}, text), act ? el("button", { type: "button", onclick: () => ((TOAST.hidden = true), act.run()) }, act.label) : null);
  TOAST.hidden = false;
  TOAST.style.animation = "none";
  void TOAST.offsetWidth;
  TOAST.style.animation = "";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (TOAST.hidden = true), act ? 10_000 : 1800);
}
async function copyText(text, done = L.act.copiedText) {
  try {
    await navigator.clipboard.writeText(String(text));
    toast(done);
    return true;
  } catch {
    const ta = el("textarea", { class: "sr-copy", readonly: true, "aria-hidden": "true" });
    ta.value = String(text);
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {}
    ta.remove();
    toast(ok ? done : L.act.copyFailed, ok ? "check" : "x");
    return ok;
  }
}
const absUrl = (h) => `${location.origin}${location.pathname}${h}`;

// ---------- tooltips ----------
// Anything with a title (or data-tip) gets one. The title moves to data-tip on first hover, so the browser's own
// tooltip doesn't show as well. data-tip-side="right" puts it beside the element instead of above.
const TIP = { node: el("div", { class: "tip", role: "tooltip", hidden: true }), on: null, timer: 0, warm: 0 };
function tipTarget(t) {
  const n = t?.closest?.("[data-tip], [title]");
  if (!n || n === document.documentElement || n.closest(".tip, .modal-back")) return null;
  if (n.hasAttribute("title")) {
    if (!n.title) return null;
    n.dataset.tip = n.title;
    if (!n.hasAttribute("aria-label") && !n.textContent.trim()) n.setAttribute("aria-label", n.title);
    n.removeAttribute("title");
  }
  return n.dataset.tip ? n : null;
}
function showTip(n) {
  clearTimeout(TIP.timer);
  TIP.on = n;
  const tip = TIP.node;
  tip.textContent = n.dataset.tip;
  tip.className = "tip";
  tip.hidden = false;
  const r = n.getBoundingClientRect();
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  let side = n.dataset.tipSide || "top";
  let x;
  let y;
  if (side === "right") {
    x = r.right + 10;
    y = r.top + r.height / 2 - h / 2;
    if (x + w > innerWidth - 8) side = "top";
  }
  if (side === "top") {
    x = r.left + r.width / 2 - w / 2;
    y = r.top - h - 8;
    if (y < 8) (side = "bottom"), (y = r.bottom + 8);
  }
  x = Math.max(8, Math.min(x, innerWidth - w - 8));
  y = Math.max(8, Math.min(y, innerHeight - h - 8));
  tip.classList.add(side);
  tip.style.setProperty("--ax", `${Math.round(r.left + r.width / 2 - x)}px`);
  tip.style.left = `${Math.round(x)}px`;
  tip.style.top = `${Math.round(y)}px`;
}
function hideTip() {
  clearTimeout(TIP.timer);
  if (TIP.on) TIP.warm = Date.now();
  TIP.on = null;
  TIP.node.hidden = true;
}
document.addEventListener("pointerover", (e) => {
  if (e.pointerType !== "mouse") return;
  const n = tipTarget(e.target);
  if (n === TIP.on) return;
  hideTip();
  if (!n) return;
  // Moving from one tooltip to the next shows it at once.
  TIP.timer = setTimeout(() => n.isConnected && showTip(n), Date.now() - TIP.warm < 500 ? 0 : 300);
});
document.addEventListener("pointerout", (e) => !e.relatedTarget && hideTip());
document.addEventListener("focusin", (e) => {
  const n = e.target.matches?.(":focus-visible") ? tipTarget(e.target) : null;
  if (n === e.target) showTip(n);
});
document.addEventListener("focusout", hideTip);
for (const ev of ["pointerdown", "keydown", "wheel"]) document.addEventListener(ev, hideTip, { capture: true, passive: true });
document.addEventListener("scroll", hideTip, { capture: true, passive: true });

// ---------- right-click menus ----------
// Right-click (Shift+F10 or the menu key, or a long press on a phone) on a message, a person, a project, a direct
// message, a run, a task or a tool call lists what can be done with it. Anywhere else, and on links, code and selected
// text, the browser's own menu stays. The same menu opens under a button (menuAt). Under 760px it is a sheet from the
// bottom.
const SEP = "-";
const CTX = {
  node: el("div", { class: "menu ctx", id: "ctx", role: "menu", hidden: true }),
  // A submenu (Add Reaction ›) opens beside the menu; on a phone it takes the sheet's place.
  sub: el("div", { class: "menu ctx ctx-sub", id: "ctx-sub", role: "menu", hidden: true }),
  back: el("div", { class: "ctx-back", hidden: true }),
  from: null,
  at: 0,
  subOf: null,
};
// The menu of a button, right below it. A second click on the button only closes it (the press already has).
function menuAt(btn, items, label) {
  if (CTX.last === btn && Date.now() - CTX.closedAt < 300) return;
  const b = btn.getBoundingClientRect();
  btn.setAttribute("aria-expanded", "true");
  openCtx(items, { x: b.left, y: b.bottom + 4 }, btn, label);
}
function openCtx(items, at, from, label) {
  const list = items.filter(Boolean).filter((x, i, a) => x !== SEP || (i > 0 && i < a.length - 1 && a[i - 1] !== SEP && a.slice(i + 1).some((y) => y && y !== SEP)));
  if (!list.length || list[0] === SEP) return false;
  hideTip();
  closePop();
  CTX.from = from;
  CTX.at = Date.now();
  const sheet = innerWidth <= 760;
  closeSub();
  fill(CTX.node, list.map(menuItem));
  CTX.node.setAttribute("aria-label", label || "");
  CTX.node.classList.toggle("sheet", sheet);
  CTX.node.classList.toggle("bare", list.length === 1 && !!list[0].node);
  CTX.back.hidden = !sheet;
  CTX.node.hidden = false;
  CTX.node.style.animation = "none";
  void CTX.node.offsetWidth;
  CTX.node.style.animation = "";
  if (sheet) CTX.node.style.left = CTX.node.style.top = "";
  else {
    const w = CTX.node.offsetWidth;
    const h = CTX.node.offsetHeight;
    let x = at.x;
    let y = at.y;
    if (x + w > innerWidth - 8) x = Math.max(8, x - w);
    if (y + h > innerHeight - 8) y = Math.max(8, innerHeight - h - 8);
    CTX.node.style.left = `${Math.round(x)}px`;
    CTX.node.style.top = `${Math.round(y)}px`;
  }
  CTX.node.querySelector("button").focus({ preventScroll: true });
  return true;
}
// One row of a menu: a separator, a heading, something of its own (the quick reactions), or an item with its icon first.
// An item with a submenu shows a chevron and opens it on hover, click or →; one of a set shows a check when it is on.
function menuItem(x) {
  if (x === SEP) return el("div", { class: "menu-sep", role: "separator" });
  if (x.node) return x.node;
  if (x.head) return el("p", { class: "menu-h" }, x.head);
  const b = el(
    "button",
    {
      type: "button",
      role: "on" in x ? "menuitemradio" : "menuitem",
      "aria-checked": "on" in x ? String(!!x.on) : null,
      class: x.danger ? "danger" : "",
      "aria-haspopup": x.sub ? "menu" : null,
      "aria-expanded": x.sub ? "false" : null,
      onclick: () => {
        if (x.sub) return openSub(b, x);
        closeCtx(false);
        x.run();
      },
    },
    "on" in x ? icon("check", `ico-16 ${x.on ? "" : "off"}`) : x.logo ? logo(x.logo, "ico-16") : x.icon ? icon(x.icon, "ico-16") : null,
    el("span", {}, x.label),
    x.dot ? unreadDot() : null,
    x.sub ? icon("chevR", "ico-16 sub-arrow") : null,
  );
  // Hover opens a submenu beside the menu; a sheet (narrow screens) waits for a tap, since it swaps its whole content.
  const hover = (e) => e.pointerType === "mouse" && !CTX.node.classList.contains("sheet");
  if (x.sub) b.addEventListener("pointerenter", (e) => hover(e) && openSub(b, x));
  else b.addEventListener("pointerenter", (e) => hover(e) && closeSub());
  return b;
}
function openSub(btn, x) {
  if (CTX.subOf === btn && !CTX.sub.hidden) return;
  if (CTX.node.classList.contains("sheet")) {
    // On a phone the sheet itself turns into the submenu.
    fill(CTX.node, x.sub());
    CTX.node.querySelector("button")?.focus({ preventScroll: true });
    return;
  }
  closeSub();
  CTX.subOf = btn;
  btn.setAttribute("aria-expanded", "true");
  fill(CTX.sub, x.sub());
  CTX.sub.setAttribute("aria-label", x.label);
  CTX.sub.hidden = false;
  const m = CTX.node.getBoundingClientRect();
  const r = btn.getBoundingClientRect();
  const w = CTX.sub.offsetWidth;
  const h = CTX.sub.offsetHeight;
  const left = m.right + 4 + w > innerWidth - 8 ? m.left - 4 - w : m.right + 4;
  CTX.sub.style.left = `${Math.round(Math.max(8, left))}px`;
  CTX.sub.style.top = `${Math.round(Math.max(8, Math.min(r.top - 6, innerHeight - h - 8)))}px`;
}
function closeSub() {
  CTX.subOf?.setAttribute("aria-expanded", "false");
  CTX.subOf = null;
  CTX.sub.hidden = true;
}
function closeCtx(restore = true) {
  if (CTX.node.hidden) return;
  closeSub();
  CTX.node.hidden = true;
  CTX.back.hidden = true;
  TOOLS.node.classList.remove("pinned");
  CTX.from?.removeAttribute?.("aria-expanded");
  if (restore && CTX.from?.isConnected) CTX.from.focus?.({ preventScroll: true });
  Object.assign(CTX, { last: CTX.from, closedAt: Date.now(), from: null });
}
function menuKeys(box, e, inSub) {
  const items = [...box.querySelectorAll("button")];
  const cur = document.activeElement;
  const i = items.indexOf(cur);
  const go = (j) => items[(j + items.length) % items.length]?.focus();
  // In the emoji grid, ↑ and ↓ move a whole row.
  const cols = cur?.closest(".emoji-grid") ? EMOJI_COLS : 1;
  if (e.key === "ArrowDown") go(cols > 1 ? Math.min(i + cols, items.length - 1) : i + 1);
  else if (e.key === "ArrowUp") go(cols > 1 ? Math.max(i - cols, 0) : i - 1);
  else if (e.key === "ArrowRight" && (cols > 1 || cur?.closest(".quick"))) go(i + 1);
  else if (e.key === "ArrowLeft" && (cols > 1 || cur?.closest(".quick")) && !(inSub && i % cols === 0)) go(i - 1);
  else if (e.key === "ArrowRight" && cur?.getAttribute("aria-haspopup") === "menu") {
    cur.click();
    CTX.sub.querySelector("button")?.focus();
  } else if (inSub && (e.key === "ArrowLeft" || e.key === "Escape")) {
    const back = CTX.subOf;
    closeSub();
    back?.focus();
  } else if (e.key === "Home") go(0);
  else if (e.key === "End") go(-1);
  else if (e.key === "Escape" || e.key === "Tab") closeCtx(true);
  else return;
  e.preventDefault();
  e.stopPropagation();
}
CTX.node.addEventListener("keydown", (e) => menuKeys(CTX.node, e, false));
CTX.sub.addEventListener("keydown", (e) => menuKeys(CTX.sub, e, true));
CTX.back.addEventListener("click", () => closeCtx(false));
document.addEventListener("pointerdown", (e) => !e.target.closest("#ctx, #ctx-sub") && closeCtx(false), true);
document.addEventListener("wheel", (e) => !e.target.closest("#ctx, #ctx-sub") && closeCtx(false), { passive: true });
window.addEventListener("resize", () => closeCtx(false));
window.addEventListener("blur", () => closeCtx(false));

const go = (h) => () => (location.hash = h);
function personItems(key, anchor) {
  const m = member(key);
  const run = runningOf(key)[0];
  const here = S.route.view === "dm" && S.route.a === key;
  const canMention = !!m.agent && !!COMP.opts?.mentions && !!COMP.node?.isConnected;
  return [
    { label: L.act.profile, icon: "user", run: () => anchor?.isConnected && openPop(key, anchor) },
    m.agent && !here ? { label: L.act.message, icon: "chat", run: go(href("dm", "dm", key)) } : null,
    canMention ? { label: L.act.mention, icon: "at", run: () => insertMention(key) } : null,
    run ? { label: L.act.watch, icon: "watch", run: go(runHref(run)) } : null,
    SEP,
    PEEP && knownMember(key) ? { label: L.act.changeAvatar, icon: "pencil", run: () => openAvatarEditor(key, anchor) } : null,
    { label: L.act.copyUsername, icon: "copy", run: () => copyText(isOwner(key) ? META.owner : key) },
  ];
}
function linkItems(h) {
  return [
    { label: L.act.newTab, icon: "external", run: () => window.open(absUrl(h), "_blank", "noopener") },
    { label: L.act.copyLink, icon: "link", run: () => copyText(absUrl(h), L.act.copiedLink) },
  ];
}
const readItem = (sk, last) => (isUnread(sk, last) ? { label: L.act.markRead, icon: "checks", run: () => markSeen(sk, last) && renderSidebar() } : null);
const projectItems = (slug) => [
  readItem(feedKey(slug), act().projects?.[slug]),
  SEP,
  { label: L.act.tasks, icon: "listChecks", run: go(href(slug, "tasks")) },
  { label: L.act.logs, icon: "watch", run: go(href(slug, "logs")) },
  SEP,
  ...linkItems(href(slug, "chat")),
];
function dmItems(key, row) {
  const face = row.querySelector(".av");
  if (key === "manager") return [readItem(CMD, act().commands), SEP, ...linkItems(CMD_HREF), SEP, personItems(key, face).find((x) => x?.icon === "pencil")];
  return [readItem(dmKey(key), act().dms?.[key]), { label: L.act.closeDM, icon: "x", run: () => closeDM(key) }, SEP, ...personItems(key, face).filter((x) => x?.icon !== "chat")];
}
function logItems(x, anchor) {
  return [x.file ? { label: L.act.openLog, icon: "watch", run: go(runHref(x)) } : null, ...(x.file ? linkItems(runHref(x)) : []), SEP, ...personItems(x.agent, anchor.querySelector(".av")).slice(0, 2)];
}
function taskItems({ t, slug }, anchor) {
  const ow = member(t.owner);
  return [
    ow.agent ? { label: tr(L.act.askAbout, { name: ow.name, id: t.id }), icon: "chat", run: () => draftTo(chanKey(slug), `@${t.owner} #${t.id} `, href(slug, "chat")) } : null,
    { label: L.act.copyTask, icon: "copy", run: () => copyText(`#${t.id} ${t.title}`) },
    SEP,
    { label: L.act.profile, icon: "user", run: () => openPop(t.owner, anchor.querySelector(".av")) },
  ];
}
function toolItems(item) {
  return [{ label: L.act.copyInput, icon: "copy", run: () => copyText(item.input) }, item.out != null ? { label: L.act.copyOutput, icon: "copy", run: () => copyText(item.out) } : null];
}
// Quick reactions on top, then replying and forwarding, then the rest.
function messageItems(d) {
  const own = isOwner(d.key);
  const sk = seenKeyOfRoute();
  const pinned = d.sid && pinOf(d.sid);
  const speaking = SPEAK.on(d);
  return [
    d.sid ? { node: quickRow(d) } : null,
    d.sid ? { label: L.act.react, icon: "smilePlus", sub: () => emojiGrid((e) => toggleReact(d, e)) } : null,
    SEP,
    d.canReply && COMP.node?.isConnected ? { label: L.act.reply, icon: "reply", run: () => startReply(d) } : null,
    d.text ? { label: L.act.forward, icon: "forward", run: () => forwardMsg(d) } : null,
    SEP,
    d.text ? { label: L.act.copyText, icon: "copy", run: () => copyText(d.text) } : null,
    d.sid ? { label: pinned ? L.act.unpin : L.act.pin, icon: pinned ? "pinOff" : "pin", run: () => togglePin(d) } : null,
    !own && sk && d.at ? { label: L.act.markUnread, icon: "messageDot", run: () => markUnread(sk, d.at) } : null,
    d.sid ? { label: L.act.copyMessageLink, icon: "link", run: () => copyText(absUrl(msgHref(d.conv, d.sid)), L.act.copiedLink) } : null,
    d.text && (SPEAK.ok || cloudVoice()) ? { label: speaking ? L.act.stopSpeaking : L.act.speak, icon: speaking ? "volumeX" : "volume", run: () => speak(d) } : null,
    SEP,
    d.sid ? { label: L.act.copyMessageId, icon: "idCard", run: () => copyText(d.sid, L.act.copiedId) } : null,
    !own && d.text && knownMember(d.key) ? { label: L.act.report, icon: "flag", danger: true, run: () => reportMessage(d) } : null,
  ];
}
// What an agent wrote can be reported, as in the phone app; reports stay on this server (Settings, Maintenance).
function reportMessage(d) {
  const T = L.report;
  openForm(
    {
      title: T.title,
      submit: T.submit,
      inputs: [
        { key: "reason", label: T.reason, type: "select", options: T.reasons.map((x) => ({ value: x, label: x })) },
        { key: "note", label: T.note, type: "multiline", optional: true, max: 1000 },
      ],
      send: (v) => api("/api/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...v, text: String(d.text).slice(0, 6000), from: seedOf(d.key), at: d.at, app: "web" }) }).then(() => T.sent),
    },
    { face: { avatar: d.key } },
  );
}
// Marking a message unread puts the NEW line above it and the channel back among the unread, until you leave it.
function markUnread(sk, at) {
  if (!SEEN) return;
  const before = new Date(Date.parse(at) - 1).toISOString();
  SEEN[sk] = before;
  store.set("cf.seen.v1", SEEN);
  Object.assign(S, { holdUnread: S.chKey, newSince: before, newUntil: null });
  paintChannel();
  renderSidebar();
}
const ROWMENU = new WeakMap(); // rows that bring their own menu: node → () => items
// What a right-click on this element offers, or null for the browser's own menu.
function ctxFor(t) {
  if (!t.closest("#app") || t.closest("input, textarea, [contenteditable], .txt a, .attach-img, .attach-file, pre, #ctx, #ctx-sub")) return null;
  if (String(getSelection() ?? "").trim() && t.closest(".txt, .step-body")) return null;
  const own = t.closest(".cf, .fx-row, .fx-hit");
  if (own && ROWMENU.has(own) && !t.closest(".cx-body")) return String(getSelection() ?? "").trim() ? null : { items: ROWMENU.get(own)(), from: own };
  const tool = t.closest(".step");
  if (tool && TOOLDATA.has(tool)) return { items: toolItems(TOOLDATA.get(tool)), from: tool };
  const dm = t.closest(".ch.dm");
  if (dm) return { items: dmItems(dm.dataset.key, dm), from: dm, label: member(dm.dataset.key).name };
  const ch = t.closest(".ch[data-chan]");
  if (ch) return { items: projectItems(ch.dataset.chan), from: ch, label: projectName(ch.dataset.chan) };
  const log = t.closest(".run, .lrow");
  if (log && LOGDATA.has(log)) return { items: logItems(LOGDATA.get(log), log), from: log };
  const person = t.closest(".who, .mention, .msg > .av, .owner-link, .lrow[data-key], .gnode[data-key], .profile .av");
  if (person?.dataset.key) return { items: personItems(person.dataset.key, person.querySelector?.(".av") ?? person), from: person, label: member(person.dataset.key).name };
  const card = t.closest(".task");
  if (card && POSTDATA.has(card)) return { items: taskItems(POSTDATA.get(card), card), from: card };
  const msg = t.closest(".msg");
  if (msg && MSGDATA.has(msg)) return { items: messageItems(MSGDATA.get(msg)), from: msg, label: L.act.messageActions };
  return null;
}
function openCtxAt(target, at) {
  const c = ctxFor(target);
  if (!c) return false;
  if (c.from.classList.contains("msg") && innerWidth > 760) attachTools(c.from, true);
  return openCtx(c.items, at, c.from.matches("a, button, [tabindex]") ? c.from : target.closest("a, button, [tabindex]") || c.from, c.label);
}
let lastPointer = 0;
document.addEventListener("pointerdown", () => (lastPointer = Date.now()), true);
document.addEventListener("contextmenu", (e) => {
  if (!CTX.node.hidden && Date.now() - CTX.at < 800) return e.preventDefault();
  // From the keyboard (Shift+F10, the menu key) the menu opens at the focused element.
  const r = e.target.getBoundingClientRect?.();
  const at = Date.now() - lastPointer > 1000 && r ? { x: r.left + 12, y: r.top + Math.min(r.height, 28) } : { x: e.clientX, y: e.clientY };
  if (openCtxAt(e.target, at)) e.preventDefault();
});
// A long press on a touch screen opens the same menu (iOS never sends contextmenu).
let press = null;
document.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "touch") return;
  clearTimeout(press?.timer);
  const p = { x: e.clientX, y: e.clientY, target: e.target, fired: false };
  p.timer = setTimeout(() => {
    if (!CTX.node.hidden && Date.now() - CTX.at < 800) return;
    p.fired = openCtxAt(p.target, { x: p.x, y: p.y });
    if (p.fired) navigator.vibrate?.(8);
  }, 480);
  press = p;
});
document.addEventListener("pointermove", (e) => press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10 && (clearTimeout(press.timer), (press = null)), { passive: true });
document.addEventListener("pointercancel", () => press && (clearTimeout(press.timer), (press = null)));
document.addEventListener("pointerup", () => press && clearTimeout(press.timer));
// The tap that ends a long press doesn't also follow the link underneath.
document.addEventListener(
  "click",
  (e) => {
    if (press?.fired && !e.target.closest("#ctx, #ctx-sub")) e.preventDefault(), e.stopPropagation();
    if (press?.fired) press = null;
  },
  true,
);


// ---------- reactions, pins, forwarding, links to messages ----------
// A message's id: a 53-bit hash of what names it, in base 36. The same message gets the same id wherever it shows
// (its project's chat and the team's activity), so a reaction or a pin follows it, and a link to it can find it.
function sidOf(str) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(8, "0");
}
const NO_MARKS = { react: {}, pins: [] };
const marksNow = () => S.st?.marks ?? NO_MARKS;
const reactsOf = (sid) => marksNow().react[sid] ?? [];
const pinOf = (sid) => marksNow().pins.find((p) => p.sid === sid);
function convHref(conv) {
  const k = conv.slice(2);
  if (conv.startsWith("c:")) return CMD_HREF;
  if (conv.startsWith("d:")) return href("dm", "dm", k);
  return k === "all" ? href("hq", "activity") : `${href(k, "chat")}/chat`;
}
const msgHref = (conv, sid) => `${convHref(conv)}/${sid}`;
function setMarks(m) {
  if (!S.st) return;
  S.st.marks = m;
  paintChannel();
  paintPins();
}
async function saveMark(body, before) {
  try {
    const j = await api("/api/mark", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setMarks(j.marks);
    return true;
  } catch (err) {
    setMarks(before);
    if (err.message !== "401") toast(tr(L.act.saveFailed, { msg: err.message }), "x");
    return false;
  }
}

// Reactions: the owner's, kept on the server. The picker's quick row leads with the ones used most.
const EMOJI = Object.keys(L.emoji);
const EMOJI_COLS = 8;
const emojiName = (e) => L.emoji[e] ?? e;
const emojiUse = store.get("cf.emoji.v1", {});
const quickEmoji = () => [...EMOJI].sort((a, b) => (emojiUse[b] ?? 0) - (emojiUse[a] ?? 0)).slice(0, 4);
function toggleReact(d, e) {
  if (!d?.sid) return;
  const before = marksNow();
  const list = reactsOf(d.sid);
  const had = list.includes(e);
  if (!had) emojiUse[e] = (emojiUse[e] ?? 0) + 1;
  store.set("cf.emoji.v1", emojiUse);
  const react = { ...before.react, [d.sid]: had ? list.filter((x) => x !== e) : [...list, e] };
  if (!react[d.sid].length) delete react[d.sid];
  setMarks({ ...before, react });
  saveMark({ sid: d.sid, react: e }, before);
}
// `ext` are the reactions from the other side of a mirrored channel (Discord): shown, but not toggled from here.
function reactBar(sid, ext = []) {
  const list = sid ? reactsOf(sid) : [];
  if (!list.length && !ext?.length) return null;
  return el(
    "div",
    { class: "reacts" },
    (ext ?? []).map((x) => {
      const t = x.me && x.n === 1 ? tr(L.commands.managerReacted, { e: x.e }) : tr(L.commands.reactedThere, { e: x.e, n: x.n });
      return el("span", { class: `react ext ${x.me ? "mgr" : ""}`, role: "img", "aria-label": t, "data-tip": t }, el("span", { class: "re" }, x.e), el("span", { class: "rn" }, String(x.n)));
    }),
    list.map((e) => {
      const t = tr(L.act.youReacted, { name: emojiName(e) });
      return el("button", { type: "button", class: "react me", "data-emoji": e, "aria-pressed": "true", "aria-label": t, "data-tip": t }, el("span", { class: "re" }, e), el("span", { class: "rn" }, "1"));
    }),
    sid ? el("button", { type: "button", class: "react react-add", "aria-label": L.act.react, "data-tip": L.act.react }, icon("smilePlus", "ico-16")) : null,
  );
}
const emoButton = (e, on, label, pick) =>
  el(
    "button",
    {
      type: "button",
      role: "menuitem",
      class: `emo ${on ? "on" : ""}`,
      "aria-label": label,
      onclick: () => {
        closeCtx(false);
        pick(e);
      },
    },
    e,
  );
function quickRow(d) {
  const mine = reactsOf(d.sid);
  return el(
    "div",
    { class: "quick", role: "group", "aria-label": L.act.react },
    quickEmoji().map((e) => emoButton(e, mine.includes(e), tr(L.act.reactWith, { name: emojiName(e) }), (x) => toggleReact(d, x))),
  );
}
const emojiGrid = (pick) => el("div", { class: "emoji-grid", role: "group", "aria-label": L.act.emojiPicker }, EMOJI.map((e) => emoButton(e, false, emojiName(e), pick)));

// Pins: what the owner wants to keep at hand in a conversation, listed from the menu under its name.
function togglePin(d) {
  const before = marksNow();
  const was = pinOf(d.sid);
  const pins = before.pins.filter((p) => p.sid !== d.sid);
  const from = isOwner(d.key) ? "owner" : d.key;
  if (!was) pins.push({ sid: d.sid, conv: d.conv, from, at: d.at ?? "", text: String(d.text ?? "").slice(0, 400), pinnedAt: new Date().toISOString() });
  setMarks({ ...before, pins });
  saveMark(was ? { sid: d.sid, pin: false } : { sid: d.sid, pin: true, conv: d.conv, from, at: d.at ?? "", text: String(d.text ?? "").slice(0, 400) }, before).then(
    (ok) => ok && toast(was ? L.act.unpinnedToast : L.act.pinnedToast, was ? "pinOff" : "pin"),
  );
}
// The team's activity gathers every channel, so its pins do too.
const pinsFor = (sk) => marksNow().pins.filter((p) => (sk === "f:all" ? p.conv.startsWith("f:") : p.conv === sk)).reverse();
const PINS = { node: el("div", { class: "pins", id: "pins", role: "dialog", tabindex: "-1", hidden: true }) };
function openPins() {
  closeCtx(false);
  closePop();
  PINS.node.hidden = false;
  paintPins();
  PINS.node.focus({ preventScroll: true });
}
function closePins(restore = false) {
  if (PINS.node.hidden) return;
  PINS.node.hidden = true;
  if (restore) $(".title-btn")?.focus();
}
function paintPins() {
  if (PINS.node.hidden) return;
  const sk = seenKeyOfRoute();
  const list = sk ? pinsFor(sk) : [];
  PINS.node.setAttribute("aria-label", L.pins.title);
  fill(
    PINS.node,
    el("h2", {}, L.pins.title),
    el(
      "div",
      { class: "pins-list" },
      list.length
        ? list.map((p) =>
            el(
              "div",
              { class: "pin" },
              avatar(p.from, 24),
              el("div", { class: "pin-body" }, el("div", { class: "meta" }, who(p.from), p.at ? stamp(p.at) : null), el("div", { class: "txt", html: md(p.text) })),
              el(
                "div",
                { class: "pin-acts" },
                el("button", { type: "button", class: "pin-jump", onclick: () => jumpToMsg(p.conv, p.sid) }, L.pins.jump),
                el(
                  "button",
                  {
                    type: "button",
                    class: "pin-x",
                    "aria-label": L.pins.unpin,
                    "data-tip": L.pins.unpin,
                    onclick: () => togglePin({ sid: p.sid, key: p.from, conv: p.conv, at: p.at, text: p.text }),
                  },
                  icon("x", "ico-16"),
                ),
              ),
            ),
          )
        : nothing(L.pins.none),
    ),
  );
  const r = $(".title-btn").getBoundingClientRect();
  PINS.node.style.top = `${Math.round(r.bottom + 4)}px`;
  PINS.node.style.left = `${Math.max(8, Math.min(Math.round(r.left), innerWidth - PINS.node.offsetWidth - 8))}px`;
}
PINS.node.addEventListener("keydown", (e) => e.key === "Escape" && (e.stopPropagation(), closePins(true)));
document.addEventListener("pointerdown", (e) => !PINS.node.hidden && !e.target.closest("#pins, #ctx, #ctx-sub") && closePins(), true);

// A link to a message opens its conversation scrolled to it; within the open conversation it just scrolls there.
function rowOf(sid) {
  const find = () => [...chEl().querySelectorAll(".msg")].find((n) => MSGDATA.get(n)?.sid === sid);
  if (find() || !S.folds.length) return find();
  S.folds = []; // it may be inside a round that is folded
  paintChannel();
  return find();
}
function showRow(row) {
  row.scrollIntoView({ block: "center", behavior: RM.matches ? "auto" : "smooth" });
  row.classList.remove("flash");
  void row.offsetWidth;
  row.classList.add("flash");
}
function jumpToMsg(conv, sid) {
  closePins();
  const here = seenKeyOfRoute();
  const row = (here === conv || here === "f:all") && rowOf(sid);
  if (row) return showRow(row);
  const h = msgHref(conv, sid);
  if (location.hash === h) return toast(L.act.notFound, "x");
  location.hash = h;
}
function jumpPending() {
  const sid = S.jumpTo;
  if (!sid || !S.ch) return;
  S.jumpTo = null;
  const row = rowOf(sid);
  if (row) requestAnimationFrame(() => showRow(row));
  else toast(L.act.notFound, "x");
}

// Forward: pick a channel or an agent, and the message waits there in the composer, quoted, for a word of your own.
function forwardMsg(d) {
  openJump("", document.activeElement, { forward: d });
}
function forwardTo(d, it) {
  const where = d.conv?.startsWith("f:") ? chanName(d.conv === "f:all" ? null : d.conv.slice(2)) : "";
  const head = `> ${tr(L.act.forwarded, { name: member(d.key).name, where })}`;
  const body = String(d.text).slice(0, 1600).split("\n").map((l) => `> ${l}`).join("\n");
  draftTo(it.draft, `${head}\n${body}\n`, it.to);
}
// Starts a message somewhere: in the open composer, or as that conversation's draft, then goes there.
function draftTo(ck, text, h) {
  if (COMP.key === ck && COMP.ta?.isConnected) {
    COMP.ta.value = text;
    autosize(COMP.ta);
    COMP.ta.focus();
    COMP.ta.setSelectionRange(text.length, text.length);
    return;
  }
  COMP.drafts.set(ck, text);
  S.focusComposer = true;
  location.hash = h;
}

// Speak Message reads it aloud with the browser's own voice. Agents often write in the owner's language; a handful
// of common words tells Indonesian from the browser's default.
// With ElevenLabs or OpenAI picked in Settings → Voice, the server makes the sound in the author's own voice instead.
const SPEAK = { ok: "speechSynthesis" in window, key: null, on: (d) => (CLOUD.key != null && CLOUD.key === (d.sid ?? d.text)) || (SPEAK.ok && speechSynthesis.speaking && SPEAK.key === (d.sid ?? d.text)) };
const CLOUD = { audio: null, key: null };
const cloudVoice = () => !!S.st?.voice?.speak && S.st.voice.speak !== "device";
async function speakCloud(d) {
  const key = d.sid ?? d.text;
  const was = CLOUD.key === key;
  CLOUD.audio?.pause();
  if (SPEAK.ok) speechSynthesis.cancel();
  CLOUD.key = null;
  if (was) return;
  CLOUD.key = key;
  try {
    const r = await fetch("/api/speak", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: d.text, who: isOwner(d.key) ? "owner" : d.key }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || tr(L.serverReplied, { status: r.status }));
    const url = URL.createObjectURL(await r.blob());
    if (CLOUD.key !== key) return URL.revokeObjectURL(url);
    const a = (CLOUD.audio = new Audio(url));
    a.onended = a.onerror = () => {
      URL.revokeObjectURL(url);
      if (CLOUD.key === key) CLOUD.key = null;
    };
    await a.play();
  } catch (err) {
    if (CLOUD.key === key) CLOUD.key = null;
    toast(err.message, "x");
  }
}
const ID_WORDS = new Set("yang dan di ini itu saya sudah untuk tidak ada dengan kamu bisa akan ke dari juga lagi aja udah gak nggak belum karena sedang kami".split(" "));
function speak(d) {
  if (cloudVoice()) return speakCloud(d);
  const was = SPEAK.on(d);
  speechSynthesis.cancel();
  if (was) return (SPEAK.key = null);
  const text = String(d.text)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*_`>#~|]/g, "")
    .slice(0, 4000);
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const id = words.filter((w) => ID_WORDS.has(w)).length;
  const u = new SpeechSynthesisUtterance(text);
  if (id >= 2 && id / words.length > 0.06) u.lang = "id-ID";
  const key = (SPEAK.key = d.sid ?? d.text);
  u.onend = u.onerror = () => SPEAK.key === key && (SPEAK.key = null);
  speechSynthesis.speak(u);
}

// ---------- the toolbar on a hovered message ----------
// Top right of the hovered message: a reaction, Reply, and More for the full menu. One toolbar moves from message to message instead of one per message.
const TOOLS = { node: el("div", { class: "msg-tools", role: "toolbar" }), row: null };
function attachTools(row, pinned = false) {
  const d = MSGDATA.get(row);
  if (!d) return;
  TOOLS.node.classList.toggle("pinned", pinned);
  TOOLS.node.setAttribute("aria-label", L.act.messageActions);
  if (TOOLS.row === row && TOOLS.node.parentNode === row) return;
  TOOLS.row = row;
  const b = (ic, text, run) =>
    el(
      "button",
      {
        type: "button",
        class: "mt-btn",
        "aria-label": text,
        "data-tip": text,
        onclick: (e) => {
          e.stopPropagation();
          run(e.currentTarget);
        },
      },
      icon(ic, "ico-16"),
    );
  const below = (btn) => {
    const r = btn.getBoundingClientRect();
    TOOLS.node.classList.add("pinned");
    return { x: r.right, y: r.bottom + 6 };
  };
  fill(
    TOOLS.node,
    d.sid ? b("smilePlus", L.act.react, (btn) => openCtx([{ node: emojiGrid((e) => toggleReact(d, e)) }], below(btn), btn, L.act.emojiPicker)) : null,
    d.canReply && COMP.node?.isConnected ? b("reply", L.act.reply, () => startReply(d)) : null,
    b("more", L.act.more, (btn) => openCtx(messageItems(d), below(btn), btn, L.act.messageActions)),
  );
  row.append(TOOLS.node);
}
function detachTools() {
  if (TOOLS.node.classList.contains("pinned") && !CTX.node.hidden) return;
  TOOLS.node.classList.remove("pinned");
  TOOLS.node.remove();
  TOOLS.row = null;
}
chEl().addEventListener("pointerover", (e) => {
  if (e.pointerType !== "mouse" || e.target.closest(".msg-tools")) return;
  const row = e.target.closest(".msg");
  if (row && MSGDATA.has(row)) attachTools(row);
  else detachTools();
});
// A reaction under a message: clicking it takes it back; the smiley after them adds another.
chEl().addEventListener("click", (e) => {
  const b = e.target.closest(".react");
  const d = b && !b.classList.contains("ext") && MSGDATA.get(b.closest(".msg"));
  if (!d) return;
  if (b.dataset.emoji) return toggleReact(d, b.dataset.emoji);
  const r = b.getBoundingClientRect();
  openCtx([{ node: emojiGrid((x) => toggleReact(d, x)) }], { x: r.left, y: r.bottom + 6 }, b, L.act.emojiPicker);
});
chEl().addEventListener("pointerleave", detachTools);
chEl().addEventListener("focusin", (e) => {
  const row = e.target.closest(".msg");
  if (row && MSGDATA.has(row) && !e.target.closest(".msg-tools")) attachTools(row);
});

// ---------- the image viewer ----------
// An image opens over everything: who sent it and when at the top left; zoom, the original, a download
// and close at the top right; the channel's other images an arrow away. Escape, a click beside the image or a swipe
// down closes it, and focus goes back to the image it came from. Clicking the image zooms; drag to look around.
const VIEW = { node: null, items: [], i: 0, from: null, zoomed: false, dragged: false };
function viewerNode() {
  if (VIEW.node) return VIEW.node;
  const btn = (cls, ic, label, on) => el("button", { type: "button", class: `vw-btn ${cls}`, "aria-label": label, "data-tip": label, onclick: on }, icon(ic, "ico-20"));
  VIEW.img = el("img", { alt: "", draggable: "false" });
  VIEW.img.addEventListener("load", () => VIEW.node.classList.remove("loading"));
  VIEW.zoom = btn("", "zoomIn", L.viewer.zoomIn, () => zoomViewer());
  VIEW.open = el("a", { class: "vw-btn", target: "_blank", rel: "noopener", "aria-label": L.viewer.open, "data-tip": L.viewer.open }, icon("external", "ico-20"));
  VIEW.dl = el("a", { class: "vw-btn", "aria-label": L.viewer.download, "data-tip": L.viewer.download }, icon("download", "ico-20"));
  VIEW.close = btn("vw-close", "x", L.viewer.close, () => closeViewer());
  VIEW.prev = btn("vw-nav prev", "chevL", L.viewer.prev, () => stepViewer(-1));
  VIEW.next = btn("vw-nav next", "chevR", L.viewer.next, () => stepViewer(1));
  VIEW.who = el("div", { class: "vw-who" });
  VIEW.foot = el("div", { class: "vw-foot" });
  VIEW.stage = el("div", { class: "vw-stage" }, VIEW.img);
  VIEW.node = el(
    "div",
    { class: "viewer", role: "dialog", "aria-modal": "true", "aria-label": L.viewer.label, hidden: true },
    el("div", { class: "vw-top" }, VIEW.who, el("div", { class: "vw-tools" }, el("div", { class: "vw-group" }, VIEW.zoom, VIEW.open, VIEW.dl), VIEW.close)),
    VIEW.stage,
    VIEW.prev,
    VIEW.next,
    VIEW.foot,
  );
  VIEW.node.addEventListener("click", (e) => {
    if (VIEW.dragged) return void (VIEW.dragged = false);
    if (e.target === VIEW.img) return zoomViewer(!VIEW.zoomed, e);
    if (e.target === VIEW.node || e.target === VIEW.stage || e.target.closest(".vw-foot")) closeViewer();
  });
  // Drag to look around a zoomed image; on a touch screen, swipe sideways for the next one and down to close.
  let drag = null;
  VIEW.stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, sl: VIEW.stage.scrollLeft, st: VIEW.stage.scrollTop, moved: false, touch: e.pointerType !== "mouse" };
    if (VIEW.zoomed && !drag.touch) VIEW.stage.setPointerCapture(e.pointerId);
  });
  VIEW.stage.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
    if (VIEW.zoomed && !drag.touch) (VIEW.stage.scrollLeft = drag.sl - dx), (VIEW.stage.scrollTop = drag.st - dy);
    else if (drag.touch && !VIEW.zoomed) (VIEW.img.style.transition = "none"), (VIEW.img.style.transform = `translate(${dx}px, ${Math.max(0, dy)}px)`);
  });
  const drop = (e) => {
    const d = drag;
    drag = null;
    if (!d) return;
    VIEW.dragged = d.moved;
    VIEW.img.style.transition = "";
    VIEW.img.style.transform = "";
    if (!d.touch || VIEW.zoomed || e.type === "pointercancel") return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) stepViewer(dx < 0 ? 1 : -1);
    else if (dy > 90) closeViewer();
  };
  VIEW.stage.addEventListener("pointerup", drop);
  VIEW.stage.addEventListener("pointercancel", drop);
  document.body.append(VIEW.node);
  return VIEW.node;
}
function openViewer(a) {
  const scope = a.closest(".scroller, .pics") ?? a.parentElement;
  const list = [...scope.querySelectorAll("a.attach-img[data-view]")];
  VIEW.items = list.map((x) => ({ url: x.getAttribute("href"), name: x.dataset.fname, key: x.dataset.key || "system", who: x.dataset.who, at: x.dataset.at }));
  VIEW.i = Math.max(0, list.indexOf(a));
  VIEW.from = a;
  closePop();
  viewerNode().hidden = false;
  paintViewer();
  VIEW.close.focus({ preventScroll: true });
}
function closeViewer() {
  if (!VIEW.node || VIEW.node.hidden) return;
  VIEW.node.hidden = true;
  VIEW.img.removeAttribute("src");
  if (VIEW.from?.isConnected) VIEW.from.focus({ preventScroll: true });
}
function stepViewer(d) {
  const i = VIEW.i + d;
  if (i < 0 || i >= VIEW.items.length) return;
  VIEW.i = i;
  paintViewer();
}
function paintViewer() {
  const it = VIEW.items[VIEW.i];
  zoomViewer(false);
  VIEW.node.classList.add("loading");
  VIEW.img.src = it.url;
  VIEW.img.alt = it.name || "";
  // A new image settles in; the first one rides in with the viewer.
  VIEW.img.classList.remove("swap");
  void VIEW.img.offsetWidth;
  VIEW.img.classList.add("swap");
  VIEW.open.href = it.url;
  VIEW.dl.href = it.url;
  VIEW.dl.setAttribute("download", it.name || "");
  fill(VIEW.who, avatar(it.key, 32), el("div", { class: "vw-meta" }, el("b", {}, it.who || member(it.key).name), it.at ? el("span", {}, fullDate(it.at)) : null));
  const many = VIEW.items.length > 1;
  VIEW.prev.hidden = VIEW.next.hidden = !many;
  VIEW.prev.disabled = VIEW.i === 0;
  VIEW.next.disabled = VIEW.i === VIEW.items.length - 1;
  fill(VIEW.foot, it.name ? el("span", { class: "vw-name" }, it.name) : null, many ? el("span", { class: "vw-count" }, tr(L.viewer.count, { i: VIEW.i + 1, n: VIEW.items.length })) : null);
  for (const j of [VIEW.i - 1, VIEW.i + 1]) if (VIEW.items[j]) new Image().src = VIEW.items[j].url;
}
// Zoom shows the image at full size (at least twice what fits), centred on where it was clicked.
function zoomViewer(on = !VIEW.zoomed, e = null) {
  const img = VIEW.img;
  const r = img.getBoundingClientRect();
  VIEW.zoomed = on;
  VIEW.stage.classList.toggle("zoomed", on);
  img.style.width = on ? `${Math.round(Math.max(img.naturalWidth, r.width * 2))}px` : "";
  fill(VIEW.zoom, icon(on ? "zoomOut" : "zoomIn", "ico-20"));
  VIEW.zoom.setAttribute("aria-label", on ? L.viewer.zoomOut : L.viewer.zoomIn);
  VIEW.zoom.dataset.tip = on ? L.viewer.zoomOut : L.viewer.zoomIn;
  if (!on || !r.width) return;
  const fx = e ? (e.clientX - r.left) / r.width : 0.5;
  const fy = e ? (e.clientY - r.top) / r.height : 0.5;
  const s = VIEW.stage;
  s.scrollLeft = fx * s.scrollWidth - s.clientWidth / 2;
  s.scrollTop = fy * s.scrollHeight - s.clientHeight / 2;
}
document.addEventListener(
  "keydown",
  (e) => {
    if (!VIEW.node || VIEW.node.hidden) return;
    const stop = () => (e.preventDefault(), e.stopImmediatePropagation());
    if (e.key === "Escape") stop(), VIEW.zoomed ? zoomViewer(false) : closeViewer();
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") stop(), stepViewer(e.key === "ArrowLeft" ? -1 : 1);
    else if (e.key === "Tab") {
      const f = [...VIEW.node.querySelectorAll("button:not([hidden]):not(:disabled), a[href]")];
      const i = f.indexOf(document.activeElement);
      if (i < 0 || (e.shiftKey ? i === 0 : i === f.length - 1)) stop(), f[e.shiftKey ? f.length - 1 : 0].focus();
    }
  },
  true,
);
$(".app").addEventListener("click", (e) => {
  const up = e.target.closest("[data-cancel]");
  if (up) return UPLOADS.live.get(up.dataset.cancel)?.abort();
  const a = e.target.closest("a.attach-img[data-view]");
  if (!a || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  openViewer(a);
});

// ---------- dropping files on the window ----------
// Files dragged anywhere over the web app go to the open conversation's composer; a card says where.
const DROP = el("div", { class: "drop-zone", hidden: true }, el("div", { class: "dz-card" }, el("span", { class: "dz-ico" }, icon("upload", "ico-28")), el("b", { class: "dz-title" })));
document.body.append(DROP);
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files");
const canDrop = () => !!COMP.node?.isConnected && !COMP.opts?.disabled && !$("#app").hidden;
document.addEventListener("dragenter", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  if (dragDepth++ === 0 && canDrop()) {
    DROP.querySelector(".dz-title").textContent = tr(L.upload.dropTitle, { where: COMP.opts.where ?? COMP.opts.label });
    DROP.hidden = false;
  }
});
document.addEventListener("dragover", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = canDrop() ? "copy" : "none";
});
document.addEventListener("dragleave", (e) => {
  if (hasFiles(e) && --dragDepth <= 0) (dragDepth = 0), (DROP.hidden = true);
});
// A file let go anywhere else would replace the web app with the file; it is always caught here.
document.addEventListener("drop", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  DROP.hidden = true;
  if (canDrop()) addFiles(e.dataTransfer.files);
});

// ---------- copy buttons on code and tool output ----------
const PRECOPY = el("button", { type: "button", class: "pre-copy", "aria-label": L.act.copyCode, "data-tip": L.act.copyCode }, icon("copy", "ico-16"));
PRECOPY.addEventListener("click", async (e) => {
  e.stopPropagation();
  const pre = PRECOPY.parentNode;
  if (!pre) return;
  if (await copyText(pre.querySelector("code")?.textContent ?? pre.textContent)) {
    fill(PRECOPY, icon("check", "ico-16"));
    setTimeout(() => fill(PRECOPY, icon("copy", "ico-16")), 1400);
  }
});
$(".app").addEventListener("pointerover", (e) => {
  const pre = e.target.closest(".txt pre, .step-body pre");
  if (pre && PRECOPY.parentNode !== pre) pre.append(PRECOPY);
});
document.body.append(TIP.node, TOAST, CTX.back, CTX.node, CTX.sub, PINS.node);

// ---------- loop ----------
let timer = null;
let stateAt = 0;
async function tick() {
  clearTimeout(timer);
  try {
    // While a reply streams in, an answer is awaited or an agent works in the open channel, the channel is asked
    // about three times as often; the rest of the team's state keeps its usual pace.
    if (!S.hot || Date.now() - stateAt > 2400) {
      await loadState();
      stateAt = Date.now();
    }
    await loadChannel();
    await loadPanel();
    if (S.offline) (S.offline = false), renderSidebar();
  } catch (err) {
    if (err.message === "401") return;
    if (!S.offline) (S.offline = true), S.st && renderSidebar();
  }
  // The desktop app is there to tell you about a message while its window is closed.
  timer = setTimeout(tick, document.hidden ? (window.chatforceDesktop ? 5000 : 15000) : S.hot ? 700 : 2500);
}
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (!$("#app").hidden) {
    if (Date.now() - hiddenAt > 10 * 60_000) S.foldFor = null; // back after a while: rounds that ended meanwhile fold
    S.chV = null; // repaint so the open channel counts as read
    tick();
  }
});
async function start() {
  S.route = parseRoute();
  S.jumpTo = S.route.m || null;
  try {
    await loadState();
  } catch {
    return;
  }
  $("#app").hidden = false;
  panelRoute();
  renderAll();
  tick();
  settingsRoute();
}
// Once every script is here: the page has several, and all of them take part in the first paint.
document.addEventListener("DOMContentLoaded", () => {
  const get = (path) => fetch(path).then((r) => r.json()).catch(() => ({}));
  Promise.all([get("/api/meta"), get("/api/setup")]).then(([m, first]) => {
    applyMeta(m);
    if (first.needed) showSetup();
    else start();
  });
});
