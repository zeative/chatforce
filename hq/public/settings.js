"use strict";
// Settings: a popup over the web app, at #/settings/<section>. The sidebar groups the sections (Preferences, Agents,
// Code, Connections, System); each section is cards of rows: a label on the left, a control on the right, and no
// explanations. `detail` is for facts only ("No key", "Active 2 h ago"). The server describes its sections as data
// (GET /api/settings, see settings.mjs) and this file draws them; Appearance, Chat, Notifications and Keybindings belong
// to this browser and are drawn from PREF here. Changes to the agents go to the agent server and come back as a job; the
// page polls until it lands. Anything that needs typing or choosing opens a dialog: see forms.js. Runs after app.js and
// uses its helpers (el, fill, icon, ICONS, $, api, toast, store, PREF, S, member, avatar).
//
// A section of your own, from any script loaded after this one:
//
//   window.__cf.settingsSection({
//     id: "environments",            // its address is #/settings/environments; one that exists is replaced
//     title: "Environments",
//     icon: "server",                // a name in ICONS; optional
//     group: "Connections",          // the heading it goes under; optional
//     render() {                     // called for every paint: return cards, or an element to draw it all yourself
//       return [{
//         title: "This computer", button: { label: "Add", run() {} },
//         rows: [
//           { kind: "item", id: "a", label: "Studio", detail: "Signed in", logo: "docker", status: "ok", badge: "This device", actions: [{ label: "Open", run() {} }, { label: "Remove", danger: true, confirm: "Remove Studio?", run() {} }] },
//           { kind: "toggle", id: "b", label: "Reachable from other devices", value: true, onChange(on) {} },
//           { kind: "info", label: "Address", value: "192.168.1.4", mono: true },
//           { kind: "button", label: "Password", button: "Change", run() {} },
//         ],
//       }];
//     },
//   });
//   window.__cf.paintSettings();     // when something it shows has changed
//
// Every `kind` that row() below draws can be used; `run` and `onChange` are for rows that don't go to the server.

Object.assign(ICONS, {
  gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/>',
  unplug: '<path d="m19 5 3-3M2 22l3-3M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4ZM7.5 13.5 10 11M10.5 16.5 13 14M12 6l6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0Z"/>',
  paint: '<circle cx="13.5" cy="6.5" r="1"/><circle cx="17.5" cy="10.5" r="1"/><circle cx="8.5" cy="7.5" r="1"/><circle cx="6.5" cy="12.5" r="1"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.13-.29-.29-.44-.65-.44-1.13a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.55-2.5 5.55-5.55C21.97 6.01 17.46 2 12 2z"/>',
  chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  keyboard: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
  cpu: '<rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"/>',
  sparkle: '<path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.13-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.13a.5.5 0 0 1 .96 0l1.58 6.13a2 2 0 0 0 1.44 1.44l6.13 1.58a.5.5 0 0 1 0 .96l-6.13 1.58a2 2 0 0 0-1.44 1.44l-1.58 6.13a.5.5 0 0 1-.96 0z"/>',
  play: '<path d="M6 3l14 9-14 9V3z"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  branch: '<path d="M6 3v12"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
  server: '<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6 6h.01M6 18h.01"/>',
  key: '<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
  tool: '<path d="m15 12-8.37 8.37a1 1 0 1 1-3-3L12 9"/><path d="m18 15 4-4"/><path d="m21.5 11.5-1.91-1.91A2 2 0 0 1 19 8.17V7l-2.26-2.26a6 6 0 0 0-4.2-1.76L9 2.96l.92.82A6.18 6.18 0 0 1 12 8.4V10l2 2h1.17a2 2 0 0 1 1.41.59L18.5 14.5"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>',
  plug: '<path d="M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/>',
  phone: '<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/>',
  monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8M12 17v4"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61M2 2l20 20M14.12 14.12A3 3 0 1 1 9.88 9.88"/>',
});

// ---------- this browser's preferences ----------
const ACCENTS = {
  orange: { name: "Chatforce orange", c: "#ff7a2b", hover: "#ff8f4d", text: "#ffb58c", ink: "#1b1b1f" },
  blue: { name: "Blue", c: "#5b9cf5", hover: "#78aff7", text: "#a9cbfa", ink: "#0f1a2b" },
  green: { name: "Green", c: "#2fc46b", hover: "#4fd384", text: "#8ee3b0", ink: "#0d2016" },
  pink: { name: "Pink", c: "#f25ca2", hover: "#f57bb5", text: "#f9a8cd", ink: "#2b0f1c" },
  purple: { name: "Purple", c: "#9b7bf7", hover: "#ae93f8", text: "#cbbcfb", ink: "#1a1330" },
  yellow: { name: "Yellow", c: "#f0b232", hover: "#f3c158", text: "#f7d58f", ink: "#2a1f06" },
};
// Name, chat text and its line, the interface, small print.
const TEXT_SIZES = { small: ["Small", 12.5, 19, 12, 11], default: ["Default", 13.5, 21, 13, 12], large: ["Large", 15, 23, 14, 13], larger: ["Larger", 16.5, 25, 15.5, 14] };
function applyPrefs() {
  const r = document.documentElement.style;
  const a = ACCENTS[PREF.accent] || ACCENTS.orange;
  const rgb = [1, 3, 5].map((i) => parseInt(a.c.slice(i, i + 2), 16)).join(", ");
  r.setProperty("--accent", a.c);
  r.setProperty("--accent-hover", a.hover);
  r.setProperty("--accent-text", a.text);
  r.setProperty("--ink", a.ink);
  r.setProperty("--mention", `rgba(${rgb}, 0.16)`);
  r.setProperty("--mention-line", `rgba(${rgb}, 0.55)`);
  const t = TEXT_SIZES[PREF.text] || TEXT_SIZES.default;
  r.setProperty("--fs", `${t[1]}px`);
  r.setProperty("--lh", `${t[2]}px`);
  r.setProperty("--fs-ui", `${t[3]}px`);
  r.setProperty("--fs-sm", `${t[4]}px`);
  document.body.classList.toggle("compact", !!PREF.compact);
  document.body.classList.toggle("calm", PREF.motion === false);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#0f0f11");
}
function setPref(k, v) {
  PREF[k] = v;
  store.set("cf.prefs.v1", PREF);
  applyPrefs();
  if (S.st) {
    renderAll();
    paintChannel();
  }
}
applyPrefs();

// ---------- the layer ----------
const SET = { data: null, v: null, section: "general", q: "", from: null, timer: 0, waiting: new Map(), late: new Set(), then: null, voices: null, voicesLoading: false, mobileNav: false, busy: new Set() };
const SETTINGS_HASH = /^#\/settings(?:\/([a-z-]+))?\/?$/;
const RENAMED = { schedules: "services" }; // links to a section that has moved
const settingsOpen = () => !$("#settings").hidden && !$("#settings").classList.contains("closing");
const MOD = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl";

