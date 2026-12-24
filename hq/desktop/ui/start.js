// The start page: the mark while your environment opens, and a way on when it doesn't. Opening it replaces this page
// (`boot` in src-tauri/src/lib.rs).
const $ = (id) => document.getElementById(id);
const call = (name, args) => window.__TAURI_INTERNALS__.invoke(name, args);
let line = 0, retry = 0, again = 0;

function show(id) {
  for (const x of ["opening", "away"]) $(x).hidden = x !== id;
}
/** Words only when it takes longer than people wait for without wondering. */
function say(text, now = false) {
  clearTimeout(line);
  $("state").textContent = text;
  if (now) $("state").hidden = false;
  else line = setTimeout(() => ($("state").hidden = false), 3000);
}

async function boot() {
  clearTimeout(retry);
  say("Starting");
  const { open, name, local, why } = await call("boot").catch((e) => ({ open: false, name: "", local: true, why: String(e) }));
  if (open) return;
  $("title").textContent = local ? "Chatforce couldn't start" : `Can't reach ${name}`;
  $("why").textContent = local ? why : "";
  $("retry").disabled = false;
  show("away");
  // A computer elsewhere may be back any moment. This one is tried a few times more: on Windows it can be opened while
  // an update is still putting its files in place.
  if (!local || again++ < 6) retry = setTimeout(boot, 5000);
}

$("list").addEventListener("click", () => call("environments_page"));
$("retry").addEventListener("click", () => {
  again = 0;
  $("retry").disabled = true;
  $("state").hidden = true;
  show("opening");
  boot();
});
window.addEventListener("chatforce:updating", () => say("Updating", true));

boot();
