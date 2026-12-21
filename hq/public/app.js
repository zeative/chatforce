"use strict";
// Chatforce HQ client. No framework: versioned polling against /api, re-rendering only when data changes.
// The layout follows the Discord desktop client, folded into one company: a title bar, one sidebar (the company's places,
// its projects as channels, direct messages), the channel with its views as tabs, and a member list.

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
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  forum: '<path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/>',
  thread: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M13 8H7M17 12H7"/>',
  volume: '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6a1.4 1.4 0 0 1-1 .4H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="M16 9a5 5 0 0 1 0 6M19.4 18.4a9 9 0 0 0 0-12.8"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  send: '<path d="M14.5 21.7a.5.5 0 0 0 .9 0L22 3.4a.5.5 0 0 0-.6-.6L3.3 9.4a.5.5 0 0 0 0 .9l7.6 3.1a2 2 0 0 1 1.1 1.1z"/><path d="M21.9 2.1 11 13"/>',
  chevD: '<path d="m6 9 6 6 6-6"/>',
  chevR: '<path d="m9 18 6-6-6-6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  checks: '<path d="M18 6 7 17l-5-5M22 10l-7.5 7.5L13 16"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  arrow: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  loader: '<path d="M21 12a9 9 0 1 1-6.22-8.56"/>',
  message: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  crown: '<path d="M11.56 3.27a.5.5 0 0 1 .88 0l2.95 5.6a1 1 0 0 0 1.52.3l4.27-3.67a.5.5 0 0 1 .8.52l-2.83 10.25a1 1 0 0 1-.96.73H5.81a1 1 0 0 1-.96-.73L2.02 6.02a.5.5 0 0 1 .8-.52l4.27 3.66a1 1 0 0 0 1.52-.29z"/><path d="M5 21h14"/>',
  watch: '<path d="M10 7.75a.75.75 0 0 1 1.14-.64l3.67 2.25a.75.75 0 0 1 0 1.28l-3.67 2.25A.75.75 0 0 1 10 12.25z"/><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4M8 21h8"/>',
  pencil: '<path d="M21.17 6.81a1 1 0 0 0-3.98-3.98L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/>',
  shuffle: '<path d="m18 14 4 4-4 4M18 2l4 4-4 4"/><path d="M2 18h2a4 4 0 0 0 3.3-1.7l5.4-7.6A4 4 0 0 1 16 7h6M2 6h2a4 4 0 0 1 3.6 2.2M22 18h-6a4 4 0 0 1-3.3-1.8l-.4-.4"/>',
  undo: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
};
function icon(name, cls = "") {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("class", `ico ${cls}`);
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = ICONS[name];
  return s;
}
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
  n.title = text;
}
function applyMeta(m) {
  META = { ...META, ...m };
  document.title = META.brand;
  $("#login-brand").textContent = META.brand;
  $("#login-title").textContent = tr(L.login.title, { c: META.company });
  $("#pw-label").textContent = L.login.password;
  $("#login-btn").textContent = L.login.submit;
  fill($("#tb-brand"), mark(), META.brand);
  fill($("#jump-btn"), icon("search", "ico-14"), el("span", { class: "jump-btn-text" }, L.jump.button), el("kbd", {}, IS_MAC ? "⌘K" : "Ctrl K"));
  $("#jump-btn").setAttribute("aria-keyshortcuts", IS_MAC ? "Meta+K" : "Control+K");
  $("#me-name").textContent = META.owner;
  label("logout", L.logout);
  label("nav-toggle", L.openNav);
  label("jump-mobile", L.jump.title);
  $("#sidebar").setAttribute("aria-label", L.nav);
  $("#popout").setAttribute("aria-label", L.profile);
  $("#topbar-tabs").setAttribute("aria-label", L.channelViews);
  $("#q").placeholder = L.search;
  $("#q").setAttribute("aria-label", L.search);
}

// ---------- state ----------
const S = { st: null, stV: null, route: null, chKey: null, chV: null, ch: null, open: new Set(), pending: {}, firstPaint: true, showAllDone: false, q: "", tag: null, newSince: null, newUntil: null, offline: false };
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
const collapsed = new Set(store.get("cf.collapsed.v1", []));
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
  isOwner(key) ? { key: "owner", name: META.owner, role: L.ownerRole, agent: false } : (S.st?.members.find((m) => m.key === key) ?? { key, name: key, role: "", agent: false });
const runningOf = (key) => (S.st?.running || []).filter((r) => r.agent === key);
function statusOf(m) {
  if (isOwner(m.key) || m.key === "manager") return "online";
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
const fmtTime = (d) => new Intl.DateTimeFormat(L.locale, { hour: "2-digit", minute: "2-digit" }).format(d);
const dayKey = (d) => new Intl.DateTimeFormat("en-CA").format(d);
const isToday = (d) => dayKey(d) === dayKey(new Date());
const isYesterday = (d) => dayKey(d) === dayKey(new Date(Date.now() - 86_400_000));
// Discord's long stamp: "Today at 19:47", "Yesterday at 19:47", then the full date.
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
// "04.47" today, "kemarin 15.04" / "yesterday 15:04", then "19 Des 15.04".
function fmtSince(at) {
  const d = new Date(at);
  if (isNaN(d)) return "";
  if (isToday(d)) return fmtTime(d);
  if (isYesterday(d)) return `${L.yesterday.toLocaleLowerCase(L.locale)} ${fmtTime(d)}`;
  return `${new Intl.DateTimeFormat(L.locale, { day: "numeric", month: "short" }).format(d)} ${fmtTime(d)}`;
}
const fmtDate = (at) => {
  const d = new Date(at);
  return isNaN(d) ? "" : new Intl.DateTimeFormat(L.locale, { day: "numeric", month: "short", year: "numeric" }).format(d);
};
const fmtDay = (d) => new Intl.DateTimeFormat(L.locale, { day: "numeric", month: "long", year: "numeric" }).format(d);
function ago(at) {
  const s = Math.max(0, (Date.now() - new Date(at).getTime()) / 1000);
  if (s < 60) return L.ago.now;
  if (s < 3600) return tr(L.ago.m, { n: Math.floor(s / 60) });
  if (s < 86400) return tr(L.ago.h, { n: Math.floor(s / 3600) });
  return tr(L.ago.d, { n: Math.floor(s / 86400) });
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
function avatar(key, size = 24, withStatus = false) {
  const m = member(key);
  const a = el("span", { class: `av av-${size}`, "data-key": key, style: `--hue:${hueOf(key)}`, "aria-hidden": "true" }, face(key));
  if (withStatus) a.append(el("span", { class: `st ${statusOf(m)}` }));
  return a;
}
// The big avatar on a profile and the pencil on its banner open the avatar editor. Opened from a popout, focus
// returns to what opened the popout, since the popout itself closes.
let popAnchor = null;
function editFrom(e, key) {
  e.stopPropagation();
  const from = e.currentTarget.closest("#popout") ? popAnchor : e.currentTarget;
  closePop();
  openAvatarEditor(key, from);
}
const knownMember = (key) => isOwner(key) || !!S.st?.members.some((m) => m.key === key);
function editableAvatar(key, size) {
  if (!PEEP || !knownMember(key)) return avatar(key, size, true);
  return el(
    "button",
    {
      class: "av-edit",
      type: "button",
      "aria-label": tr(L.av.editFor, { name: member(key).name }),
      onclick: (e) => editFrom(e, key),
    },
    avatar(key, size, true),
    el("span", { class: "av-edit-hint", "aria-hidden": "true" }, icon("pencil", "ico-20")),
  );
}
const bannerEdit = (key) =>
  PEEP &&
  knownMember(key) &&
  el(
    "button",
    {
      class: "banner-edit",
      type: "button",
      title: L.av.edit,
      "aria-label": tr(L.av.editFor, { name: member(key).name }),
      onclick: (e) => editFrom(e, key),
    },
    icon("pencil", "ico-16"),
  );
function paintMe() {
  const me = $("#me-av");
  me.style.setProperty("--hue", hueOf("owner"));
  fill(me, face("owner"), el("span", { class: "st online" }));
}
const agentTag = (key) => (isOwner(key) ? icon("crown", "ico-14 crown") : el("span", { class: "tag-agent" }, L.agentTag));
const who = (key) => el("span", { class: `who ${isOwner(key) ? "owner" : ""}`, "data-key": key, role: "button", tabindex: "0" }, member(key).name);
const mention = (key, wake) =>
  el("span", { class: "mention", "data-key": key, role: "button", tabindex: "0", title: wake ? tr(L.wokeUp, { name: member(key).name }) : null }, wake ? icon("zap", "ico-12") : null, `@${member(key).name}`);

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
function loginError(msg) {
  $("#login-err").textContent = msg || "";
  if (msg) $("#pw").setAttribute("aria-invalid", "true");
  else $("#pw").removeAttribute("aria-invalid");
}
function showLogin(msg) {
  $("#app").hidden = true;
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
    const r = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: $("#pw").value }) });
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
$("#logout").append(icon("logout", "ico-18"));
$("#logout").addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST" });
  location.hash = "";
  showLogin();
});