function openSettings(section) {
  section = RENAMED[section] ?? section;
  const box = $("#settings");
  const first = box.hidden || box.classList.contains("closing");
  if (first) {
    if (box.hidden) SET.from = SET.lastPlace || "#/";
    clearTimeout(SET.hideTimer);
    box.classList.remove("closing");
    box.hidden = false;
    document.body.classList.add("set-on");
    SET.opener = document.activeElement;
    SET.mobileNav = !section && matchMedia("(max-width: 760px)").matches;
  }
  if (section && section !== SET.section && fmOpen() && !FM.dirty) fmClose(true); // it belonged to the page you left
  SET.section = section || SET.section || "general";
  if (section) SET.mobileNav = false;
  paintSettings();
  if (first) box.querySelector(".set-shell")?.focus({ preventScroll: true });
  loadSettings();
}
// The popup fades out before it's hidden; opening it again meanwhile cancels that.
function hideSettings() {
  closePick(false);
  if (fmOpen() && !FM.dirty) fmClose(true);
  const box = $("#settings");
  clearTimeout(SET.timer);
  document.body.classList.remove("set-on");
  if (PREF.motion === false || matchMedia("(prefers-reduced-motion: reduce)").matches) box.hidden = true;
  else {
    box.classList.add("closing");
    SET.hideTimer = setTimeout(() => ((box.hidden = true), box.classList.remove("closing")), 150);
  }
  SET.opener?.isConnected && SET.opener.focus?.({ preventScroll: true });
  SET.opener = null;
}
// Closing goes back to where Settings was opened from, without reloading it; `elsewhere` goes to a new place instead.
function closeSettings(elsewhere) {
  if (!settingsOpen()) return;
  hideSettings();
  SET.q = "";
  const to = elsewhere || SET.from || "#/";
  S.backFromSettings = elsewhere ? null : to;
  if (location.hash !== to) location.hash = to;
  else S.backFromSettings = null;
}
function settingsRoute() {
  const m = location.hash.match(SETTINGS_HASH);
  if (m) openSettings(m[1]);
  else if (settingsOpen()) hideSettings();
}
// Where you were before Settings opened (by the time it opens, the address already says #/settings).
SET.lastPlace = SETTINGS_HASH.test(location.hash) ? null : location.hash || null;
window.addEventListener("hashchange", () => !SETTINGS_HASH.test(location.hash) && (SET.lastPlace = location.hash));
window.addEventListener("hashchange", settingsRoute);
$("#settings").addEventListener("mousedown", (e) => e.target === e.currentTarget && closeSettings());
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === "," && !$("#app").hidden) {
    e.preventDefault();
    settingsOpen() ? closeSettings() : (location.hash = "#/settings");
  } else if (e.key === "Escape" && settingsOpen() && !$(".set-dialog-back") && !e.defaultPrevented) {
    if (fmOpen()) return e.preventDefault(), fmClose();
    if (document.activeElement?.matches(".set-search input") && SET.q) return;
    e.preventDefault();
    closeSettings();
  }
});

// `soon`: true asks again shortly, "once" asks although Settings is closed (the composers' controls come from here too).
async function loadSettings(soon) {
  clearTimeout(SET.timer);
  if (!settingsOpen() && !SET.waiting.size && soon !== "once") return;
  try {
    const j = await api(`/api/settings?v=${encodeURIComponent(SET.v || "")}`);
    if (!j.same) {
      SET.data = j.data;
      settleJobs();
      commandLanded();
      // Redrawing would throw away what you're typing or close an open list; that update waits for the next poll.
      SET.v = editingRow() ? null : j.v;
      if (settingsOpen() && !editingRow()) paintSettings();
      paintControls();
    }
    // What the page was opened for (Hire, on the Team page), once there is something to show.
    const then = SET.then;
    SET.then = null;
    then?.();
  } catch (err) {
    if (err.message !== "401" && !SET.data && settingsOpen()) fill($("#settings .set-body"), el("p", { class: "set-empty" }, `Settings didn't load: ${err.message}`));
  }
  const busy = SET.waiting.size || SET.data?.jobs?.pending?.length;
  clearTimeout(SET.timer);
  // Asked often while a change is on its way, a command is being run elsewhere, or a phone may sign in any moment.
  SET.timer = setTimeout(loadSettings, SET.waiting.size ? 700 : soon === true || busy ? 1200 : fmOpen() && FM.view === "command" ? 2000 : SET.section === "phone" ? 2000 : 5000);
}
const editingRow = () => document.activeElement?.closest("#settings .set-body :is(input, textarea, select)") || PICK.node;
// A change sent to the agent server is done once its id shows up in the server's answer. When it never does (the change got
// lost, or the server stopped in the middle), that is said too: the server itself gives up on anything within 90 seconds,
// so two minutes is long enough. An answer that comes after all is still shown.
const ANSWER_MS = 120_000;
function awaitJob(id, w) {
  w.timer = setTimeout(() => {
    SET.late.add(id);
    jobLanded({ id, ok: false, error: L.noAgentAnswer });
    if (settingsOpen() && !editingRow()) paintSettings();
  }, ANSWER_MS);
  SET.waiting.set(id, w);
}
function jobLanded(j) {
  const w = SET.waiting.get(j.id);
  if (!w) return;
  clearTimeout(w.timer);
  SET.waiting.delete(j.id);
  SET.busy.delete(w.rowId);
  if (w.done) w.done(j);
  else toast(j.ok ? j.message || "Saved." : j.error || "The agent server refused it.", j.ok ? "check" : "x");
}
function settleJobs() {
  for (const j of SET.data?.jobs?.done || []) {
    if (SET.late.delete(j.id)) toast(j.ok ? j.message || "Saved." : j.error || "The agent server refused it.", j.ok ? "check" : "x");
    else jobLanded(j);
  }
}

// ---------- applying a change ----------
async function applySetting(row, args, rowId) {
  const body = { op: row.op, args: { ...(row.args || {}), ...args } };
  SET.busy.add(rowId);
  paintSettings();
  paintControls();
  try {
    const j = await api("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (j.job) awaitJob(j.job, { rowId });
    else {
      SET.busy.delete(rowId);
      toast(j.message || "Saved.");
    }
    SET.v = null;
    loadSettings(true);
    if (body.op === "hq.set") loadState().catch(() => {});
    return true;
  } catch (err) {
    SET.busy.delete(rowId);
    paintSettings();
    paintControls();
    if (err.message !== "401") toast(err.message, "x");
    return false;
  }
}
async function runAction(a, rowId, face) {
  if (a.run) return !a.confirm || (await confirmBox(a.confirm, a.label, a.danger)) ? a.run(rowId) : null;
  if (a.catalog) return openCatalog(a.catalog);
  if (a.command) return openCommand(a, face);
  if (a.inputs?.length) return openForm(a, { face, rowId });
  if (a.confirm && !(await confirmBox(a.confirm, a.danger ? a.label : "Continue", a.danger))) return;
  if (a.client) return clientAction(a.client);
  if (a.to) return goTo(a.to);
  return applySetting(a, {}, rowId);
}
function goTo(to) {
  if (/^[a-z-]+$/.test(to)) location.hash = `#/settings/${to}`;
  else closeSettings(`#/${to}`);
}
function clientAction(what) {
  if (what === "speak-sample") {
    const key = S.st?.lead || S.st?.members.find((m) => m.agent)?.key || "ceo";
    const d = { text: "Hi. The release is ready, and the team checked it twice.", key, sid: "sample" };
    if ((SET.data?.hq?.speak || S.st?.voice?.speak || "device") === "device") speak(d);
    else speakCloud(d);
  }
}

// ---------- dialogs ----------
function dialog(build) {
  return new Promise((resolve) => {
    const back = el("div", { class: "set-dialog-back", onmousedown: (e) => e.target === back && done(null) });
    const opener = document.activeElement;
    function done(v) {
      back.remove();
      opener?.focus?.();
      resolve(v);
    }
    back.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        done(null);
      } else if (e.key === "Tab") trapTab(back, e);
    });
    back.append(build(done));
    // Over Settings when it's open, else over the page (the workspace dialog).
    (settingsOpen() ? $("#settings") : document.body).append(back);
    (back.querySelector("input, textarea, .btn") || back.querySelector("button"))?.focus();
  });
}
function confirmBox(text, label = "Continue", danger = false) {
  return dialog((done) =>
    el(
      "div",
      { class: "set-dialog", role: "alertdialog", "aria-modal": "true" },
      el("p", { class: "set-dialog-text" }, text),
      el("div", { class: "set-dialog-foot" }, el("button", { class: "btn-plain", type: "button", onclick: () => done(false) }, "Cancel"), el("button", { class: `btn ${danger ? "danger" : ""}`, type: "button", onclick: () => done(true) }, label)),
    ),
  );
}

