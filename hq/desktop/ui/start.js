// The start page: the mark while the app looks for an update and opens your server, a form when there is none yet, and
// a way on when it can't be reached. Opening it replaces this page (src-tauri/src/lib.rs).
const $ = (id) => document.getElementById(id);
const call = (name, args) => window.__TAURI_INTERNALS__.invoke(name, args);
const changing = location.search === "?change";
let retry = 0;

function show(id) {
  for (const x of ["opening", "connect", "away"]) $(x).hidden = x !== id;
}

async function boot() {
  clearTimeout(retry);
  // Once per run of the app: coming back to this page is about the server, not about updates.
  const first = !sessionStorage.getItem("booted");
  sessionStorage.setItem("booted", "1");
  const { hq, open } = await call("boot", { first }).catch(() => ({ hq: null, open: false }));
  if (open) return;
  if (!hq) return form();
  $("away-title").textContent = `Can't reach ${hq}`;
  $("retry").disabled = false;
  show("away");
  retry = setTimeout(boot, 5000);
}

function form(address = "") {
  clearTimeout(retry);
  show("connect");
  $("address").value = address;
  $("address").focus();
}
function wrong(text) {
  $("error").textContent = text;
  $("address").setAttribute("aria-invalid", text ? "true" : "false");
}

$("connect").addEventListener("submit", async (e) => {
  e.preventDefault();
  wrong("");
  $("go").disabled = true;
  try {
    await call("connect", { address: $("address").value });
  } catch (text) {
    wrong(String(text));
    $("address").select();
    $("address").focus();
  }
  $("go").disabled = false;
});
$("address").addEventListener("input", () => wrong(""));
$("guide").addEventListener("click", () => call("open_link"));
$("change").addEventListener("click", () => form());
$("retry").addEventListener("click", () => (($("retry").disabled = true), boot()));

window.addEventListener("chatforce:progress", (e) => {
  $("updating").hidden = false;
  $("bar").value = e.detail;
});

if (changing) form();
else boot();
