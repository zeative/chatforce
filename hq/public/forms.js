"use strict";
// Adding and changing things in Settings. A picker over one of the server's catalogs (providers, tools, roles, voice
// services), the form behind an action, and a terminal command to copy, all in one dialog: going from the picker to a
// form and back swaps what's inside, so nothing opens twice. A form stays open until the change has really landed; when
// it's refused it says why and everything typed is still there.
// Runs after settings.js and uses its helpers (SET, pickButton, floatPop, closePick) and app.js's.

const FM = { back: null, box: null, view: null, opener: null, dirty: false, busy: false, close: null };
const fmOpen = () => !!FM.back;

function fmShow(view, head, body, foot) {
  FM.view = view;
  FM.dirty = false;
  FM.busy = false;
  if (!FM.back) {
    FM.opener = document.activeElement?.closest("[data-act]")?.dataset.act ?? null;
    FM.box = el("div", { class: "fm", role: "dialog", "aria-modal": "true", tabindex: "-1" });
    FM.back = el("div", { class: "fm-back", onmousedown: (e) => e.target === FM.back && fmClose() }, FM.box);
    FM.back.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        fmClose();
      } else if (e.key === "Tab") trapTab(FM.box, e);
    });
    (settingsOpen() ? $("#settings") : document.body).append(FM.back);
  }
  FM.box.setAttribute("aria-label", head.title);
  fill(
    FM.box,
    el(
      "header",
      { class: "fm-head" },
      head.back ? el("button", { class: "icon-btn", type: "button", "aria-label": "Back", onclick: head.back }, icon("chevL", "ico-20")) : null,
      head.face ? el("span", { class: "fm-face" }, head.face) : null,
      el("h2", { class: "fm-title" }, head.title),
      el("button", { class: "icon-btn fm-x", type: "button", "aria-label": "Close", onclick: () => fmClose() }, icon("x", "ico-18")),
    ),
    body,
    foot,
  );
}
// Tab stays inside whatever is open on top.
function trapTab(box, e) {
  const all = [...box.querySelectorAll('button, input, textarea, a[href], [tabindex="0"]')].filter((n) => !n.disabled && n.tabIndex >= 0 && n.offsetParent !== null);
  if (!all.length) return;
  const first = all[0], last = all.at(-1);
  if (e.shiftKey && (document.activeElement === first || document.activeElement === box)) (e.preventDefault(), last.focus());
  else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
}
function fmClose(force) {
  if (!FM.back) return;
  if (!force && FM.dirty && !FM.busy) return FM.askDiscard?.();
  closePick(false);
  FM.back.remove();
  FM.back = FM.box = FM.view = FM.askDiscard = null;
  FM.dirty = FM.busy = false;
  const back = FM.opener && document.querySelector(`[data-act="${CSS.escape(FM.opener)}"]`);
  (back || (settingsOpen() ? $("#settings .set-shell") : null))?.focus({ preventScroll: true });
}
const faceOf = (x, size = 20) => (x?.logo ? logo(x.logo, `ico-${size}`) : x?.emoji ? el("span", { class: "fm-emoji" }, x.emoji) : x?.avatar ? avatar(x.avatar, size + 4) : x?.icon ? icon(x.icon, `ico-${size}`) : null);