// ---------- local sections ----------
function localSection(id) {
  if (id === "appearance")
    return [
      {
        title: "Color",
        rows: [{ kind: "swatches", id: "accent", label: "Accent", value: PREF.accent || "orange", options: Object.entries(ACCENTS).map(([k, a]) => ({ value: k, label: a.name, color: a.c })), local: true }],
      },
      {
        title: "Text and layout",
        rows: [
          { kind: "select", id: "text", label: "Text size", value: PREF.text || "default", options: Object.entries(TEXT_SIZES).map(([k, t]) => ({ value: k, label: t[0] })), local: true },
          { kind: "toggle", id: "compact", label: "Compact messages", value: !!PREF.compact, local: true },
          { kind: "toggle", id: "h24", label: "24-hour clock", value: PREF.h24 !== false, local: true },
        ],
      },
      {
        title: "Motion",
        rows: [{ kind: "toggle", id: "motion", label: "Animations", value: PREF.motion !== false, local: true }],
      },
    ];
  if (id === "chat")
    return [
      {
        title: "Writing",
        rows: [
          { kind: "toggle", id: "enterSends", label: "Send with Enter", value: PREF.enterSends !== false, local: true },
          { kind: "link", label: "Voice typing engine", value: engineName(S.st?.voice?.dictation), to: "voice" },
          { kind: "link", label: "Speak Message engine", value: engineName(S.st?.voice?.speak), to: "voice" },
        ],
      },
    ];
  if (id === "notifications") {
    const perm = "Notification" in window ? Notification.permission : "unsupported";
    return [
      {
        title: "Desktop notifications",
        rows: [
          perm === "unsupported" ? { kind: "info", label: "This browser can't show notifications.", value: "" } : { kind: "toggle", id: "notify", label: "Notify me", detail: perm === "denied" ? (DESK ? "Blocked in System Settings" : "Blocked by the browser") : null, value: !!PREF.notify && perm === "granted", local: true, off: perm === "denied" },
          { kind: "toggle", id: "nCommands", label: "Replies from the Manager", value: PREF.nCommands !== false, local: true, off: !PREF.notify },
          { kind: "toggle", id: "nDms", label: "Direct messages", value: PREF.nDms !== false, local: true, off: !PREF.notify },
          { kind: "toggle", id: "nChannels", label: "Every project", value: !!PREF.nChannels, local: true, off: !PREF.notify },
        ],
      },
    ];
  }
  if (id === "desktop") return desktopSection();
  if (id === "keybindings") {
    const send = PREF.enterSends === false ? [MOD, "Enter"] : ["Enter"];
    return [
      {
        title: "Everywhere",
        rows: [
          { kind: "keys", label: "Jump to a project or person", keys: [MOD, "K"] },
          { kind: "keys", label: "Find in what is open", keys: [MOD, "F"] },
          { kind: "keys", label: "Open or close Settings", keys: [MOD, ","] },
          { kind: "keys", label: "Close a menu, popout or this page", keys: ["Esc"] },
          { kind: "keys", label: "Move through a list or menu", keys: ["↑", "↓"] },
          { kind: "keys", label: "Pick what's selected", keys: ["Enter"] },
        ],
      },
      {
        title: "Writing",
        rows: [
          { kind: "keys", label: "Send", keys: send },
          { kind: "keys", label: "New line", keys: PREF.enterSends === false ? ["Enter"] : ["Shift", "Enter"] },
          { kind: "keys", label: "Cancel a reply", keys: ["Esc"] },
          { kind: "keys", label: "Pick a mention", keys: ["Tab"] },
        ],
      },
      {
        title: "Pictures",
        rows: [
          { kind: "keys", label: "Previous or next", keys: ["←", "→"] },
          { kind: "keys", label: "Zoom in or out", keys: ["+", "−"] },
          { kind: "keys", label: "Close", keys: ["Esc"] },
        ],
      },
    ];
  }
  return [];
}
const engineName = (e) => ({ elevenlabs: "ElevenLabs", openai: "OpenAI", custom: "OpenAI-compatible" })[e] || "This device";
async function setLocal(row, v) {
  if (row.id === "autostart") return desktopAutostart(v);
  if (row.id === "notify" && v) {
    const p = await Notification.requestPermission().catch(() => "denied");
    if (p !== "granted") return toast("The browser didn't allow notifications.", "x"), paintSettings();
  }
  setPref(row.id, v);
  paintSettings();
}

// ---------- drawing ----------
// The server's sections, with the ones other scripts added in their place (see the top of this file).
const OWN = new Map();
function settingsSection(s) {
  OWN.set(s.id, { icon: "gear", group: "Connections", ...s });
  paintSettings();
}
function navOf() {
  const nav = (SET.data?.nav || []).map((g) => ({ ...g, items: g.items.filter((it) => it.only !== "phone").map((it) => (OWN.has(it.id) ? { ...it, title: OWN.get(it.id).title } : it)) }));
  for (const s of OWN.values()) {
    if (nav.some((g) => g.items.some((it) => it.id === s.id))) continue;
    const g = nav.find((x) => x.heading === s.group) ?? nav[nav.push({ heading: s.group, items: [] }) - 1];
    g.items.push({ id: s.id, title: s.title, icon: s.icon });
  }
  return nav.filter((g) => g.items.length);
}
const sectionsOf = () => navOf().flatMap((g) => g.items);
function cardsOf(id) {
  if (OWN.has(id)) return OWN.get(id).render() ?? [];
  if (sectionsOf().find((x) => x.id === id)?.local) return localSection(id);
  const cards = SET.data?.sections?.[id] || [];
  return id === "access" && cards.length ? [...cards, { title: "This device", rows: [{ kind: "button", label: META.owner, button: L.logout, run: logout }] }] : cards;
}
const cardList = (id) => [cardsOf(id)].flat().filter((c) => !(c instanceof Node)); // what a search can look through
const rowText = (r) => [r.label, r.detail, r.value && typeof r.value === "string" ? r.value : "", r.sub].filter(Boolean).join(" ").toLowerCase();

