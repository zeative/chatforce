"use strict";
// Environments, in the desktop app: the computers Chatforce runs on that the app knows. Settings → Environments lists them,
// and with two or more the workspace menu and the page of a new order switch between them. The list is the app's own
// (hq/desktop): this page gets names and states, never an address, and what is typed about one is typed into a window of
// the app. Opening one loads that environment's own page. In a browser there is none of this.
(() => {
  if (!DESK?.environments) return; // a browser, or an app from before it had a list
  const STATE = { online: "Online", offline: "Offline", starting: "Starting…", off: "Off", failed: "Couldn't start" };
  const TONE = { online: "ok", offline: "warn", failed: "bad" };
  let list = [];

  const go = (id) => DESK.openEnvironment(id).catch((e) => toast(String(e), "x"));
  const ask = (id, what) => DESK.environmentDialog(id, what).catch((e) => toast(String(e), "x"));
  const add = () => ask();

  function row(e) {
    const running = e.state === "online" || e.state === "starting";
    return {
      kind: "item",
      id: e.id,
      label: e.name,
      badge: e.current ? "Current" : null,
      detail: STATE[e.state] ?? null,
      status: TONE[e.state] ?? "off",
      actions: [
        e.current ? null : { label: e.state === "failed" ? "Try again" : "Open", run: () => go(e.id) },
        e.local ? null : { label: "Edit", run: () => ask(e.id, "edit") },
        e.local ? null : { label: "Remove", danger: true, run: () => ask(e.id, "remove") },
        e.local && running && !e.current ? { label: "Stop", danger: true, run: () => ask(e.id, "stop") } : null,
      ].filter(Boolean),
    };
  }
  window.__cf?.settingsSection?.({
    id: "environments",
    title: "Environments",
    icon: "server",
    group: "Connections",
    render: () => [{ title: null, button: { label: "Add environment", run: add }, rows: list.map(row) }],
  });
  window.__cf?.environments?.({ list: () => list.map((e) => ({ id: e.id, name: e.name, here: e.current, open: () => go(e.id) })), add });

  function heard(rows) {
    if (JSON.stringify(rows) === JSON.stringify(list)) return;
    list = rows;
    window.__cf?.paintSettings?.();
    window.__cf?.paintControls?.();
  }
  window.addEventListener("chatforce:environments", (e) => heard(e.detail));
  const look = () => DESK.environments().then(heard, () => {});
  look();
  // States grow old while Settings shows them; the app looks again when it is asked.
  setInterval(() => !document.hidden && settingsOpen() && location.hash === "#/settings/environments" && look(), 10_000);

  // Signed out here, there is still a way to the others. And this computer has no password: the app signs in again.
  const login = showLogin;
  showLogin = (message) => {
    if (META.local) return void go("local");
    login(message);
  };
  const css = new CSSStyleSheet();
  css.replaceSync(".login-card .login-envs { margin-top: 8px; background: none; color: var(--muted); font-weight: 600; } .login-card .login-envs:hover { background: rgba(255, 255, 255, 0.04); color: var(--text); }");
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, css];
  $("#login-btn").after(el("button", { class: "login-envs", type: "button", onclick: () => DESK.changeHq() }, "Environments"));
})();
