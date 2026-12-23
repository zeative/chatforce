"use strict";
// Two things that keep Chatforce current without anyone thinking about it: this page loads a new version by itself, and
// in the desktop app (hq/desktop, which adds window.chatforceDesktop) the app's own updates get the same Update button.
// Also here: the desktop app's section in Settings, which offers the app to whoever is in a browser.
const DESK = window.chatforceDesktop ?? null;
const DESKTOP_FILES = "https://github.com/zeative/chatforce/releases/latest/download";
const FRESH = { page: document.documentElement.dataset.build || null, hq: null, app: null, about: null, badge: 0, asked: false };

// ---------- a new version of the web app ----------
// Every /api/state says which version of the page the server has now (loadState in app.js).
function serverBuild(build) {
  askToNotify();
  FRESH.hq = build && FRESH.page && build !== FRESH.page ? build : null;
  paintUpdate();
  refreshQuietly();
}
// Nothing here would be lost by loading the page again: no words or files waiting to be sent, nothing open or playing.
function nothingToLose() {
  return (
    ![COMP.ta?.value, ...COMP.drafts.values()].some((x) => x?.trim()) &&
    !COMP.files.length &&
    ![...COMP.fileDrafts.values()].some((x) => x.length) &&
    !Object.values(S.pending).some((x) => x?.length) &&
    !$("#pw").value &&
    !document.querySelector(".set-dialog-back, .fm-back, .viewer:not([hidden]), #setup:not([hidden])") &&
    $("#modal").hidden &&
    !SET.busy.size &&
    !(settingsOpen() && editingRow()) &&
    !DICT.rec &&
    !DICT.recog &&
    !(SPEAK.ok && speechSynthesis.speaking) &&
    [...document.querySelectorAll("audio, video")].every((m) => m.paused)
  );
}
// While you look elsewhere the page just becomes the new one. Once per version: if something in between keeps serving the
// old page, it must not load it over and over.
function refreshQuietly() {
  if (!FRESH.hq || (!document.hidden && document.hasFocus()) || !nothingToLose()) return;
  try {
    if (sessionStorage.getItem("cf.loaded") === FRESH.hq) return;
    sessionStorage.setItem("cf.loaded", FRESH.hq);
  } catch {
    return;
  }
  location.reload();
}
window.addEventListener("blur", () => setTimeout(refreshQuietly, 1000));

function paintUpdate() {
  $("#tb-update").hidden = !FRESH.hq && !FRESH.app;
}
async function updateNow() {
  if (!FRESH.app) return location.reload();
  $("#tb-update").disabled = true;
  try {
    await DESK.installUpdate(); // the app closes and comes back
  } catch (err) {
    toast(String(err), "x");
  }
  $("#tb-update").disabled = false;
}
$("#tb-update").textContent = L.update;
$("#tb-update").addEventListener("click", updateNow);

// ---------- in the desktop app ----------
async function aboutDesktop() {
  FRESH.about = await DESK.about().catch(() => null);
  FRESH.app = FRESH.about?.update ?? null;
  paintUpdate();
  if (settingsOpen() && SET.section === "desktop") paintSettings();
}
// macOS asks once whether the app may notify you. Not before you are signed in: only then is there something to hear about.
async function askToNotify() {
  if (!DESK || FRESH.asked || !PREF.notify) return;
  FRESH.asked = true;
  await Notification.requestPermission();
}
// The number on the app's icon: conversations with something new. Channels count when you asked to hear about them.
function desktopBadge() {
  if (!DESK || !S.st) return;
  const a = act();
  const news = [isUnread(CMD, a.commands), ...Object.entries(a.dms || {}).map(([k, at]) => isUnread(dmKey(k), at)), ...(PREF.nChannels ? Object.keys(a.projects || {}).map(projectUnread) : [])];
  const n = news.filter(Boolean).length;
  if (n !== FRESH.badge) DESK.badge((FRESH.badge = n)).catch(() => {});
}
if (DESK) {
  document.documentElement.dataset.desktop = DESK.os;
  window.addEventListener("chatforce:window", (e) => document.documentElement.toggleAttribute("data-fullscreen", !!e.detail.fullscreen));
  window.addEventListener("chatforce:update", (e) => {
    FRESH.app = e.detail;
    paintUpdate();
  });
  window.addEventListener("chatforce:latest", (e) => (e.detail?.error ? toast(L.desktop.failed, "x") : toast(tr(L.desktop.latest, { v: e.detail }))));
  window.addEventListener("chatforce:download", (e) => (e.detail.ok ? toast(tr(L.desktop.saved, { name: e.detail.name })) : toast(L.desktop.notSaved, "x")));
  aboutDesktop();
}

// ---------- Settings → Desktop app ----------
async function checkDesktop(rowId) {
  SET.busy.add(rowId);
  paintSettings();
  try {
    FRESH.app = await DESK.checkUpdate();
    if (!FRESH.app) toast(tr(L.desktop.latest, { v: FRESH.about?.version }));
  } catch {
    toast(L.desktop.failed, "x");
  }
  SET.busy.delete(rowId);
  paintUpdate();
  paintSettings();
}
async function desktopAutostart(on) {
  await DESK.autostart(on).catch((err) => toast(String(err), "x"));
  aboutDesktop();
}
function desktopSection() {
  if (DESK) {
    const a = FRESH.about;
    return [
      {
        title: null,
        rows: [
          { kind: "button", id: "version", label: a ? `Version ${a.version}` : "Version", ...(FRESH.app ? { button: "Restart to update", run: updateNow } : { button: "Check for updates", run: checkDesktop }) },
          { kind: "toggle", id: "autostart", label: "Open at login", value: !!a?.autostart, local: true },
          { kind: "button", id: "hq", label: a?.hq || location.host, button: "Change server", run: () => DESK.changeHq() },
        ],
      },
    ];
  }
  const ua = navigator.userAgent;
  const mine = /Windows/.test(ua) ? "windows" : /Mac OS X/.test(ua) ? "apple" : "linux";
  const rows = [
    { logo: "apple", label: "macOS", href: `${DESKTOP_FILES}/Chatforce-mac.dmg` },
    { logo: "windows", label: "Windows", href: `${DESKTOP_FILES}/Chatforce-windows.exe` },
    { logo: "linux", label: "Linux", badge: "AppImage", href: `${DESKTOP_FILES}/Chatforce-linux.AppImage` },
    { logo: "linux", label: "Linux", badge: "deb", href: `${DESKTOP_FILES}/Chatforce-linux.deb` },
  ].map((r) => ({ kind: "item", id: r.href, get: true, ...r }));
  return [{ title: null, rows: [...rows.filter((r) => r.logo === mine), ...rows.filter((r) => r.logo !== mine)] }];
}