// ---------- the picker ----------
function openCatalog(name, q = "", at = null) {
  const c = SET.data?.catalogs?.[name];
  if (!c) return toast("That list didn't load. Try again.", "x");
  const list = el("div", { class: "fm-list", role: "listbox", "aria-label": c.title });
  const search = el("input", { type: "search", placeholder: "Search", "aria-label": "Search", autocomplete: "off", spellcheck: "false", value: q });
  search.value = q;
  const tile = (it) =>
    el(
      "button",
      { class: "fm-tile", type: "button", role: "option", tabindex: "-1", "aria-selected": it.added ? "true" : "false", "data-item": it.id, onclick: () => openForm(it.action, { face: it, back: () => openCatalog(name, search.value, it.id) }) },
      el("span", { class: "fm-tile-i" }, faceOf(it, 20) ?? icon("plus", "ico-18")),
      el("span", { class: "fm-tile-l" }, it.label),
      it.added ? el("span", { class: "fm-added", role: "img", "aria-label": "Added" }, icon("check", "ico-14")) : null,
    );
  const draw = () => {
    const s = search.value.trim().toLowerCase();
    // "Custom" is always there: it is the answer when what you search for isn't in the list.
    const groups = c.groups.map((g) => ({ ...g, items: g.items.filter((it) => !s || it.id === "custom" || it.label.toLowerCase().includes(s)) })).filter((g) => g.items.length);
    const hit = groups.some((g) => g.items.some((it) => it.id !== "custom"));
    fill(
      list,
      !hit && s ? el("p", { class: "fm-none" }, `Nothing called “${search.value.trim()}”`) : null,
      groups.map((g) => el("div", { class: "fm-group" }, g.title && c.groups.length > 1 ? el("h3", { class: "fm-group-h" }, g.title) : null, el("div", { class: "fm-grid" }, g.items.map(tile)))),
    );
    list.scrollTop = 0;
  };
  const tiles = () => [...list.querySelectorAll(".fm-tile")];
  search.addEventListener("input", draw);
  // Arrows move the way the tiles are laid out; typing anywhere goes on searching.
  const keys = (e) => {
    const all = tiles();
    const i = all.indexOf(document.activeElement);
    const focus = (n) => (e.preventDefault(), all[n]?.focus(), all[n]?.scrollIntoView({ block: "nearest" }));
    if (e.key === "Enter" && i < 0) return e.preventDefault(), all[0]?.click();
    if (e.key === "ArrowDown" && i < 0) return focus(0);
    if (i < 0) return;
    const here = all[i].getBoundingClientRect();
    const near = (test) => all.map((n, k) => ({ k, r: n.getBoundingClientRect() })).filter(({ r }) => test(r)).sort((a, b) => Math.abs(a.r.top - here.top) - Math.abs(b.r.top - here.top) || Math.abs(a.r.left - here.left) - Math.abs(b.r.left - here.left))[0]?.k;
    if (e.key === "ArrowRight") focus(Math.min(i + 1, all.length - 1));
    else if (e.key === "ArrowLeft") focus(Math.max(i - 1, 0));
    else if (e.key === "ArrowDown") focus(near((r) => r.top > here.top + 4) ?? i);
    else if (e.key === "ArrowUp") {
      const up = near((r) => r.top < here.top - 4);
      up == null ? (e.preventDefault(), search.focus()) : focus(up);
    } else if (e.key === "Home") focus(0);
    else if (e.key === "End") focus(all.length - 1);
    else if (e.key === "Backspace" || (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey)) search.focus();
  };
  search.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && search.value) (e.preventDefault(), e.stopPropagation(), (search.value = ""), draw());
    else keys(e);
  });
  list.addEventListener("keydown", keys);
  draw();
  fmShow("picker", { title: c.title }, el("div", { class: "fm-pick" }, el("label", { class: "fm-search" }, icon("search", "ico-16"), search), list), null);
  const was = at && list.querySelector(`[data-item="${CSS.escape(at)}"]`);
  if (was) (was.focus({ preventScroll: true }), was.scrollIntoView({ block: "nearest" }));
  else (matchMedia("(pointer: coarse)").matches ? FM.box : search).focus({ preventScroll: true }); // no keyboard over the list on a phone
}