// ---------- routing ----------
// #/hq, #/hq/logs, #/hq/overview, #/hq/run/<agent>/<file> · #/p/<slug>, #/p/<slug>/tasks, #/p/<slug>/logs,
// #/p/<slug>/run/<agent>/<file> · #/team · #/dm/<key>
function parseRoute() {
  const p = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (p[0] === "p" && p[1]) return { server: p[1], view: p[2] === "tasks" ? "board" : p[2] || "chat", a: p[3], b: p[4] };
  if (p[0] === "team") return { server: "dm", view: "team" };
  if (p[0] === "dm") return { server: "dm", view: p[1] ? "dm" : "team", a: p[1] };
  if (p[0] === "home") {
    // links from the first HQ version
    if (p[1] === "dm" && p[2]) return { server: "dm", view: "dm", a: p[2] };
    if (p[1] === "work") return { server: "hq", view: "run", a: p[2], b: p[3] };
    if (p[1] === "overview") return { server: "hq", view: "overview" };
  }
  return { server: "hq", view: p[0] === "hq" && p[1] ? p[1] : "activity", a: p[2], b: p[3] };
}
function href(server, view, a, b) {
  if (server === "dm") return view === "dm" && a ? `#/dm/${encodeURIComponent(a)}` : "#/team";
  const rest = [view === "board" ? "tasks" : view, a, b].filter(Boolean).map(encodeURIComponent).join("/");
  if (server === "hq") return view === "activity" ? "#/hq" : `#/hq/${rest}`;
  return view === "chat" ? `#/p/${encodeURIComponent(server)}` : `#/p/${encodeURIComponent(server)}/${rest}`;
}
const runHref = (server, x) => href(server === "dm" ? "hq" : server, "run", x.agent, x.file);
window.addEventListener("hashchange", () => {
  S.route = parseRoute();
  remember(location.hash);
  S.chV = null;
  S.ch = null;
  S.showAllDone = false;
  S.q = "";
  S.tag = null;
  $("#q").value = "";
  searchIcon();
  if (runsKey() !== null && runsCache.key !== runsKey()) loadRuns().then(() => S.st && renderMembers());
  $(".app").classList.remove("nav-open", "show-members");
  closePop();
  closeMenu();
  closeJump(false);
  renderAll();
  loadChannel();
});

// ---------- title bar ----------
// The title bar carries the one mark, the jump-to search and, only when it matters, the connection state.
function renderTitlebar() {
  fill($("#tb-status"), S.offline ? [el("span", { class: "dot" }), L.reconnecting] : null);
}

// ---------- projects ----------
const activeProjects = () => (S.st?.projects || []).filter((p) => p.status === "active").sort((a, b) => String(b.created).localeCompare(String(a.created)));
const project = (slug) => (S.st?.projects || []).find((x) => x.slug === slug);
const liveIn = (slug) => (S.st?.running || []).filter((x) => x.project === slug);
// A project's recent work logs, kept for its member list ("Involved").
let runsCache = { key: null, v: null, data: [] };
const runsKey = () => (S.route.server === "hq" || S.route.server === "dm" ? null : S.route.server);
async function loadRuns() {
  const key = runsKey();
  if (key === null) return;
  try {
    const j = await api(`/api/runs?project=${encodeURIComponent(key)}&v=${runsCache.key === key ? encodeURIComponent(runsCache.v || "") : ""}`);
    if (!j.same || runsCache.key !== key) runsCache = { key, v: j.v, data: j.data ?? runsCache.data };
  } catch {}
}

// ---------- sidebar: the company's places, its projects (with who is working in each) and the owner's conversations ----------
function chLink(to, lead, text, opt = {}) {
  return el(
    "a",
    { class: `ch ${opt.on ? "on" : ""} ${opt.unread && !opt.on ? "unread" : ""} ${opt.cls || ""}`, href: to, "aria-current": opt.on ? "page" : null, title: opt.title || null },
    lead,
    el("span", { class: "ch-label" }, el("span", { class: "ch-name" }, text)),
  );
}
function category(id, text, kids, action) {
  const shut = collapsed.has(id);
  const head = el(
    "div",
    { class: "cat-row" },
    el(
      "button",
      {
        class: "cat",
        type: "button",
        "aria-expanded": shut ? "false" : "true",
        onclick: () => {
          collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id);
          store.set("cf.collapsed.v1", [...collapsed]);
          renderSidebar();
        },
      },
      el("span", {}, text),
      icon("chevD", "ico-12"),
    ),
    action || null,
  );
  // A collapsed category keeps showing the open row and unread ones, as Discord does.
  const shown = shut ? kids.flat(3).filter((k) => k?.classList?.contains("on") || k?.classList?.contains("unread")) : kids;
  return [head, shown];
}
// Someone at work reads like a user in a voice channel: nested under the place they work in, with a speaking ring.
function voiceUser(server, x) {
  const r = S.route;
  const on = r.view === "run" && r.a === x.agent && r.b === x.file;
  return el("a", { class: `voice-user ${on ? "on" : ""}`, href: runHref(server, x), title: tr(L.watchRun, { name: member(x.agent).name }), "aria-current": on ? "page" : null }, avatar(x.agent, 20), el("span", { class: "vu-name" }, member(x.agent).name), el("span", { class: "live-tag" }, L.liveTag));
}
// Who can be messaged from the web: the agents, in team.json order.
const dmMembers = () => S.st.members.filter((m) => m.agent);
// Direct messages list conversations, newest first, the way Discord does; the whole team lives in the member list.
function dmRows() {
  const r = S.route;
  const last = act().dms || {};
  const open = (k) => r.view === "dm" && r.a === k;
  const list = dmMembers()
    .filter((m) => last[m.key] || open(m.key) || S.pending[m.key]?.length)
    .sort((x, y) => String(last[y.key] || "~").localeCompare(String(last[x.key] || "~")));
  if (!list.length) return [el("button", { class: "ch ch-new", type: "button", onclick: (e) => openJump("@", e.currentTarget) }, icon("plus", "ico-18"), el("span", { class: "ch-label" }, el("span", { class: "ch-name" }, L.newMessage)))];
  return list.map((m) => chLink(href("dm", "dm", m.key), avatar(m.key, 24, true), m.name, { on: open(m.key), unread: isUnread(dmKey(m.key), last[m.key]), cls: "dm" }));
}
function renderSidebar() {
  const r = S.route;
  if (!$("#server-btn")) fill($("#side-head"), el("button", { type: "button", id: "server-btn", "aria-haspopup": "menu", onclick: (e) => openServerMenu(e.currentTarget) }, el("span", {}, META.company), icon("chevD", "ico-14")));
  const live = S.st.running || [];
  const ps = activeProjects();
  const listed = new Set(ps.map((p) => p.slug));
  const watching = (xs) => r.view === "run" && xs.some((x) => x.agent === r.a && x.file === r.b);
  // Work outside the listed projects (general chores, archived projects) sits under the company channel.
  const elsewhere = live.filter((x) => !listed.has(x.project));
  const dms = dmRows();
  const hasDMs = dms[0]?.tagName === "A";
  fill(
    $("#channels"),
    el(
      "div",
      { class: "top-items" },
      chLink(href("hq", "overview"), icon("grid", "ico-18"), L.ch.overview, { on: r.server === "hq" && r.view === "overview" }),
      chLink(href("dm", "team"), icon("users", "ico-18"), L.ch.team, { on: r.server === "dm" && r.view === "team" }),
      chLink("#/hq", icon("hash", "ico-18"), L.ch.activity, { on: r.server === "hq" && r.view !== "overview" && !watching(elsewhere), unread: isUnread("f:all", act().all) }),
      elsewhere.map((x) => voiceUser("hq", x)),
    ),
    ps.length
      ? category(
          "projects",
          L.cat.projects,
          ps.map((p) => {
            const here = liveIn(p.slug);
            return [chLink(href(p.slug, "chat"), icon("hash", "ico-18"), p.slug, { on: r.server === p.slug && !watching(here), unread: projectUnread(p.slug), title: p.name }), here.map((x) => voiceUser(p.slug, x))];
          }),
        )
      : null,
    category("dms", L.cat.dms, dms, hasDMs ? el("button", { class: "cat-act", type: "button", title: L.newMessage, "aria-label": L.newMessage, onclick: (e) => openJump("@", e.currentTarget) }, icon("plus", "ico-16")) : null),
  );
}