function paintSettings() {
  const box = $("#settings");
  if (!box || box.hidden) return;
  const d = SET.data;
  const focusSearch = document.activeElement?.matches(".set-search input");
  // Everything below is drawn anew, so the button that had the keyboard gets it back by name.
  const had = document.activeElement?.closest(".set-shell [data-act], .set-shell [data-pick]");
  const hadKey = had && (had.dataset.act ? `[data-act="${CSS.escape(had.dataset.act)}"]` : `[data-pick="${CSS.escape(had.dataset.pick)}"]`);
  const scroll = box.querySelector(".set-body")?.scrollTop ?? 0;
  const navScroll = box.querySelector(".set-nav-scroll")?.scrollTop ?? 0;
  const same = box.dataset.shown === SET.section && !SET.q;
  const q = SET.q.trim().toLowerCase();
  const all = sectionsOf();
  const hits = q ? all.filter((s) => s.title.toLowerCase().includes(q) || cardList(s.id).some((c) => (c.title || "").toLowerCase().includes(q) || (c.rows || []).some((r) => rowText(r).includes(q)))) : null;
  const nav = el(
    "nav",
    { class: "set-nav", "aria-label": "Settings" },
    el("div", { class: "set-nav-top" }, el("h2", { class: "set-nav-title" }, "Settings"), el("button", { class: "icon-btn", type: "button", "aria-label": "Close settings", onclick: () => closeSettings() }, icon("x", "ico-20"))),
    el(
      "label",
      { class: "set-search" },
      icon("search", "ico-16"),
      el("input", {
        type: "search",
        placeholder: "Search settings",
        value: SET.q,
        "aria-label": "Search settings",
        oninput: (e) => ((SET.q = e.target.value), paintSettings()),
        onkeydown: (e) => e.key === "Escape" && SET.q && (e.preventDefault(), e.stopPropagation(), (SET.q = ""), paintSettings()),
      }),
    ),
    el(
      "div",
      { class: "set-nav-scroll" },
      navOf().map((g) => {
        const items = g.items.filter((it) => !hits || hits.some((h) => h.id === it.id));
        if (!items.length) return null;
        return el(
          "div",
          { class: "set-group" },
          g.hidden ? null : el("p", { class: "set-group-h" }, g.heading),
          items.map((it) =>
            el(
              "a",
              { class: "set-nav-item", href: `#/settings/${it.id}`, "data-act": `nav:${it.id}`, "aria-current": it.id === SET.section && !q ? "page" : null, onclick: () => (SET.q = "") },
              icon(it.icon, "ico-18"),
              el("span", {}, it.title),
              it.id === "maintenance" && (d.jobs?.pending?.length || 0) ? el("span", { class: "set-dot", "aria-label": "Changes in progress" }) : null,
            ),
          ),
        );
      }),
      !d ? el("p", { class: "set-empty" }, "Loading…") : null,
    ),
    d && !d.agent.connected ? el("p", { class: "set-agent-off" }, el("span", { class: "dot" }), d.agent.at ? "Agent server isn't reporting" : "Agent server isn't running") : null,
    updateButton(),
  );
  const meta = all.find((x) => x.id === SET.section);
  let body;
  if (q) {
    body = [
      el("h1", { class: "set-title" }, `Results for “${SET.q.trim()}”`),
      hits.length
        ? hits.map((s) => {
            const cards = cardList(s.id)
              .map((c) => ({ ...c, rows: (c.rows || []).filter((r) => rowText(r).includes(q) || (c.title || "").toLowerCase().includes(q) || s.title.toLowerCase().includes(q)) }))
              .filter((c) => c.rows?.length);
            return [el("a", { class: "set-hit-h", href: `#/settings/${s.id}`, onclick: () => (SET.q = "") }, icon(s.icon, "ico-16"), s.title, icon("chevR", "ico-14")), cards.map((c) => card(c, s.id))];
          })
        : el("p", { class: "set-empty" }, "Nothing matches. Try another word."),
    ];
  } else {
    const cards = [cardsOf(SET.section)].flat();
    body = [el("h1", { class: "set-title" }, meta?.title || "Settings"), d && !meta ? el("p", { class: "set-empty" }, "There's nothing here on this server.") : cards.map((c) => (c instanceof Node ? c : card(c, SET.section)))];
  }
  const main = el(
    "main",
    { class: "set-main" },
    el(
      "header",
      { class: "set-head" },
      el("button", { class: "icon-btn set-menu", type: "button", "aria-label": "Sections", onclick: () => ((SET.mobileNav = true), paintSettings()) }, icon("chevL", "ico-20")),
      el("span", { class: "set-head-title" }, meta?.title || "Settings"),
      el("button", { class: "icon-btn set-x", type: "button", "aria-label": "Close settings", onclick: () => closeSettings() }, icon("x", "ico-18")),
    ),
    el("div", { class: "set-body" }, el("div", { class: "set-page" }, body)),
  );
  // The popup itself stays put and only its contents change: a new one would play its opening animation again on
  // every click and every update from the server.
  let shell = box.querySelector(".set-shell");
  if (!shell) box.prepend((shell = el("div", { class: "set-shell", tabindex: "-1" })));
  shell.classList.toggle("show-nav", SET.mobileNav);
  fill(shell, nav, main);
  nav.querySelector(".set-nav-scroll").scrollTop = navScroll;
  // Opened from somewhere else, the section's own entry may be below the fold.
  if (box.dataset.shown !== SET.section) nav.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  box.dataset.shown = SET.section;
  if (same) box.querySelector(".set-body").scrollTop = scroll;
  if (focusSearch) {
    const i = box.querySelector(".set-search input");
    i.focus();
    i.setSelectionRange(i.value.length, i.value.length);
  } else if (hadKey && !fmOpen()) shell.querySelector(hadKey)?.focus({ preventScroll: true });
}

function card(c, sid) {
  if (c.kind === "note") return el("div", { class: `set-note ${c.tone || ""}` }, c.tone === "warn" ? icon("info", "ico-16") : null, el("p", {}, c.text), c.button ? actionButton(c.button, `${sid}:note:${c.text}`, "grey") : null);
  const searchable = c.search && c.rows?.length > 8;
  const filterKey = `${sid}:${c.title}`;
  const fq = (SET.cardQ ||= {})[filterKey] || "";
  const rows = (c.rows || []).filter((r) => !fq || rowText(r).includes(fq.toLowerCase()));
  return el(
    "section",
    { class: "set-card-wrap" },
    c.title || c.button || searchable
      ? el(
          "header",
          { class: "set-card-head" },
          c.title ? el("h2", { class: "set-card-title" }, c.title, c.count ? el("span", { class: "set-count" }, c.count) : null) : el("span"),
          searchable ? el("input", { class: "set-card-search", type: "search", placeholder: "Filter", value: fq, oninput: (e) => (((SET.cardQ ||= {})[filterKey] = e.target.value), paintSettings(), document.querySelector(`.set-card-search[data-k="${CSS.escape(filterKey)}"]`)?.focus()), "data-k": filterKey }) : null,
          c.button ? actionButton(c.button, `${sid}:${c.title}:btn`, "grey", null, /^(Add|Hire|New)\b/.test(c.button.label || "")) : null,
        )
      : null,
    rows.length ? el("div", { class: "set-card" }, rows.map((r, i) => row(r, `${sid}:${c.title}:${r.id || `${r.label}:${i}`}`))) : c.rows?.length && fq ? el("p", { class: "set-card-note" }, "No match.") : c.empty ? el("p", { class: "set-card none" }, c.empty) : null,
  );
}

