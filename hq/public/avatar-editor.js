"use strict";
// Avatar editor: pick an Open Peeps look for a member with a live preview, then save it (PUT /api/avatar/<key>).
// Runs after app.js and uses its helpers (el, fill, icon, L, S, member, PEEP, peepSrc, api).
// A saved look spells out every part, so it stays the same even if DiceBear changes how it picks from a seed.

const ED = { key: null, look: null, start: "", tab: "head", hover: null, busy: false, error: "", opener: null, pop: false };
const ED_TABS = { head: ["head"], face: ["expression", "facialHair"], extras: ["accessories", "mask"], colors: [] };

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const first = (v) => (Array.isArray(v) ? v[0] : v);
// "bantuKnots" → "Bantu knots", "lovingGrin1" → "Loving grin 1"
const partName = (v) => {
  const w = v.replace(/([a-z])([A-Z0-9])/g, "$1 $2").toLowerCase();
  return w[0].toUpperCase() + w.slice(1);
};

function fullLook(key, look) {
  const o = new PEEP.d.Avatar(PEEP.style, peepOptions(key, look)).toJSON().options;
  const out = { head: o.headVariant, expression: o.expressionVariant };
  for (const c of OPTIONAL_PARTS) out[c] = o[`${c}Variant`] || "none";
  out.skin = first(o.skinColor);
  const hair = look?.hair || first(o.headContrastColor);
  if (hair) out.hair = hair;
  out.clothing = first(o.clothingColor);
  out.bg = look?.bg || defaultHue(key);
  return out;
}
const sameLook = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const dirty = () => JSON.stringify(ED.look) !== ED.start;
const avatarEditorOpen = () => !$("#modal").hidden;

function openAvatarEditor(key, opener) {
  if (!PEEP) return;
  const k = seedOf(key);
  const look = fullLook(k, lookOf(k));
  Object.assign(ED, { key: k, look, start: JSON.stringify(look), tab: "head", shownTab: null, hover: null, busy: false, error: "", opener: opener || document.activeElement, pop: false });
  $("#modal").hidden = false;
  paintEditor();
  $("#modal .ae-tab[aria-selected=true]").focus();
}
function closeAvatarEditor() {
  const back = $("#modal");
  back.hidden = true;
  fill(back);
  ED.key = null;
  if (ED.opener?.isConnected && ED.opener.offsetParent) ED.opener.focus();
}