// ---------- company menu ----------
function closeMenu() {
  $("#menu").hidden = true;
}
function markAllRead() {
  const a = act();
  markSeen("f:all", a.all);
  for (const [p, at] of Object.entries(a.projects || {})) markSeen(feedKey(p), at);
  for (const [k, at] of Object.entries(a.dms || {})) markSeen(dmKey(k), at);
  renderSidebar();
}
function openServerMenu(anchor) {
  const menu = $("#menu");
  if (!menu.hidden) return closeMenu();
  fill(
    menu,
    el(
      "button",
      {
        type: "button",
        role: "menuitem",
        onclick: () => {
          markAllRead();
          closeMenu();
        },
      },
      L.markAllRead,
      icon("checks", "ico-16"),
    ),
  );
  const b = anchor.getBoundingClientRect();
  menu.style.left = `${b.left + 8}px`;
  menu.style.top = `${b.bottom + 6}px`;
  menu.style.width = `${b.width - 16}px`;
  menu.hidden = false;
  menu.querySelector("button").focus();
}

// ---------- right panel ----------
function personRow(m, line, dim) {
  const run = runningOf(m.key)[0];
  return el(
    "button",
    { class: `mrow ${dim ? "dim" : ""}`, "data-key": m.key, type: "button" },
    avatar(m.key, 32, true),
    el(
      "span",
      { class: "mrow-text" },
      el("span", { class: "mrow-name" }, el("span", {}, m.name)),
      line ?? (run ? el("span", { class: "mrow-act" }, icon("volume", "ico-12"), tr(L.workingOn, { p: run.project })) : null),
    ),
  );
}
const group = (text, n, rows) => (n ? [el("h2", { class: "mgroup" }, `${text} — ${n}`), rows] : null);
function renderMembers() {
  const r = S.route;
  const box = $("#members");
  // The Team page is the member list at full width, so the side list would only repeat it.
  const team = r.server === "dm" && r.view === "team";
  $(".app").classList.toggle("no-side-panel", team);
  $("#members-toggle").hidden = team;
  if (team) return fill(box);
  const dm = r.server === "dm";
  box.classList.toggle("wide", dm);
  box.setAttribute("aria-label", dm ? L.profile : L.memberList);
  label("members-toggle", dm ? L.showProfile : L.memberList);
  fill($("#members-toggle"), icon(dm ? "user" : "users", "ico-20"));
  if (dm) return renderProfilePanel(box, r.a);
  if (r.server === "hq") {
    // The owner isn't listed: the user panel already shows them.
    const all = S.st.members.filter((m) => !isOwner(m.key));
    const working = all.filter((m) => statusOf(m) === "working");
    const online = all.filter((m) => statusOf(m) === "online");
    const standby = all.filter((m) => statusOf(m) === "idle");
    fill(
      box,
      group(L.mg.working, working.length, working.map((m) => personRow(m))),
      group(L.mg.online, online.length, online.map((m) => personRow(m))),
      group(L.mg.standby, standby.length, standby.map((m) => personRow(m, null, true))),
    );
    return;
  }
  const here = new Map();
  for (const x of liveIn(r.server)) here.set(x.agent, x);
  const seen = new Set(runsCache.key === r.server ? runsCache.data.map((x) => x.agent) : []);
  const working = [...here.keys()].map(member);
  const involved = S.st.members.filter((m) => !here.has(m.key) && seen.has(m.key));
  fill(
    box,
    group(L.mg.working, working.length, working.map((m) => personRow(m, el("span", { class: "mrow-act" }, icon("volume", "ico-12"), tr(L.startedAt, { when: fmtTime(new Date(here.get(m.key).since)) }))))),
    group(L.mg.involved, involved.length, involved.map((m) => personRow(m, null, true))),
    !working.length && !involved.length && runsCache.key === r.server ? el("p", { class: "ch-empty" }, L.nobodyYet) : null,
  );
}
function profileSections(key) {
  const m = member(key);
  const run = runningOf(key);
  return [
    run.length
      ? el(
          "div",
          { class: "prof-sec" },
          el("h3", {}, L.workingNow),
          el("p", {}, run.map((x) => tr(L.sinceWhen, { p: x.project, when: fmtSince(x.since) })).join("\n")),
          el("a", { class: "btn grey", href: runHref("hq", run[0]) }, L.viewWorkLog),
        )
      : null,
    m.role ? el("div", { class: "prof-sec" }, el("h3", {}, L.aboutMe), el("p", {}, m.role)) : null,
    m.model ? el("div", { class: "prof-sec" }, el("h3", {}, L.model), el("p", {}, m.model)) : null,
  ];
}
function renderProfilePanel(box, key) {
  const m = member(key);
  fill(
    box,
    el(
      "div",
      { class: "profile" },
      el("div", { class: "prof-banner", style: `--hue:${hueOf(key)}` }, bannerEdit(key)),
      el("span", { class: "prof-av" }, editableAvatar(key, 80)),
      el("div", { class: "prof-body" }, el("p", { class: "prof-name" }, m.name, agentTag(key)), el("p", { class: "prof-handle" }, m.key), el("div", { class: "prof-card" }, profileSections(key))),
    ),
  );
}