// While its change is on the way a button keeps its size and turns into a spinner.
function actionButton(a, id, kind = "", face, plus) {
  const busy = SET.busy.has(id);
  return el("button", { class: `set-btn ${kind} ${a.danger ? "danger" : ""} ${busy ? "busy" : ""}`, type: "button", "data-act": id, disabled: busy || a.off || null, onclick: () => runAction(a, id, face) }, plus ? icon("plus", "ico-14") : null, a.label || a.button, busy ? icon("loader", "ico-14 spin") : null);
}
// One button per row; whatever else can be done with it, and anything that takes something away, is behind ⋯.
function rowActions(r, id, { inMenu = false } = {}) {
  const all = (r.actions || []).map((a, k) => ({ a, id: `${id}:a${k}` }));
  const face = { logo: r.logo, avatar: r.avatar, icon: r.logo || r.avatar ? null : r.icon };
  const first = inMenu ? null : (all.find((x) => !x.a.danger) ?? all[0]);
  const rest = all.filter((x) => x !== first);
  const out = [];
  if (first) out.push(actionButton(first.a, first.id, first.a.danger ? "" : "grey", face));
  if (rest.length) {
    const busy = rest.some((x) => SET.busy.has(x.id));
    out.push(
      el(
        "button",
        {
          class: "icon-btn set-more",
          type: "button",
          "data-act": `${id}:more`,
          "aria-label": `More for ${r.label}`,
          "aria-haspopup": "menu",
          disabled: busy || null,
          onclick: (e) => {
            const b = e.currentTarget.getBoundingClientRect();
            openCtx([...rest.filter((x) => !x.a.danger).map((x) => menuAct(x, face)), SEP, ...rest.filter((x) => x.a.danger).map((x) => menuAct(x, face))], { x: b.right - 188, y: b.bottom + 4 }, e.currentTarget, r.label);
          },
        },
        icon(busy ? "loader" : "more", `ico-18 ${busy ? "spin" : ""}`),
      ),
    );
  }
  return out;
}
const ACT_ICONS = { Test: "zap", Edit: "pencil", Access: "users", Remove: "trash", Delete: "trash", Stop: "stop", Disconnect: "unplug", Replace: "key", "Remove key": "trash" };
const menuAct = (x, face) => ({ label: x.a.label, icon: ACT_ICONS[x.a.label] ?? (x.a.inputs ? "key" : x.a.command ? "terminal" : "play"), danger: x.a.danger, run: () => runAction(x.a, x.id, face) });

function lead(r) {
  if (r.avatar) return el("span", { class: "set-lead" }, avatar(r.avatar, 24));
  if (r.logo) return el("span", { class: `set-lead ico-wrap ${r.status === "off" && (r.kind === "toggle" || r.badge) ? "faint" : ""}` }, logo(r.logo, "ico-18"));
  if (r.icon) return el("span", { class: `set-lead ico-wrap ${r.status ? `tone-${r.status}` : ""}` }, icon(r.icon, "ico-16"));
  return null;
}
function texts(r) {
  return el(
    "div",
    { class: "set-texts" },
    el("p", { class: `set-label ${r.mono ? "mono" : ""}` }, r.label, r.badge ? el("span", { class: `set-badge ${r.badge === "In use" || r.badge === "This device" ? "on" : ""}` }, r.badge) : null),
    r.detail ? el("p", { class: "set-hint" }, r.logo && ["warn", "bad"].includes(r.status) ? el("i", { class: `set-dot-s tone-${r.status}` }) : null, r.detail) : null,
    r.meters ? el("div", { class: "set-meters" }, r.meters.map((m) => meterBar(m.label, m.value, m.resets ? `resets ${resetText(m.resets)}` : ""))) : null,
  );
}
const resetText = (iso) => {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const same = d.toDateString() === new Date().toDateString();
  return same ? `at ${fmtTime(d)}` : new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: PREF.h24 === false ? "h12" : "h23" }).format(d);
};
function meterBar(label, v, text) {
  const tone = v >= 95 ? "bad" : v >= 80 ? "warn" : "ok";
  return el("div", { class: "set-meter" }, el("span", { class: "set-meter-l" }, label), el("span", { class: "set-meter-bar", role: "meter", "aria-valuenow": v, "aria-valuemin": 0, "aria-valuemax": 100, "aria-label": label }, el("i", { class: tone, style: `width:${Math.max(2, v)}%` })), el("span", { class: "set-meter-v" }, `${v}%`, text ? el("small", {}, ` · ${text}`) : null));
}

function row(r, id) {
  const busy = SET.busy.has(id);
  const change = (v) => (r.onChange ? r.onChange(v) : r.local ? setLocal(r, v) : applySetting(r, { [r.valueKey || "value"]: v }, id));
  const base = (control, extra = "") => el("div", { class: `set-row ${extra} ${r.off ? "off" : ""}` }, lead(r), texts(r), control ? el("div", { class: "set-ctl" }, busy ? icon("loader", "ico-16 spin") : null, control) : null);
  switch (r.kind) {
    case "toggle":
      return base([rowActions(r, id, { inMenu: true }), el("button", { class: "set-switch", type: "button", role: "switch", "data-act": `${id}:switch`, "aria-checked": r.value ? "true" : "false", "aria-label": r.label, disabled: busy || r.off || null, onclick: () => (r.local || r.op || r.onChange ? change(!r.value) : null) }, el("i"))], "toggle");
    case "pair":
      return pairRow();
    case "select":
      return base(pickButton(r.options, r.value ?? "", { label: r.label, id, off: busy || r.off, onPick: (v) => change(v === "" && "empty" in r ? r.empty : v) }));
    case "number": {
      const input = el("input", { class: "set-num", type: "number", min: r.min, max: r.max, step: r.step || 1, value: r.value, "aria-label": r.label, disabled: busy || null });
      const commit = () => {
        const v = Number(input.value);
        if (!Number.isFinite(v) || v === r.value) return;
        if (v < r.min || v > r.max) return toast(`Use ${r.min} to ${r.max}.`, "x"), (input.value = r.value);
        change(v);
      };
      input.addEventListener("change", commit);
      input.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), input.blur()));
      return base([input, r.unit ? el("span", { class: "set-unit" }, r.unit) : null, r.def != null && r.value !== r.def ? el("button", { class: "set-reset", type: "button", "data-tip": `Back to ${r.def}${r.unit || ""}`, onclick: () => change(r.args?.field && r.op === "runtime.set" ? null : r.def) }, icon("undo", "ico-14")) : null]);
    }
    case "text": {
      const input = el(r.multiline ? "textarea" : "input", { class: `set-text ${r.multiline ? "multi" : ""}`, type: "text", maxlength: r.max || null, placeholder: r.placeholder || "", "aria-label": r.label, rows: r.multiline ? 3 : null });
      input.value = r.value ?? "";
      const save = el("button", { class: "set-btn", type: "button", hidden: true, onclick: () => change(r.list ? input.value.split(/[,\n]/).map((x) => x.trim()).filter(Boolean) : input.value.trim()) }, "Save");
      input.addEventListener("input", () => (save.hidden = input.value === (r.value ?? "")));
      if (!r.multiline) input.addEventListener("keydown", (e) => e.key === "Enter" && !save.hidden && (e.preventDefault(), save.click()));
      return el("div", { class: `set-row stack ${busy ? "busy" : ""}` }, texts(r), el("div", { class: "set-ctl wide" }, input, save));
    }
    case "info":
      return base(r.value != null && r.value !== "" ? el("span", { class: `set-value ${r.mono ? "mono" : ""} ${r.tone ? `tone-${r.tone}` : ""}` }, r.tone === "ok" || r.tone === "bad" || r.tone === "warn" ? el("i", { class: "set-dot-s" }) : null, r.value) : null);
    case "client":
      return base(el("span", { class: "set-value" }, browserName() !== "Browser" ? logo(browserName().toLowerCase(), "ico-16") : null, `Web · ${browserName()}`));
    case "meter":
      return el("div", { class: "set-row" }, el("div", { class: "set-texts" }, meterBar(r.label, r.value ?? 0, r.text)));
    case "button":
      return base(actionButton({ ...r, catalog: null, label: r.button }, id, r.danger ? "" : "grey"));
    case "link":
      return el("button", { class: "set-row link", type: "button", onclick: () => goTo(r.to) }, texts(r), el("span", { class: "set-ctl" }, r.value ? el("span", { class: "set-value" }, r.value) : null, icon("chevR", "ico-16")));
    case "keys":
      return base(el("span", { class: "set-keys" }, r.keys.map((k) => el("kbd", {}, k))));
    case "swatches":
      return base(
        el(
          "div",
          { class: "set-swatches", role: "radiogroup", "aria-label": r.label },
          r.options.map((o) => el("button", { class: "set-swatch", type: "button", role: "radio", "aria-checked": o.value === r.value ? "true" : "false", "aria-label": o.label, "data-tip": o.label, style: `--c:${o.color}`, onclick: () => change(o.value) }, o.value === r.value ? icon("check", "ico-14") : null)),
        ),
      );
    case "order":
      return orderRow(r, id, busy);
    case "voice":
      return voiceRow(r, id, busy);
    case "item": {
      const acts = rowActions(r, id);
      const value = r.value ? el("span", { class: "set-value with" }, r.valueLogo ? logo(r.valueLogo, "ico-16") : null, el("span", {}, r.value)) : null;
      const open = r.to ? el("button", { class: "set-btn grey", type: "button", onclick: () => goTo(r.to) }, "Open") : r.href ? el("a", { class: "set-btn grey", href: r.href, target: "_blank", rel: "noopener" }, r.get ? "Download" : "Open", icon(r.get ? "download" : "external", "ico-12")) : null;
      return el("div", { class: `set-row item ${r.status ? `st-${r.status}` : ""}` }, lead(r) || el("span", { class: `set-lead dot-only tone-${r.status || "off"}` }, el("i")), texts(r), acts.length || open || busy || value ? el("div", { class: "set-ctl acts" }, busy ? icon("loader", "ico-16 spin") : null, value, open, acts) : null);
    }
    default:
      return base(null);
  }
}
const browserName = () => {
  const ua = navigator.userAgent;
  return /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
};

