"use strict";
// The dialog that makes or changes a workspace: its name, and which projects belong to it. The switcher itself is the
// menu under the name at the top of the sidebar (openServerMenu in app.js). Uses dialog() and confirmBox() from settings.js.

const spaceCall = (op, args) => api("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op, args }) });

async function editSpace(w) {
  const main = w?.id === "main";
  const mine = new Set((S.st.projects || []).filter((p) => w && spaceOf(p) === w.id).map((p) => p.slug));
  const offered = [...allActive(), ...S.st.projects.filter((p) => p.status === "paused")];
  const done = await dialog((close) => {
    const name = el("input", { type: "text", maxlength: 40, autocomplete: "off", spellcheck: "false", "aria-label": L.ws.name });
    name.value = w?.name ?? "";
    const err = el("p", { class: "set-field-err", role: "alert" });
    const save = el("button", { class: "btn", type: "submit" }, w ? L.ws.save : L.ws.create);
    const submit = async (e) => {
      e.preventDefault();
      if (!name.value.trim()) return (err.textContent = L.ws.exists), name.focus();
      save.disabled = true;
      try {
        const j = await spaceCall("workspace.save", { id: w?.id, name: name.value, ...(main ? {} : { projects: [...mine] }) });
        if (main) META.company = name.value.trim();
        close({ id: j.id });
      } catch (x) {
        save.disabled = false;
        if (x.message !== "401") err.textContent = x.message;
      }
    };
    const remove = async () => {
      if (!(await confirmBox(tr(L.ws.removeAsk, { name: w.name }), L.ws.remove, true))) return;
      try {
        await spaceCall("workspace.delete", { id: w.id });
        close({ id: "main" });
      } catch (x) {
        if (x.message !== "401") err.textContent = x.message;
      }
    };
    return el(
      "form",
      { class: "set-dialog", role: "dialog", "aria-modal": "true", "aria-label": w ? L.ws.edit : L.ws.add, onsubmit: submit },
      el("h2", { class: "set-dialog-title" }, w ? L.ws.edit : L.ws.add),
      el("label", { class: "set-field" }, el("span", { class: "set-field-label" }, L.ws.name), el("span", { class: "set-field-box" }, name)),
      main || !offered.length
        ? null
        : el(
            "fieldset",
            { class: "ws-projects" },
            el("legend", { class: "set-field-label" }, L.ws.projects),
            el(
              "div",
              { class: "ws-list" },
              offered.map((p) => {
                const box = el("input", { type: "checkbox", onchange: () => (box.checked ? mine.add(p.slug) : mine.delete(p.slug)) });
                box.checked = mine.has(p.slug);
                return el("label", { class: "ws-row" }, icon("hash", "ico-16"), el("span", {}, p.name), box);
              }),
            ),
          ),
      err,
      el("div", { class: "set-dialog-foot" }, w && !main ? el("button", { class: "btn-plain ws-delete", type: "button", onclick: remove }, L.ws.remove) : null, el("button", { class: "btn-plain", type: "button", onclick: () => close(null) }, "Cancel"), save),
    );
  });
  if (!done) return;
  await loadState().catch(() => {});
  openSpace(done.id);
}
