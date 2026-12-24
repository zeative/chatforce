"use strict";
// The page a new order starts on: one composer in the middle. Also the controls that sit on composers, there and in the
// conversations: who it goes to, the model they run on, the project and the environment.
//
// Other environments (a second computer, a server) come from another script:
//
//   window.__cf.environments({
//     list: () => [{ id, name, here: true | false, open() {} }],   // this one included; `open` goes there
//     add() {},                                                    // optional: "Add environment" in the workspace menu
//   });
//   window.__cf.paintControls();                                   // after the list has changed
//
// With two or more in the list, the page of a new order and the menu under the workspace's name offer them.

let ENV = null;
const envList = () => ENV?.list() ?? [];
function setEnvironments(x) {
  ENV = x;
  paintControls();
}
// Composers read their controls anew whenever the conversation repaints.
function paintControls() {
  if (!S.st) return;
  paintChannel();
}
window.__cf = Object.assign(window.__cf ?? {}, { environments: setEnvironments, paintControls });

// ---------- who, project, environment ----------
const control = (id, label, options, value, onPick) => pickButton(options, value, { id: `ctl:${id}`, label, cls: "ctl", onPick });
const people = () => dmMembers().map((m) => ({ value: m.key, label: m.name, avatar: m.key }));
const whoControl = (value, onPick, options = people()) => (options.length ? control("who", L.home.who, options, value, onPick) : null);

// ---------- the model someone runs on ----------
// Agents on this computer (Claude Code, Codex and so on), when the server lists them: { id, name, logo, state, models }.
const localAgents = () => SET.data?.agents ?? S.st?.agents ?? [];
const AGENT_STATE = { signed_out: L.home.signedOut, missing: L.home.missing, checking: L.home.checking };
// Whether anything can run at all. An older server doesn't say, and then it can.
const connected = () => localAgents().some((a) => a.state === "ready") || (S.st?.agent?.provider ?? !!S.st?.agent?.known);
// [logo, name] of a model by its reference: "opus", "openrouter/z-ai/glm-5", "codex/gpt-5".
function modelFace(ref) {
  const there = S.st?.models?.[ref];
  if (there) return [there.logo, there.label];
  const [id, ...rest] = String(ref).split("/");
  const a = localAgents().find((x) => x.id === id);
  if (a && rest.length) return [a.logo ?? a.id, a.models?.find((m) => m.id === rest.join("/"))?.label ?? rest.join("/")];
  return [/^(opus|sonnet|haiku|fable)$|claude/i.test(ref) ? "claude" : null, modelName(ref)];
}
// The row of Settings, Models that holds a member's model. The Manager runs on the team's default.
const modelRow = (key) => (SET.data?.sections?.models ?? []).flatMap((c) => c.rows).find((r) => r.id === (key === "manager" ? "defaultModel" : `member.${key}`));
function modelOptions(row) {
  const have = new Set(row.options.map((o) => o.value));
  const more = localAgents().flatMap((a) =>
    (a.models ?? []).map((m) => ({ value: a.id === "claude" ? m.id : `${a.id}/${m.id}`, label: m.label, logo: a.logo ?? a.id, group: a.name, ...(a.state === "ready" ? {} : { off: true, hint: AGENT_STATE[a.state] ?? a.state })})),
  );
  return [...row.options, ...more.filter((o) => !have.has(o.value))];
}
function modelControl(key) {
  if (!S.st.agent?.known) return null;
  if (!connected()) return el("button", { class: "ctl", type: "button", "data-pick": "ctl:model", onclick: addProvider }, icon("plug"), el("span", {}, L.home.addProvider));
  const row = modelRow(key);
  if (!row) return null;
  const options = modelOptions(row);
  // One the server doesn't offer (any more) still has a name.
  if (!options.some((o) => o.value === (row.value ?? ""))) options.push({ value: row.value, label: modelFace(row.value)[1], logo: modelFace(row.value)[0] });
  // "Default (Opus)" on the list; on the composer just what it comes down to.
  const face = options.map((o) => (o.value === "" ? { ...o, face: o.label.replace(/^Default \((.+)\)$/, "$1") } : o));
  const id = `model:${row.id}`;
  return pickButton(face, row.value ?? "", { id: "ctl:model", label: L.model, cls: "ctl", off: SET.busy.has(id), onPick: (v) => applySetting(row, { [row.valueKey || "value"]: v === "" ? (row.empty ?? null) : v }, id) });
}
// Where to sign in to an agent that is there already, or to add a provider with a key.
const addProvider = () => (location.hash = "#/settings/providers");
// The composers' controls come from Settings, which is only asked for once someone looks at one, and again while nothing
// can run yet.
let asked1 = false;
function homeReady() {
  if (!S.st.agent || !["home", "dm", "commands"].includes(S.route.view)) return;
  if (!asked1 || !connected() || localAgents().some((a) => a.state === "checking")) (asked1 = true), loadSettings("once");
  if (HOME.queued && connected() && S.route.view === "home" && !settingsOpen()) (HOME.queued = false), COMP.send?.();
}