// A dropdown that can show logos, which the browser's own <select> can't. The list floats over the popup, so it isn't cut
// off by it. Arrows, Home, End and typing move through it; more than ten entries get a filter. Options with a `group` sit
// under its heading.
// On a composer (`cls`) the button is plain text; an option's `face` is what it says there, and `data-list` makes it a new
// button for patchKids when only the list behind it has changed. `note` is a word at the end of an option; `search` asks
// for the options that fit what is typed, for a list too long to have here.
function pickButton(options, value, { label, id, off, wide, cls, search, onPick }) {
  const cur = options.find((o) => o.value === value);
  const face = (o) => (o?.avatar ? avatar(o.avatar, 20) : o?.logo ? logo(o.logo, "ico-16") : o?.icon ? icon(o.icon, "ico-16") : null);
  const btn = el("button", { class: cls ?? `set-select set-pick ${wide ? "wide" : ""}`, type: "button", "aria-haspopup": "listbox", "aria-expanded": "false", "aria-label": `${label}: ${cur?.label ?? value}`, "data-pick": id, "data-list": cls ? sidOf(JSON.stringify(options)) : null, disabled: off || null }, face(cur), el("span", {}, cur?.face ?? cur?.label ?? value), cls ? icon("chevD", "ico-12") : null);
  btn.addEventListener("click", () => (PICK.id === id ? closePick() : openList()));
  btn.addEventListener("keydown", (e) => ["ArrowDown", "ArrowUp"].includes(e.key) && (e.preventDefault(), openList()));
  function openList() {
    const list = el("div", { class: "set-pop-list", role: "listbox", "aria-label": label });
    const faces = options.some((o) => o.logo || o.icon || o.avatar);
    const option = (o) =>
      el(
        "button",
        { class: "set-opt", type: "button", role: "option", tabindex: "-1", "aria-selected": o.value === value ? "true" : "false", disabled: (o.off && o.value !== value) || null, onclick: () => (closePick(), o.value !== value && onPick(o.value)) },
        faces ? el("span", { class: "set-opt-i" }, face(o)) : null,
        el("span", { class: "set-opt-l" }, o.label),
        o.note ? el("span", { class: "set-opt-at" }, o.note) : null,
        o.off && o.hint ? el("small", {}, o.hint) : null,
        o.value === value ? icon("check", "ico-16") : null,
      );
    let have = options;
    let asked = "";
    const draw = (q = "") => {
      const s = q.trim().toLowerCase();
      if (search && s !== asked) {
        asked = s;
        if (!s) have = options;
        else setTimeout(() => s === asked && search(s).then((r) => s === asked && ((have = r), draw(q)), () => {}), 200);
      }
      const rows = have.filter((o) => `${o.label} ${o.group || ""}`.toLowerCase().includes(s));
      let group = null;
      fill(list, rows.map((o) => [o.group && o.group !== group ? el("p", { class: "set-opt-h" }, (group = o.group)) : null, option(o)]), rows.length ? null : el("p", { class: "set-empty" }, "No match."));
    };
    draw();
    const filter = options.length > 10 ? el("input", { class: "set-pop-q", type: "search", placeholder: "Search", "aria-label": "Search", oninput: (e) => draw(e.target.value) }) : null;
    const pop = el("div", { class: "set-pop" }, filter, list);
    floatPop(btn, id, pop);
    const chosen = list.querySelector('[aria-selected="true"]');
    chosen?.scrollIntoView({ block: "nearest" });
    (filter || chosen || list.querySelector("button:not(:disabled)"))?.focus({ preventScroll: true });
    let typed = "", at = 0;
    pop.addEventListener("keydown", (e) => {
      const rows = [...list.querySelectorAll("button:not(:disabled)")];
      const i = rows.indexOf(document.activeElement);
      const go = (n) => (e.preventDefault(), rows[(n + rows.length) % rows.length]?.focus());
      if (e.key === "Escape" || e.key === "Tab") (e.preventDefault(), e.stopPropagation(), closePick());
      else if (e.key === "ArrowDown") go(i + 1);
      else if (e.key === "ArrowUp") go(i < 0 ? rows.length - 1 : i - 1);
      else if (e.key === "Home" && i >= 0) go(0);
      else if (e.key === "End" && i >= 0) go(rows.length - 1);
      else if (e.key === "Enter" && i < 0) (e.preventDefault(), rows[0]?.click());
      else if (i >= 0 && e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey) {
        typed = (Date.now() - at < 700 ? typed : "") + e.key.toLowerCase();
        at = Date.now();
        rows.find((x) => x.textContent.toLowerCase().startsWith(typed))?.focus();
      }
    });
  }
  return btn;
}
// Puts a popover under its button (above it when there's no room), over whatever is open. It follows the button when the
// page scrolls, and closes once the button is out of sight.
function floatPop(btn, id, pop, min = 220) {
  closePick(false);
  // Under a composer's left controls it starts where they do; anywhere else it ends where its button ends.
  Object.assign(PICK, { btn, id, node: pop, end: min && !btn.matches(".strip .ctl, .ctls:first-of-type .ctl, .cx .ctl") });
  btn.setAttribute("aria-expanded", "true");
  (settingsOpen() ? $("#settings") : document.body).append(pop);
  const b = btn.getBoundingClientRect();
  pop.style.minWidth = `${Math.max(b.width, min)}px`;
  const below = innerHeight - b.bottom - 12;
  PICK.above = below < pop.offsetHeight && below < b.top;
  if (below < pop.offsetHeight && !PICK.above) pop.style.maxHeight = `${below}px`;
  placePop();
}
function placePop() {
  const { btn, node, end, above } = PICK;
  const b = btn.getBoundingClientRect();
  node.style.left = `${Math.max(8, Math.min(end ? b.right - node.offsetWidth : b.left, innerWidth - node.offsetWidth - 8))}px`;
  node.style.top = `${above ? Math.max(8, b.top - node.offsetHeight - 4) : b.bottom + 4}px`;
}
function followPop(e) {
  if (!PICK.node || PICK.node.contains(e.target)) return;
  const b = PICK.btn.getBoundingClientRect();
  const box = PICK.btn.closest(".set-body, .fm-body")?.getBoundingClientRect();
  if (!b.height || (box && (b.bottom < box.top + 8 || b.top > box.bottom - 8))) closePick(false);
  else placePop();
}
const PICK = { btn: null, node: null, id: null };
function closePick(refocus = true) {
  if (!PICK.node) return;
  PICK.node.remove();
  const id = PICK.id;
  PICK.btn = PICK.node = PICK.id = null;
  document.querySelectorAll('[data-pick][aria-expanded="true"]').forEach((b) => b.setAttribute("aria-expanded", "false"));
  // The row may have been redrawn while the list was open; its button keeps the same id.
  if (refocus) document.querySelector(`[data-pick="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
}
document.addEventListener("pointerdown", (e) => PICK.node && !e.target.closest(".set-pop, [data-pick]") && closePick(false), true);
document.addEventListener("scroll", followPop, true);
window.addEventListener("resize", () => closePick(false));

// An ordered list with a switch per entry: accounts, transcribers.
function orderRow(r, id, busy) {
  const items = r.items.slice();
  const send = (list) => applySetting(r, { [r.valueKey || (r.op === "account.order" ? "order" : "value")]: list }, id);
  const onList = () => items.filter((x) => x.on).map((x) => x.value);
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    send(onList());
  };
  const flip = (i) => {
    items[i] = { ...items[i], on: !items[i].on };
    const list = onList();
    if (!list.length) return toast("Keep at least one on.", "x");
    send(list);
  };
  return el(
    "div",
    { class: `set-row stack ${busy ? "busy" : ""}` },
    texts(r),
    el(
      "ol",
      { class: "set-order" },
      items.map((x, i) =>
        el(
          "li",
          { class: x.on ? "" : "off" },
          el("span", { class: "set-order-n" }, x.on ? String(items.slice(0, i + 1).filter((y) => y.on).length) : "–"),
          el("span", { class: "set-order-l" }, x.logo ? logo(x.logo, "ico-16") : null, x.label, x.hint ? el("small", {}, x.hint) : null),
          el("button", { class: "icon-btn", type: "button", "aria-label": `Move ${x.label} up`, disabled: busy || i === 0 || null, onclick: () => move(i, -1) }, icon("up", "ico-16")),
          el("button", { class: "icon-btn", type: "button", "aria-label": `Move ${x.label} down`, disabled: busy || i === items.length - 1 || null, onclick: () => move(i, 1) }, icon("down", "ico-16")),
          el("button", { class: "set-switch sm", type: "button", role: "switch", "aria-checked": x.on ? "true" : "false", "aria-label": `Use ${x.label}`, disabled: busy || null, onclick: () => flip(i) }, el("i")),
        ),
      ),
    ),
  );
}

// A voice per member: the ElevenLabs library (fetched once) or OpenAI's fixed voices.
function voiceRow(r, id, busy) {
  let options = r.options;
  if (!options) {
    if (!SET.voices && !SET.voicesLoading) {
      SET.voicesLoading = true;
      api("/api/settings/voices")
        .then((j) => {
          SET.voices = j.voices || [];
          if (j.error && !SET.voices.length) SET.voicesError = j.error;
        })
        .catch(() => (SET.voices = []))
        .finally(() => ((SET.voicesLoading = false), paintSettings()));
    }
    options = (SET.voices || []).map((v) => ({ value: v.id, label: v.about ? `${v.name} (${v.about})` : v.name }));
  }
  if (r.value && !options.some((o) => o.value === r.value)) options = [{ value: r.value, label: r.hint || r.value }, ...options];
  const sel = pickButton([{ value: "", label: "None" }, ...options], r.value || "", { label: `${r.label}'s voice`, id, off: busy || (!r.options && SET.voicesLoading), onPick: (v) => applySetting(r, { value: v || null }, id) });
  const preview = SET.voices?.find((v) => v.id === r.value)?.preview;
  return el("div", { class: "set-row" }, lead(r), texts({ ...r, detail: r.engine === "elevenlabs" ? (SET.voicesLoading ? "Loading voices…" : SET.voicesError) : null }), el("div", { class: "set-ctl" }, busy ? icon("loader", "ico-16 spin") : null, preview ? el("button", { class: "icon-btn", type: "button", "aria-label": "Hear this voice", onclick: () => new Audio(preview).play().catch(() => {}) }, icon("volume", "ico-16")) : null, sel));
}

// ---------- connecting a phone ----------
// The code belongs to the page, not to the drawing of it: a redraw shows the same one until it runs out or is used.
const PAIR = { code: null, link: "", until: 0, busy: false, error: "", known: null, joined: null, node: null };
const phonesNow = () => (SET.data?.sections?.phone || []).flatMap((c) => c.rows || []).filter((r) => r.kind === "item");
async function newPair() {
  Object.assign(PAIR, { busy: true, error: "", joined: null });
  drawPair();
  try {
    const j = await api("/api/pair", { method: "POST" });
    Object.assign(PAIR, { code: j.code, link: j.link, until: Date.now() + j.seconds * 1000, known: new Set(phonesNow().map((r) => r.id)) });
  } catch (err) {
    if (err.message !== "401") PAIR.error = err.message;
  }
  PAIR.busy = false;
  drawPair();
}
function qr(text) {
  const q = qrcode(0, "M");
  q.addData(text, "Byte");
  q.make();
  const n = q.getModuleCount();
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  const svg = svgEl("svg", { viewBox: `0 0 ${n + 8} ${n + 8}`, class: "pair-qr", role: "img", "aria-label": "QR code to sign in on your phone", "shape-rendering": "crispEdges" });
  svg.append(svgEl("path", { d, fill: "#000" }));
  return svg;
}
const pairLeft = () => Math.max(0, Math.ceil((PAIR.until - Date.now()) / 1000));
function pairRow() {
  if (!PAIR.node) {
    PAIR.node = el("div", { class: "set-row pair" });
    setInterval(() => {
      if (!PAIR.node.isConnected || !PAIR.code) return;
      const left = pairLeft();
      const t = PAIR.node.querySelector(".pair-left");
      if (!left) return (PAIR.code = null), drawPair();
      if (t) t.textContent = fmtClock(left);
    }, 1000);
  }
  // A phone that wasn't there when the code was made has just used it.
  const fresh = PAIR.known && phonesNow().find((r) => !PAIR.known.has(r.id));
  if (fresh && PAIR.code) Object.assign(PAIR, { joined: fresh.label, joinedId: fresh.id, code: null, known: null });
  // …and one that has been signed out since isn't connected any more.
  if (PAIR.joined && !phonesNow().some((r) => r.id === PAIR.joinedId)) Object.assign(PAIR, { joined: null, until: 0 });
  if (!PAIR.code && !PAIR.busy && !PAIR.joined && !PAIR.error && !PAIR.until) newPair();
  else drawPair();
  return PAIR.node;
}
function drawPair() {
  if (!PAIR.node) return;
  const again = (text) => el("button", { class: "btn", type: "button", "data-act": "pair:new", onclick: newPair }, text);
  if (PAIR.joined) return fill(PAIR.node, el("div", { class: "pair-done" }, icon("check", "ico-20"), el("b", {}, `${PAIR.joined} is connected`), again("Connect another")));
  if (PAIR.error) return fill(PAIR.node, el("div", { class: "pair-done bad" }, icon("x", "ico-20"), el("b", {}, PAIR.error), again("Try again")));
  const on = !!PAIR.code;
  // A code for an address only this computer has would send the phone nowhere.
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  const fact = (label, value, mono, what) => el("div", { class: "pair-fact" }, el("span", { class: "set-field-label" }, label), el("span", { class: `pair-v ${mono ? "mono" : ""}` }, value, what && on ? el("button", { class: "icon-btn", type: "button", "aria-label": `Copy the ${label.toLowerCase()}`, "data-tip": "Copy", onclick: () => copyText(what) }, icon("copy", "ico-16")) : null));
  fill(
    PAIR.node,
    el("div", { class: `pair-code ${on && !local ? "" : "off"}` }, local ? el("p", { class: "pair-local" }, icon("info", "ico-20"), `A phone can't open ${location.hostname}. Open Chatforce at an address it can reach.`) : on ? qr(PAIR.link) : PAIR.busy ? icon("loader", "ico-20 spin") : again("New code")),
    el(
      "div",
      { class: "pair-facts" },
      fact("Address", location.host, false, location.origin),
      fact("Code", on ? `${PAIR.code.slice(0, 4)} ${PAIR.code.slice(4)}` : PAIR.busy ? "…" : "Ran out", true, PAIR.code),
      el("div", { class: "pair-fact" }, el("span", { class: "set-field-label" }, "Runs out in"), el("span", { class: "pair-v pair-left num" }, on ? fmtClock(pairLeft()) : "0:00")),
      local && !on && !PAIR.busy ? again("New code") : null,
    ),
  );
}

// ---------- voice typing in the composer ----------
// Device: the browser's speech recognition where it has one. ElevenLabs or OpenAI: record, send to /api/transcribe.
const DICT = { rec: null, chunks: [], stream: null, btn: null, recog: null };
function dictateButton(ta, after) {
  const engine = () => S.st?.voice?.dictation || "device";
  const Recog = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = el("button", { class: "icon-btn mic-btn", type: "button", "aria-label": "Voice typing", "data-tip": "Voice typing" }, icon("mic", "ico-18"));
  const insert = (text) => {
    if (!text) return;
    const s = ta.selectionStart ?? ta.value.length, e = ta.selectionEnd ?? ta.value.length;
    const pre = ta.value.slice(0, s), post = ta.value.slice(e);
    const add = (pre && !/\s$/.test(pre) ? " " : "") + text + (post && !/^\s/.test(post) ? " " : "");
    ta.value = pre + add + post;
    ta.selectionStart = ta.selectionEnd = (pre + add).length;
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    after?.(ta);
    ta.focus();
  };
  const setOn = (on, wait) => {
    btn.classList.toggle("on", on);
    btn.classList.toggle("wait", !!wait);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    fill(btn, icon(wait ? "loader" : on ? "stop" : "mic", `ico-18 ${wait ? "spin" : ""}`));
    btn.dataset.tip = wait ? "Turning it into text…" : on ? "Stop" : "Voice typing";
  };
  btn.addEventListener("click", async () => {
    if (btn.classList.contains("wait")) return;
    if (btn.classList.contains("on")) {
      if (DICT.recog) DICT.recog.stop();
      else DICT.rec?.stop();
      return;
    }
    if (engine() === "device") {
      if (!Recog) return toast("This browser can't type by voice. Pick another engine in Settings, Voice.", "x");
      const r = (DICT.recog = new Recog());
      const want = S.st?.voice?.lang;
      r.lang = want && want !== "auto" && !navigator.language?.startsWith(want) ? want : navigator.language || "en-US";
      r.interimResults = false;
      r.onresult = (e) => insert([...e.results].map((x) => x[0].transcript).join(" ").trim());
      r.onerror = (e) => e.error !== "aborted" && toast(e.error === "not-allowed" ? "The microphone isn't allowed." : "Voice typing stopped.", "x");
      r.onend = () => ((DICT.recog = null), setOn(false));
      r.start();
      return setOn(true);
    }
    try {
      DICT.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return toast("The microphone isn't allowed.", "x");
    }
    const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || "";
    const rec = (DICT.rec = new MediaRecorder(DICT.stream, type ? { mimeType: type } : undefined));
    DICT.chunks = [];
    rec.ondataavailable = (e) => e.data.size && DICT.chunks.push(e.data);
    rec.onstop = async () => {
      DICT.stream.getTracks().forEach((t) => t.stop());
      DICT.rec = null;
      const blob = new Blob(DICT.chunks, { type: rec.mimeType || "audio/webm" });
      if (blob.size < 1200) return setOn(false), toast("That was too short.", "x");
      setOn(true, true);
      const fd = new FormData();
      fd.append("audio", blob, /mp4/.test(blob.type) ? "clip.m4a" : "clip.webm");
      try {
        const j = await api("/api/transcribe", { method: "POST", body: fd });
        insert(j.text);
        if (!j.text) toast("No words came through.", "x");
      } catch (err) {
        if (err.message !== "401") toast(err.message, "x");
      }
      setOn(false);
    };
    rec.start();
    setOn(true);
    setTimeout(() => DICT.rec === rec && rec.state === "recording" && rec.stop(), 120_000);
  });
  return btn;
}

// ---------- desktop notifications ----------
function hqStateChanged(prev, next) {
  // The desktop app's window can be in plain view behind the one you work in; a browser tab in view is being looked at.
  const looking = document.visibilityState === "visible" && (!DESK || document.hasFocus());
  if (!prev || !PREF.notify || !("Notification" in window) || Notification.permission !== "granted" || looking) return;
  const a = prev.activity || {}, b = next.activity || {};
  const say = (title, body, to) => {
    const n = new Notification(title, { body, icon: "/apple-touch-icon.png", tag: to });
    n.onclick = () => (window.focus(), (location.hash = to), n.close());
  };
  const known = new Set((prev.asks ?? []).map((x) => x.id));
  for (const x of next.asks ?? []) if (!known.has(x.id)) say(tr(L.ask.from, { name: member(x.agent).name }), x.kind === "question" ? (x.questions?.[0]?.question ?? "") : x.reason || x.text.slice(0, 120), x.project ? `#/p/${x.project}` : `#/dm/${x.agent}`);
  if (PREF.nCommands !== false && b.commands && b.commands !== a.commands) say(member("manager").name, "Sent you a message.", "#/commands");
  if (PREF.nDms !== false) for (const [k, at] of Object.entries(b.dms || {})) if (at && at !== a.dms?.[k]) say(member(k).name, "Sent you a message.", `#/dm/${k}`);
  if (PREF.nChannels) for (const [p, at] of Object.entries(b.projects || {})) if (at !== a.projects?.[p] && a.projects?.[p]) say(projectName(p), "New activity.", `#/p/${p}`);
}

// ---------- entry points ----------
{
  const btn = $("#settings-btn");
  if (btn) {
    btn.append(icon("gear", "ico-18"));
    btn.setAttribute("aria-label", "Settings");
    btn.dataset.tip = `Settings (${MOD},)`;
    btn.addEventListener("click", () => (location.hash = "#/settings"));
  }
}
window.__cf = Object.assign(window.__cf ?? {}, { settingsSection, paintSettings });