// ---------- a command to run in a terminal ----------
function openCommand(a, face) {
  const copy = el("button", { class: "btn", type: "button", onclick: () => copyText(a.command) }, "Copy");
  fmShow("command", { title: a.title || a.label, face: faceOf(face) }, el("div", { class: "fm-body" }, el("div", { class: "fm-cmd" }, icon("terminal", "ico-16"), el("code", {}, a.command))), el("footer", { class: "fm-foot" }, el("span", { class: "fm-gap" }), el("button", { class: "btn-plain", type: "button", onclick: () => fmClose() }, "Close"), copy));
  // The command has done its work once nothing in Settings asks for it any more (signed in, the agent server is up).
  FM.done = a.done ?? (() => settingsOpen() && !!SET.data && !JSON.stringify(SET.data.sections).includes(JSON.stringify(a.command).slice(1, -1)));
  copy.focus({ preventScroll: true });
}
function commandLanded() {
  if (FM.view !== "command" || !FM.done?.()) return;
  fmClose(true);
  toast("Done.");
}

// ---------- the form ----------
const kindOf = (f) => f.type || (f.secret ? "secret" : f.multiline ? "multiline" : "text");
function openForm(a, { face, back, rowId } = {}) {
  const fields = (a.inputs || []).map((f) => ({ f, kind: kindOf(f), v: null, node: null, err: null }));
  const by = new Map(fields.map((x) => [x.f.key, x]));
  const shown = (x) => !x.f.when || (by.has(x.f.when.key) && shown(by.get(x.f.when.key)) && [x.f.when.is].flat().includes(by.get(x.f.when.key).v));
  const changed = (x) => {
    FM.dirty = true;
    if (x) mark(x, "");
    for (const y of fields) y.node.hidden = !shown(y);
  };
  for (const x of fields) drawField(x, changed, a);
  for (const x of fields) x.node.hidden = !shown(x);

  const err = el("p", { class: "fm-err", role: "alert" });
  const mark = (x, text) => {
    x.err.textContent = text;
    x.node.classList.toggle("bad", !!text);
    x.input?.setAttribute("aria-invalid", text ? "true" : "false");
    if (text) x.input?.setAttribute("aria-describedby", x.err.id);
    else x.input?.removeAttribute("aria-describedby");
  };
  // Says what's wrong next to the input it's about, or above the buttons when it's about none of them.
  const complain = (text, x = fields.find((y) => shown(y) && (text === `${y.f.label} is empty.` || text.startsWith(`${y.f.label}:`) || text.startsWith(`${y.f.label} `)))) => {
    if (!x) return (err.textContent = text), err.scrollIntoView({ block: "nearest" });
    mark(x, text);
    x.node.scrollIntoView({ block: "nearest" });
    (x.input || x.node.querySelector("input, textarea, button"))?.focus();
  };
  function collect() {
    const out = {};
    for (const x of fields) {
      if (!shown(x)) continue;
      const { f, kind } = x;
      x.settle?.();
      let v = x.v;
      if (kind === "secret") {
        v = String(v ?? "").trim();
        if (!v && (f.optional || f.set)) continue;
      } else if (kind === "text" || kind === "multiline") v = String(v ?? "").trim();
      const empty = Array.isArray(v) ? !v.length : v === "" || v == null;
      if (empty && !f.optional && !["toggle", "select"].includes(kind) && !(f.key === "label" && kind === "text")) return complain(kind === "people" ? `${f.label}: pick at least one.` : `${f.label} is empty.`, x), null;
      if (!empty && f.pattern && typeof v === "string" && !new RegExp(f.pattern).test(v)) return complain(f.error || f.hint || `${f.label} doesn't fit.`, x), null;
      if (kind === "pairs") {
        const half = v.find((p) => !p.name || !p.value);
        if (half) return complain(`${f.label}: ${half.name ? `${half.name} has no value.` : "a value has no name."}`, x), null;
      }
      out[f.key] = v;
    }
    return out;
  }

  const save = el("button", { class: `btn ${a.danger ? "danger" : ""}`, type: "submit" }, a.submit || "Save");
  const cancel = el("button", { class: "btn-plain", type: "button", onclick: () => fmClose() }, "Cancel");
  const foot = el("footer", { class: "fm-foot" });
  const buttons = () => fill(foot, a.link ? el("a", { class: "fm-link", href: a.link.href, target: "_blank", rel: "noopener noreferrer" }, a.link.label, icon("external", "ico-14")) : null, el("span", { class: "fm-gap" }), cancel, save);
  buttons();
  const set = el("fieldset", { class: "fm-fields" }, layout(fields), err);
  const form = el("form", { class: "fm-form", novalidate: true }, el("div", { class: "fm-body" }, set), foot);
  let slow = 0;
  const working = (on) => {
    FM.busy = on;
    set.disabled = on;
    save.disabled = on;
    save.classList.toggle("busy", on);
    fill(save, a.submit || "Save", on ? icon("loader", "ico-16 spin") : null);
    save.setAttribute("aria-label", on ? "Saving" : a.submit || "Save");
    cancel.textContent = on ? "Close" : "Cancel";
    // What had the focus was just switched off; without this the keyboard would be back at the page behind the dialog.
    (on ? cancel : save).focus({ preventScroll: true });
    clearTimeout(slow);
    foot.querySelector(".fm-gap").textContent = "";
    if (on) slow = setTimeout(() => form.isConnected && (foot.querySelector(".fm-gap").textContent = "Waiting for the agent server…"), 12_000);
  };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (FM.busy) return;
    for (const x of fields) mark(x, "");
    err.textContent = "";
    const out = collect();
    if (!out) return;
    working(true);
    const mine = FM.back;
    const here = () => FM.back === mine && form.isConnected;
    try {
      const said = await (a.send ? a.send(out) : sendChange(a.op, { ...(a.args || {}), ...out }, rowId));
      if (here()) fmClose(true);
      toast(said || "Saved.");
    } catch (x) {
      if (x.message === "401") return here() && fmClose(true);
      if (!here()) return toast(x.message, "x");
      working(false);
      complain(x.message);
    }
  });
  fmShow("form", { title: a.title || a.label, face: faceOf(face), back }, form, null);
  FM.askDiscard = () => {
    fill(foot, el("span", { class: "fm-ask" }, "Discard what you typed?"), el("button", { class: "btn-plain", type: "button", onclick: () => (buttons(), save.focus()) }, "Keep editing"), el("button", { class: "btn danger", type: "button", onclick: () => fmClose(true) }, "Discard"));
    foot.querySelector("button").focus();
  };
  // The first thing left to fill in; on a phone the keyboard waits until you tap.
  if (matchMedia("(pointer: coarse)").matches) FM.box.focus({ preventScroll: true });
  else (fields.find((x) => shown(x) && x.input && !x.v && !x.f.optional)?.input ?? fields.find((x) => shown(x) && x.input)?.input ?? save).focus({ preventScroll: true });
}
// A name and its emoji sit on one line; everything else has a line of its own.
function layout(fields) {
  const out = [];
  for (let i = 0; i < fields.length; i++) {
    const next = fields[i + 1];
    if (next?.kind === "emoji" && fields[i].kind === "text") out.push(el("div", { class: "fm-pair-row" }, next.node, fields[i++].node));
    else out.push(fields[i].node);
  }
  return out;
}