// ---------- the page ----------
const HOME = { who: store.get("cf.home.v1", null), slug: null, queued: false };
const homeProject = () => (HOME.slug && project(HOME.slug)?.status === "active" ? HOME.slug : null);
// The Manager takes orders unless someone was picked; in a project's chat it is one of the agents.
function homeWho(slug = homeProject()) {
  const can = people().map((x) => x.value);
  if (HOME.who && can.includes(HOME.who)) return HOME.who;
  return slug || !S.st.commands ? (S.st.lead ?? can[0]) : "manager";
}
function viewHome() {
  const slug = homeProject();
  const key = homeWho(slug);
  const pick = (what) => (v) => {
    Object.assign(HOME, { [what]: v || null });
    store.set("cf.home.v1", HOME.who);
    paintChannel();
    COMP.ta?.focus();
  };
  const manager = S.st.commands && !slug ? [{ value: "manager", label: member("manager").name, avatar: "manager" }] : [];
  const projects = activeProjects();
  const envs = envList();
  // Ready to type, except where that would bring up a keyboard over half the page.
  if (S.firstPaint && !matchMedia("(pointer: coarse)").matches && !settingsOpen()) S.focusComposer = true;
  keepScroll(() =>
    patchView(
      part("home", [
        el("h1", {}, L.home.title),
        needNote(true),
        sendError(),
        composer({
          key: "home",
          mentions: !!slug,
          disabled: !key,
          where: key && member(key).name,
          placeholder: L.giveOrder,
          label: L.giveOrder,
          left: whoControl(key, pick("who"), [...manager, ...people()]),
          right: modelControl(key),
          onSend: sendHome,
        }),
        projects.length || envs.length > 1
          ? el(
              "div",
              { class: "strip" },
              projects.length ? control("project", L.home.project, [{ value: "", label: L.home.noProject, icon: "folder" }, ...projects.map((p) => ({ value: p.slug, label: p.name, icon: "folder" }))], slug ?? "", pick("slug")) : null,
              envs.length > 1 ? control("env", L.home.environment, envs.map((x) => ({ value: x.id, label: x.name, icon: "server" })), envs.find((x) => x.here)?.id, (id) => envs.find((x) => x.id === id)?.open()) : null,
            )
          : null,
      ]),
    ),
  );
}
// The order goes out as a message like any other, and the conversation it starts opens.
function sendHome(text, reply, files) {
  if (!connected()) {
    HOME.queued = true; // it goes as soon as a provider is there
    COMP.ta.value = text;
    putBack("home", files);
    autosize(COMP.ta);
    return addProvider();
  }
  const slug = homeProject();
  const key = homeWho(slug);
  HOME.slug = null;
  if (slug) sendToChannel(slug, text, null, files, [key]);
  else if (key === "manager") sendCommands(text, null, files);
  else sendDM(key, text, null, files);
  location.hash = slug ? href(slug, "chat") : key === "manager" ? CMD_HREF : href("dm", "dm", key);
}
