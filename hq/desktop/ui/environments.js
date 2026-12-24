// The app's own list of environments. The same list is in Settings → Environments (public/environments.js); this one is
// for when no page of an environment is open, and for the pages of servers from before that section.
const $ = (id) => document.getElementById(id);
const call = (name, args) => window.__TAURI_INTERNALS__.invoke(name, args);
const STATE = { online: "Online", offline: "Offline", starting: "Starting…", off: "Off", failed: "Couldn't start" };

function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter(Boolean)); // after the text
  return node;
}
function closeMenu() {
  document.querySelector(".menu")?.remove();
}
function menu(button, items) {
  const open = document.querySelector(".menu");
  closeMenu();
  if (open?.parentElement === button.parentElement) return;
  const box = el("div", { className: "menu" }, ...items.map(([text, run, danger]) => el("button", { type: "button", textContent: text, className: danger ? "danger" : "", onclick: () => (closeMenu(), run()) })));
  box.setAttribute("role", "menu");
  for (const b of box.children) b.setAttribute("role", "menuitem");
  button.parentElement.append(box);
  box.firstChild.focus();
}

function row(e, several) {
  const dialog = (what) => () => call("environment_dialog", { id: e.id, what });
  const more = e.local ? (several && ["online", "starting"].includes(e.state) ? [["Stop", dialog("stop"), true]] : []) : [["Edit", dialog("edit")], ["Remove", dialog("remove"), true]];
  const dots = more.length ? el("button", { type: "button", className: "more", textContent: "⋯", ariaLabel: `More for ${e.name}`, onclick: (ev) => menu(ev.currentTarget, more) }) : null;
  return el(
    "li",
    {},
    el("span", { className: "name" }, el("b", { textContent: e.name }, e.current ? el("small", { textContent: "Current" }) : null), e.state ? el("span", { className: `is ${e.state}`, textContent: STATE[e.state] }) : null),
    el("span", { className: "do" }, dots, el("button", { type: "button", className: "grey", textContent: e.state === "failed" ? "Try again" : "Open", onclick: () => call("open_environment", { id: e.id }) })),
  );
}
function draw(rows) {
  $("list").replaceChildren(...rows.map((e) => row(e, rows.length > 1)));
}

$("add").addEventListener("click", () => call("environment_dialog", {}));
document.addEventListener("click", (e) => !e.target.closest(".more, .menu") && closeMenu());
document.addEventListener("keydown", (e) => e.key === "Escape" && closeMenu());
window.addEventListener("chatforce:environments", (e) => draw(e.detail));
call("environments").then(draw);
