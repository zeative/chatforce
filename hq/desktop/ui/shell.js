// Runs on every page of the window before the page's own scripts: an environment's, and the app's own. It gives the web app
// `window.chatforceDesktop` (public/desktop.js uses it), a Notification that is the system's own, and on Windows and
// Linux the window's buttons. The web app's security policy allows no inline styles, so styles go in as constructed
// sheets.
(() => {
  const os = __OS__;
  const tauri = window.__TAURI_INTERNALS__;
  const call = (name, args) => tauri.invoke(name, args);

  Object.defineProperty(window, "chatforceDesktop", {
    value: Object.freeze({
      os, // "macos", "windows" or "linux"
      about: () => call("about"), // { version, build, hq, autostart, update }
      autostart: (on) => call("autostart", { on }),
      badge: (count) => call("badge", { count }),
      changeHq: () => call("change_hq"), // the app's own list of environments; pages from before `environments` use it
      // [{ id, name, local, current, state }], this computer first. `state` is "online", "offline", "starting", "off",
      // "failed" or null (not known yet). When something changes, the new list comes as the event chatforce:environments.
      environments: () => call("environments"),
      openEnvironment: (id) => call("open_environment", { id }), // "local" is this computer; signs in there again too
      // Asks in a window of the app: nothing to add one, or an id and "edit", "remove" or (this computer) "stop".
      environmentDialog: (id, what) => call("environment_dialog", { id, what }),
      checkUpdate: () => call("check_update"), // the version that is ready, or null
      installUpdate: () => call("install_update"), // restarts the app
      // What happens in the app arrives as events on window: chatforce:update (a version is ready), chatforce:latest (none
      // is), chatforce:progress (0 to 1, while checkUpdate downloads one), chatforce:download ({ name, ok }) and
      // chatforce:window ({ maximized, fullscreen }).
    }),
  });

  // ---------- notifications ----------
  const shown = new Map();
  let next = 1 + Math.floor(Math.random() * 1e9); // not the number of one that an earlier page showed
  let permission = os === "macos" ? "default" : "granted"; // only macOS asks
  class DesktopNotification extends EventTarget {
    static get permission() {
      return permission;
    }
    static async requestPermission() {
      permission = (await call("allow_notifications").catch(() => false)) ? "granted" : "denied";
      return permission;
    }
    #id = next++;
    onclick = null;
    constructor(title, options = {}) {
      super();
      this.title = String(title);
      this.body = String(options.body ?? "");
      this.tag = String(options.tag ?? "");
      shown.set(this.#id, this);
      if (shown.size > 50) shown.delete(shown.keys().next().value);
      call("show_notification", { id: this.#id, title: this.title, body: this.body }).catch(() => {});
    }
    close() {
      shown.delete(this.#id);
    }
  }
  Object.defineProperty(window, "Notification", { value: DesktopNotification, configurable: true, writable: true });
  window.addEventListener("chatforce:notice", (e) => {
    const n = shown.get(e.detail);
    if (!n) return;
    const click = new Event("click");
    n.onclick?.(click);
    n.dispatchEvent(click);
  });

  // ---------- the window's buttons (Windows and Linux; macOS draws its own) ----------
  if (os === "macos") return;
  const BUTTONS = [
    ["minimize", "Minimize", "M3 8h10"],
    ["toggle_maximize", "Maximize", "M3.5 3.5h9v9h-9z"],
    ["close", "Close", "M3.5 3.5l9 9M12.5 3.5l-9 9"],
  ];
  const RESTORE = "M3.5 5.5h7v7h-7zM5.5 5.5v-2h7v7h-2";
  const draw = () => {
    const host = document.createElement("chatforce-window-buttons");
    const root = host.attachShadow({ mode: "closed" });
    const css = new CSSStyleSheet();
    css.replaceSync(`
      :host { position: fixed; top: 0; right: 0; z-index: 2147483647; display: flex; height: 32px; }
      button { all: unset; box-sizing: border-box; width: 44px; height: 32px; display: grid; place-items: center; color: #9a9ba2; }
      button:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }
      button:active { background: rgba(255, 255, 255, 0.05); }
      button.close:hover { background: #e5393d; }
      button.close:active { background: #c42f33; }
      svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.1; }
    `);
    root.adoptedStyleSheets = [css];
    const paths = {};
    for (const [action, name, d] of BUTTONS) {
      const button = document.createElement("button");
      button.className = action;
      button.tabIndex = -1; // the window manager's own shortcuts do this from the keyboard
      button.setAttribute("aria-label", name);
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 16 16");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      svg.append(path);
      button.append(svg);
      button.addEventListener("click", () => call(`plugin:window|${action}`));
      paths[action] = { path, d, button };
      root.append(button);
    }
    window.addEventListener("chatforce:window", (e) => {
      const { path, d, button } = paths.toggle_maximize;
      path.setAttribute("d", e.detail.maximized ? RESTORE : d);
      button.setAttribute("aria-label", e.detail.maximized ? "Restore" : "Maximize");
      host.hidden = e.detail.fullscreen;
      host.style.display = e.detail.fullscreen ? "none" : "";
    });
    document.documentElement.append(host);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", draw);
  else draw();
})();