// ---------- painting ----------
function paintEditor() {
  const back = $("#modal");
  const m = member(ED.key);
  const keep = back.querySelector(".ae-panel")?.scrollTop ?? 0;
  const focused = document.activeElement?.closest?.("#modal [data-value], #modal .ae-tab, #modal .ae-tool");
  const focusSel = focused?.dataset.value != null ? `[data-part="${focused.dataset.part}"][data-value="${focused.dataset.value}"]` : focused?.id ? `#${focused.id}` : null;
  // The underline grows in only when the tab changes, not on every choice.
  const grow = ED.shownTab !== ED.tab && ED.shownTab != null;
  ED.shownTab = ED.tab;
  const kids = [
      el(
        "header",
        { class: "modal-head" },
        el("h2", { id: "ae-title" }, tr(L.av.editFor, { name: m.name })),
        el("button", { class: "icon-btn modal-x", type: "button", "aria-label": L.av.close, "data-tip": L.av.close, onclick: closeAvatarEditor }, icon("x", "ico-20")),
      ),
      el(
        "div",
        { class: "ae-body" },
        el(
          "aside",
          { class: "ae-side" },
          el("div", { class: "ae-card", id: "ae-card" }, previewCard()),
          el(
            "div",
            { class: "ae-tools" },
            el("button", { class: "ae-tool", id: "ae-shuffle", type: "button", onclick: shuffle }, icon("shuffle", "ico-16"), L.av.shuffle),
            el("button", { class: "ae-tool", id: "ae-reset", type: "button", onclick: resetLook }, icon("undo", "ico-16"), L.av.reset),
          ),
        ),
        el(
          "section",
          { class: "ae-main" },
          el(
            "div",
            { class: "ae-tabs", role: "tablist", "aria-label": L.av.edit },
            Object.keys(ED_TABS).map((t) =>
              el(
                "button",
                { class: `ae-tab ${grow && ED.tab === t ? "grow" : ""}`, id: `ae-tab-${t}`, type: "button", role: "tab", "aria-selected": String(ED.tab === t), "aria-controls": "ae-panel", tabindex: ED.tab === t ? "0" : "-1", "data-tab": t },
                L.av.tabs[t],
              ),
            ),
          ),
          el("div", { class: "ae-panel", id: "ae-panel", role: "tabpanel", "aria-labelledby": `ae-tab-${ED.tab}` }, panel()),
        ),
      ),
      el("footer", { class: "modal-foot", id: "ae-foot" }, footer()),
  ];
  // A picture that hasn't changed keeps its decoded image, so tiles don't blink while the rest repaints.
  const old = new Map();
  for (const img of back.querySelectorAll("img")) {
    const k = img.getAttribute("src");
    if (!old.has(k)) old.set(k, []);
    old.get(k).push(img);
  }
  for (const img of kids.flatMap((k) => [...k.querySelectorAll("img")])) {
    if (img.closest(".av.pop")) continue;
    const same = old.get(img.getAttribute("src"))?.pop();
    if (same) img.replaceWith(same);
  }
  // Only opening the editor animates it; a choice or another tab repaints what is inside the open dialog, in place.
  const box = back.querySelector(".modal.ae");
  if (box) fill(box, kids);
  else fill(back, el("div", { class: "modal ae", role: "dialog", "aria-modal": "true", "aria-labelledby": "ae-title" }, kids));
  const p = back.querySelector(".ae-panel");
  p.scrollTop = keep;
  if (focusSel) back.querySelector(focusSel)?.focus();
}
function previewCard() {
  const m = member(ED.key);
  const look = ED.hover ? { ...ED.look, [ED.hover.part]: ED.hover.value } : ED.look;
  const big = el("span", { class: `av av-96 ${ED.pop ? "pop" : ""}`, style: `--hue:${look.bg}`, "aria-hidden": "true" }, face(ED.key, look));
  ED.pop = false;
  return [
    el("div", { class: "ae-banner", style: `--hue:${look.bg}` }),
    el(
      "div",
      { class: "ae-card-body" },
      big,
      el("p", { class: "ae-name" }, m.name, agentTag(ED.key)),
      el("p", { class: "ae-handle" }, m.key),
      el(
        "div",
        { class: "ae-small", "aria-hidden": "true" },
        el("span", { class: "ae-small-row" }, [40, 32, 24, 16].map((s) => el("span", { class: `av av-${s}`, style: `--hue:${look.bg}` }, face(ED.key, look)))),
      ),
    ),
  ];
}
const paintPreview = () => fill($("#ae-card"), previewCard());
function footer() {
  return [
    el("p", { class: "ae-err", role: "alert" }, ED.error),
    el("button", { class: "btn-plain", type: "button", onclick: closeAvatarEditor }, L.av.cancel),
    el("button", { class: "btn ae-save", type: "button", disabled: ED.busy || !dirty(), onclick: save }, ED.busy ? L.av.saving : L.av.save),
  ];
}
const paintFoot = () => fill($("#ae-foot"), footer());

function panel() {
  if (ED.tab !== "colors") return ED_TABS[ED.tab].map((part) => section(L.av[part], partGrid(part)));
  const tinted = PEEP.hairTinted.has(ED.look.head) || PEEP.hairTinted.has(ED.look.facialHair);
  return [
    section(L.av.skin, swatches("skin", PEEP.colors.skin)),
    section(L.av.hair, swatches("hair", PEEP.colors.hair, null, !tinted), el("p", { class: "ae-note" }, L.av.hairNote)),
    section(L.av.clothing, swatches("clothing", PEEP.colors.clothing)),
    section(L.av.bg, swatches("bg", PEEP.colors.bg, customColor())),
  ];
}
const section = (title, ...body) => el("div", { class: "ae-sec" }, el("h3", { class: "ae-h" }, title), body);
function partGrid(part) {
  const values = OPTIONAL_PARTS.includes(part) ? ["none", ...PEEP.parts[part]] : PEEP.parts[part];
  return el(
    "div",
    { class: "ae-grid", "data-grid": part, role: "group", "aria-label": L.av[part] },
    values.map((v) => {
      const name = v === "none" ? L.av.none : partName(v);
      return el(
        "button",
        { class: `ae-opt ${v === "none" ? "none" : ""}`, type: "button", "data-tip": name, "aria-label": name, "aria-pressed": String(ED.look[part] === v), "data-part": part, "data-value": v },
        el("span", { class: "ae-thumb", style: `--hue:${ED.look.bg}` }, el("img", { src: peepSrc(ED.key, { ...ED.look, [part]: v }), alt: "", draggable: "false" })),
        v === "none" ? el("span", { class: "ae-none" }, L.av.none) : null,
      );
    }),
  );
}
function swatches(part, values, extra, dim) {
  return el(
    "div",
    { class: `ae-swatches ${dim ? "dim" : ""}`, role: "group", "aria-label": L.av[part] },
    values.map((c) => el("button", { class: "swatch", type: "button", style: `--c:${c}`, "data-tip": c, "aria-label": c, "aria-pressed": String(ED.look[part] === c), "data-part": part, "data-value": c })),
    extra,
  );
}
function customColor() {
  const own = !PEEP.colors.bg.includes(ED.look.bg);
  return el(
    "label",
    { class: `swatch custom ${own ? "on" : ""}`, "data-tip": L.av.custom, style: own ? `--c:${ED.look.bg}` : null },
    el("input", {
      type: "color",
      value: ED.look.bg,
      "aria-label": L.av.custom,
      oninput: (e) => {
        ED.look = { ...ED.look, bg: e.target.value };
        paintPreview();
        paintFoot();
      },
      onchange: () => paintEditor(),
    }),
    icon("pencil", "ico-14"),
  );
}

