// bridge.js — runs inside every page of a piece, in its sandboxed frame, and answers the app around it: what is at this
// point, where is this spot now. It has no rights the page doesn't have, and the app treats all it says as data.
//
//   app → page   { piece: 1, q, op: "at", x, y }          what is there: { sel, text, rect, fx, fy, px, py }
//                { piece: 1, q, op: "find", pins }         where pins are now: [{ id, x, y, found, hidden }]
//                { piece: 1, op: "move", x, y, dx, dy }    scroll (or turn a 3D model) while the app holds the pointer
//   page → app   { piece: 1, a, ... }                     an answer
//                { piece: 1, ev: "ready", w, h } · { ev: "moved", x, y } (how far it is scrolled) · { ev: "key", key }
(() => {
  if (window === parent) return;
  const say = (m) => parent.postMessage({ piece: 1, ...m }, "*");
  const doc = document;
  const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const textOf = (n) => squash(n.getAttribute?.("aria-label") || n.innerText || n.textContent || n.getAttribute?.("alt") || n.getAttribute?.("placeholder") || n.value).slice(0, 120);

  // A click on the words of a button means the button.
  const WHOLE = "a, button, [role=button], input, select, textarea, label, img, picture, video, svg, h1, h2, h3, h4, h5, h6, p, li, td, th, blockquote, figure, pre";
  function pick(x, y) {
    const n = doc.elementFromPoint(x, y);
    if (!n || n === doc.documentElement || n === doc.body) return null;
    return n.closest(WHOLE) ?? n;
  }
  const esc = (s) => CSS.escape(s);
  const one = (sel) => {
    try {
      return doc.querySelectorAll(sel).length === 1;
    } catch {
      return false;
    }
  };
  // The shortest way to name an element that names only it.
  function selectorOf(n) {
    if (n.id && one(`#${esc(n.id)}`)) return `#${esc(n.id)}`;
    const path = [];
    for (let e = n; e && e !== doc.documentElement && path.length < 8; e = e.parentElement) {
      if (e !== n && e.id && one(`#${esc(e.id)}`)) {
        path.unshift(`#${esc(e.id)}`);
        break;
      }
      const cls = [...(e.classList ?? [])].slice(0, 2).map((c) => `.${esc(c)}`).join("");
      const base = `${e.localName}${cls}`;
      const twins = e.parentElement ? [...e.parentElement.children].filter((s) => s.matches(base)) : [];
      path.unshift(twins.length > 1 ? `${base}:nth-of-type(${[...e.parentElement.children].filter((s) => s.localName === e.localName).indexOf(e) + 1})` : base);
      const sel = path.join(" > ");
      if (one(sel)) return sel;
    }
    return path.join(" > ");
  }
  const page = () => {
    const r = doc.scrollingElement ?? doc.documentElement;
    return { w: Math.max(r.scrollWidth, innerWidth), h: Math.max(r.scrollHeight, innerHeight), x: r.scrollLeft, y: r.scrollTop };
  };

  let hooks = {
    at(x, y) {
      const p = page();
      const spot = { px: (x + p.x) / p.w, py: (y + p.y) / p.h };
      const n = pick(x, y);
      if (!n) return spot;
      const r = n.getBoundingClientRect();
      return { ...spot, sel: selectorOf(n), text: textOf(n), rect: [r.x, r.y, r.width, r.height], fx: (x - r.x) / (r.width || 1), fy: (y - r.y) / (r.height || 1) };
    },
    find(pin) {
      const p = page();
      let n = null;
      try {
        n = pin.sel ? doc.querySelector(pin.sel) : null;
      } catch {}
      // After an edit the same words may be somewhere else.
      if (pin.text && (!n || textOf(n) !== pin.text)) {
        const tag = pin.sel?.split(" > ").pop().match(/^[a-z][a-z0-9-]*/)?.[0];
        const moved = tag && [...doc.getElementsByTagName(tag)].find((e) => textOf(e) === pin.text);
        n = moved || n;
      }
      if (n) {
        const r = n.getBoundingClientRect();
        if (r.width || r.height) return { x: r.x + r.width * (pin.fx ?? 0.5), y: r.y + r.height * (pin.fy ?? 0.5), found: true };
      }
      return { x: (pin.px ?? 0.5) * p.w - p.x, y: (pin.py ?? 0.5) * p.h - p.y, found: !pin.sel };
    },
    move(x, y, dx, dy, wheel) {
      if (!wheel) return;
      let n = doc.elementFromPoint(x, y);
      for (; n && n !== doc.body && n !== doc.documentElement; n = n.parentElement) {
        const s = getComputedStyle(n);
        if (/(auto|scroll)/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 1 && Math.abs(dy) >= Math.abs(dx)) return n.scrollBy(0, dy);
        if (/(auto|scroll)/.test(s.overflowX) && n.scrollWidth > n.clientWidth + 1 && Math.abs(dx) > Math.abs(dy)) return n.scrollBy(dx, 0);
      }
      scrollBy({ left: dx, top: dy, behavior: "instant" });
    },
  };
  hooks.where = () => ({ x: Math.round(page().x), y: Math.round(page().y) });
  // The 3D viewer has its own idea of a spot (model.js).
  window.pieceHooks = (h) => (hooks = { ...hooks, ...h });

  addEventListener("message", (e) => {
    const m = e.data;
    if (e.source !== parent || m?.piece !== 1) return;
    try {
      if (m.op === "at") say({ a: m.q, ...hooks.at(m.x, m.y) });
      else if (m.op === "find") say({ a: m.q, pins: m.pins.map((p) => ({ id: p.id, ...hooks.find(p) })) });
      else if (m.op === "move") hooks.move(m.x, m.y, m.dx, m.dy, m.wheel);
    } catch {
      if (m.q) say({ a: m.q });
    }
  });

  let due = false;
  const moved = () => {
    if (due) return;
    due = true;
    requestAnimationFrame(() => ((due = false), say({ ev: "moved", ...hooks.where() })));
  };
  window.pieceMoved = moved;
  addEventListener("scroll", moved, { capture: true, passive: true });
  addEventListener("resize", moved);
  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(input|textarea|select)$/i.test(e.target?.localName ?? "") || e.target?.isContentEditable) return;
    if (["Escape", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End", " ", "c", "f"].includes(e.key)) say({ ev: "key", key: e.key });
  });
  // A link that leaves the piece would leave an error page in the frame.
  addEventListener(
    "click",
    (e) => {
      const a = e.target?.closest?.("a[href], area[href]");
      if (!a) return;
      const href = a.getAttribute("href");
      const here = new URL(".", location.href).href;
      if (href.startsWith("#") || (a.href.startsWith(here) && !/^[a-z]+:/i.test(href))) return;
      e.preventDefault();
    },
    true,
  );
  const ready = () => {
    const p = page();
    say({ ev: "ready", w: p.w, h: p.h });
    moved();
    new ResizeObserver(moved).observe(doc.body);
  };
  // With its own letters in place, but not waiting long for them.
  const soon = () => Promise.race([doc.fonts?.ready, new Promise((r) => setTimeout(r, 800))]).then(ready);
  if (doc.readyState === "complete") soon();
  else addEventListener("load", soon);
})();
