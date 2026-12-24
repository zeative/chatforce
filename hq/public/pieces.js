"use strict";
// What the team makes to be looked at: the panel's tab "Made" with every design, page, document, set of slides and 3D
// model of a project, the open one with its versions and the owner's pins, and the card a new version has in the chat.
//
//   Pieces.card(e.piece)       the card under a message that carries { piece: { project, id, title, kind, version } }
//   Pieces.comment(text, project)   a message that is a comment on a spot: { note, chip }, or null when it is anything else
//   Pieces.open(project, id, { version, pin })   opens one in the panel
//
// The pages come from agents, so each is in a frame without an origin, and what it says over postMessage is only data
// (workspace/tools/piece/bridge.js): numbers are checked, words are shown as words. Clicks are read here, on a sheet of
// glass over the frame; only the owner's Enter or click on Send sends anything.
(() => {
  const T = {
    tab: "Made", back: "All", comment: "Comment", send: "Send", placeholder: "What should change?", resolve: "Resolve", reopen: "Reopen", newest: "Newest", restore: "Restore", restored: "Asked for", download: "Download",
    full: "Full window", leave: "Leave full window", present: "Present", desktop: "Desktop", phone: "Phone", fit: "Fit", zoomIn: "Zoom in", zoomOut: "Zoom out", versions: "Versions", done: "Done", sent: "Sent", working: "Working on it", gone: "This isn't here any more.", failed: "That didn't work.", close: "Close",
    kinds: { design: "Design", page: "Page", document: "Document", slides: "Slides", model: "3D model" },
  };
  const ICONS = {
    design: '<rect x="3" y="3" width="8" height="18" rx="2"/><rect x="15" y="3" width="6" height="11" rx="2"/>',
    page: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01"/>',
    document: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v5h6M8 13h8M8 17h5"/>',
    slides: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8"/>',
    model: '<path d="m12 2 9 5v10l-9 5-9-5V7z"/><path d="m3 7 9 5 9-5M12 12v10"/>',
    back: '<path d="m15 18-6-6 6-6"/>', down: '<path d="m6 9 6 6 6-6"/>', download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    comment: '<path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11z"/><path d="M12 7v6M9 10h6"/>', full: '<path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M16 21h3a2 2 0 0 0 2-2v-3M8 21H5a2 2 0 0 1-2-2v-3"/>',
    leave: '<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>', play: '<path d="M7 4.5v15l12-7.5z"/>', plus: '<path d="M5 12h14M12 5v14"/>', minus: '<path d="M5 12h14"/>',
    check: '<path d="M20 6 9 17l-5-5"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>', send: '<path d="m5 12 7-7 7 7M12 19V5"/>',
  };
  const h = (tag, props, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props ?? {})) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (k === "style") n.style.cssText = v;
      else n.setAttribute(k, v === true ? "" : v);
    }
    n.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
    return n;
  };
  const ico = (name, size = 16) => {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", class: "ico", "aria-hidden": "true" })) s.setAttribute(k, v);
    s.style.width = s.style.height = `${size}px`; // the attribute would break the page's own rule against inline styles
    s.innerHTML = ICONS[name];
    return s;
  };
  const iconBtn = (name, label, onclick, more) => h("button", { type: "button", class: "icon-btn", "aria-label": label, "data-tip": label, onclick, ...more }, ico(name, 17));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const num = (v, lo = -1e5, hi = 1e5) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : null);
  const words = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const ago = (at) => {
    const s = Math.max(0, (Date.now() - Date.parse(at)) / 1000);
    const f = new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "narrow" });
    return s < 60 ? "now" : s < 3600 ? f.format(-Math.floor(s / 60), "minute") : s < 86400 ? f.format(-Math.floor(s / 3600), "hour") : f.format(-Math.floor(s / 86400), "day");
  };
  const who = (key) => window.__cf?.nameOf?.(key) ?? (typeof member === "function" ? member(key)?.name : null) ?? key;
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  async function ask(path, body) {
    const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || T.failed), { status: r.status });
    return j;
  }
  const api = (p, more = "") => `/api/pieces/${encodeURIComponent(p.project)}/${encodeURIComponent(p.id)}${more}`;
  const keyOf = (v) => (v.w ? `${v.file}@${v.w}` : v.file);

  // ---------- a frame with one page of a piece ----------
  // `node` is what is placed and sized; in it the page, a sheet of glass that takes the pointer, the outline of what is
  // under it, and the pins. `s` is how much the page is scaled inside its node.
  const FRAMES = new Set();
  let asked = 0;
  addEventListener("message", (e) => {
    const m = e.data;
    if (!m || m.piece !== 1) return;
    for (const f of FRAMES) for (const page of [f.page, f.next]) if (page && e.source === page.contentWindow) return f.heard(m, page);
  });
  class Frame {
    constructor(view, base, on) {
      Object.assign(this, { view, on, s: 1, waiting: new Map(), at: {}, ready: false });
      this.glass = h("div", { class: "pc-glass" });
      this.outline = h("div", { class: "pc-outline", hidden: true });
      this.pins = h("div", { class: "pc-pins" });
      this.node = h("div", { class: "pc-frame" }, this.glass, this.outline, this.pins);
      FRAMES.add(this);
      if (base) this.load(view, base);
    }
    load(view, base, query = view.query ?? "") {
      const page = h("iframe", { class: "pc-page", sandbox: "allow-scripts", referrerpolicy: "no-referrer", title: view.title, tabindex: view.w ? "-1" : null, scrolling: view.w ? "no" : null });
      // Never without its sandbox: the server sends it too, but a frame must not depend on one lock.
      page.src = base + view.file.split("/").map(encodeURIComponent).join("/") + query;
      const old = this.page;
      this.view = view;
      if (!old) this.page = page;
      else this.next?.remove(), (this.next = page), page.classList.add("coming");
      this.glass.before(page);
      this.fit();
      // Whatever the page does or doesn't say, it shows after a moment.
      page.addEventListener("load", () => setTimeout(() => this.swap(page), 1200), { once: true });
    }
    swap(page) {
      if (this.next !== page) return void (page === this.page && page.classList.add("in"));
      const old = this.page;
      this.page = page;
      this.next = null;
      const y = this.at.y;
      if (y) this.tell({ op: "move", x: 0, y: 0, dx: this.at.x ?? 0, dy: y, wheel: 1 });
      requestAnimationFrame(() => page.classList.replace("coming", "in"));
      setTimeout(() => old.remove(), still.matches ? 0 : 260);
      this.on.swapped?.(this);
    }
    heard(m, page) {
      if (m.a) {
        const w = this.waiting.get(m.a);
        this.waiting.delete(m.a);
        return w?.(m);
      }
      if (m.ev === "ready") {
        this.tall = num(m.h, 0, 12_000);
        if (page === this.next) setTimeout(() => this.swap(page), 60);
        else page.classList.add("in"), (this.ready = true), this.on.ready?.(this);
      } else if (page !== this.page) return;
      else if (m.ev === "moved") {
        this.at = { x: num(m.x) ?? 0, y: num(m.y) ?? 0, ...(/^-?[\d.]{1,9}rad [\d.]{1,9}rad [\d.]{1,12}m$/.test(m.orbit) ? { orbit: m.orbit } : {}) };
        this.outline.hidden = true;
        this.on.moved?.(this);
      } else if (m.ev === "key" && typeof m.key === "string") this.on.key?.(m.key);
    }
    tell(m) {
      this.page?.contentWindow?.postMessage({ piece: 1, ...m }, "*"); // a page without an origin has no name to send to
    }
    query(m) {
      const q = ++asked;
      return new Promise((r) => {
        const late = setTimeout(() => (this.waiting.delete(q), r(null)), 500);
        this.waiting.set(q, (a) => (clearTimeout(late), r(a)));
        this.tell({ ...m, q });
      });
    }
    // The node is w × h on the board or in the panel; the page inside is laid out at its own width.
    size(w, hh, s = 1) {
      this.s = s;
      this.w = w;
      this.h = hh;
      this.node.style.width = `${w}px`;
      this.node.style.height = `${hh}px`;
      this.fit();
    }
    fit() {
      for (const p of [this.page, this.next]) if (p && this.w) Object.assign(p.style, { width: `${this.w / this.s}px`, height: `${this.h / this.s}px`, transform: this.s === 1 ? "none" : `scale(${this.s})` });
    }
    // A place on screen, in the page's own pixels.
    point(e) {
      const r = this.node.getBoundingClientRect();
      const k = r.width / (this.w / this.s) || 1;
      return { x: (e.clientX - r.x) / k, y: (e.clientY - r.y) / k };
    }
    async spot({ x, y }) {
      const a = (await this.query({ op: "at", x, y })) ?? {};
      const pw = this.w / this.s, ph = this.h / this.s;
      const vec = (v) => (v && [v.x, v.y, v.z].every((n) => num(n) !== null) ? { x: v.x, y: v.y, z: v.z } : undefined);
      const rect = Array.isArray(a.rect) && a.rect.length === 4 && a.rect.every((n) => num(n) !== null) ? a.rect : null;
      return { x, y, px: num(a.px, 0, 1) ?? clamp(x / pw, 0, 1), py: num(a.py, 0, 1) ?? clamp(y / ph, 0, 1), fx: num(a.fx, 0, 1) ?? undefined, fy: num(a.fy, 0, 1) ?? undefined, sel: words(a.sel, 300) || undefined, text: words(a.text, 120) || undefined, at3: vec(a.at3), n3: vec(a.n3), rect };
    }
    mark(rect) {
      this.outline.hidden = !rect;
      if (!rect) return;
      const [x, y, w, hh] = rect.map((n) => n * this.s);
      const l = clamp(x, 0, this.w), t = clamp(y, 0, this.h);
      this.outline.style.cssText = `left:${l}px;top:${t}px;width:${clamp(x + w, 0, this.w) - l}px;height:${clamp(y + hh, 0, this.h) - t}px`;
    }
    end() {
      FRAMES.delete(this);
      this.node.remove();
    }
  }

  // A page can take the keyboard for itself, and with it what the owner is typing in the chat. It gets it only after a
  // click into a page that is there to be used; otherwise the focus goes back to where it was.
  let had = null, typed = 0, given = null;
  addEventListener("keydown", () => (typed = Date.now()), true);
  addEventListener("focusin", (e) => e.target.localName !== "iframe" && ((had = e.target), (given = null)));
  function guard() {
    let page = document.activeElement;
    page = page?.shadowRoot?.activeElement ?? page;
    if (!page?.classList.contains("pc-page") || page === given) return;
    const clicked = page.tabIndex >= 0 && page.parentElement.matches(":hover") && Date.now() - typed > 700 && (navigator.userActivation?.isActive ?? true);
    if (clicked) return void (given = page);
    page.blur();
    if (had?.isConnected) had.focus({ preventScroll: true });
  }
  addEventListener("blur", () => setTimeout(guard));
  setInterval(() => FRAMES.size && guard(), 100); // Firefox doesn't say when it happens

  // ---------- one piece, open ----------
  class Viewer {
    constructor(p, { version = null, pin = null } = {}) {
      Object.assign(this, { p, version, focus: pin, v: null, data: null, frames: [], commenting: false, draft: null, bubble: null, wide: innerWidth >= 700, seen: new Set() });
      this.title = h("b", { class: "pc-title" }, " ");
      this.verBtn = h("button", { type: "button", class: "pc-ver", "aria-haspopup": "menu", onclick: (e) => this.versionsMenu(e.currentTarget) });
      this.width = h("div", { class: "pc-seg", role: "group", hidden: true }, [[true, T.desktop], [false, T.phone]].map(([w, t]) => h("button", { type: "button", onclick: () => ((this.wide = w), this.layout()) }, t)));
      this.play = iconBtn("play", T.present, () => this.present(), { hidden: true });
      this.pinBtn = h("button", { type: "button", class: "pc-comment", "aria-pressed": "false", onclick: () => this.comment(!this.commenting) }, ico("comment", 15), h("span", {}, T.comment));
      this.saveBtn = iconBtn("download", T.download, (e) => this.downloadMenu(e.currentTarget), { "aria-haspopup": "menu" });
      this.fullBtn = iconBtn("full", T.full, () => this.full());
      this.stage = h("div", { class: "pc-stage" });
      this.old = h("div", { class: "pc-old", hidden: true });
      this.root = h(
        "section",
        { class: "pc-view", tabindex: "-1", onkeydown: (e) => this.key(e) },
        h("header", { class: "pc-bar" }, iconBtn("back", T.back, () => close()), this.title, this.verBtn, h("span", { class: "pc-gap" }), this.width, this.play, this.pinBtn, this.saveBtn, this.fullBtn),
        this.stage,
        this.old,
      );
      new ResizeObserver(() => this.layout()).observe(this.stage);
      this.stage.addEventListener("scroll", () => this.placeBubble(), { passive: true });
      this.load();
    }
    async load() {
      try {
        const q = new URLSearchParams({ ...(this.version ? { at: this.version } : {}), ...(this.v ? { v: this.v } : {}) });
        const j = await ask(`${api(this.p)}?${q}`);
        if (j.same || this.ended) return;
        const first = !this.data;
        const old = this.data;
        this.v = j.v;
        this.data = j.data;
        this.paint(old);
        if (first && this.focus) this.goTo(this.focus);
      } catch (e) {
        if (!this.data && (e.status === 404 || e.status === 400)) this.stage.replaceChildren(h("p", { class: "pc-none" }, T.gone));
      }
    }
    paint(old) {
      const d = this.data;
      this.title.textContent = d.shown.title;
      this.verBtn.replaceChildren(`v${d.shown.v}`, ico("down", 13));
      this.width.hidden = d.kind !== "page";
      this.play.hidden = d.kind !== "slides";
      this.root.dataset.kind = d.kind;
      const past = d.shown.v !== d.version;
      this.old.hidden = !past;
      this.pinBtn.disabled = past;
      if (past) {
        this.comment(false);
        const back = h("button", { type: "button", class: "set-btn", onclick: (e) => this.restore(e.currentTarget) }, T.restore);
        this.old.replaceChildren(h("span", {}, `Version ${d.shown.v}`), h("span", { class: "pc-gap" }), h("button", { type: "button", class: "set-btn grey", onclick: () => this.show(null) }, T.newest), back);
      }
      if (!old || old.shown.v !== d.shown.v || old.kind !== d.kind) this.pages(old);
      else for (const f of this.frames) f.base = d.shown.base;
      this.drawPins();
    }
    show(version) {
      this.version = version === this.data?.version ? null : version;
      this.v = null;
      this.closeBubble();
      return this.load();
    }
    async restore(btn) {
      btn.disabled = true;
      try {
        await ask(api(this.p, "/restore"), { v: this.data.shown.v });
        btn.textContent = T.restored;
      } catch (e) {
        btn.disabled = false;
        say(e.message);
      }
    }

    // ---------- laying the pages out ----------
    pages(old) {
      const { kind, shown } = this.data;
      this.ends?.();
      if (!old || old.kind !== kind) {
        this.frames.forEach((f) => f.end());
        this.frames = [];
        this.stage.replaceChildren();
        this.stage.className = `pc-stage ${kind === "design" ? "canvas" : kind === "slides" ? "stack" : "fluid"}`;
        this.board = h("div", { class: "pc-board" });
        this.stage.append(this.board);
        if (kind === "design") this.canvas();
      }
      // The same board stays where it is and takes the new page; what isn't in this version goes.
      const had = new Map(this.frames.map((f) => [keyOf(f.view), f]));
      const on = {
        ready: (f) => this.readyFrame(f), swapped: (f) => this.readyFrame(f), moved: (f) => (this.placePins(f), this.placeBubble()), key: (k) => this.key({ key: k, target: this.root, preventDefault() {}, fromPage: true }),
      };
      this.frames = shown.views.map((view) => {
        let f = had.get(keyOf(view)) ?? (shown.views.length === 1 && had.size === 1 ? [...had.values()][0] : null);
        const lazy = kind === "slides";
        if (f) {
          had.delete(keyOf(f.view));
          f.base = shown.base;
          if (!f.page) f.view = view;
          else f.load(view, shown.base, kind === "model" && f.at.orbit ? `?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(view.query)), camera: f.at.orbit })}` : view.query);
        } else {
          f = new Frame(view, lazy ? null : shown.base, on);
          f.base = shown.base;
          f.view = view;
          this.glass(f);
          if (view.w) f.label = h("button", { type: "button", class: "pc-label", onclick: () => (kind === "slides" ? this.present(this.frames.indexOf(f)) : this.look(f)) });
          if (f.label) f.node.prepend(f.label);
        }
        if (f.label) f.label.textContent = kind === "slides" ? `${shown.views.indexOf(view) + 1}  ${view.title}` : view.title;
        if (!f.node.parentNode) this.board.append(f.node);
        return f;
      });
      for (const f of had.values()) f.end();
      if (kind === "slides") {
        // Order counts, but a frame that is moved in the page loads again; so the order is only a style.
        this.frames.forEach((f, i) => (f.node.style.order = i));
        const io = new IntersectionObserver((es) => es.forEach((e) => {
          const f = e.isIntersecting && this.frames.find((x) => x.node === e.target);
          if (f && !f.page) f.load(f.view, f.base);
        }), { root: this.stage, rootMargin: "600px" });
        this.frames.forEach((f) => io.observe(f.node));
        this.ends = () => io.disconnect();
      }
      this.facts?.remove();
      if (shown.views[0].facts) this.stage.append((this.facts = h("span", { class: "pc-facts" }, shown.views[0].facts)));
      this.layout(!old || old.kind !== kind);
    }
    layout(first) {
      const d = this.data;
      const W = this.stage.clientWidth, H = this.stage.clientHeight;
      if (!d || !W || !H || !this.frames.length) return;
      if (d.kind === "design") {
        const x0 = Math.min(...d.shown.views.map((v) => v.x)), y0 = Math.min(...d.shown.views.map((v) => v.y));
        this.area = { w: Math.max(...d.shown.views.map((v) => v.x + v.w)) - x0, h: Math.max(...d.shown.views.map((v) => v.y + v.h)) - y0 };
        for (const f of this.frames) {
          f.size(f.view.w, f.view.h);
          f.node.style.left = `${f.view.x - x0}px`;
          f.node.style.top = `${f.view.y - y0}px`;
        }
        // Until the owner moves the board it stays fitted, also when the panel gets wider.
        // On a phone all of it is too small to see, so it starts with the narrowest one.
        if (first === true || !this.cam?.own) W < 600 && this.frames.length > 1 ? this.look(this.frames.reduce((a, b) => (b.w < a.w ? b : a)), false) : this.fitAll(false);
      } else if (d.kind === "slides") {
        const w = Math.min(W - (W < 600 ? 24 : 40), 1100);
        for (const f of this.frames) f.size(w, (w * f.view.h) / f.view.w, w / f.view.w);
      } else {
        const [f] = this.frames;
        const pageW = d.kind === "page" ? (this.wide ? Math.max(1440, W) : Math.min(390, W)) : W;
        [...this.width.children].forEach((b, i) => b.setAttribute("aria-pressed", String(this.wide === !i)));
        const s = Math.min(1, W / pageW);
        f.size(pageW * s, H, s);
        f.node.classList.toggle("narrow", pageW * s < W);
      }
      this.frames.forEach((f) => this.placePins(f));
      this.placeBubble();
    }
    readyFrame(f) {
      f.ready = true;
      // A board as tall as its content, shown without having been looked at: its page says how tall that is.
      if (f.view.auto && f.tall > f.view.h + 1) (f.view.h = f.tall), this.layout();
      this.placePins(f);
      if (this.focus) this.goTo(this.focus);
    }

    // ---------- the board of a design ----------
    canvas() {
      this.cam = { x: 0, y: 0, k: 1, own: false };
      const st = this.stage;
      this.zoomText = h("button", { type: "button", class: "num", "aria-label": T.fit, "data-tip": T.fit, onclick: () => this.fitAll(true) });
      st.append(h("div", { class: "pc-zoom" }, h("button", { type: "button", "aria-label": T.zoomOut, onclick: () => this.zoom(1 / 1.4) }, ico("minus", 14)), this.zoomText, h("button", { type: "button", "aria-label": T.zoomIn, onclick: () => this.zoom(1.4) }, ico("plus", 14))));
      st.addEventListener("wheel", (e) => {
        if (this.data?.kind !== "design") return;
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 18 : 1;
        if (e.ctrlKey || e.metaKey) this.zoomAt(Math.exp(-clamp(e.deltaY * unit, -60, 60) / 110), e.clientX, e.clientY);
        else this.pan(-(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit, -(e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit);
      }, { passive: false });
      const down = new Map();
      let moved = 0, gap = 0;
      const middle = () => [...down.values()].reduce((a, p, _, l) => ({ x: a.x + p.x / l.length, y: a.y + p.y / l.length }), { x: 0, y: 0 });
      st.addEventListener("pointerdown", (e) => {
        if (this.data?.kind !== "design" || e.target.closest("button, .pc-bubble") || e.button > 1) return;
        down.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (down.size === 1) moved = 0;
        gap = 0;
        st.setPointerCapture(e.pointerId);
      });
      st.addEventListener("pointermove", (e) => {
        const p = down.get(e.pointerId);
        if (!p) return;
        const was = middle();
        moved += Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y);
        down.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (moved < 5) return void down.set(e.pointerId, p);
        const now = middle();
        this.pan(now.x - was.x, now.y - was.y);
        if (down.size === 2) {
          const [a, b] = [...down.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (gap) this.zoomAt(d / gap, now.x, now.y);
          gap = d;
        }
        st.classList.add("dragging");
      });
      const up = (e) => {
        if (!down.delete(e.pointerId)) return;
        gap = 0;
        if (down.size) return;
        st.classList.remove("dragging");
        if (moved >= 5 || e.type === "pointercancel") return;
        const f = this.frames.find((x) => {
          const r = x.node.getBoundingClientRect();
          return e.clientX >= r.x && e.clientX <= r.right && e.clientY >= r.y && e.clientY <= r.bottom;
        });
        if (this.commenting && f) this.place(f, f.point(e));
        else this.closeBubble();
      };
      st.addEventListener("pointerup", up);
      st.addEventListener("pointercancel", up);
      st.addEventListener("dblclick", (e) => {
        if (this.commenting || this.data?.kind !== "design") return;
        const f = this.frames.find((x) => x.glass === e.target);
        if (f) this.look(f);
      });
    }
    move(glide) {
      const { x, y, k } = this.cam;
      this.board.classList.toggle("glide", !!glide && !still.matches);
      this.board.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
      this.board.style.setProperty("--k", 1 / k);
      this.zoomText.textContent = `${Math.round(k * 100)}%`;
      this.placeBubble(glide);
    }
    pan(dx, dy) {
      Object.assign(this.cam, { x: this.cam.x + dx, y: this.cam.y + dy, own: true });
      this.move();
    }
    zoomAt(by, cx, cy, glide) {
      const r = this.stage.getBoundingClientRect();
      const k = clamp(this.cam.k * by, 0.03, 4);
      const x = cx - r.x, y = cy - r.y;
      Object.assign(this.cam, { x: x - ((x - this.cam.x) * k) / this.cam.k, y: y - ((y - this.cam.y) * k) / this.cam.k, k, own: true });
      this.move(glide);
    }
    zoom(by) {
      const r = this.stage.getBoundingClientRect();
      this.zoomAt(by, r.x + r.width / 2, r.y + r.height / 2, true);
    }
    box(x, y, w, hh, pad, glide, top) {
      const W = this.stage.clientWidth, H = this.stage.clientHeight;
      const k = clamp(Math.min((W - pad * 2) / w, top ? 1 : (H - pad * 2 - 20) / hh, 1), 0.03, 1);
      Object.assign(this.cam, { k, x: (W - w * k) / 2 - x * k, y: (top && hh * k > H - pad * 2 ? pad + 20 : (H - hh * k) / 2 + 8) - y * k });
      this.move(glide);
    }
    fitAll(glide) {
      this.cam.own = false;
      this.box(0, 0, this.area.w, this.area.h, this.stage.clientWidth < 600 ? 16 : 32, glide);
    }
    look(f, glide = true) {
      this.cam.own = true;
      this.box(parseFloat(f.node.style.left), parseFloat(f.node.style.top), f.w, f.h, this.stage.clientWidth < 600 ? 14 : 28, glide, true);
    }

    // ---------- comments ----------
    comment(on) {
      this.commenting = on && !this.pinBtn.disabled;
      this.pinBtn.setAttribute("aria-pressed", String(this.commenting));
      this.root.classList.toggle("commenting", this.commenting);
      if (!this.commenting) this.frames.forEach((f) => f.mark(null)), this.closeBubble();
    }
    // What the pointer does over one page. On a board the stage does the moving; here only what is under it is outlined.
    glass(f) {
      const g = f.glass;
      let due = null, drag = null;
      g.addEventListener("pointermove", (e) => {
        if (drag) {
          const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
          if (drag.moved || Math.abs(dx) + Math.abs(dy) > 4) {
            Object.assign(drag, { x: e.clientX, y: e.clientY, moved: true });
            f.mark(null);
            f.tell({ op: "move", ...f.point(e), dx: this.data.kind === "model" ? dx : -dx / f.s, dy: this.data.kind === "model" ? dy : -dy / f.s, ...(this.data.kind === "model" ? {} : { wheel: 1 }) });
          }
          return;
        }
        if (!this.commenting || this.draft || e.pointerType === "touch") return;
        const first = !due;
        due = f.point(e);
        if (first) requestAnimationFrame(async () => {
          const at = due;
          due = null;
          const s = await f.spot(at);
          if (this.commenting && !this.draft && !drag) f.mark(s.rect);
        });
      });
      g.addEventListener("pointerleave", () => this.draft || f.mark(null));
      if (this.data.kind === "design") return;
      g.addEventListener("pointerdown", (e) => {
        if (e.button) return;
        drag = { x: e.clientX, y: e.clientY, moved: this.data.kind === "slides" ? null : false };
        if (this.data.kind !== "slides") g.setPointerCapture(e.pointerId);
      });
      g.addEventListener("pointerup", (e) => {
        const was = drag;
        drag = null;
        if (!was || was.moved) return;
        if (this.commenting) this.place(f, f.point(e));
        else this.closeBubble();
      });
      g.addEventListener("pointercancel", () => (drag = null));
      if (this.data.kind === "slides") return void g.addEventListener("dblclick", () => this.commenting || this.present(this.frames.indexOf(f)));
      g.addEventListener("wheel", (e) => {
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 18 : 1;
        f.tell({ op: "move", ...f.point(e), dx: (e.deltaX * unit) / f.s, dy: (e.deltaY * unit) / f.s, wheel: 1 });
      }, { passive: false });
    }
    async place(f, at) {
      const s = await f.spot(at);
      if (!this.commenting) return;
      f.mark(s.rect);
      this.closeBubble();
      this.draft = { f, ...s, id: "draft" };
      // Seen from far away, a button is a speck: come closer, with the spot staying where it was clicked.
      if (this.data.kind === "design" && this.cam.k < 0.5) {
        const r = f.node.getBoundingClientRect(), k = this.cam.k;
        this.zoomAt(0.5 / k, r.x + s.x * k, r.y + s.y * k, true);
      }
      const box = h("textarea", { rows: "1", placeholder: T.placeholder, maxlength: "1200", "aria-label": T.comment });
      const go = h("button", { type: "button", class: "pc-send", "aria-label": T.send, disabled: true, onclick: () => this.send(box, go) }, ico("send", 15));
      box.addEventListener("input", () => ((box.style.height = "auto"), (box.style.height = `${Math.min(140, box.scrollHeight)}px`), (go.disabled = !box.value.trim())));
      box.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Escape") this.closeBubble(), this.root.focus({ preventScroll: true });
        else if (e.key === "Enter" && !e.shiftKey && !e.isComposing) e.preventDefault(), this.send(box, go);
      });
      this.openBubble([h("div", { class: "pc-write" }, box, go)], "write");
      this.drawPins();
      box.focus({ preventScroll: true });
    }
    async send(box, go) {
      const note = box.value.trim();
      const d = this.draft;
      if (!note || !d || go.disabled) return;
      go.disabled = box.readOnly = true;
      try {
        const { f, id, x, y, rect, ...spot } = d;
        const j = await ask(api(this.p, "/pin"), { ...spot, note, view: keyOf(f.view), v: this.data.shown.v });
        this.data.pins.push(j.pin);
        this.v = null;
        f.mark(null);
        this.closeBubble();
        this.drawPins();
        this.load();
        poll();
      } catch (e) {
        box.readOnly = go.disabled = false;
        this.bubble?.querySelector(".pc-err")?.remove();
        this.bubble?.append(h("p", { class: "pc-err", role: "alert" }, e.message));
      }
    }
    // Every open pin; one that gets done while you look turns into a check, and goes after a moment.
    visiblePins() {
      const all = this.data?.pins ?? [];
      for (const p of all) if (!p.done && !p.closed) this.seen.add(p.id);
      return all.filter((p) => (!p.done && !p.closed) || (this.seen.has(p.id) && p.done) || p.id === this.focus);
    }
    drawPins() {
      const list = this.visiblePins();
      const busy = this.data?.busy;
      for (const f of this.frames) {
        const mine = list.filter((p) => p.view === keyOf(f.view) || (p.file === f.view.source && !this.frames.some((x) => keyOf(x.view) === p.view)));
        if (this.draft?.f === f) mine.push(this.draft);
        const had = new Map([...f.pins.children].map((n) => [n.dataset.id, n]));
        f.list = mine;
        for (const p of mine) {
          let n = had.get(p.id);
          if (!n) f.pins.append((n = h("button", { type: "button", class: "pc-pin", "data-id": p.id, onclick: (e) => (e.stopPropagation(), p.id === "draft" || this.openPin(p.id)) }, h("span", {}))));
          had.delete(p.id);
          const done = p.done || p.closed;
          if (done && !n.dataset.going) {
            n.dataset.going = "1";
            setTimeout(() => this.about === p.id || (this.seen.delete(p.id), this.drawPins()), 6000);
          }
          n.className = `pc-pin ${p.id === "draft" ? "draft" : done ? "done" : "open"} ${busy && !done ? "busy" : ""}`;
          n.setAttribute("aria-label", p.note ? `${T.comment}: ${p.note}` : T.comment);
          n.firstChild.replaceChildren(p.id === "draft" ? "" : done ? ico("check", 13) : String(list.filter((x) => !x.done && !x.closed).indexOf(p) + 1 || ""));
        }
        for (const n of had.values()) n.remove();
        this.placePins(f);
      }
    }
    async placePins(f) {
      if (!f.list?.length) return;
      const put = (id, x, y, hidden) => {
        const n = [...f.pins.children].find((c) => c.dataset.id === id);
        if (!n) return;
        n.style.left = `${x * f.s}px`;
        n.style.top = `${y * f.s}px`;
        n.classList.toggle("out", !!hidden || x < -1 || y < -1 || x * f.s > f.w + 1 || y * f.s > f.h + 1);
      };
      for (const p of f.list) if (!f.ready) put(p.id, (p.px * f.w) / f.s, (p.py * f.h) / f.s);
      if (!f.ready) return;
      if (f.asking) return void (f.again = true);
      f.asking = true;
      const a = await f.query({ op: "find", pins: f.list.map(({ id, sel, text, fx, fy, px, py, at3, n3 }) => ({ id, sel, text, fx, fy, px, py, at3, n3 })) });
      f.asking = false;
      for (const w of Array.isArray(a?.pins) ? a.pins : []) if (num(w?.x) !== null && num(w?.y) !== null) put(String(w.id), num(w.x), num(w.y), w.hidden === true);
      this.placeBubble();
      if (f.again) (f.again = false), this.placePins(f);
    }
    openPin(id) {
      const p = this.data.pins.find((x) => x.id === id);
      if (!p) return;
      this.closeBubble();
      const done = p.done || p.closed;
      const state = p.done ? `${T.done}${p.done.by ? ` by ${who(p.done.by)}` : ""}` : p.closed ? T.done : this.data.busy ? T.working : T.sent;
      const flip = p.done ? null : h("button", { type: "button", class: "pc-quiet", onclick: async (e) => {
        e.currentTarget.disabled = true;
        try {
          await ask(api(this.p, `/pin/${id}`), { closed: !p.closed });
          p.closed = !p.closed;
          this.closeBubble();
          this.drawPins();
          this.v = null;
          this.load();
          poll();
        } catch (err) {
          say(err.message);
        }
      } }, p.closed ? T.reopen : T.resolve);
      this.openBubble([h("p", { class: "pc-note" }, p.note), h("footer", {}, h("span", { class: this.data.busy && !done ? "shim" : "" }, state), h("time", {}, ago(p.done?.at ?? p.at)), h("span", { class: "pc-gap" }), flip)], "read");
      this.about = id;
      this.placeBubble();
    }
    openBubble(kids, cls) {
      this.bubble = h("div", { class: `pc-bubble ${cls}`, onpointerdown: (e) => e.stopPropagation(), onkeydown: (e) => e.key === "Escape" && (e.stopPropagation(), this.closeBubble()) }, kids);
      this.root.append(this.bubble);
      this.about = "draft";
      this.placeBubble();
    }
    closeBubble() {
      const was = this.draft;
      this.bubble?.remove();
      this.bubble = this.draft = this.about = null;
      if (was) was.f.mark(null), this.drawPins();
    }
    // Next to its pin, inside the view.
    placeBubble(glide) {
      const b = this.bubble;
      if (!b) return;
      const pin = this.root.querySelector(`.pc-pin[data-id="${CSS.escape(this.about ?? "")}"]`);
      if (!pin) return;
      if (glide) setTimeout(() => this.placeBubble(), 280);
      const r = this.root.getBoundingClientRect(), p = pin.getBoundingClientRect();
      const cx = p.x + p.width / 2 - r.x, w = b.offsetWidth, hh = b.offsetHeight;
      const right = cx + 22 + w < r.width - 10;
      const x = right ? cx + 22 : cx - 22 - w > 10 ? cx - 22 - w : clamp(cx - w / 2, 10, r.width - w - 10);
      const over = !right && cx - 22 - w <= 10;
      b.style.left = `${x}px`;
      b.style.top = `${clamp(over ? p.bottom - r.y + 8 : p.y - r.y - 6, 54, r.height - hh - 10)}px`;
    }
    goTo(id) {
      const p = this.data.pins.find((x) => x.id === id);
      const f = p && this.frames.find((x) => keyOf(x.view) === p.view || x.view.source === p.file);
      if (!f) return void (this.focus = null);
      if (!f.page) return f.node.scrollIntoView({ block: "center" });
      if (!f.ready) return;
      this.focus = null;
      this.seen.add(id);
      if (this.data.kind === "design") this.look(f);
      else if (this.data.kind === "slides") f.node.scrollIntoView({ block: "center", behavior: "smooth" });
      setTimeout(() => this.openPin(id), 320);
    }

    // ---------- menus, keys, the whole window ----------
    versionsMenu(btn) {
      const d = this.data;
      if (!d) return;
      menu(btn, d.versions.map((v) => h("button", { type: "button", role: "menuitem", class: `pc-vrow ${v.v === d.shown.v ? "on" : ""}`, onclick: () => this.show(v.v) }, v.thumb ? h("img", { src: api(this.p, `/thumb/${v.v}`), alt: "", loading: "lazy" }) : h("span", { class: "pc-nothumb" }), h("span", { class: "pc-vtext" }, h("span", {}, h("b", {}, `v${v.v}`), ` ${v.by ? who(v.by) : ""}`, h("time", {}, ago(v.at))), v.note ? h("small", {}, v.note) : null))), "wide");
    }
    downloadMenu(btn) {
      const d = this.data;
      if (d) menu(btn, d.downloads.map((x) => h("a", { role: "menuitem", class: "pc-row", href: api(this.p, `/file/${d.shown.v}/${x.id}`), download: "" }, x.name, x.size ? h("small", { class: "num" }, x.size > 1e6 ? `${(x.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(x.size / 1024))} KB`) : null)), "end");
    }
    full(on = !this.root.classList.contains("full")) {
      this.root.classList.toggle("full", on);
      this.fullBtn.replaceChildren(ico(on ? "leave" : "full", 17));
      this.fullBtn.setAttribute("aria-label", on ? T.leave : T.full);
      this.fullBtn.dataset.tip = on ? T.leave : T.full;
      this.root.focus({ preventScroll: true });
    }
    key(e) {
      if (/^(input|textarea)$/i.test(e.target?.localName ?? "") || e.ctrlKey || e.metaKey || e.altKey) return;
      if (this.presenting) return this.presenting.key(e.key);
      if (e.fromPage && !["Escape", "c"].includes(e.key)) return;
      if (e.key === "Escape") {
        if (this.bubble) this.closeBubble();
        else if (this.commenting) this.comment(false);
        else if (this.root.classList.contains("full")) this.full(false);
        else return;
      } else if (e.key === "c") this.comment(!this.commenting);
      else if (this.data?.kind === "design" && ["+", "=", "-", "0"].includes(e.key)) e.key === "0" ? this.fitAll(true) : this.zoom(e.key === "-" ? 1 / 1.4 : 1.4);
      else return;
      e.preventDefault();
      e.stopPropagation?.();
    }

    // ---------- slides, one at a time ----------
    present(at = 0) {
      const { shown } = this.data;
      const deck = new Map(); // the one that shows and its neighbours
      const count = h("span", { class: "num" });
      const hold = h("div", { class: "pc-hold" });
      let i = clamp(at, 0, shown.views.length - 1);
      const draw = () => {
        const s = Math.min(innerWidth / shown.views[i].w, innerHeight / shown.views[i].h);
        for (const j of [i, i + 1, i - 1]) {
          const view = shown.views[j];
          if (!view) continue;
          if (!deck.has(j)) {
            const f = new Frame(view, this.data.shown.base, { key: (k) => show.key(k) });
            deck.set(j, f);
            hold.append(f.node);
          }
          deck.get(j).size(view.w * s, view.h * s, s);
        }
        for (const [j, f] of deck) {
          f.node.classList.toggle("now", j === i);
          if (Math.abs(j - i) > 2) f.end(), deck.delete(j);
        }
        count.textContent = `${i + 1} / ${shown.views.length}`;
      };
      const go = (by) => ((i = clamp(i + by, 0, shown.views.length - 1)), draw());
      const show = (this.presenting = {
        key: (k) => {
          if (k === "Escape" || k === "f") end();
          else if (["ArrowRight", "PageDown", " ", "ArrowDown", "Enter"].includes(k)) go(1);
          else if (["ArrowLeft", "PageUp", "ArrowUp"].includes(k)) go(-1);
          else if (k === "Home" || k === "End") go(k === "Home" ? -1e3 : 1e3);
        },
      });
      const onkey = (e) => (e.preventDefault(), e.stopPropagation(), show.key(e.key));
      const node = h("div", { class: "pc-present", role: "dialog", "aria-label": shown.title, tabindex: "-1", onclick: (e) => e.target.closest("nav") || go(e.clientX < innerWidth / 3 ? -1 : 1) },
        hold, h("nav", {}, iconBtn("left", "Previous", () => go(-1)), count, iconBtn("right", "Next", () => go(1)), iconBtn("x", T.close, () => end())));
      let quiet;
      const wake = () => (node.classList.remove("quiet"), clearTimeout(quiet), (quiet = setTimeout(() => node.classList.add("quiet"), 1800)));
      const left = () => document.fullscreenElement || end();
      const end = () => {
        if (!this.presenting) return;
        this.presenting = null;
        removeEventListener("keydown", onkey, true);
        removeEventListener("resize", draw);
        document.removeEventListener("fullscreenchange", left);
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        for (const f of deck.values()) f.end();
        node.remove();
        this.root.focus({ preventScroll: true });
      };
      addEventListener("keydown", onkey, true);
      addEventListener("resize", draw);
      node.addEventListener("pointermove", wake);
      document.body.append(node);
      node.focus();
      node.requestFullscreen?.().then(() => document.addEventListener("fullscreenchange", left)).catch(() => {});
      draw();
      wake();
    }
    end() {
      this.ended = true;
      this.ends?.();
      this.frames.forEach((f) => f.end());
    }
  }

  // ---------- small things ----------
  let popped = null;
  function menu(btn, rows, cls = "") {
    const was = popped?.btn;
    popped?.end();
    if (was === btn) return;
    const node = h("div", { class: `pc-menu ${cls}`, role: "menu" }, rows);
    const r = btn.getBoundingClientRect();
    document.body.append(node);
    node.style.top = `${Math.min(r.bottom + 6, innerHeight - node.offsetHeight - 8)}px`;
    node.style.left = `${clamp(cls === "end" ? r.right - node.offsetWidth : r.left, 8, innerWidth - node.offsetWidth - 8)}px`;
    const away = (e) => (e.type === "keydown" ? e.key === "Escape" && (e.stopPropagation(), end(), btn.focus()) : btn.contains(e.target) || (node.contains(e.target) && e.type !== "click") || end());
    const end = () => {
      popped = null;
      node.remove();
      for (const t of ["pointerdown", "click", "keydown", "blur"]) removeEventListener(t, away, true);
    };
    popped = { btn, end };
    setTimeout(() => popped?.btn === btn && ["pointerdown", "click", "keydown", "blur"].forEach((t) => addEventListener(t, away, true)));
    btn.setAttribute("aria-expanded", "true");
  }
  function say(text) {
    const n = h("div", { class: "pc-say", role: "status" }, text);
    document.body.append(n);
    setTimeout(() => n.remove(), 3200);
  }

  // ---------- everything a project has ----------
  let list = [], listV = null, open = null, viewer = null, host = null;
  const of = (project) => list.filter((p) => p.project === project);
  const small = new Map(); // boxes whose page is shown once they come into view
  const seen = new IntersectionObserver((es) => es.forEach(async (e) => {
    const p = e.isIntersecting && small.get(e.target);
    if (!p) return;
    seen.unobserve(e.target);
    small.delete(e.target);
    const { data } = await ask(`${api(p)}?at=${p.version}`).catch(() => ({}));
    const view = data?.shown.views[0], W = e.target.clientWidth, H = e.target.clientHeight;
    if (!view || !W || !e.target.isConnected) return;
    const f = new Frame(view, data.shown.base, {});
    const w = view.w ?? (p.kind === "page" ? 1440 : 860);
    f.node.classList.add("small");
    f.node.style.cssText = "position:relative;pointer-events:none";
    f.page.tabIndex = -1;
    f.page.style.cssText = "position:absolute;top:0;left:0;border:0;background:#fff;transform-origin:0 0";
    f.size(W, Math.max(H, view.h ? (view.h * W) / w : H), W / w);
    e.target.shadowRoot.replaceChildren(f.node);
  }));
  // A picture of it; where nobody could make one, the page itself, small.
  function picture(p) {
    const box = h("span", { class: "pc-pic" });
    // In a shadow root: the chat compares a message's HTML to see whether it changed, and what is in here changes by itself.
    const inside = box.attachShadow({ mode: "open" });
    const none = () => {
      inside.replaceChildren(h("span", { style: "display:grid;place-items:center;height:100%;color:var(--muted)" }, drawn(ico(p.kind, 26))));
      if (p.kind !== "model") small.set(box, p), seen.observe(box);
    };
    if (p.thumb === false) none();
    else inside.append(h("img", { style: "display:block;width:100%;height:100%;object-fit:cover", src: api(p, `/thumb/${p.version}`), alt: "", loading: "lazy", draggable: "false", onerror: none }));
    return box;
  }
  const drawn = (svg) => ((svg.style.cssText += ";fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round"), svg);
  const tile = (p) =>
    h("button", { type: "button", class: "pc-tile", "data-id": p.id, onclick: () => show(p.project, p.id) }, picture(p), h("span", { class: "pc-tt" }, h("b", {}, p.title), p.open ? h("span", { class: "pc-count num", "aria-label": `${p.open} open` }, String(p.open)) : null), h("small", {}, `${T.kinds[p.kind]} · v${p.version} · ${ago(p.at)}`));
  let grid = null;
  function render(box, project) {
    host = { box, project: project.slug };
    if (open?.project !== project.slug) open = null;
    if (viewer && (!open || viewer.p.id !== open.id || viewer.p.project !== open.project)) viewer.end(), viewer.root.remove(), (viewer = null);
    if (open) {
      viewer ??= new Viewer(open, open);
      // The frames in it load again when they move in the page, so it is put in once and left alone.
      if (viewer.root.parentNode !== box) box.replaceChildren(viewer.root);
      return;
    }
    const mine = of(project.slug);
    const key = `${project.slug} ${mine.map((p) => `${p.id}.${p.version}.${p.open}.${ago(p.at)}`)}`;
    if (grid?.key !== key) grid = { key, node: h("div", { class: "pc-grid" }, mine.map(tile)) };
    if (grid.node.parentNode !== box) box.replaceChildren(grid.node);
  }
  const repaint = () => (window.__cf?.paintPanel ? window.__cf.paintPanel() : host && render(host.box, { slug: host.project }));
  function close() {
    open = null;
    popped?.end();
    repaint();
  }
  function show(project, id, { version = null, pin = null } = {}) {
    if (viewer?.p.project === project && viewer.p.id === id && viewer.root.isConnected) {
      viewer.focus = pin;
      if (version !== (viewer.version ?? null)) viewer.show(version);
      else if (pin) viewer.goTo(pin);
      return;
    }
    open = { project, id, version, pin };
    const at = `#/p/${encodeURIComponent(project)}/made`;
    if (location.hash === at || !window.__cf?.panelTab) repaint();
    else location.hash = at;
    window.__cf?.openPanel?.("made");
  }

  // Asked again every few seconds; mostly the answer is that nothing changed.
  let timer = null;
  async function poll() {
    clearTimeout(timer);
    for (const f of FRAMES) if (f.node.classList.contains("small") && !f.node.isConnected) f.end();
    if (!document.hidden)
      try {
        const j = await ask(`/api/pieces${listV ? `?v=${listV}` : ""}`);
        if (!j.same) {
          listV = j.v;
          list = j.data;
          repaint();
        }
        if (viewer?.root.isConnected) await viewer.load();
      } catch {} // signed out, or the server is away: the next round tells
    clearTimeout(timer);
    timer = setTimeout(poll, viewer?.root.isConnected ? 2000 : 5000);
  }
  document.addEventListener("visibilitychange", () => document.hidden || poll());

  // ---------- in the chat ----------
  const REF = /^[a-z0-9][a-z0-9-]{0,63}$/;
  function card(ref) {
    if (!ref || !REF.test(ref.project) || !REF.test(ref.id) || !T.kinds[ref.kind]) return null;
    const p = { ...ref, version: Number(ref.version) || 1 };
    return h("button", { type: "button", class: "pc-card", onclick: () => show(p.project, p.id, { version: (list.find((x) => x.project === p.project && x.id === p.id)?.version ?? p.version) === p.version ? null : p.version }) }, picture(p), h("span", { class: "pc-cl" }, ico(p.kind, 16), h("b", {}, words(p.title, 80)), h("small", {}, `v${p.version}`)));
  }
  // The same words as in hq/pieces.mjs and workspace/tools/piece.mjs.
  const COMMENT = /^> (.{1,120}) v(\d+) · pieces\/([a-z0-9-]+)(?:\/(.{1,200}) · comment ([a-z0-9]{6}))?\n(?:> at (.*)\n)?\n?([\s\S]*)$/;
  function comment(text, project) {
    const m = COMMENT.exec(String(text ?? ""));
    if (!m) return null;
    const [, title, v, id, , pin, at, note] = m;
    const what = /"([^"]*)"$/.exec(at ?? "")?.[1];
    return { note: pin ? note.trim() : `${T.restore} version ${v}`, chip: h("button", { type: "button", class: "pc-chip", onclick: () => show(project, id, pin ? { pin } : { version: Number(v) }) }, ico(pin ? "comment" : "back", 13), h("span", {}, title), what ? h("small", {}, what) : null) };
  }

  const tab = { id: "made", title: T.tab, order: 5, wide: () => !!open, has: (p) => of(p.slug).length > 0, render };
  window.Pieces = { card, comment, open: show, tab, poll };
  if (![...document.styleSheets].some((s) => s.href?.includes("/pieces.css"))) document.head.append(h("link", { rel: "stylesheet", href: "/pieces.css" }));
  window.__cf?.panelTab?.(tab);
  poll();
})();