// ---------- changes ----------
function choose(part, value) {
  if (ED.look[part] === value) return;
  ED.look = { ...ED.look, [part]: value };
  ED.hover = null;
  ED.error = "";
  paintEditor();
}
function shuffle() {
  const P = PEEP.parts;
  const C = PEEP.colors;
  ED.look = {
    head: pick(P.head),
    expression: pick(P.expression),
    facialHair: Math.random() < 0.25 ? pick(P.facialHair) : "none",
    accessories: Math.random() < 0.3 ? pick(P.accessories) : "none",
    mask: Math.random() < 0.05 ? pick(P.mask) : "none",
    skin: pick(C.skin),
    hair: pick(C.hair),
    clothing: pick(C.clothing),
    bg: pick(C.bg),
  };
  ED.pop = true;
  paintEditor();
}
function resetLook() {
  ED.look = fullLook(ED.key, null);
  ED.pop = true;
  paintEditor();
}
async function save() {
  if (ED.busy || !dirty()) return;
  const look = fullLook(ED.key, ED.look);
  const reset = sameLook(look, fullLook(ED.key, null));
  ED.busy = true;
  ED.error = "";
  paintFoot();
  try {
    const j = await api(
      `/api/avatar/${encodeURIComponent(ED.key)}`,
      reset ? { method: "DELETE" } : { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(look) },
    );
    S.st.avatars = { ...(S.st.avatars || {}) };
    if (j.avatar) S.st.avatars[ED.key] = j.avatar;
    else delete S.st.avatars[ED.key];
    closeAvatarEditor();
    renderAll();
    paintChannel();
  } catch (err) {
    ED.busy = false;
    if (err.message === "401") return closeAvatarEditor();
    ED.error = err.message;
    paintFoot();
  }
}

// ---------- events ----------
const modal = $("#modal");
modal.addEventListener("click", (e) => {
  if (e.target === modal) return closeAvatarEditor();
  const tab = e.target.closest(".ae-tab");
  if (tab) {
    ED.tab = tab.dataset.tab;
    ED.hover = null;
    paintEditor();
    modal.querySelector(".ae-panel").scrollTop = 0;
    return;
  }
  const opt = e.target.closest("[data-part][data-value]");
  if (opt) choose(opt.dataset.part, opt.dataset.value);
});
modal.addEventListener("pointerover", (e) => {
  const opt = e.target.closest(".ae-opt");
  if (!opt || e.pointerType === "touch") return;
  if (ED.hover?.part === opt.dataset.part && ED.hover?.value === opt.dataset.value) return;
  ED.hover = { part: opt.dataset.part, value: opt.dataset.value };
  paintPreview();
});
modal.addEventListener("pointerout", (e) => {
  if (!ED.hover || !e.target.closest(".ae-opt") || e.relatedTarget?.closest?.(".ae-opt") === e.target.closest(".ae-opt")) return;
  ED.hover = null;
  paintPreview();
});
modal.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    return closeAvatarEditor();
  }
  if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && e.target.matches(".ae-tab")) {
    const tabs = Object.keys(ED_TABS);
    const i = (tabs.indexOf(ED.tab) + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    ED.tab = tabs[i];
    paintEditor();
    modal.querySelector(`#ae-tab-${ED.tab}`).focus();
    return;
  }
  if (e.key === "Tab") {
    const f = [...modal.querySelectorAll("button:not([disabled]), input, [tabindex='0']")].filter((n) => n.offsetParent);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) (e.preventDefault(), f[f.length - 1].focus());
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) (e.preventDefault(), f[0].focus());
  }
});
