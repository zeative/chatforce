// One small window for everything that is typed or confirmed about an environment (open_dialog in src-tauri/src/lib.rs).
const $ = (id) => document.getElementById(id);
const call = (name, args) => window.__TAURI_INTERNALS__.invoke(name, args);
const close = () => call("plugin:window|close");
const [what, id] = location.search.slice(1).split("=");
let run = close;

function ask(title, button, action, danger = false) {
  $("title").textContent = title;
  $("go").textContent = button;
  $("go").classList.toggle("danger", danger);
  run = action;
}
function wrong(text) {
  $("error").textContent = text;
  $("address").setAttribute("aria-invalid", text ? "true" : "false");
}

const START = {
  add() {
    ask("Add environment", "Add", () => call("add_environment", { address: $("address").value }).then(close));
    $("address-field").hidden = $("guide").hidden = false;
    $("address").focus();
  },
  async edit() {
    const e = await call("environment", { id });
    if (!e) return close();
    ask("Edit environment", "Save", () => call("save_environment", { id, name: $("name").value }).then(close));
    $("name-field").hidden = $("address-field").hidden = false;
    $("name").value = e.name;
    $("address").value = e.address;
    $("address").readOnly = true;
    $("name").select();
    $("name").focus();
  },
  async remove() {
    const e = await call("environment", { id });
    if (!e) return close();
    ask(`Remove ${e.name}?`, "Remove", () => call("remove_environment", { id }).then(close), true);
    $("go").focus();
  },
  stop() {
    ask("Stop Chatforce on this computer?", "Stop", () => (call("stop_local"), close()), true);
    $("go").focus();
  },
};

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  wrong("");
  $("go").disabled = true;
  document.activeElement?.blur(); // what is being looked for doesn't change on the way
  try {
    await run();
  } catch (text) {
    wrong(String(text));
    $("address").select();
    $("address").focus();
  }
  $("go").disabled = false;
});
$("address").addEventListener("input", () => wrong(""));
$("cancel").addEventListener("click", close);
$("guide").addEventListener("click", () => call("open_link"));
document.addEventListener("keydown", (e) => e.key === "Escape" && close());
(START[what] ?? close)();