// ---------- topbar: where you are, and the views of a channel as tabs (like Discord's Friends page) ----------
const tabLink = (to, text, on) => el("a", { class: "tab", href: to, "aria-current": on ? "page" : null }, text);
function renderTopbar() {
  const r = S.route;
  let title;
  let tabs = null;
  let topic = "";
  if (r.server === "dm") {
    title = r.view === "team" ? [icon("users", "ico-20"), el("span", {}, L.ch.team)] : [avatar(r.a, 24, true), el("span", {}, member(r.a).name)];
  } else if (r.view === "overview") {
    title = [icon("grid", "ico-20"), el("span", {}, L.ch.overview)];
  } else if (r.view === "run") {
    // A work log opens like a Discord thread: its channel, then the thread.
    const live = (S.st.running || []).some((x) => x.agent === r.a && x.file === r.b);
    title = [
      icon("hash", "ico-20"),
      el("a", { class: "crumb", href: href(r.server, "logs") }, r.server === "hq" ? L.ch.activity : r.server),
      icon("chevR", "ico-14 crumb-sep"),
      avatar(r.a, 20),
      el("span", {}, member(r.a).name),
      live ? el("span", { class: "live-tag" }, L.liveTag) : null,
    ];
    topic = r.b ? [r.server === "hq" ? `#${fileProject(r.b)}` : null, fmtWhen(fileTime(r.b))].filter(Boolean).join(" · ") : "";
  } else {
    const hq = r.server === "hq";
    title = [icon("hash", "ico-20"), el("span", {}, hq ? L.ch.activity : r.server)];
    tabs = [
      tabLink(href(r.server, hq ? "activity" : "chat"), L.tabs.chat, r.view === "chat" || r.view === "activity"),
      hq ? null : tabLink(href(r.server, "board"), L.tabs.tasks, r.view === "board"),
      tabLink(href(r.server, "logs"), L.tabs.logs, r.view === "logs"),
    ];
  }
  fill($("#topbar-title"), title);
  fill($("#topbar-tabs"), tabs);
  $("#topbar-tabs").hidden = !tabs;
  $("#topbar-topic").textContent = topic;
}
function renderAll() {
  if (!S.st) return;
  paintMe();
  renderTitlebar();
  renderSidebar();
  renderMembers();
  renderTopbar();
}