// Sends one change and waits until it has landed: the server's own at once, the agents' when theirs has answered.
function sendChange(op, args, rowId) {
  return api("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op, args }) }).then((j) => {
    SET.v = null;
    if (/^hq\./.test(op)) loadState().catch(() => {});
    if (!j.job) return loadSettings(true), j.message;
    if (!SET.data?.agent?.connected) return loadSettings(true), j.message;
    return new Promise((resolve, reject) => {
      awaitJob(j.job, { rowId, done: (r) => (r.ok ? resolve(r.message) : reject(new Error(r.error || "The agent server refused it."))) });
      loadSettings(true);
    });
  });
}

// ---------- one input ----------
let fmId = 0;
function drawField(x, changed, a) {
  const { f, kind } = x;
  const id = `fm-${++fmId}`;
  x.err = el("p", { class: "fm-field-err", id: `${id}-err` });
  const label = el("label", { class: "set-field-label", for: id }, f.label);
  const wrap = (...kids) => (x.node = el("div", { class: `fm-field ${kind}` }, label, kids, x.err));
  const plain = { id, autocomplete: "off", spellcheck: "false", autocapitalize: "off", "data-1p-ignore": true };
  if (kind === "toggle") {
    x.v = f.value === true;
    const sw = el("button", { class: "set-switch", id, type: "button", role: "switch", "aria-checked": String(x.v), onclick: () => ((x.v = !x.v), sw.setAttribute("aria-checked", String(x.v)), changed(x)) }, el("i"));
    x.input = sw;
    x.node = el("div", { class: "fm-field toggle" }, el("label", { class: "fm-toggle-l", for: id }, f.label), sw, x.err);
    return;
  }
  if (kind === "select") {
    x.v = f.options?.some((o) => o.value === f.value) ? f.value : (f.options?.[0]?.value ?? "");
    const box = el("div", { class: "fm-select" });
    const draw = (focus) => {
      const b = pickButton(f.options || [], x.v, { label: f.label, id, wide: true, onPick: (v) => ((x.v = v), changed(x), draw(true)) });
      b.id = id;
      x.input = b;
      fill(box, b);
      if (focus) b.focus({ preventScroll: true });
    };
    draw();
    return wrap(box);
  }
  if (kind === "secret") {
    x.v = "";
    const i = (x.input = el("input", { ...plain, type: "password", placeholder: f.set ? "••••••••••••" : f.placeholder || "", autocomplete: f.key === "current" ? "current-password" : "new-password", oninput: () => ((x.v = i.value), changed(x)) }));
    const eye = el("button", { class: "icon-btn set-eye", type: "button", "aria-label": "Show", onclick: () => ((i.type = i.type === "password" ? "text" : "password"), eye.setAttribute("aria-label", i.type === "password" ? "Show" : "Hide"), fill(eye, icon(i.type === "password" ? "eye" : "eyeOff", "ico-16"))) }, icon("eye", "ico-16"));
    return wrap(el("span", { class: "set-field-box" }, i, eye));
  }
  if (kind === "multiline") {
    const t = (x.input = el("textarea", { ...plain, maxlength: f.max || null, placeholder: f.placeholder || "", oninput: () => ((x.v = t.value), changed(x)) }));
    t.value = x.v = String(f.value ?? "");
    // Short texts (a role) start small, long ones (instructions) with room to read.
    t.rows = f.max && f.max <= 500 ? 2 : t.value.length > 240 ? 10 : 5;
    return wrap(el("span", { class: "set-field-box" }, t));
  }
  if (kind === "people") return peopleField(x, changed, wrap, label);
  if (kind === "pairs") return pairsField(x, changed, wrap, label, plain);
  if (kind === "list") return listField(x, changed, wrap, plain);
  if (kind === "emoji") return emojiField(x, changed, wrap, id);
  const i = (x.input = el("input", { ...plain, type: "text", maxlength: f.max || null, placeholder: f.placeholder || "", oninput: () => ((x.v = i.value), changed(x)) }));
  i.value = x.v = String(f.value ?? "");
  wrap(el("span", { class: "set-field-box" }, i));
}
// The team with a checkbox each. "Everyone" also means whoever joins later, so it is a choice of its own.
function peopleField(x, changed, wrap, label) {
  const team = (S.st?.members || []).filter((m) => m.agent && !m.merged && !m.gone);
  x.v = Array.isArray(x.f.value) ? x.f.value.filter((k) => team.some((m) => m.key === k)) : "all";
  label.removeAttribute("for");
  const box = el("div", { class: "ws-list fm-people", role: "group", "aria-label": x.f.label });
  const has = (k) => x.v === "all" || x.v.includes(k);
  const all = el("input", { type: "checkbox", onchange: () => ((x.v = all.checked ? "all" : []), sync(), changed(x)) });
  const rows = team.map((m) => {
    const c = el("input", { type: "checkbox", onchange: () => ((x.v = team.map((t) => t.key).filter((k) => (k === m.key ? c.checked : has(k)))), sync(), changed(x)) });
    return { m, c };
  });
  const sync = () => {
    all.checked = x.v === "all";
    all.indeterminate = x.v !== "all" && x.v.length > 0;
    for (const { m, c } of rows) c.checked = has(m.key);
  };
  sync();
  fill(box, el("label", { class: "ws-row" }, icon("users", "ico-18"), el("span", {}, "Everyone"), all), rows.map(({ m, c }) => el("label", { class: "ws-row" }, avatar(m.key, 20), el("span", {}, m.name), c)));
  wrap(box);
}
// Name and value side by side. A value that is already a saved secret shows as dots until it's typed over.
function pairsField(x, changed, wrap, label, plain) {
  label.removeAttribute("for");
  x.v = (Array.isArray(x.f.value) ? x.f.value : []).map((p) => ({ name: String(p.name ?? ""), value: String(p.value ?? "") }));
  const box = el("div", { class: "fm-pairs" });
  const add = el("button", { class: "set-btn grey", type: "button", onclick: () => (x.v.push({ name: "", value: "" }), changed(x), draw(), box.querySelector(".fm-pair:last-of-type input")?.focus()) }, icon("plus", "ico-14"), "Add");
  const draw = () =>
    fill(
      box,
      x.v.map((p, i) => {
        const kept = /^(?:[A-Za-z]+ )?\$\{\w+\}$/.test(p.value) ? p.value : "";
        const n = el("input", { ...plain, id: null, type: "text", placeholder: "Name", "aria-label": `${x.f.label}, name ${i + 1}`, oninput: () => ((p.name = n.value.trim()), changed(x)) });
        n.value = p.name;
        const v = el("input", { ...plain, id: null, type: "text", placeholder: kept ? "••••••••" : "Value", "aria-label": `${x.f.label}, value ${i + 1}`, oninput: () => ((p.value = v.value.trim() || kept), changed(x)) });
        v.value = kept ? "" : p.value;
        return el("div", { class: "fm-pair" }, el("span", { class: "set-field-box" }, n), el("span", { class: "set-field-box" }, v), el("button", { class: "icon-btn", type: "button", "aria-label": `Remove ${p.name || "this one"}`, onclick: () => (x.v.splice(i, 1), changed(x), draw(), add.focus()) }, icon("x", "ico-16")));
      }),
      add,
    );
  // Rows left empty don't count.
  x.settle = () => (x.v = x.v.filter((p) => p.name || p.value));
  draw();
  wrap(box);
}
// A list as chips. Enter, a comma or pasting several lines adds; Backspace in the empty field takes the last one away.
// With `only`, just the suggestions can be picked (a member's tools).
function listField(x, changed, wrap, plain) {
  const { f } = x;
  x.v = (Array.isArray(f.value) ? f.value : []).map(String);
  const opt = (v) => f.options?.find((o) => o.value === v);
  const name = (v) => opt(v)?.label ?? v;
  const add = (vs) => {
    const next = vs.map((v) => v.trim()).filter((v) => v && !x.v.includes(v));
    if (!next.length) return;
    x.v = [...x.v, ...next];
    changed(x);
    draw();
  };
  const chips = el("div", { class: "fm-chips" });
  const more = el("div", { class: "fm-suggest" });
  const i = f.only
    ? null
    : (x.input = el("input", {
        ...plain,
        type: "text",
        placeholder: f.placeholder || "Add one",
        onkeydown: (e) => {
          if ((e.key === "Enter" || e.key === ",") && i.value.trim()) (e.preventDefault(), add(i.value.split(",")), (i.value = ""));
          else if (e.key === "Backspace" && !i.value && x.v.length) ((x.v = x.v.slice(0, -1)), changed(x), draw());
        },
        onpaste: (e) => {
          const t = e.clipboardData?.getData("text") ?? "";
          if (/[\n,]/.test(t)) (e.preventDefault(), add(t.split(/[\n,]/)));
        },
        oninput: () => changed(x),
        onblur: () => i.value.trim() && (add(i.value.split(",")), (i.value = "")),
      }));
  x.settle = () => i?.value.trim() && (add(i.value.split(",")), (i.value = ""));
  const draw = () => {
    fill(chips, x.v.map((v) => el("span", { class: "fm-chip" }, faceOf(opt(v), 16), el("span", {}, name(v)), el("button", { type: "button", "aria-label": `Remove ${name(v)}`, onclick: () => ((x.v = x.v.filter((y) => y !== v)), changed(x), draw(), (i ?? chips.querySelector("button") ?? more.querySelector("button"))?.focus()) }, icon("x", "ico-12")))), i);
    const left = (f.suggest || []).filter((v) => !x.v.includes(v));
    fill(more, left.map((v) => el("button", { class: "fm-chip add", type: "button", onclick: () => (add([v]), (more.querySelector("button") ?? i)?.focus()) }, icon("plus", "ico-12"), faceOf(opt(v), 16), name(v))));
    more.hidden = !left.length;
    chips.hidden = !!f.only && !x.v.length;
  };
  draw();
  chips.addEventListener("mousedown", (e) => e.target === chips && (e.preventDefault(), i?.focus()));
  wrap(chips, more);
}
const FACES = ["🧭", "👔", "🎨", "🖥️", "⚙️", "🚀", "🧪", "✍️", "📱", "📊", "🔍", "🛡️", "💬", "📣", "📈", "🧾", "⚖️", "🎬", "🎧", "📷", "🌐", "🗂️", "🧠", "🤝", "🔧", "📦", "🧩", "🪁", "🌱", "☕", "⭐", "🔥"];
function emojiField(x, changed, wrap, id) {
  x.v = String(x.f.value ?? "");
  const btn = el("button", { class: "fm-emoji-btn", id, type: "button", "aria-haspopup": "dialog", "aria-expanded": "false", "data-pick": id });
  const face = () => (fill(btn, x.v || icon("smilePlus", "ico-20")), btn.setAttribute("aria-label", x.v ? `Emoji: ${x.v}` : "Pick an emoji"));
  const pick = (e) => ((x.v = e), closePick(), face(), changed(x));
  btn.addEventListener("click", () => {
    if (PICK.btn === btn) return closePick();
    const any = el("input", { class: "set-pop-q", type: "text", placeholder: "Type or paste an emoji", "aria-label": "Emoji", onkeydown: (e) => e.key === "Enter" && (e.preventDefault(), any.value.trim() && pick(any.value.trim())), oninput: () => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(any.value) && pick(any.value.trim()) });
    const grid = el("div", { class: "fm-faces" }, FACES.map((e) => el("button", { type: "button", "aria-label": e, "aria-pressed": e === x.v ? "true" : "false", onclick: () => pick(e) }, e)));
    const pop = el("div", { class: "set-pop faces" }, any, grid, x.v ? el("button", { class: "fm-no-face", type: "button", onclick: () => pick("") }, "None") : null);
    floatPop(btn, id, pop, 0);
    pop.addEventListener("keydown", (e) => {
      if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), closePick());
      const all = [...grid.children], n = all.indexOf(document.activeElement);
      const to = { ArrowRight: n + 1, ArrowLeft: n - 1, ArrowDown: n < 0 ? 0 : n + 8, ArrowUp: n - 8 }[e.key];
      if (to == null || (n < 0 && e.key !== "ArrowDown")) return;
      e.preventDefault();
      (all[to] ?? (to < 0 ? any : all.at(-1))).focus();
    });
    (matchMedia("(pointer: coarse)").matches ? grid.firstChild : any).focus({ preventScroll: true });
  });
  x.input = btn;
  face();
  wrap(btn);
}