// ---------- jump to: Discord's quick switcher (Ctrl/Cmd+K, the title bar, or "+" next to direct messages) ----------
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);
let recent = store.get("cf.recent.v1", []);
function remember(hash) {
  if (!hash || hash === "#") return;
  recent = [hash, ...recent.filter((h) => h !== hash)].slice(0, 6);
  store.set("cf.recent.v1", recent);
}
function jumpItems() {
  const hashIco = () => icon("hash", "ico-18");
  const items = [
    { kind: "place", to: href("hq", "overview"), name: L.ch.overview, lead: () => icon("grid", "ico-18") },
    { kind: "place", to: href("dm", "team"), name: L.ch.team, lead: () => icon("users", "ico-18") },
    { kind: "channel", to: "#/hq", name: L.ch.activity, sub: META.company, lead: hashIco },
    ...activeProjects().map((p) => ({ kind: "channel", to: href(p.slug, "chat"), name: p.slug, sub: p.name, lead: hashIco })),
    ...(S.st.running || []).map((x) => ({ kind: "person", to: runHref(project(x.project) ? x.project : "hq", x), name: member(x.agent).name, sub: tr(L.jump.liveIn, { p: x.project }), live: true, lead: () => avatar(x.agent, 20) })),
    ...dmMembers().map((m) => ({ kind: "person", to: href("dm", "dm", m.key), name: m.name, lead: () => avatar(m.key, 20, true) })),
  ];
  return items;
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
const J = { open: false, sel: 0, list: [], from: null };
function jumpResults(raw) {
  const all = jumpItems();
  let q = raw.trim().toLowerCase();
  let pool = all;
  if (q.startsWith("@")) (pool = all.filter((x) => x.kind === "person")), (q = q.slice(1).trim());
  else if (q.startsWith("#")) (pool = all.filter((x) => x.kind === "channel")), (q = q.slice(1).trim());
  if (!q) {
    if (raw.trim()) return [{ head: null, items: pool }];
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
          onclick: () => closeJump(false),
        },
        el("span", { class: "jump-lead" }, it.lead()),
        el("span", { class: "jump-name" }, it.name),
        it.live ? el("span", { class: "live-tag" }, L.liveTag) : null,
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
function openJump(prefix = "", from = document.activeElement) {
  if (J.open || typeof avatarEditorOpen === "function" && avatarEditorOpen()) return;
  closePop();
  closeMenu();
  $(".app").classList.remove("nav-open");
  J.open = true;
  J.sel = 0;
  J.from = from;
  const input = el("input", { class: "jump-input", type: "text", role: "combobox", "aria-expanded": "true", "aria-controls": "jump-list", "aria-autocomplete": "list", "aria-label": L.jump.title, placeholder: L.jump.placeholder, autocomplete: "off", spellcheck: "false", value: prefix });
  input.addEventListener("input", () => ((J.sel = 0), paintJump()));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (J.list.length) (J.sel = (J.sel + (e.key === "ArrowDown" ? 1 : -1) + J.list.length) % J.list.length), markJump();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const it = J.list[J.sel];
      if (it) closeJump(false), (location.hash = it.to);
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
  $("#jump").hidden = true;
  fill($("#jump"));
  if (restore && J.from?.isConnected) J.from.focus();
}
$("#jump").addEventListener("mousedown", (e) => e.target === e.currentTarget && closeJump());
$("#jump-btn").addEventListener("click", (e) => openJump("", e.currentTarget));
$("#jump-mobile").addEventListener("click", (e) => openJump("", e.currentTarget));
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k" && !$("#app").hidden) {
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
function keepScroll(build) {
  const old = chEl().querySelector(".scroller, .forum, .page, .team");
  const atBottom = !old || old.scrollHeight - old.scrollTop - old.clientHeight < 80;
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
  const li = chEl().querySelector(".forum, .page, .team");
  if (li && !S.firstPaint) li.scrollTop = top;
  // The composer is the same node across repaints (see composer()); moving it drops the focus, so give it back.
  const nta = chEl().querySelector("textarea");
  if (nta && nta !== ta && draft != null) {
    nta.value = draft;
    autosize(nta);
  }
  if (nta && focused) {
    nta.focus({ preventScroll: true });
    if (nta === ta) nta.setSelectionRange(...sel);
  }
  S.firstPaint = false;
}
const welcome = (lead, title) => el("div", { class: "welcome" }, lead, el("h2", {}, title));
function dayRow(at, last) {
  const d = new Date(at);
  if (isNaN(d)) return [null, last];
  const k = dayKey(d);
  return k === last ? [null, last] : [el("div", { class: "day", role: "separator" }, fmtDay(d)), k];
}
const stamp = (at, cls = "stamp") => (at ? el("time", { class: cls, datetime: at, title: new Date(at).toLocaleString(L.locale) }, cls === "stamp" ? fmtWhen(at) : fmtTime(new Date(at))) : null);
const skeleton = () =>
  el(
    "div",
    { class: "skel", "aria-label": L.loading },
    [
      [62, 84],
      [48, 70, 36],
      [56, 90],
      [40, 66],
    ].map((ws) => el("div", { class: "skel-row" }, el("i"), el("div", {}, ws.map((w) => el("i", { style: `width:${w}%` }))))),
  );
// Discord's cozy message: a head row (avatar, name, tag, time), then follow-up rows that show the time on hover.
function msgRow({ key, at, head, extra, body, cls = "", id }) {
  return el(
    "div",
    { class: `msg ${head ? "head" : ""} ${cls} ${id != null && arrived(id) ? "arrive" : ""}` },
    head ? avatar(key, 32) : at ? stamp(at, "hover-time") : null,
    head ? el("div", { class: "meta" }, who(key), stamp(at), extra || null) : null,
    body,
  );
}
const sysRow = (ic, tone, at, ...content) => el("div", { class: "msg sys" }, el("span", { class: `sys-ico ${tone}` }, icon(ic, "ico-16")), el("span", {}, content), stamp(at));
const newLine = () => el("div", { class: "new-line", role: "separator" }, el("span", {}, L.newTag));
const noResults = () => el("p", { class: "empty" }, el("b", {}, tr(L.noResults, { q: S.q.trim() })));
const emptyState = (title) => el("p", { class: "empty" }, el("b", {}, title));
const GROUP_MS = 7 * 60_000;
// The NEW line marks what arrived while you were away. What lands while you watch, or after you write, is already read.
const isNew = (e) => !S.q && !!S.newSince && e.at > S.newSince && (!S.newUntil || e.at <= S.newUntil);
function freezeNew(list) {
  if (S.firstPaint) S.newUntil = list[list.length - 1]?.at ?? new Date().toISOString();
}
const CLIP = 139; // _edges.jsonl cuts text at 140 characters

// "Frontend Dev is working…", "A and B are working…", "3 agents are working…"
function typingLine(runs) {
  if (!runs.length) return null;
  const names = [...new Set(runs.map((x) => x.agent))].map((k) => member(k).name);
  const dots = el("span", { class: "dots", "aria-hidden": "true" }, el("i"), el("i"), el("i"));
  if (names.length === 1) return [dots, el("b", {}, names[0]), L.isWorking];
  if (names.length === 2) return [dots, el("b", {}, names[0]), L.and, el("b", {}, names[1]), L.areWorking];
  return [dots, el("b", {}, tr(L.nAgents, { n: names.length })), L.areWorking];
}

// A file attached to a channel message: an image shows inline, anything else is a download.
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
function attachment(e) {
  const url = `/api/file/${encodeURIComponent(e.file)}`;
  if (!IMAGE.test(e.file)) return el("a", { class: "attach-file", href: url, download: e.name || "" }, icon("file", "ico-20"), el("span", {}, e.name || e.file));
  const img = el("img", { src: url, alt: e.name || "", loading: "lazy", decoding: "async" });
  // An image that loads late grows the channel; stay at the bottom if that is where the reader was.
  img.addEventListener("load", () => {
    const sc = img.closest(".scroller");
    if (sc && sc.scrollHeight - sc.scrollTop - sc.clientHeight - img.offsetHeight < 80) sc.scrollTop = sc.scrollHeight;
  });
  return el("a", { class: "attach-img", href: url, target: "_blank", rel: "noopener", title: e.name || null }, img);
}

// A channel mixes two kinds of rows: what agents sent each other (edges: one line, cut at the source, led by who it woke)
// and the channel's own messages (posts: the owner's, the agents' replies, what was said in the project's channel).
function renderFeed(list, home) {
  const out = [];
  let prev = null;
  let day = null;
  let marked = false;
  for (const e of list) {
    const post = e.kind === "post" || e.pending;
    const own = post && isOwner(e.from);
    const to = Array.isArray(e.to) ? e.to : e.to ? [e.to] : [];
    // The owner's own message keeps one identity from "sending" to "sent", so it animates once.
    const id = own ? `own|${e.text}` : `${e.at}|${e.from}|${to.join(",")}|${String(e.text ?? "").slice(0, 48)}`;
    if (!matches(e.text, member(e.from).name, ...to.map((k) => member(k).name), e.project, e.name)) {
      arrived(id);
      continue;
    }
    const [dv, nd] = dayRow(e.at, day);
    day = nd;
    if (dv) out.push(dv), (prev = null);
    if (e.kind === "system") {
      out.push(sysRow("message", "grey", e.at, e.text));
      prev = null;
      continue;
    }
    if (!marked && isNew(e) && !own) out.push(newLine()), (marked = true), (prev = null);
    const t = new Date(e.at).getTime();
    const head = !(prev && prev.from === e.from && (!home || prev.project === e.project) && t - prev.t < GROUP_MS);
    const raw = String(e.text ?? "");
    // Who a message went to leads it, unless the text already @mentions them.
    const lead = (post ? to.filter((k) => !new RegExp(`@${k}\\b`).test(raw)) : to).map((k) => [mention(k, e.kind === "wake"), " "]);
    out.push(
      msgRow({
        key: e.from,
        at: e.at,
        head,
        id,
        cls: e.pending ? "partial" : "",
        extra: home && e.project ? el("span", { class: "where" }, el("a", { href: project(e.project) ? href(e.project, "chat") : "#/hq" }, `#${e.project}`)) : null,
        body: [
          raw ? el("div", { class: "txt" }, lead, el("span", { html: md(post ? raw : stripSelf(e.from, raw)) }), !post && raw.length >= CLIP ? el("span", { class: "clip", title: L.clipped }, "…") : null) : null,
          e.file ? attachment(e) : null,
        ],
      }),
    );
    prev = { ...e, t };
  }
  return out;
}
const chanKey = (slug) => `#${slug ?? "team"}`;
const chanName = (slug) => slug ?? L.ch.activity;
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
async function sendToChannel(slug, text, ta) {
  const to = mentionsIn(text);
  if (!to.length && !S.st?.lead) {
    ta.value = text;
    autosize(ta);
    S.sendError = L.needMention;
    return paintChannel();
  }
  const ck = chanKey(slug);
  S.newSince = null;
  const p = { from: "owner", kind: "post", text, to: to.length ? to : [S.st.lead], project: slug, at: new Date().toISOString() };
  (S.pending[ck] ||= []).push(p);
  paintChannel();
  try {
    await api("/api/channel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ project: slug, text, to }) });
  } catch (err) {
    S.pending[ck] = (S.pending[ck] || []).filter((x) => x !== p);
    if (!ta.value) ta.value = text;
    autosize(ta);
    S.sendError = err.message;
    paintChannel();
  }
  S.chV = null;
  loadChannel();
}
function viewFeed(data, slug) {
  freezeNew(data);
  const ck = chanKey(slug);
  // A message just sent shows at once, dimmed, until the bridge has recorded it.
  const pend = (S.pending[ck] || []).filter((p) => !data.some((x) => x.kind === "post" && isOwner(x.from) && x.text === p.text && new Date(x.at) >= new Date(p.at) - 5000));
  S.pending[ck] = pend;
  const rows = renderFeed([...data, ...pend.map((p) => ({ ...p, pending: true }))], !slug);
  // The top of a channel names what it covers in full: the project's own name, or the company.
  const intro = welcome(el("span", { class: "welcome-ico" }, icon("hash")), slug ? (project(slug)?.name ?? slug) : META.company);
  keepScroll(() =>
    fill(
      chEl(),
      el(
        "div",
        { class: "scroller" },
        S.q ? null : intro,
        rows.length ? rows : S.q ? noResults() : emptyState(L.noMessages),
      ),
      el(
        "div",
        { class: "foot" },
        pend.length ? bridgeNote(S.st?.bridge) : null,
        sendError(),
        composer({
          key: ck,
          mentions: true,
          placeholder: tr(L.messageChannel, { name: chanName(slug) }),
          label: tr(L.messageChannel, { name: chanName(slug) }),
          onSend: (text, ta) => sendToChannel(slug, text, ta),
        }),
        el("div", { class: "typing", "aria-live": "polite" }, typingLine(slug ? liveIn(slug) : S.st?.running || [])),
      ),
    ),
  );
  const last = [...data].reverse().find((x) => !isOwner(x.from))?.at;
  if (!document.hidden && markSeen(feedKey(slug), last)) renderSidebar();
}

// ---------- the task board, as a forum channel ----------
const TAGS = [
  ["blocked", "var(--red)"],
  ["doing", "var(--blue)"],
  ["todo", "var(--muted)"],
  ["done", "var(--green)"],
];
const tagColor = (k) => TAGS.find((t) => t[0] === k)?.[1] ?? "var(--accent)";
function post(t, slug) {
  const done = t.status === "done";
  // Only a task in progress can be the one its owner is working on right now.
  const working = t.status === "doing" && runningOf(t.owner).some((x) => x.project === slug);
  return el(
    "article",
    { class: "post" },
    el("h3", { class: "post-title" }, el("span", { class: "post-id" }, `#${t.id}`), t.title),
    t.note && !done ? el("p", { class: "post-note", title: t.note }, t.note) : null,
    el(
      "div",
      { class: "post-foot" },
      el("span", { class: "owner-link", "data-key": t.owner, role: "button", tabindex: "0" }, avatar(t.owner, 16), member(t.owner).name),
      t.deps.length && !done ? [el("span", { class: "sep" }, "•"), el("span", {}, tr(L.waitingFor, { list: t.deps.map((x) => `#${x}`).join(", ") }))] : null,
      working ? [el("span", { class: "sep" }, "•"), el("span", { class: "live-now" }, icon("volume", "ico-12"), L.workingOnIt)] : null,
      t.updated ? [el("span", { class: "sep" }, "•"), el("span", { title: fmtWhen(t.updated) }, ago(t.updated))] : null,
    ),
  );
}
function viewBoard(d) {
  const by = {};
  for (const t of d.tasks) (by[t.status] ||= []).push(t);
  const known = new Set(TAGS.map((g) => g[0]));
  const order = [...TAGS.map((t) => t[0]), ...Object.keys(by).filter((s) => !known.has(s))].filter((k) => by[k]?.length);
  const chip = (k, text) =>
    el(
      "button",
      {
        class: "chip",
        type: "button",
        "aria-pressed": S.tag === k ? "true" : "false",
        onclick: () => {
          S.tag = S.tag === k ? null : k;
          viewBoard(d);
        },
      },
      k ? el("span", { class: "sq", style: `--c:${tagColor(k)}` }) : null,
      text,
    );
  const groups = order
    .filter((k) => !S.tag || S.tag === k)
    .map((k) => {
      let ts = by[k].filter((t) => matches(t.title, t.note, `#${t.id}`, member(t.owner).name)).sort((a, b) => b.id - a.id);
      const hidden = k === "done" && !S.showAllDone && !S.q ? Math.max(0, ts.length - 12) : 0;
      if (hidden) ts = ts.slice(0, 12);
      return ts.length
        ? [
            el("h2", { class: "forum-group" }, el("span", { class: "sq", style: `--c:${tagColor(k)}` }), `${L.groups[k] ?? k} — ${by[k].length}`),
            ts.map((t) => post(t, d.slug)),
            hidden ? el("button", { class: "more-btn", type: "button", onclick: () => ((S.showAllDone = true), viewBoard(d)) }, tr(L.showMoreDone, { n: hidden })) : null,
          ]
        : null;
    })
    .filter(Boolean);
  keepScroll(() =>
    fill(
      chEl(),
      el(
        "div",
        { class: "forum" },
        d.tasks.length ? el("div", { class: "forum-tags", role: "group", "aria-label": L.filterTasks }, order.map((k) => chip(k, L.groups[k] ?? k))) : null,
        groups.length ? groups : d.tasks.length ? (S.q ? noResults() : emptyState(L.noMatch)) : emptyState(L.emptyBoard),
      ),
    ),
  );
}

// ---------- overview ----------
function viewOverview() {
  const ps = activeProjects().filter((p) => matches(p.name, p.slug));
  const T = L.table;
  keepScroll(() =>
    fill(
      chEl(),
      el(
        "div",
        { class: "page" },
        ps.length
          ? el(
              "table",
              { class: "table" },
              el("thead", {}, el("tr", {}, el("th", {}, `${L.activeProjects} — ${ps.length}`), el("th", { class: "r" }, T.done), el("th", { class: "r" }, T.blocked), el("th", { class: "r hide-sm" }, T.queued), el("th", {}, T.working), el("th", { class: "hide-sm" }, T.created))),
              el(
                "tbody",
                {},
                ps.map((p) => {
                  const c = p.counts;
                  const total = Object.values(c).reduce((a, b) => a + b, 0);
                  const workers = liveIn(p.slug);
                  return el(
                    "tr",
                    { onclick: (e) => !e.target.closest("[data-key], a") && (location.hash = href(p.slug, "chat")) },
                    el("td", {}, el("a", { class: "pname", href: href(p.slug, "chat") }, p.name), el("span", { class: "slug" }, `#${p.slug}`)),
                    el("td", { class: "r num" }, `${c.done || 0}/${total}`),
                    el("td", { class: `r num ${c.blocked ? "bad" : "zero"}` }, c.blocked || 0),
                    el("td", { class: `r hide-sm num ${c.todo ? "" : "zero"}` }, c.todo || 0),
                    el("td", {}, workers.length ? el("span", { class: "stack" }, workers.map((w) => el("span", { "data-key": w.agent, title: member(w.agent).name }, avatar(w.agent, 24)))) : el("span", { class: "zero", "aria-label": L.nobody }, "—")),
                    el("td", { class: "hide-sm when num" }, p.created ? fmtDate(p.created) : ""),
                  );
                }),
              ),
            )
          : S.q
            ? noResults()
            : emptyState(L.noProjects),
      ),
    ),
  );
}

// ---------- team: everyone, grouped like the member list, with what each one does ----------
function teamRow(m) {
  const run = runningOf(m.key)[0];
  const go = m.agent ? href("dm", "dm", m.key) : null;
  return el(
    "div",
    {
      class: "frow",
      "data-key": m.key,
      role: go ? "link" : "button",
      tabindex: "0",
      onclick: (e) => {
        if (e.target.closest("a")) return;
        if (go) location.hash = go;
        else openPop(m.key, e.currentTarget.querySelector(".av"));
      },
    },
    avatar(m.key, 32, true),
    el("span", { class: "frow-text" }, el("span", { class: "frow-name" }, m.name), el("span", { class: "frow-sub", title: m.role || null }, run ? tr(L.workingOn, { p: run.project }) : m.role)),
    el(
      "span",
      { class: "frow-actions" },
      m.agent ? el("a", { class: "round", href: go, title: L.sendMessage, "aria-label": `${L.sendMessage}: ${m.name}` }, icon("message", "ico-18")) : null,
      run ? el("a", { class: "round", href: runHref("hq", run), title: L.viewWorkLog, "aria-label": `${L.viewWorkLog}: ${m.name}` }, icon("watch", "ico-18")) : null,
    ),
  );
}
function viewTeam() {
  const everyone = S.st.members.filter((m) => matches(m.name, m.key, m.role));
  const by = (st) => everyone.filter((m) => statusOf(m) === st);
  const groups = [
    [L.mg.working, by("working")],
    [L.mg.online, by("online")],
    [L.mg.standby, by("idle")],
  ].filter(([, list]) => list.length);
  keepScroll(() => fill(chEl(), el("div", { class: "team" }, groups.length ? groups.map(([name, list]) => [el("h2", { class: "sec-label" }, `${name} — ${list.length}`), list.map(teamRow)]) : noResults())));
}

// ---------- work logs: a channel's runs, newest first, like Discord's thread browser ----------
function viewLogs(runs, server) {
  const rows = [];
  let day = null;
  for (const x of runs) {
    if (!matches(member(x.agent).name, x.project)) continue;
    const at = fileTime(x.file);
    const [dv, nd] = dayRow(at, day);
    day = nd;
    if (dv) rows.push(dv);
    rows.push(
      el(
        "a",
        { class: "frow log", href: runHref(server, x) },
        avatar(x.agent, 32),
        el(
          "span",
          { class: "frow-text" },
          el("span", { class: "frow-name" }, member(x.agent).name, x.running ? el("span", { class: "live-tag" }, L.liveTag) : null),
          el("span", { class: "frow-sub" }, [server === "hq" ? `#${x.project}` : null, fmtTime(new Date(at))].filter(Boolean).join(" · ")),
        ),
        icon("chevR", "ico-16 frow-go"),
      ),
    );
  }
  keepScroll(() => fill(chEl(), el("div", { class: "team logs" }, rows.length ? rows : S.q ? noResults() : emptyState(L.noLogs))));
}

// ---------- run log ----------
function toolRow(item, idx, running, head, agent, opening = false) {
  const key = `${S.chKey}#${idx}`;
  const open = S.open.has(key);
  const pending = running && item.out == null;
  const state = pending ? icon("loader", "ico-12 wait") : item.err ? icon("x", "ico-12 bad") : item.out != null ? icon("check", "ico-12 ok") : null;
  const wrap = msgRow({
    key: agent,
    head,
    cls: "tool-row",
    id: `t${idx}`,
    body: [
      el(
        "button",
        {
          class: "tool",
          type: "button",
          "aria-expanded": open ? "true" : "false",
          onclick: () => {
            const opened = !S.open.has(key);
            opened ? S.open.add(key) : S.open.delete(key);
            wrap.replaceWith(toolRow(item, idx, running, head, agent, opened));
          },
        },
        icon("chevR", "ico-12 chev"),
        el("span", { class: "cmd" }, `/${item.name}`),
        el("span", { class: "tool-sum" }, item.sum),
        state,
      ),
      open
        ? el(
            "div",
            { class: `tool-detail ${opening ? "enter" : ""}` },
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
  if (d.trimmed && !S.q) out.push(el("div", { class: "day" }, tr(L.earlierSteps, { n: d.trimmed })));
  let open = false; // a group head has been shown since the last system row
  let lastAt = null;
  d.items.forEach((it, i) => {
    const idx = d.trimmed + i;
    if (it.at) lastAt = it.at;
    if (S.q) {
      // While searching, only the agent's text and tool calls that match are shown, each with its own head.
      arrived(`t${idx}`);
      if (it.t === "text" && matches(it.text)) out.push(msgRow({ key: agent, at: lastAt, head: true, id: `t${idx}`, body: el("div", { class: "txt", html: md(it.text) }) }));
      else if (it.t === "tool" && matches(it.name, it.sum, it.input, it.out)) out.push(toolRow(it, idx, d.running, true, agent));
      return;
    }
    if (it.t === "start") {
      const tasks = it.tasks?.length ? it.tasks.map((t) => (typeof t === "object" ? `#${t.id} ${t.title ?? ""}` : `#${t}`)) : [];
      const proj = d.meta.project;
      out.push(
        sysRow(
          "arrow",
          "",
          it.at,
          who(agent),
          L.startedWorkIn,
          el("a", { class: "where-link", href: proj && project(proj) ? href(proj, "chat") : "#/hq" }, `#${proj || L.general}`),
          tasks.length ? el("span", { class: "sys-tasks" }, tasks.join("\n")) : null,
        ),
      );
      open = false;
    } else if (it.t === "text") {
      out.push(msgRow({ key: agent, at: lastAt, head: !open, id: `t${idx}`, body: el("div", { class: "txt", html: md(it.text) }) }));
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
  if (d.partial && !S.q) out.push(msgRow({ key: agent, head: !open, cls: "partial", body: el("div", { class: "txt", html: md(d.partial) }) }));
  const m = member(agent);
  keepScroll(() =>
    fill(
      chEl(),
      el("div", { class: "scroller" }, out.length ? out : S.q ? noResults() : emptyState(L.runStarted)),
      el(
        "div",
        { class: "foot" },
        el(
          "div",
          { class: "typing", "aria-live": "polite" },
          d.running ? [el("span", { class: "dots", "aria-hidden": "true" }, el("i"), el("i"), el("i")), el("b", {}, m.name), d.partial ? L.isWriting : L.isWorking] : null,
        ),
      ),
    ),
  );
}

// ---------- composer ----------
function autosize(ta) {
  ta.style.height = "auto";
  ta.style.height = `${Math.min(ta.scrollHeight, window.innerHeight * 0.4)}px`;
}
// One composer per conversation, kept across repaints so the caret and an open @ list survive new messages.
// A draft stays with its conversation when you switch away and back, as in Discord.
const COMP = { key: null, node: null, ta: null, btn: null, opts: null, drafts: new Map() };
function composer(opts) {
  if (COMP.key !== opts.key || !COMP.node) {
    if (COMP.ta) COMP.drafts.set(COMP.key, COMP.ta.value);
    const ta = el("textarea", { rows: 1, maxlength: 2000 });
    const btn = el("button", { class: "send", type: "submit", "aria-label": L.send, title: L.send }, icon("send", "ico-20"));
    const picker = opts.mentions ? mentionPicker(ta) : null;
    const send = () => {
      const text = ta.value.trim();
      if (!text || COMP.opts.disabled) return;
      ta.value = "";
      autosize(ta);
      picker?.close();
      COMP.opts.onSend(text, ta);
    };
    ta.addEventListener("input", () => autosize(ta));
    ta.addEventListener("keydown", (e) => {
      if (picker?.keydown(e)) return;
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        send();
      }
    });
    const form = el("form", { class: "composer", onsubmit: (e) => (e.preventDefault(), send()) }, ta, btn);
    Object.assign(COMP, { key: opts.key, ta, btn, node: el("div", { class: "composer-wrap" }, picker?.box, form) });
    ta.value = COMP.drafts.get(opts.key) ?? "";
    requestAnimationFrame(() => autosize(ta));
  }
  COMP.opts = opts;
  COMP.ta.placeholder = opts.placeholder;
  COMP.ta.disabled = !!opts.disabled;
  COMP.ta.setAttribute("aria-label", opts.label);
  COMP.btn.disabled = !!opts.disabled;
  return COMP.node;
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
      el("div", { class: "jump-h" }, L.mentionHeading),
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
function viewDM(d, key) {
  const m = member(key);
  const msgs = d.messages.slice();
  freezeNew(msgs);
  const pend = (S.pending[key] || []).filter((p) => !msgs.some((x) => isOwner(x.from) && x.text === p.text && new Date(x.at) >= new Date(p.at) - 5000));
  S.pending[key] = pend;
  const out = [];
  let prev = null;
  let day = null;
  let marked = false;
  for (const e of [...msgs, ...pend.map((p) => ({ ...p, pending: true }))]) {
    // The owner's own message keeps one identity from "sending" to "sent", so it animates once.
    const id = isOwner(e.from) ? `own|${e.text}` : `${e.at}|${e.from}|${String(e.text).slice(0, 48)}`;
    if (!matches(e.text)) {
      arrived(id);
      continue;
    }
    const [dv, nd] = dayRow(e.at, day);
    day = nd;
    if (dv) out.push(dv), (prev = null);
    if (e.from === "system") {
      out.push(sysRow("message", "grey", e.at, e.text));
      prev = null;
      continue;
    }
    if (!marked && isNew(e) && !isOwner(e.from)) out.push(newLine()), (marked = true), (prev = null);
    const t = new Date(e.at).getTime();
    const head = !(prev && prev.from === e.from && t - prev.t < GROUP_MS);
    out.push(msgRow({ key: e.from, at: e.at, head, id, cls: e.pending ? "partial" : "", body: el("div", { class: "txt", html: md(e.text) }) }));
    prev = { from: e.from, t };
  }
  const note = !d.canChat ? el("p", { class: "note" }, tr(L.noWebChat, { name: m.name })) : bridgeNote(d.bridge);
  const send = async (text, ta) => {
    S.newSince = null;
    const p = { from: "owner", text, at: new Date().toISOString() };
    (S.pending[key] ||= []).push(p);
    S.chV = null;
    try {
      await api(`/api/dm/${key}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    } catch (err) {
      S.pending[key] = (S.pending[key] || []).filter((x) => x !== p);
      if (!ta.value) ta.value = text;
      autosize(ta);
      S.sendError = err.message;
    }
    loadChannel();
  };
  const run = runningOf(key)[0];
  keepScroll(() =>
    fill(
      chEl(),
      el(
        "div",
        { class: "scroller" },
        out.length ? out : S.q ? noResults() : null,
      ),
      el(
        "div",
        { class: "foot" },
        note,
        sendError(),
        composer({
          key: dmKey(key),
          disabled: !d.canChat,
          placeholder: d.canChat ? tr(L.messageTo, { name: m.name }) : L.dmUnavailable,
          label: tr(L.messageFor, { name: m.name }),
          onSend: send,
        }),
        el(
          "div",
          { class: "typing", "aria-live": "polite" },
          run
            ? [el("span", { class: "dots", "aria-hidden": "true" }, el("i"), el("i"), el("i")), el("b", {}, m.name), tr(L.workingIn, { p: run.project }), el("a", { href: runHref("hq", run) }, L.viewWorkLog)]
            : d.working
              ? [el("span", { class: "dots", "aria-hidden": "true" }, el("i"), el("i"), el("i")), el("b", {}, m.name), L.isWorking]
              : null,
        ),
      ),
    ),
  );
  const last = [...msgs].reverse().find((x) => !isOwner(x.from))?.at;
  if (!document.hidden && markSeen(dmKey(key), last)) renderSidebar();
}

// ---------- loading ----------
function channelEndpoint() {
  const r = S.route;
  const run = (a, b) => `/api/run/${encodeURIComponent(a)}/${encodeURIComponent(b)}`;
  if (r.server === "dm") return r.view === "dm" && r.a ? `/api/dm/${encodeURIComponent(r.a)}` : null;
  if (r.view === "run" && r.a && r.b) return run(r.a, r.b);
  if (r.view === "logs") return r.server === "hq" ? "/api/runs" : `/api/runs?project=${encodeURIComponent(r.server)}`;
  if (r.server === "hq") return r.view === "activity" ? "/api/feed" : null;
  if (r.view === "chat") return `/api/feed?project=${encodeURIComponent(r.server)}`;
  if (r.view === "board") return `/api/board/${encodeURIComponent(r.server)}`;
  return null;
}
const localView = () => (S.route.server === "hq" && S.route.view === "overview") || (S.route.server === "dm" && S.route.view === "team");
function seenKeyOfRoute() {
  const r = S.route;
  if (r.server === "dm") return r.view === "dm" ? dmKey(r.a) : null;
  if (r.server === "hq") return r.view === "activity" ? "f:all" : null;
  return r.view === "chat" ? feedKey(r.server) : null;
}
function paintChannel() {
  const r = S.route;
  if (localView()) {
    if (!S.st) return;
    return r.server === "dm" ? viewTeam() : viewOverview();
  }
  if (!S.ch) return;
  if (r.view === "activity" || r.view === "chat") viewFeed(S.ch, r.server === "hq" ? null : r.server);
  else if (r.view === "board") viewBoard(S.ch);
  else if (r.view === "dm") viewDM(S.ch, r.a);
  else if (r.view === "run") viewRun(S.ch);
  else if (r.view === "logs") viewLogs(S.ch, r.server);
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
      S.enter = true;
      const sk = seenKeyOfRoute();
      S.newSince = sk ? seenAt(sk) : null;
      S.newUntil = null;
      fill(chEl(), skeleton());
    }
    if (!ep) {
      if (localView()) paintChannel();
      else fill(chEl(), emptyState(L.channelNotFound));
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
    initSeen();
  }
  if (!j.same || before !== runsCache.v) {
    renderAll();
    if (localView()) paintChannel();
  }
}

// ---------- profile popout ----------
function closePop() {
  $("#popout").hidden = true;
}
function openPop(key, anchor) {
  popAnchor = anchor;
  const m = member(key);
  const run = runningOf(key);
  const pop = $("#popout");
  fill(
    pop,
    el("div", { class: "pop-banner", style: `--hue:${hueOf(key)}` }, bannerEdit(key)),
    el(
      "div",
      { class: "pop-body" },
      editableAvatar(key, 80),
      el("p", { class: "pop-name" }, m.name, agentTag(key)),
      el("p", { class: "pop-key" }, `${m.key} · ${L.status[statusOf(m)]}`),
      el("div", { class: "pop-card" }, profileSections(key).map((n) => (n?.querySelector?.(".btn") ? (n.querySelector(".btn").remove(), n) : n))),
      m.agent || run[0]
        ? el(
            "div",
            { class: "pop-actions" },
            m.agent ? el("a", { class: "btn", href: href("dm", "dm", key) }, L.sendMessage) : null,
            run[0] ? el("a", { class: "btn grey", href: runHref("hq", run[0]) }, L.viewWorkLog) : null,
          )
        : null,
    ),
  );
  pop.hidden = false;
  pop.style.animation = "none";
  void pop.offsetWidth;
  pop.style.animation = "";
  const r = anchor.getBoundingClientRect();
  const w = 290;
  const h = pop.offsetHeight;
  const right = r.left < window.innerWidth / 2;
  pop.style.setProperty("--ox", right ? "left" : "right");
  let left = right ? r.right + 10 : r.left - w - 10;
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
  pop.style.left = `${left}px`;
  pop.style.top = `${Math.max(8, Math.min(r.top, window.innerHeight - h - 8))}px`;
}
function popTrigger(target) {
  const t = target.closest("[data-key]");
  if (!t || target.closest("#popout") || target.closest("a") || target.closest(".frow")) return null;
  return t.matches(".who, .mention, .mrow, .av, .owner-link") || t.closest(".members:not(.wide), .stack") ? t : null;
}
document.addEventListener("click", (e) => {
  if (!e.target.closest("#menu, #server-btn")) closeMenu();
  const t = popTrigger(e.target);
  if (t) {
    e.preventDefault();
    openPop(t.dataset.key, t);
    return;
  }
  if (!e.target.closest("#popout")) closePop();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (avatarEditorOpen()) return;
    closePop();
    closeMenu();
    if (document.activeElement === $("#q") && S.q) clearSearch();
  }
  if ((e.key === "Enter" || e.key === " ") && e.target.matches(".who, .mention, .owner-link")) {
    e.preventDefault();
    openPop(e.target.dataset.key, e.target);
  }
  if (e.key === "Enter" && e.target.matches(".frow")) e.target.click();
});

// ---------- search (filters what this channel already shows) ----------
function clearSearch() {
  S.q = "";
  $("#q").value = "";
  paintSearch();
}
function searchIcon() {
  const box = $("#search");
  box.classList.toggle("has-q", !!S.q);
  box.querySelector("button")?.remove();
  box.querySelector(".ico")?.remove();
  box.append(S.q ? el("button", { type: "button", "aria-label": L.clearSearch, title: L.clearSearch, onclick: clearSearch }, icon("x", "ico-14")) : icon("search", "ico-14"));
}
function paintSearch() {
  searchIcon();
  S.firstPaint = true;
  paintChannel();
}
$("#q").addEventListener("input", () => {
  S.q = $("#q").value;
  paintSearch();
});
searchIcon();

$("#nav-toggle").append(icon("menu", "ico-20"));
$("#jump-mobile").append(icon("search", "ico-20"));
$("#nav-toggle").addEventListener("click", () => $(".app").classList.toggle("nav-open"));
$("#scrim").addEventListener("click", () => $(".app").classList.remove("nav-open", "show-members"));
$("#members-toggle").addEventListener("click", () => {
  const app = $(".app");
  const wide = window.innerWidth > 1180;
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
    if (S.offline) (S.offline = false), renderTitlebar();
  } catch (err) {
    if (err.message === "401") return;
    if (!S.offline) (S.offline = true), S.st && renderTitlebar();
  }
  timer = setTimeout(tick, document.hidden ? 15000 : 2500);
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !$("#app").hidden) {
    S.chV = null; // repaint so the open channel counts as read
    tick();
  }
});
async function start() {
  S.route = parseRoute();
  try {
    await loadState();
  } catch {
    return;
  }
  $("#app").hidden = false;
  if (window.innerWidth <= 1180) {
    $("#members-toggle").classList.remove("on");
    $("#members-toggle").setAttribute("aria-pressed", "false");
  }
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
