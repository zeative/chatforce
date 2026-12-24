// Settings: a sidebar of groups (Preferences, Agents, Code, Connections, System) and a page per section made of cards and
// rows. The server describes every section as data, and the web page and the phone app draw that data with one renderer
// each, so both always show the same settings.
//
// Two kinds of change:
//   The web app's own settings (company name, voice engines, password, signed-in devices) are saved right here in
//   STATE_DIR. The agents' settings (providers, models, tools, skills, the team, connections, run limits, services) are
//   written as a request into OUTBOX_DIR/settings/, where the agent server picks them up, checks them against its own
//   allowlist and applies them. It answers in DATA_DIR/agents/_settings.json (the "snapshot"), a summary without any
//   secret value, which also says what this server can do: `can` lists features, `ops` the changes it accepts. The web
//   app forwards only those. An older snapshot (v1) has neither, and gets the fixed list below.
// What there is to add (providers, tools, roles, voice services) is data in catalog.mjs; the web app turns the
// filled-in form into the exact change, so a client never builds one.
// Secret values are never read into a page: the web app lists secret names only. The one exception is server-side:
// Speak and voice typing use a voice service's key to call that service, and the key never leaves this process.
//
// What a client draws, beyond { label, op, args, inputs, confirm, danger, to }:
//   action.title, .submit, .link { label, href }     the form's title, its button, and "Get a key"
//   action.command                                   a dialog with a terminal command to copy, nothing is sent
//   card.button / action { catalog: "providers" }    opens the picker over data.catalogs.providers
//   card.empty                                       one line when the card has no rows
//   note.button                                      the one thing to do about it
//   option.group                                     a heading the option goes under; option.avatar a member's face
//   toggle.actions                                   what else can be done with something that has a switch
import { existsSync, mkdirSync, writeFileSync, statSync, lstatSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { randomUUID, scrypt, scryptSync, randomBytes, randomInt, timingSafeEqual, createHash } from "node:crypto";
import { PROVIDERS, TOOLS, ROLES, SERVICES, brand, fill } from "./catalog.mjs";
import { readText, readJson, replaceFile, parseLines, plainText, cut, clean, isObj, obj, objects as list, str, num, when } from "./files.mjs";

const SECRET_NAME = /^[A-Z][A-Z0-9_]{1,63}$/;
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
// Claude subscription sign-ins belong to Claude Code itself (`claude auth login` in the container), never to the web app.
const CLAUDE_LOGIN = /^CLAUDE(_CODE)?_?(OAUTH|SETUP)/;
const CLAUDE_TOKEN = /^\s*sk-ant-o[ar]t/;
const IN_DOCKER = "docker compose exec chatforce ";
const START_COMMAND = "docker compose up -d";
// How each coding agent is signed in to, and where it comes from. They keep their own accounts; Chatforce never sees them.
const AGENTS = {
  claude: { login: "claude auth login", href: "https://code.claude.com/docs/en/setup" },
  codex: { login: "codex login", href: "https://developers.openai.com/codex/cli" },
  opencode: { login: "opencode auth login", href: "https://opencode.ai/docs" },
  antigravity: { login: "agy login", href: "https://antigravity.google/docs" },
  kiro: { login: "kiro-cli login", href: "https://kiro.dev/docs/cli" },
};
const MAX_SECRET = 16_384;
const LANGUAGES = [["ar", "Arabic"], ["bn", "Bengali"], ["zh", "Chinese"], ["cs", "Czech"], ["da", "Danish"], ["nl", "Dutch"], ["en", "English"], ["tl", "Filipino"], ["fi", "Finnish"], ["fr", "French"], ["de", "German"], ["el", "Greek"], ["he", "Hebrew"], ["hi", "Hindi"], ["hu", "Hungarian"], ["id", "Indonesian"], ["it", "Italian"], ["ja", "Japanese"], ["ko", "Korean"], ["ms", "Malay"], ["no", "Norwegian"], ["fa", "Persian"], ["pl", "Polish"], ["pt", "Portuguese"], ["ro", "Romanian"], ["ru", "Russian"], ["es", "Spanish"], ["sv", "Swedish"], ["ta", "Tamil"], ["th", "Thai"], ["tr", "Turkish"], ["uk", "Ukrainian"], ["ur", "Urdu"], ["vi", "Vietnamese"]];
// What the agent server accepted before it listed its own ops.
const V1_OPS = ["secret.set", "secret.delete", "account.use", "account.order", "account.label", "model.member", "model.project", "runtime.set", "runs.pause", "runs.resume", "content.pause", "content.resume", "voice.set", "service.restart", "service.stop", "service.start", "manager.restart", "servers.check"];
// Ops the web app builds from a form. A client asks for provider.add, never for provider.save.
const BUILT = new Set(["provider.save", "tool.save", "member.save", "skill.save", "skill.import"]);

export { clean };
const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);
const slugOf = (s) => String(s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
const envName = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^([^A-Z])/, "X_$1") || "X";
const originOf = (u) => {
  try {
    return new URL(u).origin;
  } catch {
    return null;
  }
};
class Refused extends Error {}
const refuse = (msg) => {
  throw new Refused(msg);
};

// ---------- forms: from what was typed to clean values ----------
const isEmoji = (e) => typeof e === "string" && e.length <= 24 && /^(?:[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f])+$/u.test(e) && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(e);
const typeOf = (f) => f.type ?? (f.secret ? "secret" : f.multiline ? "multiline" : "text");
// → { plain, secrets }. An input hidden by its `when` is neither checked nor kept. `keys` are the team's keys.
export function readForm(inputs, args, { keys = new Set() } = {}) {
  const plain = {}, secrets = {};
  const by = new Map(inputs.map((f) => [f.key, f]));
  const shown = (f, seen = new Set()) => {
    if (!f?.when) return true;
    if (seen.has(f.key)) return false;
    const on = by.get(f.when.key);
    const v = own(args, f.when.key) ?? on?.value;
    return shown(on, seen.add(f.key)) && (Array.isArray(f.when.is) ? f.when.is.includes(v) : v === f.when.is);
  };
  for (const f of inputs) {
    if (!shown(f)) continue;
    const type = typeOf(f);
    let v = own(args, f.key);
    const empty = () => (f.optional || f.set ? undefined : refuse(`${f.label} is empty.`));
    if (type === "secret") {
      if (v == null || v === "") {
        empty();
        continue;
      }
      secrets[f.key] = secretLine(v, f.label);
      continue;
    }
    if (type === "toggle") {
      plain[f.key] = (v ?? f.value) === true;
      continue;
    }
    if (type === "people") {
      v ??= f.value ?? "all";
      if (v !== "all") {
        if (!Array.isArray(v)) refuse(`${f.label} doesn't fit.`);
        v = [...new Set(v.map(String))].filter((k) => keys.has(k));
        if (!v.length && !f.optional) refuse(`${f.label}: pick at least one.`);
      }
      plain[f.key] = v;
      continue;
    }
    if (type === "list") {
      if (v != null && !Array.isArray(v)) refuse(`${f.label} doesn't fit.`);
      const list = [...new Set((v ?? []).map((x) => String(x).trim()).filter(Boolean))];
      if (f.only && list.some((x) => !f.options?.some((o) => o.value === x))) refuse(`${f.label}: pick from the list.`);
      if (list.length > (f.max ?? 100)) refuse(`${f.label}: ${f.max ?? 100} is the most.`);
      if (list.some((x) => x.length > 200 || /[\u0000-\u001f\u007f]/.test(x))) refuse(`${f.label} doesn't fit.`);
      if (!list.length) empty();
      plain[f.key] = list;
      continue;
    }
    if (type === "pairs") {
      if (v != null && !Array.isArray(v)) refuse(`${f.label} doesn't fit.`);
      const list = (v ?? []).map((x) => ({ name: String(x?.name ?? "").trim(), value: String(x?.value ?? "").trim() })).filter((x) => x.name || x.value);
      if (list.length > 40) refuse(`${f.label}: 40 is the most.`);
      for (const x of list) {
        if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(x.name)) refuse(`${f.label}: “${x.name.slice(0, 40)}” isn't a name.`);
        if (!x.value) refuse(`${f.label}: ${x.name} has no value.`);
        if (/[\r\n\0]/.test(x.value) || x.value.length > MAX_SECRET) refuse(`${f.label}: ${x.name} must be one line.`);
      }
      if (new Set(list.map((x) => x.name.toLowerCase())).size !== list.length) refuse(`${f.label}: the same name is there twice.`);
      if (!list.length) empty();
      plain[f.key] = list;
      continue;
    }
    // text, multiline, select, emoji
    if (v == null || v === "") {
      if (type === "select" && f.options?.some((o) => o.value === "")) plain[f.key] = "";
      else if (type === "select" && f.value != null) plain[f.key] = f.value;
      else {
        empty();
        plain[f.key] = "";
      }
      continue;
    }
    if (typeof v !== "string") refuse(`${f.label} doesn't fit.`);
    v = type === "multiline" ? v.replace(/\r\n?/g, "\n").trim() : v.trim();
    if (!v) {
      empty();
      plain[f.key] = "";
      continue;
    }
    if (type === "select") {
      if (!f.options?.some((o) => o.value === v)) refuse(`${f.label}: pick one from the list.`);
    } else if (type === "emoji") {
      if (!isEmoji(v)) refuse(`${f.label}: use one emoji.`);
    } else {
      if ((type === "multiline" ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/ : /[\u0000-\u001f\u007f]/).test(v)) refuse(`${f.label} doesn't fit.`);
      const max = f.max ?? (type === "multiline" ? 40_000 : 500);
      if (v.length > max) refuse(`${f.label} is too long: ${max} characters at most.`);
      if (f.pattern && !new RegExp(f.pattern).test(v)) refuse(f.error || f.hint || `${f.label} doesn't fit.`);
    }
    plain[f.key] = v;
  }
  return { plain, secrets };
}
function secretLine(v, label = "The value") {
  if (typeof v !== "string") refuse(`${label} doesn't fit.`);
  let x = v.trim();
  // A key that comes as a JSON file (Google Cloud) is the same key on one line.
  if (/^\{[\s\S]*\}$/.test(x) && /[\r\n]/.test(x)) {
    try {
      x = JSON.stringify(JSON.parse(x));
    } catch {}
  }
  if (!x || /[\r\n\0]/.test(x) || x.length > MAX_SECRET) refuse(`${label} must be one line, up to 16 KB.`);
  if (CLAUDE_TOKEN.test(x)) refuse("That's a Claude sign-in, which only Claude Code itself may use. Use an API key.");
  return x;
}
// A command line as a shell would split it: quotes group words, nothing is expanded.
export function splitCommand(line) {
  const out = [];
  let cur = "", quote = null, any = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === "\\" && quote === '"' && /["\\$`]/.test(line[i + 1] ?? "")) cur += line[++i];
      else cur += c;
    } else if (c === '"' || c === "'") (quote = c), (any = true);
    else if (c === "\\" && i + 1 < line.length) cur += line[++i];
    else if (/\s/.test(c)) {
      if (cur || any) out.push(cur);
      (cur = ""), (any = false);
    } else cur += c;
  }
  if (quote) refuse("The command has a quote that isn't closed.");
  if (cur || any) out.push(cur);
  return out;
}

// ---------- calling a voice server the owner named ----------
// The address is the owner's to choose, and a model on their own network is the point, so private addresses are fine.
// Link-local ones aren't: that is where cloud machines keep their credentials.
const linkLocal = (ip) => /^(169\.254\.|0\.|22[4-9]\.|2[3-5]\d\.)/.test(ip) || /^(fe[89ab]|ff|::$|fd00:ec2:)/i.test(ip) || /^::ffff:(169\.254\.|0\.|a9fe:)/i.test(ip);
export async function reachable(address) {
  let u;
  try {
    u = new URL(address);
  } catch {
    return "That address doesn't work.";
  }
  if (!/^https?:$/.test(u.protocol)) return "Start the address with http:// or https://.";
  if (u.username || u.password) return "Leave the name and password out of the address.";
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (/^metadata(\.google\.internal)?$/i.test(host)) return "That address isn't allowed.";
  const ips = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!ips.length) return `${host} can't be found.`;
  return ips.some((x) => linkLocal(x.address)) ? "That address isn't allowed." : null;
}

export function settingsModule(ctx) {
  const { DATA, OUTBOX, STATE, json, members, team, projects, meta, auth, bridgeStatus, spoken, limiter, LOCAL = false } = ctx;
  const loginCommand = (id) => `${LOCAL ? "" : IN_DOCKER}${AGENTS[id].login}`;
  const SNAP = join(DATA, "agents", "_settings.json");
  const SECRET_FILES = [join(DATA, ".config", "chatforce", "secrets.env"), join(DATA, ".config", "zlabs", "secrets.env")];
  const SKILL_DIRS = [...(LOCAL ? [join(DATA, "skills", ".claude", "skills"), join(DATA, "skills", ".claude", "skills-off")] : []), join(DATA, ".claude", "skills"), join(DATA, ".claude", "skills-off"), join(DATA, "workspace", ".claude", "skills")];
  const VOICE = join(DATA, "workspace", "layouts", "voice.json");
  const PROJECT_MODELS = join(DATA, "agents", "project-models.json");
  const HQSET = join(STATE, "settings.json");
  const KEYS = join(STATE, "voice-keys.json"); // keys of the owner's own voice servers, used by this process only
  const SPACES = join(STATE, "workspaces.json");
  const REPORTS = join(STATE, "reports.jsonl"); // AI answers the owner reported, newest last
  const INBOX = join(OUTBOX, "settings");
  const STARTED = new Date().toISOString();

  const read = readJson;
  // The snapshot is large enough to be worth reading once per change.
  let snapCache = { st: "", v: null };
  function snap() {
    let st = "";
    try {
      const s = statSync(SNAP);
      st = `${s.mtimeMs}:${s.size}`;
    } catch {
      return null;
    }
    if (snapCache.st !== st) {
      const v = read(SNAP, null);
      if (isObj(v)) snapCache = { st, v: tidy(v) };
    }
    return snapCache.v;
  }
  // Every list and object the sections walk through is there, and what they show has the type they expect, whatever the
  // file holds.
  const names = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  const texts = (o, ...keys) => (isObj(o) ? { ...o, ...Object.fromEntries(keys.map((k) => [k, str(o[k], 300) || null])) } : null);
  const tested = (t) => (isObj(t) ? { ok: t.ok === true, error: str(t.error, 300) || null } : null);
  function tidy(s) {
    const v2 = Array.isArray(s.ops);
    const rt = obj(s.runtime);
    const company = texts(s.company, "name", "owner", "language", "lead");
    return {
      ...s,
      v2,
      at: when(s.at),
      ops: new Set(v2 ? names(s.ops) : V1_OPS),
      can: new Set(names(s.can)),
      services: Array.isArray(s.services) ? list(s.services).map((x) => ({ ...x, name: str(x.name, 64), status: str(x.status, 20), about: str(x.about, 200) })).filter((x) => x.name) : null,
      noStop: names(s.noStop),
      models: names(s.models),
      jobs: list(s.jobs).map((j) => ({ id: str(j.id, 64), op: str(j.op, 64), target: str(j.target, 64), ok: j.ok === true, message: str(j.message, 500), error: str(j.error, 500), at: when(j.at) })),
      providers: list(s.providers)
        .filter((p) => ID.test(str(p.id)))
        .map((p) => ({ ...p, id: str(p.id), catalog: str(p.catalog, 64) || null, name: str(p.name, 80) || str(p.id), base: str(p.base, 500) || null, env: isObj(p.env) ? Object.fromEntries(Object.entries(p.env).filter(([, v]) => typeof v === "string")) : null, models: list(p.models).filter((m) => typeof m.id === "string").map((m) => ({ id: m.id, label: str(m.label, 120) })), missing: names(p.missing), test: tested(p.test) })),
      tools: isObj(s.tools)
        ? {
            mcp: list(s.tools.mcp)
              .filter((t) => !v2 || ID.test(str(t.id)))
              .map((t) => ({ ...t, id: str(t.id), catalog: str(t.catalog, 64) || null, name: str(t.name, 80) || str(t.id), target: str(t.target, 500), fields: obj(t.fields), missing: names(t.missing), access: Array.isArray(t.access) ? names(t.access) : "all", off: t.off === true, test: tested(t.test) })),
            skills: list(s.tools.skills).filter((k) => !v2 || ID.test(str(k.id))).map((k) => ({ ...k, id: str(k.id), name: str(k.name, 80) || str(k.id), off: k.off === true, own: k.own === true })),
          }
        : null,
      claude: isObj(s.claude) ? { login: ["account", "key"].includes(s.claude.login) ? s.claude.login : null } : null,
      company,
      engine: isObj(s.engine) ? { state: str(s.engine.state, 20) || null, progress: num(s.engine.progress), error: str(s.engine.error, 300) || null } : null,
      agents: list(s.agents)
        .filter((a) => Object.hasOwn(AGENTS, str(a.id)))
        .map((a) => ({ id: a.id, name: str(a.name, 40) || a.id, logo: a.id, state: ["ready", "signed_out", "missing", "checking"].includes(a.state) ? a.state : "missing", version: str(a.version, 40) || null, models: list(a.models).filter((m) => typeof m.id === "string").map((m) => ({ id: m.id, label: str(m.label, 120) || m.id })) })),
      github: isObj(s.github) ? { ...texts(s.github, "account", "scopes"), ok: s.github.ok === true } : null,
      discord: isObj(s.discord) ? texts(s.discord, "state", "server", "bot", "error") : null,
      versions: isObj(s.versions) ? texts(s.versions, "claude", "codex", "bun", "node", "gh") : null,
      host: isObj(s.host) ? { ...Object.fromEntries(["memUsed", "memLimit", "diskUsed", "diskTotal", "uptime"].map((k) => [k, num(s.host[k], 0)])), cpus: num(s.host.cpus, 1), load: num(s.host.load?.[0], 0) } : null,
      servers: list(s.servers).map((x) => ({ ...texts(x, "name", "error", "host", "mcp", "code"), ok: x.ok === true })),
      runtime: { defaults: obj(rt.defaults), set: obj(rt.set) },
      cards: obj(s.cards),
    };
  }
  const snapFresh = (s) => !!s && Date.now() - Date.parse(s.at) < 90_000;
  const may = (s, op) => !!s?.ops.has(op);
  const hq = () => ({ speak: {}, dictation: {}, ...obj(read(HQSET)) });
  function save(file, v) {
    const tmp = join(STATE, `.${randomUUID()}.tmp`);
    writeFileSync(tmp, `${JSON.stringify(v, null, 2)}\n`, { mode: 0o600 });
    replaceFile(tmp, file);
  }
  const saveHq = (v) => save(HQSET, v);

  // ---------- workspaces: named groups of projects ----------
  // The first one ("main") is the company itself and holds every project that isn't filed elsewhere, so a new project
  // always has a home. The agents don't know about workspaces; only the web app and the phone app show them.
  const SPACE_COLORS = ["#5b9cf5", "#2fc46b", "#f25ca2", "#9b7bf7", "#f0b232", "#2bb8c4", "#e5534b"];
  function spaces() {
    const w = read(SPACES, {}) || {};
    return { list: Array.isArray(w.list) ? w.list : [], of: w.of && typeof w.of === "object" ? w.of : {} };
  }
  const workspaces = () => [{ id: "main", name: meta().company, color: "#ff7a2b" }, ...spaces().list];
  function workspaceOf() {
    const { list, of } = spaces();
    const ids = new Set(list.map((x) => x.id));
    return (slug) => (ids.has(own(of, slug)) ? of[slug] : "main");
  }
  function saveSpace(a) {
    const name = String(a.name ?? "").trim().replace(/\s+/g, " ");
    if (!name || name.length > 40) refuse("Give it a name, up to 40 characters.");
    if (workspaces().some((x) => x.id !== a.id && x.name.toLowerCase() === name.toLowerCase())) refuse(`There's already a workspace called ${name}.`);
    if (a.id === "main") return setHq("company", name), "main";
    const w = spaces();
    let x = w.list.find((y) => y.id === a.id);
    if (a.id && !x) refuse("That workspace is gone.");
    if (!x) {
      if (w.list.length >= 30) refuse("30 workspaces is the most.");
      const used = new Set(w.list.map((y) => y.color));
      x = { id: randomUUID().slice(0, 8), color: SPACE_COLORS.find((c) => !used.has(c)) ?? SPACE_COLORS[w.list.length % SPACE_COLORS.length] };
      w.list.push(x);
    }
    x.name = name;
    if (Array.isArray(a.projects)) {
      const pick = new Set(a.projects.map(String));
      for (const p of projects()) {
        if (pick.has(p.slug)) w.of[p.slug] = x.id;
        // Closed projects aren't offered in the list, so leaving one out doesn't move it.
        else if (w.of[p.slug] === x.id && (p.status === "active" || p.status === "paused")) delete w.of[p.slug];
      }
    }
    save(SPACES, w);
    return x.id;
  }
  function deleteSpace(id) {
    const w = spaces();
    if (!w.list.some((x) => x.id === id)) refuse("That workspace is gone.");
    save(SPACES, { list: w.list.filter((x) => x.id !== id), of: Object.fromEntries(Object.entries(w.of).filter(([, v]) => v !== id)) });
  }

  // ---------- secrets: names only ----------
  const lineName = (l) => l.match(/^\s*(?:export\s+)?([A-Za-z0-9_]+)=/)?.[1];
  const secretFile = () => SECRET_FILES.find((f) => existsSync(f)) ?? SECRET_FILES[0];
  const secretLines = () => (readText(secretFile()) ?? "").split("\n");
  const secretNames = () => [...new Set(secretLines().map(lineName).filter(Boolean))];
  // Only for Speak and voice typing, inside this process.
  function secretValue(name) {
    for (const l of secretLines()) if (lineName(l) === name) return l.slice(l.indexOf("=") + 1).trim().replace(/^'(.*)'$/, "$1").replace(/^"(.*)"$/, "$1").replaceAll(`'\\''`, "'");
    return process.env[name] || "";
  }

  // ---------- requests to the agent server ----------
  const pending = new Map(); // id → { op, target, at }
  function sendToAgents(op, args) {
    mkdirSync(INBOX, { recursive: true, mode: 0o2770 });
    const id = randomUUID();
    const tmp = join(INBOX, `.${id}.tmp`);
    writeFileSync(tmp, JSON.stringify({ id, op, args, at: new Date().toISOString() }), { mode: 0o600 });
    replaceFile(tmp, join(INBOX, `${id}.json`));
    pending.set(id, { id, op, target: String(args?.name ?? args?.id ?? args?.key ?? args?.slug ?? args?.field ?? "").slice(0, 64), at: Date.now() });
    return id;
  }
  function jobsView(s) {
    const done = s?.jobs ?? [];
    for (const j of done) pending.delete(j.id);
    for (const [id, p] of pending) if (Date.now() - p.at > 10 * 60_000) pending.delete(id);
    return { pending: [...pending.values()].map((p) => ({ ...p, slow: Date.now() - p.at > 20_000 })), done: done.slice(-12).map((j) => ({ id: j.id, op: j.op, target: j.target, ok: j.ok, ...(j.message ? { message: j.message } : {}), ...(j.error ? { error: j.error } : {}), at: j.at })) };
  }

  // ---------- shared bits ----------
  const pct = (n) => (typeof n === "number" && isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null);
  const bytes = (n) => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)} GB` : n >= 1 << 20 ? `${Math.round(n / (1 << 20))} MB` : `${Math.round(n / 1024)} KB`);
  const dur = (s) => (s >= 86400 ? `${Math.floor(s / 86400)} d ${Math.floor((s % 86400) / 3600)} h` : s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.max(1, Math.floor(s / 60))} min`);
  const since = (iso) => (when(iso) ? dur(Math.max(0, (Date.now() - Date.parse(iso)) / 1000)) : "");
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  // "claude-opus-5-5" → "Opus 5.5", "sonnet" → "Sonnet", "z-ai/glm-5" → "glm-5"
  function claudeName(m) {
    const x = String(m || "").match(/^(?:claude-)?([a-z]+)(?:-(\d+)(?:-(\d+))?)?(?:-\d{8})?$/);
    return x ? cap(x[1]) + (x[2] ? ` ${x[2]}${x[3] && x[3].length < 3 ? `.${x[3]}` : ""}` : "") : null;
  }
  const providerOf = (id) => PROVIDERS.find((x) => x.id === id);
  const toolOf = (id) => TOOLS.find((x) => x.id === id);
  // A thing's own logo: its catalog entry's, else what its name or its host is known by.
  const hostName = (u) => /^https?:/.test(u ?? "") && URL.canParse(u) ? new URL(u).hostname : u;
  const logoOf = (entry, ...texts) => (entry && entry.id !== "custom" ? entry.logo : undefined) ?? texts.map((t) => brand(hostName(t))).find(Boolean);
  // A model as it is picked: its name, whose logo it wears and which provider it runs on.
  function model(ref, s) {
    const slash = String(ref ?? "").indexOf("/");
    const p = slash > 0 ? s?.providers.find((x) => x.id === ref.slice(0, slash)) : null;
    const a = slash > 0 && !p ? s?.agents.find((x) => x.id === ref.slice(0, slash)) : null;
    if (a) return { label: a.models.find((m) => m.id === ref.slice(slash + 1))?.label ?? ref.slice(slash + 1), logo: a.logo, group: a.name };
    if (!p) return { label: claudeName(ref) ?? String(ref ?? ""), logo: brand(ref) ?? "claude", group: "Claude Code" };
    const id = ref.slice(slash + 1);
    return { label: p.models.find((m) => m.id === id)?.label || claudeName(id.split("/").pop()) || id, logo: brand(id) ?? logoOf(providerOf(p.catalog), p.name, p.base), group: p.name };
  }
  // Why a model can't be used right now, or nothing. The agent server runs its default instead.
  function unusable(ref, s) {
    const p = s.providers.find((x) => String(ref).startsWith(`${x.id}/`));
    if (p) return p.missing.length ? "No key" : null;
    const a = s.agents.find((x) => String(ref).startsWith(`${x.id}/`));
    if (a) return a.state === "ready" ? null : a.state === "signed_out" ? "Not signed in" : "Not installed";
    return s.claude && !s.claude.login ? "Not signed in" : null;
  }
  function modelOptions(s, def) {
    const all = s.models.map((m) => {
      const x = model(m, s);
      const why = unusable(m, s);
      return { value: m, label: x.label, ...(x.logo ? { logo: x.logo } : { icon: "server" }), ...(s.providers.length || s.agents.some((a) => a.id !== "claude" && a.models.length) ? { group: x.group } : {}), ...(why ? { off: true, hint: why } : {}) };
    });
    const d = def ? model(def, s) : null;
    return [{ value: "", label: d ? `Default (${d.label})` : "Default", ...(d?.logo ? { logo: d.logo } : {}) }, ...all];
  }
  const activeTeam = () => members().filter((m) => m.agent && !m.merged && !m.gone);
  const teamKeys = () => new Set(activeTeam().map((m) => m.key));
  const startNote = () => (LOCAL ? { kind: "note", tone: "warn", text: "The team is starting" } : { kind: "note", tone: "warn", text: "The agent server isn't running", button: { label: "Start it", title: "Start the agent server", command: START_COMMAND } });
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const danger = (label, op, args, confirm) => ({ label, op, args, danger: true, ...(confirm ? { confirm } : {}) });

  // ---------- the sidebar ----------
  // `local` sections live on each device and are drawn by the client itself. A section with nothing to show is left out.
  const NAV = [
    { heading: "Preferences", hidden: true, items: [["general", "General", "gear"], ["appearance", "Appearance", "paint", { local: true }], ["chat", "Chat", "chat", { local: true }], ["notifications", "Notifications", "bell", { local: true }], ["keybindings", "Keybindings", "keyboard", { local: true }], ["voice", "Voice", "mic"]] },
    { heading: "Agents", items: [["team", "Team", "users"], ["providers", "Providers", "cpu"], ["models", "Models", "sparkle"], ["tools", "Tools", "wrench"], ["runs", "Runs", "play"], ["services", "Services", "clock"]] },
    { heading: "Code", items: [["projects", "Projects", "folder"], ["source-control", "Source control", "branch"]] },
    { heading: "Connections", items: [["connections", "Discord & GitHub", "plug"], ["phone", "Connect a phone", "phone", { only: "web" }], ["desktop", "Desktop app", "monitor", { local: true, only: "web" }], ["environments", "Status", "server"], ["access", "Sharing & access", "lock"], ["secrets", "Secrets", "key"]] },
    { heading: "System", items: [["maintenance", "Maintenance", "tool"], ["about", "About", "info"], ["archive", "Archive", "archive"]] },
  ].map((g) => ({ heading: g.heading, hidden: !!g.hidden, items: g.items.map(([id, title, icon, x]) => ({ id, title, icon, local: !!x?.local, ...(x?.only ? { only: x.only } : {}) })) }));

  // ---------- forms: what a client draws ----------
  // The other way round: which typed values made this environment. A provider is saved as its environment only, so an edit
  // form reads them back from it ("https://{{region}}.example.com" against "https://eu.example.com" is region = eu).
  function unfill(template, env) {
    const out = {};
    const quoted = (t) => t.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
    for (const [k, v] of Object.entries(template)) {
      const at = k.match(/^\{\{(\w+)\}\}$/); // the name itself was picked: which of its options is there?
      if (at) {
        out[at[1]] = Object.keys(env).find((n) => !Object.hasOwn(template, n) && typeof env[n] === "string" && /\$\{/.test(env[n]));
        continue;
      }
      const keys = [...String(v).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
      const got = own(env, k);
      if (!keys.length || typeof got !== "string") continue;
      const m = got.match(new RegExp(`^${String(v).split(/\{\{\w+\}\}/).map(quoted).join("(.*?)")}$`));
      if (m) keys.forEach((x, n) => (out[x] ??= m[n + 1]));
    }
    return out;
  }
  // "Custom" can be added many times, so the agent server gives each one's key a name of its own: ACME_API_KEY for "acme".
  const savedAs = (entry, key, old) => (entry.id === "custom" && old ? `${envName(old.id).slice(0, 50)}_${key.replace(/^CUSTOM_/, "")}` : key);
  // The catalog's inputs, filled in for something that exists (`old`) or empty for a new one.
  function entryInputs(entry, old, known) {
    const f = { ...(old && entry.env ? unfill(entry.env, old.env ?? {}) : {}), ...(own(old, "fields") ?? {}) };
    return entry.inputs.map((x) => {
      const i = { ...x };
      if (typeOf(x) === "secret") i.set = entry.id === "custom" && !old ? false : known.has(savedAs(entry, x.key, old));
      else {
        const v = own(f, x.key) ?? (old ? { name: old.name, base: old.base, url: old.target }[x.key] : undefined);
        if (v !== undefined && v !== null) i.value = v;
      }
      return i;
    });
  }
  function providerInputs(entry, old, known) {
    const inputs = entryInputs(entry, old, known);
    if (old && entry.id !== "custom" && !entry.inputs.some((x) => x.key === "name")) inputs.unshift({ key: "name", label: "Name", value: old.name, max: 40 });
    const suggested = entry.models ?? [];
    const has = inputs.find((x) => x.key === "models");
    const models = has ?? { key: "models", label: "Models", type: "list" };
    models.value = old ? old.models.map((m) => m.id) : suggested.map((m) => m.id);
    const labels = [...suggested, ...(old?.models ?? [])];
    if (suggested.length) models.suggest = suggested.map((m) => m.id);
    if (labels.length) models.options = [...new Map(labels.map((m) => [m.id, { value: m.id, label: m.label || m.id }])).values()];
    if (!has) inputs.push(models);
    return inputs;
  }
  const linkOf = (entry) => (entry.keyUrl ? { link: { label: "Get a key", href: entry.keyUrl } } : {});
  const providerForm = (entry, old, known) => ({
    label: old ? "Edit" : entry.name,
    title: old ? `Edit ${old.name}` : entry.id === "custom" ? "Add a provider" : `Add ${entry.name}`,
    submit: old ? "Save" : "Add",
    op: old ? "provider.edit" : "provider.add",
    args: old ? { id: old.id } : { catalog: entry.id },
    inputs: providerInputs(entry, old, known),
    ...linkOf(entry),
  });
  const accessInput = (value) => ({ key: "access", label: "Who can use it", type: "people", value });
  const toolForm = (entry, old, known) => ({
    label: old ? "Edit" : entry.name,
    title: old ? `Edit ${old.name}` : entry.id === "custom" ? "Add a tool" : `Add ${entry.name}`,
    submit: old ? "Save" : "Add",
    op: old ? "tool.edit" : "tool.add",
    args: old ? { id: old.id } : { catalog: entry.id },
    inputs: old ? entryInputs(entry, old, known) : [...entryInputs(entry, old, known), accessInput("all")],
    ...linkOf(entry),
  });
  // One member's form: a role to hire, someone on the team, or an empty one.
  function memberInputs(s, x = {}) {
    const open = (s.tools?.mcp ?? []).filter((t) => t.access !== "all");
    const mine = Array.isArray(x.tools) ? x.tools.filter((id) => open.some((t) => t.id === id)) : open.filter((t) => x.key && t.access.includes(x.key)).map((t) => t.id);
    return [
      { key: "name", label: "Name", max: 40, pattern: "^[^@#:`<>*_]+$", error: "A name can't have @ # : ` < > * or _ in it.", value: x.name ?? "" },
      { key: "emoji", label: "Emoji", type: "emoji", optional: true, value: x.emoji ?? "" },
      { key: "role", label: "Role", type: "multiline", max: 500, value: x.role ?? "" },
      { key: "instructions", label: "Instructions", type: "multiline", optional: true, value: x.instructions ?? "" },
      { key: "model", label: "Model", type: "select", optional: true, value: s.models.includes(x.model) ? x.model : "", options: modelOptions(s, s.runtime.set.defaultModel || s.runtime.defaults.defaultModel) },
      ...(open.length ? [{ key: "tools", label: "Tools", type: "list", optional: true, value: mine, suggest: open.map((t) => t.id), options: open.map((t) => ({ value: t.id, label: t.name, logo: logoOf(toolOf(t.catalog), t.name, t.target) ?? "mcp" })), only: true }] : []),
      { key: "heavy", label: "Reserve more memory", type: "toggle", value: !!x.heavy },
    ];
  }
  const memberForm = (s, x, label) => ({ label, title: x.key ? `Edit ${x.name}` : x.name ? `Hire ${x.name}` : "Hire someone", submit: x.key ? "Save" : "Hire", op: x.key ? "member.edit" : "member.add", args: x.key ? { key: x.key } : {}, inputs: memberInputs(s, x) });
  function memberEdit(s, m) {
    const x = own(team(), m.key) ?? {};
    return memberForm(s, { ...x, key: m.key, name: m.name, emoji: m.emoji, role: String(x.role ?? ""), instructions: String(x.instructions ?? "") }, "Edit");
  }
  // A skill written or imported in the web app, read back from its SKILL.md. Never through a link that leaves the
  // agents' home.
  function readSkill(id) {
    for (const dir of SKILL_DIRS) {
      const f = join(dir, id, "SKILL.md");
      try {
        const root = realpathSync(DATA);
        if (!realpathSync(f).startsWith(root + sep) || !lstatSync(f).isFile() || lstatSync(f).size > 200_000) continue;
        const text = plainText(readText(f) ?? "").replace(/\r\n/g, "\n");
        const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
        const field = (k) => {
          const v = m?.[1].match(new RegExp(`^${k}:[ \\t]*(.*)$`, "m"))?.[1].trim() ?? "";
          if (/^".*"$/.test(v)) return plainText(JSON.parse(v));
          return /^'.*'$/.test(v) ? v.slice(1, -1).replaceAll("''", "'") : v;
        };
        return { name: field("name") || id, about: field("description"), body: (m ? m[2] : text).trim() };
      } catch {}
    }
    return null;
  }
  const SKILL_INPUTS = (x = {}) => [
    { key: "name", label: "Name", max: 60, placeholder: "release-notes", value: x.name ?? "" },
    { key: "about", label: "When to use it", max: 1000, placeholder: "Use when writing release notes", value: x.about ?? "" },
    { key: "body", label: "Instructions", type: "multiline", value: x.body ?? "" },
  ];
  const GITHUB_FOLDER = "^https://github\\.com/[\\w.-]+/[\\w.-]+(/(tree|blob)/[^\\s?#]+)?/?$";
  const skillAddInputs = () => {
    const from = (x, is) => ({ ...x, when: { key: "from", is } });
    return [
      { key: "from", label: "From", type: "select", value: "write", options: [{ value: "write", label: "Write it here", icon: "pencil" }, { value: "github", label: "GitHub link", logo: "github" }] },
      ...SKILL_INPUTS().map((x) => from(x, "write")),
      from({ key: "url", label: "GitHub link", max: 300, placeholder: "https://github.com/owner/repo", pattern: GITHUB_FOLDER, error: "Paste a link to a GitHub repository or one of its folders." }, "github"),
    ];
  };
  const DISCORD_INPUTS = [
    { key: "token", label: "Bot token", type: "secret" },
    { key: "guild", label: "Server ID", placeholder: "1234567890123456789", pattern: "^\\d{15,25}$", error: "A server ID is a long number: right-click the server in Discord, then Copy Server ID." },
  ];
  const GITHUB_INPUTS = [{ key: "token", label: "Personal access token", type: "secret" }];

  // What can be added, for the pickers.
  function catalogs(s) {
    if (!s) return {};
    const known = new Set(secretNames());
    const grouped = (entries, item) => {
      const by = new Map();
      for (const e of [...entries].sort((a, b) => (a.id === "custom") - (b.id === "custom"))) {
        const g = e.group ?? "";
        if (!by.has(g)) by.set(g, []);
        by.get(g).push(item(e));
      }
      return [...by].map(([title, items]) => ({ title, items }));
    };
    const out = {};
    if (may(s, "provider.save"))
      out.providers = {
        title: "Add a provider",
        groups: grouped(PROVIDERS, (e) => {
          const old = e.id === "custom" ? null : s.providers.find((p) => p.catalog === e.id);
          return { id: e.id, label: e.name, ...(e.logo ? { logo: e.logo } : { icon: "plus" }), ...(old ? { added: true } : {}), action: providerForm(e, old, known) };
        }),
      };
    if (may(s, "tool.save") && s.tools)
      out.tools = {
        title: "Add a tool",
        groups: grouped(TOOLS, (e) => {
          const old = e.id === "custom" ? null : s.tools.mcp.find((t) => t.catalog === e.id);
          return { id: e.id, label: e.name, ...(e.logo && e.id !== "custom" ? { logo: e.logo } : { icon: "plus" }), ...(old ? { added: true } : {}), action: old ? toolEdit(e, old, known) : toolForm(e, null, known) };
        }),
      };
    if (may(s, "member.save")) {
      const on = (name) => activeTeam().find((m) => m.name.toLowerCase() === name.toLowerCase());
      out.roles = {
        title: "Hire",
        groups: [...grouped(ROLES.filter((r) => r.id !== "custom"), (r) => ({ id: r.id, label: r.name, emoji: r.emoji, ...(on(r.name) ? { added: true, action: memberEdit(s, on(r.name)) } : { action: memberForm(s, { name: r.name, emoji: r.emoji, role: r.role, instructions: r.instructions, heavy: r.heavy }, r.name) }) })), { title: "Custom", items: [{ id: "custom", label: "Custom", icon: "plus", action: memberForm(s, {}, "Custom") }] }],
      };
    }
    if (may(s, "secret.set")) out.services = { title: "Add a voice service", groups: [{ title: "", items: SERVICES.map((x) => ({ id: x.id, label: x.name, logo: x.logo, ...(known.has(x.secret) ? { added: true } : {}), action: keyForm(x.name, x.secret, known.has(x.secret), x.keyUrl) })) }] };
    return out;
  }
  // Editing a tool that has nothing to fill in is choosing who uses it.
  const toolEdit = (e, old, known) => (e.inputs.length ? toolForm(e, old, known) : { label: "Access", title: old.name, op: "tool.access", args: { id: old.id }, inputs: [accessInput(old.access)] });
  const keyForm = (name, secret, has, href) => ({ label: has ? "Replace key" : "Add key", title: name, op: "secret.set", args: { name: secret }, inputs: [{ key: "value", label: "API key", type: "secret" }], ...(href ? { link: { label: "Get a key", href } } : {}) });

  // ---------- sections ----------
  function general(s) {
    const h = hq();
    const m = meta();
    return [
      {
        title: "Your company",
        rows: [
          { kind: "text", id: "company", label: "Company name", value: h.company ?? "", placeholder: m.company, op: "hq.set", args: { field: "company" }, max: 40 },
          { kind: "text", id: "owner", label: "Your name", value: h.owner ?? "", placeholder: m.owner, op: "hq.set", args: { field: "owner" }, max: 40 },
        ],
      },
      {
        title: "At a glance",
        rows: [
          { kind: "info", label: "Team", value: plural(activeTeam().length, "agent") },
          { kind: "info", label: "Active projects", value: String(projects().filter((p) => p.status === "active").length) },
          { kind: "info", label: "Agent server", value: snapFresh(s) ? "Connected" : s?.at ? `Last heard ${since(s.at)} ago` : "Not running", tone: snapFresh(s) ? "ok" : "warn" },
        ],
      },
    ];
  }

  const ELEVEN_MODELS = ["eleven_flash_v2_5", "eleven_turbo_v2_5", "eleven_multilingual_v2", "eleven_v3", "eleven_v4_turbo", "eleven_v4"];
  const OPENAI_TTS = ["gpt-4o-mini-tts", "tts-1", "tts-1-hd"];
  const languageOptions = (first = [], now) => [...first, ...LANGUAGES.map(([value, label]) => ({ value, label })), ...(now && now !== "auto" && !LANGUAGES.some(([v]) => v === now) ? [{ value: now, label: now }] : [])];
  // The owner's own voice server (Groq, Kokoro, a Whisper on the same network): address, key and model in one form.
  const VOICE_SERVER = {
    speak: (c = {}, has) => [
      { key: "base", label: "Base URL", max: 300, placeholder: "http://kokoro:8880/v1", pattern: "^https?://[^\\s/]+", error: "Start with http:// or https://.", value: c.base ?? "" },
      { key: "key", label: "API key", type: "secret", optional: true, set: has },
      { key: "model", label: "Model", max: 120, placeholder: "kokoro", value: c.model ?? "" },
      { key: "voice", label: "Voice", max: 120, placeholder: "alloy", optional: true, value: c.voice ?? "" },
    ],
    dictation: (c = {}, has) => [
      { key: "base", label: "Base URL", max: 300, placeholder: "https://api.groq.com/openai/v1", pattern: "^https?://[^\\s/]+", error: "Start with http:// or https://.", value: c.base ?? "" },
      { key: "key", label: "API key", type: "secret", optional: true, set: has },
      { key: "model", label: "Model", max: 120, placeholder: "whisper-large-v3-turbo", value: c.model ?? "" },
    ],
  };
  const voiceKeys = () => read(KEYS, {}) || {};
  function voiceServerRow(use) {
    const c = hq()[use].custom;
    const host = c?.base ? originOf(c.base)?.replace(/^https?:\/\//, "") : null;
    return {
      kind: "item",
      id: `${use}.custom`,
      logo: brand(c?.base),
      icon: "server",
      label: "Voice server",
      detail: host ? `${host} · ${c.model}` : "Not set up",
      status: host ? "ok" : "off",
      actions: [{ label: host ? "Edit" : "Set up", title: "Voice server", op: "hq.voice.server", args: { for: use }, inputs: VOICE_SERVER[use](c, !!voiceKeys()[use]) }],
    };
  }
  function voice(s) {
    const h = hq();
    const v = may(s, "voice.set") ? voiceCfg() : null;
    const known = new Set(secretNames());
    const hasEleven = known.has("ELEVENLABS_API_KEY"), hasOpenai = known.has("OPENAI_API_KEY");
    const noKey = (has) => (has ? "" : "No key");
    const engines = (eleven) => [
      { value: "device", label: "This device", icon: "monitor" },
      { value: "elevenlabs", logo: "elevenlabs", label: eleven, hint: noKey(hasEleven), off: !hasEleven },
      { value: "openai", logo: "openai", label: "OpenAI", hint: noKey(hasOpenai), off: !hasOpenai },
      { value: "custom", icon: "server", label: "OpenAI-compatible" },
    ];
    const speakEngine = h.speak.engine || "device";
    const dictEngine = h.dictation.engine || "device";
    const addKey = (!hasEleven || !hasOpenai) && may(s, "secret.set") ? { kind: "link", label: "Add a voice service", to: "providers" } : null;
    const cards = [
      {
        title: "Speak Message",
        rows: [
          { kind: "select", id: "speak.engine", label: "Engine", value: speakEngine, options: engines("ElevenLabs"), op: "hq.set", args: { field: "speak.engine" } },
          speakEngine === "elevenlabs" ? { kind: "select", id: "speak.model", label: "ElevenLabs model", value: h.speak.model || "eleven_flash_v2_5", options: ELEVEN_MODELS.map((x) => ({ value: x, label: x.replace(/^eleven_/, "").replaceAll("_", " ") })), op: "hq.set", args: { field: "speak.model" } } : null,
          speakEngine === "openai" ? { kind: "select", id: "speak.openaiModel", label: "OpenAI model", value: h.speak.openaiModel || "gpt-4o-mini-tts", options: OPENAI_TTS.map((x) => ({ value: x, label: x })), op: "hq.set", args: { field: "speak.openaiModel" } } : null,
          speakEngine === "custom" ? voiceServerRow("speak") : null,
          { kind: "number", id: "speak.rate", label: "Speed", value: h.speak.rate ?? 1, min: 0.7, max: 1.5, step: 0.05, unit: "×", def: 1, op: "hq.set", args: { field: "speak.rate" } },
          { kind: "button", label: "Hear a sample", button: "Play", client: "speak-sample" },
        ].filter(Boolean),
      },
      {
        title: "Voice typing",
        rows: [
          { kind: "select", id: "dictation.engine", label: "Engine", value: dictEngine, options: engines("ElevenLabs Scribe"), op: "hq.set", args: { field: "dictation.engine" } },
          dictEngine === "custom" ? voiceServerRow("dictation") : null,
          { kind: "select", id: "dictation.lang", label: "Language", value: h.dictation.lang || "auto", options: languageOptions([{ value: "auto", label: "Detect" }], h.dictation.lang), op: "hq.set", args: { field: "dictation.lang" } },
          addKey,
        ].filter(Boolean),
      },
    ];
    if (!v) return cards;
    // The agents' own voice (voice notes, the meeting room), on a server that has one.
    const order = v.sttOrder.length ? v.sttOrder : ["elevenlabs", "qwen", "openai"];
    const STT = { elevenlabs: "ElevenLabs Scribe", qwen: "Qwen ASR", openai: "OpenAI" };
    const STT_KEY = { elevenlabs: "ELEVENLABS_API_KEY", qwen: "QWEN_API_KEY", openai: "OPENAI_API_KEY" };
    cards.push({
      title: "Voice notes",
      rows: [{ kind: "order", id: "sttOrder", label: "Transcribe with", items: [...order, ...Object.keys(STT).filter((k) => !order.includes(k))].map((k) => ({ value: k, label: own(STT, k) ?? k, logo: k, on: order.includes(k), hint: known.has(own(STT_KEY, k)) ? "" : "No key" })), op: "voice.set", args: { field: "sttOrder" }, agents: true }],
    });
    const speakers = members().filter((m) => own(v.voices, m.key) != null || own(v.openai.voices, m.key) != null);
    const provider = v.provider || v.ttsProvider || "elevenlabs";
    cards.push({
      title: "Meeting room",
      rows: [
        { kind: "select", id: "provider", label: "Voice engine", value: provider, options: [{ value: "elevenlabs", logo: "elevenlabs", label: "ElevenLabs", hint: noKey(hasEleven) }, { value: "openai", logo: "openai", label: "OpenAI Realtime", hint: noKey(hasOpenai) }], op: "voice.set", args: { field: "provider" }, agents: true },
        provider === "elevenlabs" ? { kind: "select", id: "ttsModel", label: "Voice model", value: v.ttsModel || "eleven_v4", options: [...new Set([v.ttsModel, ...ELEVEN_MODELS].filter(Boolean))].map((x) => ({ value: x, label: x.replace(/^eleven_/, "").replaceAll("_", " ") })), op: "voice.set", args: { field: "ttsModel" }, agents: true } : null,
        provider === "elevenlabs" ? { kind: "number", id: "tempo", label: "Tempo", value: v.tempo ?? 1, min: 0.8, max: 1.6, step: 0.05, unit: "×", def: 1, op: "voice.set", args: { field: "tempo" }, agents: true } : null,
        provider === "openai" ? { kind: "select", id: "openai.ttsModel", label: "Voice model", value: v.openai?.ttsModel || "gpt-4o-mini-tts", options: [...new Set([v.openai?.ttsModel, ...OPENAI_TTS].filter(Boolean))].map((x) => ({ value: x, label: x })), op: "voice.set", args: { field: "openai.ttsModel" }, agents: true } : null,
        provider === "openai" ? { kind: "number", id: "openai.speed", label: "Speed", value: v.openai?.speed ?? 1, min: 0.5, max: 2, step: 0.05, unit: "×", def: 1, op: "voice.set", args: { field: "openai.speed" }, agents: true } : null,
        provider === "openai" ? { kind: "text", id: "openai.instructions", label: "How they speak", value: v.openai?.instructions ?? "", multiline: true, max: 2000, op: "voice.set", args: { field: "openai.instructions" }, agents: true } : null,
        { kind: "number", id: "silenceMs", label: "Pause before they answer", value: v.silenceMs ?? 1000, min: 300, max: 3000, step: 100, unit: "ms", def: 1000, op: "voice.set", args: { field: "silenceMs" }, agents: true },
        { kind: "select", id: "sttLanguage", label: "Your language", value: v.sttLanguage || "en", options: languageOptions([], v.sttLanguage), op: "voice.set", args: { field: "sttLanguage" }, agents: true },
        { kind: "text", id: "sttKeyterms", label: "Words to hear right", value: v.sttKeyterms.join(", "), multiline: true, max: 4000, list: true, op: "voice.set", args: { field: "sttKeyterms" }, agents: true },
      ].filter(Boolean),
    });
    const voices = provider === "openai" ? v.openai.voices : v.voices;
    cards.push({
      title: "Voices",
      rows: speakers.map((m) => ({
        kind: "voice",
        id: `voice.${m.key}`,
        avatar: m.key,
        label: m.name,
        hint: provider === "openai" ? "" : str(own(v._voiceNames, m.key), 80).replace(/\s*\(.*\)$/, ""),
        value: str(own(voices, m.key), 80),
        engine: provider,
        options: provider === "openai" ? ["alloy", "ash", "ballad", "cedar", "coral", "echo", "fable", "marin", "nova", "onyx", "sage", "shimmer", "verse"].map((x) => ({ value: x, label: cap(x) })) : null,
        op: "voice.set",
        args: { field: `${provider === "openai" ? "openai.voices" : "voices"}.${m.key}` },
        agents: true,
      })),
    });
    return cards;
  }

  // ---------- the team ----------
  function teamSection(s) {
    if (!may(s, "member.save")) return [];
    const lead = s.company?.lead ?? meta().lead;
    const all = activeTeam().sort((a, b) => (b.key === lead) - (a.key === lead));
    const gone = members().filter((m) => m.gone && !m.merged);
    const def = s.runtime.set.defaultModel || s.runtime.defaults.defaultModel;
    const company = may(s, "company.set") && all.length > 0;
    return [
      company
        ? {
            title: "Company",
            rows: [
              { kind: "select", id: "lead", label: "Lead", value: lead ?? "", options: all.map((m) => ({ value: m.key, label: m.name, avatar: m.key })), op: "company.set", args: { field: "lead" }, agents: true },
              { kind: "select", id: "language", label: "The team writes in", value: s.company?.language || "English", options: [...new Set([...LANGUAGES.map(([, n]) => n), s.company?.language || "English"])].map((n) => ({ value: n, label: n })), op: "company.set", args: { field: "language" }, agents: true },
            ],
          }
        : null,
      {
        title: "Members",
        count: all.length || undefined,
        button: { label: "Hire", catalog: "roles" },
        empty: "Nobody yet",
        rows: all.map((m) => {
          const mine = model(m.model && !unusable(m.model, s) ? m.model : def, s);
          return {
            kind: "item",
            id: `member.${m.key}`,
            avatar: m.key,
            label: m.name,
            badge: m.key === lead ? "Lead" : null,
            value: mine.label,
            valueLogo: mine.logo,
            actions: [memberEdit(s, m), m.key !== lead && may(s, "member.remove") ? danger("Remove", "member.remove", { key: m.key }, `Remove ${m.name} from the team? Their history stays, and you can bring them back.`) : null].filter(Boolean),
            agents: true,
          };
        }),
      },
      gone.length && may(s, "member.restore") ? { title: "Removed", rows: gone.map((m) => ({ kind: "item", id: `gone.${m.key}`, avatar: m.key, label: m.name, status: "off", actions: [{ label: "Restore", op: "member.restore", args: { key: m.key } }], agents: true })) } : null,
    ].filter(Boolean);
  }

  // ---------- providers ----------
  const testRow = (x) => (x.missing.length ? { detail: "No key", status: "warn" } : x.test && !x.test.ok ? { detail: cut(x.test.error || "The last test failed", 200), status: "bad" } : { detail: null, status: "ok" });
  function claudeRow(s, known) {
    const row = { kind: "item", id: "claude", logo: "claude", label: "Claude Code" };
    if (!s.claude) return { ...row, status: "ok" };
    const keyed = known.has("ANTHROPIC_API_KEY");
    const key = (label) => ({ label, title: "Claude Code", op: "secret.set", args: { name: "ANTHROPIC_API_KEY" }, inputs: [{ key: "value", label: "Anthropic API key", type: "secret", placeholder: "sk-ant-api03-…" }], link: { label: "Get a key", href: "https://platform.claude.com/settings/keys" } });
    const signIn = { label: "Sign in", title: "Sign in to Claude Code", command: loginCommand("claude") };
    if (s.claude.login === "account") return { ...row, detail: "Signed in", status: "ok", actions: [] };
    if (s.claude.login === "key") return { ...row, detail: "API key", status: "ok", actions: [key("Replace key"), signIn, keyed ? danger("Remove key", "secret.delete", { name: "ANTHROPIC_API_KEY" }, "Remove the Anthropic API key? Agents on Claude stop until you sign in or add a key.") : null].filter(Boolean) };
    return { ...row, detail: "Not signed in", status: "warn", actions: [signIn, key("Use an API key")] };
  }
  // The other coding agents. One that isn't there is only worth a row where it can be installed.
  function agentRows(s) {
    const looks = { ready: (a) => ({ detail: plural(a.models.length, "model"), status: "ok" }), signed_out: () => ({ detail: "Not signed in", status: "warn" }), checking: () => ({ detail: "Checking", status: "off" }), missing: () => ({ detail: "Not installed", status: "off" }) };
    const does = { signed_out: (a) => [{ label: "Sign in", title: `Sign in to ${a.name}`, command: loginCommand(a.id) }], missing: (a) => [{ label: "Install", href: AGENTS[a.id].href }] };
    return s.agents
      .filter((a) => a.id !== "claude" && (LOCAL || a.state !== "missing"))
      .map((a) => ({ kind: "item", id: `agent.${a.id}`, logo: a.logo, label: a.name, agents: true, ...looks[a.state](a), actions: does[a.state]?.(a) ?? [] }));
  }
  // Keys of AI services that aren't a model provider here, by the name the service is known under.
  const AI = { openai: "OpenAI", elevenlabs: "ElevenLabs", qwen: "Qwen", cohere: "Cohere", context7: "Context7", kimi: "Kimi", alibaba: "Alibaba Model Studio", anthropic: "Anthropic API", claude: "Anthropic API" };
  function serviceRows(s, known) {
    const rows = SERVICES.filter((x) => known.has(x.secret)).map((x) => [x.name, x.secret, x.logo, x.keyUrl]);
    if (!s.v2)
      for (const n of known) {
        const b = brand(n);
        if (own(AI, b) && !CLAUDE_LOGIN.test(n) && !rows.some((r) => r[1] === n) && /(KEY|TOKEN)$/.test(n)) rows.push([AI[b], n, b]);
      }
    return rows.map(([label, name, logo, href]) => ({
      kind: "item",
      id: `key.${name}`,
      icon: "key",
      logo,
      label,
      status: "ok",
      actions: [keyForm(label, name, true, href), danger("Remove", "secret.delete", { name }, `Remove the ${label} key? Whatever uses it stops working.`)],
      agents: true,
    }));
  }
  function providers(s) {
    if (!s) return [startNote()];
    const known = new Set(secretNames());
    const add = may(s, "provider.save");
    const cards = [
      {
        title: "Model providers",
        ...(add ? { button: { label: "Add provider", catalog: "providers" } } : {}),
        rows: [
          claudeRow(s, known),
          ...agentRows(s),
          ...s.providers.map((p) => {
            const entry = providerOf(p.catalog) ?? providerOf("custom");
            const t = testRow(p);
            const edit = providerForm(entry, p, known);
            return {
              kind: "item",
              id: `provider.${p.id}`,
              logo: logoOf(providerOf(p.catalog), p.name, p.base),
              icon: "server",
              label: p.name,
              detail: t.detail ?? plural(p.models.length, "model"),
              status: t.status,
              actions: [...(p.missing.length ? [{ ...edit, label: "Add key" }] : [may(s, "provider.test") ? { label: "Test", op: "provider.test", args: { id: p.id } } : null, edit]), may(s, "provider.delete") ? danger("Remove", "provider.delete", { id: p.id }, `Remove ${p.name}? Members on its models go back to the default.`) : null].filter(Boolean),
              agents: true,
            };
          }),
        ],
      },
    ];
    const services = serviceRows(s, known);
    if (may(s, "secret.set")) cards.push({ title: s.v2 ? "Voice services" : "Other AI services", button: { label: "Add service", catalog: "services" }, empty: "None yet", rows: services });
    if (!s.v2 && s.versions)
      cards.push({
        title: "Command-line tools",
        rows: [
          { kind: "info", logo: "claude", label: "Claude Code", value: s.versions.claude || "Not found", tone: s.versions.claude ? null : "bad", mono: true },
          { kind: "info", logo: "codex", label: "Codex", value: s.versions.codex || "Not installed", mono: !!s.versions.codex },
        ],
      });
    return cards;
  }

  function models(s) {
    if (!s?.models.length) return [];
    const d = s.runtime.defaults, set = s.runtime.set;
    const main = set.defaultModel || d.defaultModel;
    return [
      may(s, "runtime.set")
        ? {
            title: "Defaults",
            rows: [
              { kind: "select", id: "defaultModel", label: "Default model", value: set.defaultModel || "", options: modelOptions(s, d.defaultModel), op: "runtime.set", args: { field: "defaultModel" }, empty: null, agents: true },
              { kind: "select", id: "lightModel", label: "Light runs", value: set.lightModel || "", options: modelOptions(s, d.lightModel), op: "runtime.set", args: { field: "lightModel" }, empty: null, agents: true },
            ],
          }
        : null,
      may(s, "model.member") ? { title: "Per member", rows: activeTeam().map((m) => ({ kind: "select", id: `member.${m.key}`, avatar: m.key, label: m.name, ...(m.model && unusable(m.model, s) ? { detail: `Runs on ${model(main, s).label}` } : {}), value: m.model || "", options: modelOptions(s, main), op: "model.member", args: { key: m.key }, valueKey: "model", empty: null, agents: true })) } : null,
      may(s, "model.project") && projects().some((p) => p.status === "active") ? { title: "Per project", rows: [{ kind: "link", label: "Set models per project", to: "projects" }] } : null,
      may(s, "provider.save") && !s.providers.length ? { title: "More models", rows: [{ kind: "link", label: "Add a provider", to: "providers" }] } : null,
    ].filter((c) => c?.rows.length);
  }

  function runs(s) {
    if (!s) return [];
    const d = s.runtime.defaults, set = s.runtime.set;
    const num = (field, label, min, max, unit) => (typeof (set[field] ?? d[field]) === "number" ? { kind: "number", id: field, label, value: set[field] ?? d[field], def: d[field], min, max, step: 1, unit, op: "runtime.set", args: { field }, agents: true } : null);
    return [
      {
        title: "Brakes",
        rows: [
          may(s, s.paused ? "runs.resume" : "runs.pause") ? { kind: "toggle", id: "paused", label: "Pause new runs", value: !!s.paused, op: s.paused ? "runs.resume" : "runs.pause", args: {}, danger: true, agents: true } : null,
          typeof s.contentPaused === "boolean" && may(s, "content.pause") ? { kind: "toggle", id: "contentPaused", label: "Pause automatic content", value: s.contentPaused, op: s.contentPaused ? "content.resume" : "content.pause", args: {}, agents: true } : null,
        ].filter(Boolean),
      },
      {
        title: "Limits",
        rows: may(s, "runtime.set") ? [
          typeof d.access === "string" ? { kind: "select", id: "access", label: "Permissions", value: set.access || d.access, options: [{ value: "auto", label: "Auto" }, { value: "ask", label: "Ask first" }, { value: "full", label: "Full access" }], op: "runtime.set", args: { field: "access" }, agents: true } : null,
          num("maxParallel", "Runs at once", 1, 10, ""), num("runTimeoutMin", "Longest run", 10, 240, "min"), num("maxLoad", "Wait when load is over", 2, 64, ""), num("minFreeMb", "Memory to keep free", 256, 8192, "MB"), num("taskWakes", "Wake-ups per loose task", 1, 200, ""), num("projectWakes", "Wake-ups per project", 10, 1000, "")].filter(Boolean) : [],
      },
    ].filter((c) => c.rows.length);
  }

  // ---------- tools and skills ----------
  function toolsSection(s) {
    if (!s?.tools) return [];
    const known = new Set(secretNames());
    if (!s.v2 || !(may(s, "tool.save") || may(s, "skill.save"))) return toolsV1(s);
    const name = new Map(members().map((m) => [m.key, m.name]));
    const who = (a) => {
      if (a === "all") return "Everyone";
      const list = a.filter((k) => name.has(k)).map((k) => name.get(k));
      return !list.length ? "Nobody" : list.length > 3 ? `${list.slice(0, 2).join(", ")} and ${list.length - 2} more` : list.join(", ");
    };
    return [
      {
        title: "Connected tools",
        ...(may(s, "tool.save") ? { button: { label: "Add tool", catalog: "tools" } } : {}),
        empty: "None yet",
        rows: s.tools.mcp.map((t) => {
          const entry = toolOf(t.catalog) ?? toolOf("custom");
          const st = testRow(t);
          // One written into .mcp.json by hand has no form to go back to: saving a half-known one would drop its headers.
          const formed = toolOf(t.catalog) || own(t.fields, "url") || own(t.fields, "command");
          const edit = formed && entry.inputs.length ? toolForm(entry, t, known) : null;
          return {
            kind: "toggle",
            id: `tool.${t.id}`,
            logo: logoOf(toolOf(t.catalog), t.name, t.target) ?? "mcp",
            label: t.name,
            detail: [st.detail, who(t.access)].filter(Boolean).join(" · "),
            status: t.off ? "off" : st.status,
            value: !t.off,
            op: "tool.toggle",
            args: { id: t.id },
            valueKey: "on",
            actions: [
              t.missing.length && edit ? { ...edit, label: "Add key" } : null,
              may(s, "tool.test") && !t.missing.length ? { label: "Test", op: "tool.test", args: { id: t.id } } : null,
              edit && !t.missing.length ? edit : null,
              may(s, "tool.access") ? { label: "Access", title: t.name, op: "tool.access", args: { id: t.id }, inputs: [accessInput(t.access)] } : null,
              may(s, "tool.delete") ? danger("Remove", "tool.delete", { id: t.id }, `Remove ${t.name}? Whoever uses it loses it.`) : null,
            ].filter(Boolean),
            agents: true,
          };
        }),
      },
      {
        title: "Skills",
        ...(may(s, "skill.save") ? { button: { label: "Add skill", title: "Add a skill", submit: "Add", op: "skill.add", args: {}, inputs: skillAddInputs() } } : {}),
        search: true,
        empty: "None yet",
        rows: s.tools.skills.map((k) => {
          const mine = k.own ? readSkill(k.id) : null;
          return {
            kind: "toggle",
            id: `skill.${k.id}`,
            icon: "book",
            label: String(k.name ?? k.id),
            value: !k.off,
            op: "skill.toggle",
            args: { id: k.id },
            valueKey: "on",
            actions: k.own ? [mine ? { label: "Edit", title: `Edit ${k.name}`, op: "skill.edit", args: { id: k.id }, inputs: SKILL_INPUTS(mine) } : null, may(s, "skill.delete") ? danger("Delete", "skill.delete", { id: k.id }, `Delete ${k.name}?`) : null].filter(Boolean) : [],
            agents: true,
          };
        }),
      },
    ];
  }
  function toolsV1(s) {
    const known = secretNames();
    return [
      { title: "MCP servers", empty: "None yet", rows: s.tools.mcp.map((m) => ({ kind: "item", icon: "plug", logo: brand(m.name) ?? "mcp", label: String(m.name), status: m.off ? "off" : "ok", badge: m.off ? "Off" : null })) },
      { title: "Skills", search: true, empty: "None yet", rows: s.tools.skills.map((k) => ({ kind: "item", icon: "book", label: String(k.name) })) },
      { title: "Browser", rows: ["BROWSERLESS_WS", "BROWSERLESS_TOKEN", "WEBKIT_WS"].filter((k) => known.includes(k)).map((k) => ({ kind: "info", logo: brand(k), label: k, value: "Set", tone: "ok", mono: true })) },
    ].filter((c) => c.rows.length || c.empty);
  }

  function services(s) {
    if (!s?.services) return [];
    const noStop = new Set(s.noStop);
    const TONE = { online: "ok", launching: "warn", stopping: "warn", stopped: "off", errored: "bad" };
    return [
      {
        title: "Background services",
        rows: s.services.map((x) => ({
          kind: "item",
          id: `svc.${x.name}`,
          icon: "clock",
          logo: brand(x.about),
          label: String(x.name),
          mono: true,
          detail: x.status === "online" ? null : cap(String(x.status ?? "")),
          status: own(TONE, x.status) ?? "warn",
          actions: [
            x.status === "online" ? (may(s, "service.restart") ? { label: "Restart", op: "service.restart", args: { name: x.name } } : null) : may(s, "service.start") ? { label: "Start", op: "service.start", args: { name: x.name } } : null,
            x.status === "online" && !noStop.has(x.name) && may(s, "service.stop") ? danger("Stop", "service.stop", { name: x.name }, `Stop ${x.name}? It stays off until you start it again.`) : null,
          ].filter(Boolean),
          agents: true,
        })),
      },
      may(s, "manager.restart") ? { title: "Manager", rows: [{ kind: "button", label: "Restart the Manager", button: "Restart", op: "manager.restart", args: {}, confirm: "Restart the Manager now?", agents: true }] } : null,
    ].filter((c) => c?.rows.length);
  }

  function projectsSection(s) {
    const pm = obj(read(PROJECT_MODELS));
    const all = projects();
    const list = all.filter((p) => p.status === "active");
    const more = all.length - list.length;
    const pick = s?.models.length && may(s, "model.project");
    const main = s ? s.runtime.set.defaultModel || s.runtime.defaults.defaultModel : null;
    return [
      {
        title: "Active projects",
        empty: "No projects yet",
        rows: list.map((p) =>
          pick
            ? { kind: "select", id: `project.${p.slug}`, icon: "hash", label: p.slug, value: str(own(pm, p.slug), 200), options: modelOptions(s, main), op: "model.project", args: { slug: p.slug }, valueKey: "model", empty: null, agents: true, to: `p/${p.slug}` }
            : { kind: "item", icon: "hash", label: p.slug, to: `p/${p.slug}` },
        ),
      },
      more ? { title: "Paused and closed", rows: [{ kind: "link", label: `${more} more in Archive`, to: "archive" }] } : null,
    ].filter(Boolean);
  }

  // Older servers: the GitHub account and well-known tokens. Newer ones have Connections instead.
  function sourceControl(s) {
    if (!s?.github || s.can.has("github")) return [];
    const known = new Set(secretNames());
    return [
      {
        title: "GitHub",
        rows: [
          { kind: "info", logo: "github", label: "Account", value: s.github.account ? `@${s.github.account}` : "Not signed in", tone: s.github.ok ? "ok" : "bad" },
          s.github.scopes ? { kind: "info", label: "Access", value: s.github.scopes, mono: true } : null,
          { kind: "info", label: "Command-line tool", value: s.versions?.gh || "Not found", mono: true },
        ].filter(Boolean),
      },
      {
        title: "Deploy and package tokens",
        rows: ["Vercel:VERCEL_TOKEN", "npm:NPM_TOKEN", "Expo:EXPO_TOKEN", "Cloudflare:CLOUDFLARE_API_TOKEN", "Figma:FIGMA_TOKEN"].map((x) => {
          const [name, key] = x.split(":");
          return { kind: "item", icon: "key", logo: brand(name), label: name, status: known.has(key) ? "ok" : "off", badge: known.has(key) ? null : "Not set", actions: [{ label: known.has(key) ? "Replace" : "Add", op: "secret.set", args: { name: key }, inputs: [{ key: "value", label: key, type: "secret" }] }], agents: true };
        }),
      },
    ];
  }

  // ---------- connections ----------
  function connections(s) {
    if (!s) return [];
    const rows = [];
    if (s.can.has("discord") && may(s, "discord.connect")) {
      const d = s.discord ?? { state: "off" };
      const form = (label) => ({ label, title: "Connect Discord", submit: "Connect", op: "discord.connect", args: {}, inputs: DISCORD_INPUTS, link: { label: "Create a bot", href: "https://discord.com/developers/applications" } });
      const off = may(s, "discord.disconnect") ? danger("Disconnect", "discord.disconnect", {}, "Disconnect Discord? Chatforce keeps working without it.") : null;
      const at = { on: { detail: d.bot ? `Connected as ${d.bot}` : "Connected", status: "ok", actions: [form("Replace token"), off] }, connecting: { detail: "Connecting…", status: "warn", actions: [off] }, error: { detail: String(d.error || "Can't connect"), status: "bad", actions: [form("Reconnect"), off] }, off: { detail: "Not connected", status: "off", actions: [form("Connect")] } };
      const now = own(at, d.state) ?? at.off;
      rows.push({ kind: "item", id: "discord", logo: "discord", label: d.state === "on" && d.server ? String(d.server) : "Discord", ...now, actions: now.actions.filter(Boolean), agents: true });
    }
    if (s.can.has("github") && s.github) {
      const g = s.github, has = secretNames().includes("GITHUB_PERSONAL_ACCESS_TOKEN");
      const form = (label) => ({ label, title: "Connect GitHub", submit: "Connect", op: "github.connect", args: {}, inputs: GITHUB_INPUTS, link: { label: "Create a token", href: "https://github.com/settings/tokens/new?scopes=repo,read:org,workflow&description=Chatforce" } });
      rows.push({ kind: "item", id: "github", logo: "github", label: g.account ? `@${g.account}` : "GitHub", detail: g.ok ? (g.scopes ? String(g.scopes) : "Connected") : "Not connected", status: g.ok ? "ok" : "off", actions: may(s, "github.connect") ? [form(g.ok ? "Replace token" : "Connect"), g.ok && has && may(s, "secret.delete") ? danger("Disconnect", "secret.delete", { name: "GITHUB_PERSONAL_ACCESS_TOKEN" }, "Disconnect GitHub? Agents can't read or push repositories until you connect it again.") : null].filter(Boolean) : [], agents: true });
    }
    return rows.length ? [{ title: null, rows }] : [];
  }

  const deviceRow = (x, me) => ({
    kind: "item",
    id: `device.${x.id}`,
    icon: x.app || /iPhone|iPad|Android|app/i.test(x.device) ? "phone" : "monitor",
    logo: brand(x.device),
    label: x.device,
    badge: x.id === me ? "This device" : null,
    detail: x.seen && Date.now() - Date.parse(x.seen) < 120_000 ? "Active now" : `Active ${since(x.seen)} ago`,
    status: "ok",
    actions: x.id === me ? [] : [{ label: "Sign out", op: "hq.session.revoke", args: { id: x.id }, danger: true }],
  });
  function phone(req) {
    const me = auth.current(req);
    const phones = auth.sessions().filter((x) => x.app);
    return [{ title: null, rows: [{ kind: "pair", id: "pair", label: "Connect a phone" }] }, phones.length ? { title: "Signed-in phones", rows: phones.map((x) => deviceRow(x, me)) } : null].filter(Boolean);
  }

  function environments(s) {
    const b = bridgeStatus();
    const cards = [];
    if (!s || (s.v2 && !snapFresh(s))) cards.push(startNote());
    if (s?.host) {
      const h = s.host;
      const svc = new Map((s.services || []).map((x) => [x.name, x]));
      cards.push({
        title: "Agent server",
        rows: [
          { kind: "meter", label: "Memory", value: pct((h.memUsed / h.memLimit) * 100), text: `${bytes(h.memUsed)} of ${bytes(h.memLimit)}` },
          { kind: "meter", label: "Disk", value: pct((h.diskUsed / h.diskTotal) * 100), text: `${bytes(h.diskUsed)} of ${bytes(h.diskTotal)}` },
          { kind: "meter", label: "Load", value: pct((h.load / h.cpus) * 100), text: `${h.load} on ${plural(h.cpus, "core")}` },
          { kind: "info", label: "Up for", value: dur(h.uptime) },
          { kind: "info", label: "Last report", value: snapFresh(s) ? "Just now" : s.at ? `${since(s.at)} ago` : "Never", tone: snapFresh(s) ? "ok" : "warn" },
        ],
      });
      if (s.servers.length)
        cards.push({
          title: "Servers",
          ...(may(s, "servers.check") ? { button: { label: "Check now", op: "servers.check", args: {}, agents: true } } : {}),
          rows: s.servers.map((x) => {
            const m = svc.get(x.mcp);
            return { kind: "item", icon: "server", logo: "dokploy", label: String(x.name), detail: x.ok ? null : String(x.error || `HTTP ${x.code}`), status: x.ok ? (m && m.status !== "online" ? "warn" : "ok") : "bad", href: /^[a-z0-9.-]+(:\d+)?$/i.test(x.host ?? "") ? `https://${x.host}` : null };
          }),
        });
    }
    cards.push({
      title: "Web server",
      rows: [
        { kind: "info", label: "Chat bridge", value: b.ok ? "Connected" : b.reason === "outbox" ? "Can't write to the outbox" : "Not answering", tone: b.ok ? "ok" : "bad" },
        { kind: "info", label: "Running since", value: `${since(STARTED)}` },
      ],
    });
    return cards;
  }

  function access(req) {
    const me = auth.current(req);
    const list = auth.sessions();
    return [
      { title: "Password", rows: [{ kind: "button", label: "Change password", button: "Change", title: "Change password", op: "hq.password", inputs: [{ key: "current", label: "Current password", type: "secret" }, { key: "next", label: "New password", type: "secret" }] }] },
      { title: "Signed-in devices", button: list.length > 1 ? { label: "Sign out all others", op: "hq.signout-others", args: {}, confirm: "Sign out every other device?" } : null, rows: list.map((x) => deviceRow(x, me)) },
    ];
  }

  function secrets(s) {
    if (!s) return [];
    const names = secretNames().sort();
    const groups = new Map();
    const head = (n) => n.split("_")[0];
    const count = new Map();
    for (const n of names) count.set(head(n), (count.get(head(n)) || 0) + 1);
    for (const n of names) {
      const g = count.get(head(n)) > 1 ? head(n) : "Other";
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(n);
    }
    const sorted = [...groups].sort(([a], [b]) => (a === "Other") - (b === "Other") || a.localeCompare(b));
    const add = may(s, "secret.set");
    const top = { title: null, button: add ? { label: "Add secret", title: "Add a secret", op: "secret.set", args: {}, inputs: [{ key: "name", label: "Name", placeholder: "STRIPE_API_KEY", pattern: SECRET_NAME.source, error: "Use capital letters, digits and _, like STRIPE_API_KEY." }, { key: "value", label: "Value", type: "secret" }], agents: true } : null, search: true, rows: [], empty: names.length ? undefined : "No secrets yet" };
    const cards = sorted.map(([g, list]) => ({
      title: g,
      count: list.length,
      rows: list.map((n) => ({
        kind: "item",
        id: `secret.${n}`,
        icon: "key",
        logo: brand(n),
        label: n,
        mono: true,
        actions: [add && !CLAUDE_LOGIN.test(n) ? { label: "Replace", title: n, op: "secret.set", args: { name: n }, inputs: [{ key: "value", label: "Value", type: "secret" }] } : null, may(s, "secret.delete") ? danger("Delete", "secret.delete", { name: n }, `Delete ${n}? Tools that use it stop working.`) : null].filter(Boolean),
        agents: true,
      })),
    }));
    // A handful of secrets with nothing in common is one list, not a group called Other.
    return cards.length === 1 ? [{ ...top, rows: cards[0].rows }] : [top, ...cards];
  }

  // ---------- reported answers ----------
  // Whoever publishes the app has to offer a way to report what an agent wrote; it stays on this server.
  const MAX_REPORTS = 500;
  const reports = () => parseLines(readText(REPORTS) ?? "").filter((r) => str(r.id));
  function saveReports(list) {
    const tmp = join(STATE, `.${randomUUID()}.tmp`);
    writeFileSync(tmp, list.slice(-MAX_REPORTS).map((r) => `${JSON.stringify(r)}\n`).join(""), { mode: 0o600 });
    replaceFile(tmp, REPORTS);
  }
  function addReport(b) {
    const text = (v, max, lines) => (typeof v === "string" ? cut(plainText(lines ? v : v.replace(/\s+/g, " ")).trim(), max) : "");
    const r = { id: randomUUID(), reported: new Date().toISOString(), reason: text(b.reason, 100), note: text(b.note, 1000, true), text: text(b.text, 6000, true), from: text(b.from, 64), at: when(b.at), app: text(b.app, 80) };
    if (!r.reason) refuse("Pick a reason.");
    if (!r.text || !/^[a-z0-9-]+$/i.test(r.from)) refuse("That message can't be reported.");
    saveReports([...reports(), Object.fromEntries(Object.entries(r).filter(([, v]) => v))]);
  }
  function reportsCard() {
    const all = reports().reverse();
    if (!all.length) return [];
    const name = new Map(members().map((m) => [m.key, m.name]));
    return [{
      title: "Reports",
      count: all.length,
      rows: all.slice(0, 100).map((r) => ({ kind: "item", id: `report.${r.id}`, avatar: r.from, label: name.get(r.from) ?? r.from, detail: `${r.reason} · ${since(r.reported)} ago`, actions: [danger("Delete", "hq.report.delete", { id: r.id }, "Delete this report?")] })),
    }];
  }

  // What each change is called: as it is made, and once it is done.
  const OPS = {
    "secret.set": "Save secret", "secret.delete": "Delete secret", "account.use": "Switch account", "account.order": "Reorder accounts", "account.label": "Rename account", "model.member": "Change member model",
    "model.project": "Change project model", "runtime.set": "Change run settings", "runs.pause": "Pause runs", "runs.resume": "Resume runs", "run.answer": "Answer an agent", "content.pause": "Pause content", "content.resume": "Resume content", "voice.set": "Change voice",
    "service.restart": "Restart service", "service.stop": "Stop service", "service.start": "Start service", "manager.restart": "Restart the Manager", "servers.check": "Check servers", "provider.save": "Save provider",
    "provider.delete": "Remove provider", "provider.test": "Test provider", "tool.save": "Save tool", "tool.toggle": "Switch tool", "tool.access": "Change tool access", "tool.delete": "Remove tool", "tool.test": "Test tool",
    "skill.save": "Save skill", "skill.import": "Import skill", "skill.toggle": "Switch skill", "skill.delete": "Delete skill", "member.save": "Save member", "member.remove": "Remove member", "member.restore": "Restore member",
    "company.set": "Change company", "discord.connect": "Connect Discord", "discord.disconnect": "Disconnect Discord", "github.connect": "Connect GitHub",
  };
  const DONE = { Switch: "Switched", Stop: "Stopped" };
  const opName = (op, ok) => {
    const x = own(OPS, op) ?? String(op);
    return ok ? x.replace(/^[A-Z][a-z]+/, (v) => own(DONE, v) ?? (v.endsWith("e") ? `${v}d` : `${v}ed`)) : x;
  };
  function maintenance(s) {
    if (!s) return reportsCard();
    const jobs = jobsView(s);
    const has = (n) => (s.services ?? []).some((x) => x.name === n) || !s.v2;
    const facts = (...x) => x.filter(Boolean).join(" · ");
    return [
      {
        title: "Quick fixes",
        rows: [
          may(s, "manager.restart") ? { kind: "button", label: "Restart the Manager", button: "Restart", op: "manager.restart", args: {}, confirm: "Restart the Manager now?", agents: true } : null,
          may(s, "service.restart") && has("agents") ? { kind: "button", label: "Restart the agent daemon", button: "Restart", op: "service.restart", args: { name: "agents" }, agents: true } : null,
          may(s, "service.restart") && has("webchat") ? { kind: "button", label: "Restart the chat bridge", button: "Restart", op: "service.restart", args: { name: "webchat" }, agents: true } : null,
          may(s, "runs.pause") ? { kind: "link", label: "Pause all runs", to: "runs" } : null,
        ].filter(Boolean),
      },
      ...reportsCard(),
      {
        title: "Recent changes",
        rows: [
          ...jobs.pending.map((j) => ({ kind: "item", icon: "clock", label: opName(j.op), detail: facts(j.target, j.slow ? "Waiting for the agent server…" : "Applying…"), status: "warn" })),
          ...jobs.done.slice().reverse().map((j) => ({ kind: "item", icon: j.ok ? "check" : "x", label: opName(j.op, j.ok), detail: facts(j.target, j.ok ? null : j.error, j.at && `${since(j.at)} ago`), status: j.ok ? "ok" : "bad" })),
        ],
      },
    ].filter((c) => c.rows.length);
  }

  function about(s) {
    const m = meta();
    return [
      {
        title: m.brand,
        rows: [
          { kind: "info", label: "Web server", value: `Bun ${Bun.version}`, mono: true },
          { kind: "info", label: "Deployed", value: `${since(STARTED)} ago` },
          { kind: "client", label: "This app" },
        ],
      },
      s?.versions
        ? {
            title: "Agent server",
            rows: [["Claude Code", s.versions.claude], ["Codex", s.versions.codex], ["Bun", s.versions.bun], ["Node.js", s.versions.node], ["GitHub CLI", s.versions.gh]].filter(([, v]) => v).map(([label, value]) => ({ kind: "info", logo: brand(label), label, value: String(value), mono: true })),
          }
        : null,
      {
        title: "Open source",
        rows: [
          { kind: "info", label: "Open Peeps avatars", value: "Pablo Stanley, CC0, drawn with DiceBear (MIT)" },
          { kind: "info", label: "Icons", value: "Lucide (ISC) on the web, SF Symbols on iPhone, Material Symbols (Apache 2.0) on Android" },
          { kind: "info", label: "QR codes", value: "qrcode-generator (MIT)" },
          { kind: "info", label: "Typeface", value: "DM Sans (OFL)" },
        ],
      },
    ].filter(Boolean);
  }

  function archive() {
    const list = projects().filter((p) => p.status !== "active");
    const by = (st) => list.filter((p) => (st === "paused" ? p.status === "paused" : p.status !== "paused"));
    const row = (p) => ({ kind: "item", icon: "hash", label: p.slug, status: "off", badge: p.status === "paused" ? "Paused" : "Closed", to: `p/${p.slug}` });
    return [
      { title: "Paused", rows: by("paused").map(row) },
      { title: "Closed", rows: by("closed").map(row) },
    ].filter((c) => c.rows.length);
  }

  // ---------- cards the agent server adds to a section ----------
  // Same format as the web app's own, but they come from a file the agents can write, so only what can't be turned
  // against the owner gets through: changes the web app itself knows and the agent server accepts (never one of its
  // own, like the password), http links and logo names, not paths. No command to run on the owner's computer, and no
  // form that asks for a key or a password: what is typed there would end up where the agents can read it.
  const CARD_KINDS = new Set(["info", "text", "select", "number", "toggle", "button", "link", "item", "order", "voice", "meter"]);
  const CARD_INPUTS = new Set(["text", "multiline", "select", "toggle", "people", "pairs", "list", "emoji"]);
  const TAKES_KEY = new Set(["secret.set", "discord.connect", "github.connect"]);
  const ASKS_SECRET = /pass\W?(word|phrase|code)|secret|token|credential|api.?key|\bpin\b/i;
  const asksSecret = (f) => f.secret === true || f.type === "secret" || CLAUDE_LOGIN.test(str(f.key)) || [f.key, f.label, f.placeholder].some((t) => ASKS_SECRET.test(str(t)));
  function extraCards(s, id) {
    const from = [...list(own(s?.cards, id)), ...(id === "services" ? list(own(s?.cards, "schedules")) : [])].slice(0, 12);
    const str = (v, n = 300) => (typeof v === "string" ? cut(v, n) : typeof v === "number" ? String(v) : undefined);
    const okOp = (op) => typeof op === "string" && !!own(OPS, op) && s.ops.has(op) && !BUILT.has(op) && !TAKES_KEY.has(op);
    const face = (x) => ({ ...(/^[a-z0-9-]{1,40}$/.test(x.logo ?? "") ? { logo: x.logo } : {}), ...(/^[a-zA-Z]{1,20}$/.test(x.icon ?? "") ? { icon: x.icon } : {}) });
    const input = (f) => ({ key: str(f.key, 64), label: str(f.label, 80) ?? "", ...(CARD_INPUTS.has(f.type) ? { type: f.type } : {}), ...(f.multiline === true ? { multiline: true } : {}), ...(f.value !== undefined ? { value: f.value } : {}), ...(f.placeholder ? { placeholder: str(f.placeholder) } : {}), ...(f.optional ? { optional: true } : {}), ...(f.set ? { set: true } : {}), ...(Number.isFinite(f.max) ? { max: f.max } : {}), ...(Array.isArray(f.options) ? { options: options(f.options) } : {}), ...(Array.isArray(f.suggest) ? { suggest: names(f.suggest) } : {}), ...(f.when?.key ? { when: { key: str(f.when.key, 64), is: f.when.is } } : {}) });
    const options = (o) => list(o).slice(0, 200).map((x) => ({ value: str(x.value) ?? "", label: str(x.label) ?? "", ...(x.hint ? { hint: str(x.hint) } : {}), ...(x.off ? { off: true } : {}), ...(x.group ? { group: str(x.group) } : {}), ...face(x) }));
    const action = (a) => {
      if (!a || typeof a !== "object") return null;
      const go = okOp(a.op) ? { op: a.op, args: a.args && typeof a.args === "object" ? a.args : {} } : typeof a.to === "string" && /^[a-z][a-z0-9/-]{0,80}$/.test(a.to) ? { to: a.to } : null;
      if (!go || list(a.inputs).some(asksSecret) || (list(a.inputs).length && asksSecret({ label: a.title, key: a.label }))) return null;
      return { label: str(a.label, 60) ?? "", ...go, ...(a.title ? { title: str(a.title, 120) } : {}), ...(a.submit ? { submit: str(a.submit, 40) } : {}), ...(a.confirm ? { confirm: str(a.confirm, 500) } : {}), ...(a.danger ? { danger: true } : {}), ...(a.off ? { off: true } : {}), ...(Array.isArray(a.inputs) ? { inputs: list(a.inputs).filter((f) => typeof f.key === "string").slice(0, 30).map(input) } : {}), ...(/^https:\/\//.test(a.link?.href ?? "") ? { link: { label: str(a.link.label, 60) ?? "Open", href: str(a.link.href, 500) } } : {}), agents: true };
    };
    const row = (r) => {
      if (!CARD_KINDS.has(r.kind) || (r.op !== undefined && !okOp(r.op))) return null;
      if (["text", "select", "number", "toggle", "order", "voice"].includes(r.kind) && !r.op) return null;
      if (r.kind === "text" && asksSecret({ key: r.id, label: r.label, placeholder: r.placeholder })) return null;
      const out = { kind: r.kind, label: str(r.label) ?? "", ...face(r) };
      for (const k of ["id", "detail", "badge", "text", "unit", "placeholder", "valueKey", "sub", "engine", "hint", "button"]) if (r[k] != null) out[k] = str(r[k]);
      for (const k of ["min", "max", "step", "def"]) if (Number.isFinite(r[k])) out[k] = r[k];
      for (const k of ["mono", "multiline", "list", "off", "danger"]) if (r[k] === true) out[k] = true;
      if (["ok", "warn", "bad", "off"].includes(r.status)) out.status = r.status;
      if (["ok", "warn", "bad"].includes(r.tone)) out.tone = r.tone;
      if (r.empty === null) out.empty = null;
      if (["string", "number", "boolean"].includes(typeof r.value)) out.value = typeof r.value === "string" ? cut(r.value, 4000) : r.value;
      if (/^[a-z0-9-]{1,64}$/.test(r.avatar ?? "")) out.avatar = r.avatar;
      if (/^https?:\/\//.test(r.href ?? "")) out.href = str(r.href, 500);
      if (/^[a-z][a-z0-9/-]{0,80}$/.test(r.to ?? "")) out.to = r.to;
      if (r.op) Object.assign(out, { op: r.op, args: r.args && typeof r.args === "object" ? r.args : {}, agents: true, ...(r.confirm ? { confirm: str(r.confirm, 500) } : {}) });
      if (Array.isArray(r.options)) out.options = options(r.options);
      if (Array.isArray(r.items)) out.items = list(r.items).slice(0, 50).map((x) => ({ value: str(x.value) ?? "", label: str(x.label) ?? "", on: x.on === true, ...(x.hint ? { hint: str(x.hint) } : {}), ...face(x) }));
      if (Array.isArray(r.meters)) out.meters = list(r.meters).slice(0, 6).map((x) => ({ label: str(x.label, 60) ?? "", value: pct(x.value) ?? 0, ...(when(x.resets) ? { resets: when(x.resets) } : {}) }));
      if (Array.isArray(r.actions)) out.actions = r.actions.slice(0, 12).map(action).filter(Boolean);
      return out;
    };
    return from
      .map((c) => {
        if (c.kind === "note") return c.text ? { kind: "note", text: str(c.text, 500), ...(c.tone === "warn" ? { tone: "warn" } : {}) } : null;
        const rows = list(c.rows).slice(0, 200).map(row).filter(Boolean);
        const button = action(c.button);
        return rows.length || button ? { title: str(c.title, 80) ?? null, ...(button ? { button } : {}), ...(c.search ? { search: true } : {}), ...(Number.isFinite(c.count) ? { count: c.count } : {}), rows } : null;
      })
      .filter(Boolean);
  }

  // Phone apps from before inputs had a type know `secret`, `multiline` and `hint`; without them a key would show as typed.
  function forAll(v) {
    if (Array.isArray(v)) v.forEach(forAll);
    else if (v && typeof v === "object") {
      if (typeof v.key === "string" && typeof v.label === "string") {
        if (v.type === "secret") v.secret = true;
        if (v.type === "multiline") v.multiline = true;
        if (v.error) v.hint = v.error;
      }
      for (const x of Object.values(v)) if (x && typeof x === "object") forAll(x);
    }
    return v;
  }
  function build(req) {
    const s = snap();
    tellAgents(s);
    const sections = {
      general: general(s), voice: voice(s), team: teamSection(s), providers: providers(s), models: models(s), tools: toolsSection(s), runs: runs(s), services: services(s), projects: projectsSection(s), "source-control": sourceControl(s),
      connections: connections(s), phone: LOCAL || auth.isApp(req) ? [] : phone(req), environments: environments(s), access: LOCAL ? [] : access(req), secrets: secrets(s), maintenance: maintenance(s), about: about(s), archive: archive(),
    };
    if (s) for (const id of Object.keys(sections)) if (sections[id].length || own(s.cards, id) || id === "services") sections[id] = [...sections[id], ...extraCards(s, id)];
    for (const [id, cards] of Object.entries(sections)) if (!cards.length) delete sections[id];
    const nav = NAV.map((g) => ({ ...g, items: g.items.filter((it) => it.local || sections[it.id]) })).filter((g) => g.items.length);
    return { nav, sections: forAll(sections), catalogs: forAll(catalogs(s)), agent: { connected: snapFresh(s), at: s?.at ?? null }, jobs: jobsView(s), hq: engines() };
  }

  // ---------- Get started ----------
  // What a new install still needs. Nothing for an older agent server, whose owner set it up by hand long ago.
  const hasProvider = (s) => !!s.claude?.login || s.agents.some((a) => a.state === "ready" && a.models.length > 0) || s.providers.some((p) => !p.missing.length && p.models.length > 0);
  function setup() {
    const h = hq();
    const s = snap();
    tellAgents(s);
    if (h.setup?.dismissed || (s && !s.v2)) return null;
    const seen = h.setup?.seen ?? [];
    const talked = spoken();
    const items = [
      { id: "provider", label: "Sign in to Claude or add a provider", done: !!s && hasProvider(s), to: "providers" },
      { id: "team", label: "Meet your team", done: seen.includes("team"), to: "team" },
      ...(LOCAL ? [] : [{ id: "phone", label: "Connect your phone", done: seen.includes("phone") || auth.sessions().some((x) => x.app), to: "phone" }]),
      { id: "order", label: "Give your first order", done: talked.any, to: talked.commands ? "commands" : "team" },
      ...(!s || s.can.has("discord") ? [{ id: "discord", label: "Connect Discord", done: s?.discord?.state === "on", to: "connections", optional: true }] : []),
    ];
    return items.every((x) => x.done || x.optional) ? null : { items };
  }
  function markSetup(change) {
    const h = hq();
    h.setup = { ...(h.setup || {}), ...change(h.setup || {}) };
    saveHq(h);
  }
  // The company's and owner's names are the web app's to show and the agents' to know: a change made here is passed on
  // as soon as there is an agent server that takes it (the first one is typed before it is even up).
  function tellAgents(s) {
    if (!snapFresh(s) || !may(s, "company.set")) return;
    const h = hq();
    if (!h.tell || !Object.keys(h.tell).length) return;
    const tell = h.tell;
    delete h.tell;
    try {
      saveHq(h);
      for (const field of ["name", "owner"]) if (tell[field]) sendToAgents("company.set", { field, value: tell[field] });
    } catch {}
  }

  // ---------- the web app's own settings ----------
  const ENGINES = ["device", "elevenlabs", "openai", "custom"];
  const HQ_FIELDS = {
    company: (v) => typeof v === "string" && v.length <= 40 && plainText(v) === v && !/[\r\n\t]/.test(v),
    owner: (v) => typeof v === "string" && v.length <= 40 && plainText(v) === v && !/[\r\n\t]/.test(v),
    "speak.engine": (v) => ENGINES.includes(v),
    "speak.model": (v) => /^eleven_[a-z0-9_]{1,40}$/.test(v),
    "speak.openaiModel": (v) => /^(gpt-[a-z0-9.-]{1,40}|tts-1(-hd)?)$/.test(v),
    "speak.rate": (v) => typeof v === "number" && v >= 0.7 && v <= 1.5,
    "dictation.engine": (v) => ENGINES.includes(v),
    "dictation.lang": (v) => v === "auto" || LANGUAGES.some(([x]) => x === v),
  };
  function setHq(field, value) {
    const fits = own(HQ_FIELDS, field);
    if (!fits || (value !== null && !fits(value))) refuse("That value doesn't fit.");
    const h = hq();
    const [a, b] = field.split(".");
    if (b) {
      h[a] = { ...(h[a] || {}) };
      if (value === null) delete h[a][b];
      else h[a][b] = value;
    } else {
      if (value === null || !value.trim()) delete h[a];
      else {
        h[a] = value.trim();
        h.tell = { ...(h.tell || {}), [a === "company" ? "name" : "owner"]: h[a] };
      }
    }
    saveHq(h);
    tellAgents(snap());
  }
  async function setVoiceServer(use, args) {
    if (use !== "speak" && use !== "dictation") refuse("That value doesn't fit.");
    const keys = voiceKeys();
    const old = hq()[use].custom;
    const { plain, secrets: typed } = readForm(VOICE_SERVER[use](old, !!keys[use]), args);
    const base = plain.base.replace(/\/+$/, "");
    const bad = await reachable(base);
    if (bad) refuse(bad);
    // A saved key belongs to the server it was typed for.
    if (typed.key) keys[use] = typed.key;
    else if (old?.base && originOf(old.base) !== originOf(base)) delete keys[use];
    save(KEYS, keys);
    const h = hq();
    h[use] = { ...h[use], engine: "custom", custom: { base, model: plain.model, ...(plain.voice ? { voice: plain.voice } : {}) } };
    saveHq(h);
  }
  const overrides = () => {
    const h = hq();
    return { company: h.company || null, owner: h.owner || null };
  };

  // ---------- from a form to what the agent server takes ----------
  const ENV_NAME = /^((ANTHROPIC|CLAUDE_CODE|AWS|CLOUD_ML|GOOGLE|VERTEX|AZURE)_[A-Z0-9_]+|API_TIMEOUT_MS|DISABLE_PROMPT_CACHING)$/;
  const refsIn = (v) => [...JSON.stringify(v ?? "").matchAll(/\$\{(\w+)\}/g)].map((m) => m[1]);
  // Whether a secret of this entry will have a value: typed now, or saved before for this very thing.
  const hasKey = (entry, old, typed, known) => (n) => !!typed[n] || (!(entry.id === "custom" && !old) && known.has(savedAs(entry, n, old)));
  // A key stays with the address it was typed for: when that changes, the key is asked for again. An address is a web
  // address (its path may change) or any other plain value whose name says it leads somewhere, like Foundry's resource name.
  const LEADS = /URL|HOST|RESOURCE|ENDPOINT/;
  const places = (o) => Object.fromEntries(Object.entries(obj(o)).filter(([k, v]) => LEADS.test(k.toUpperCase()) && typeof v === "string" && v && !/^\$\{\w+\}$/.test(v)).map(([k, v]) => [k, (/^https?:/i.test(v) && originOf(v)) || v]));
  function samePlace(from, to, refs, typed) {
    const a = places(from), b = places(to);
    if ([...new Set([...Object.keys(a), ...Object.keys(b)])].some((k) => a[k] !== b[k]) && refs.some((n) => !own(typed, n))) refuse("The address changed, so enter the key again.");
  }
  function buildProvider(s, args, old) {
    const entry = providerOf(old ? old.catalog ?? "custom" : args.catalog) ?? (old ? providerOf("custom") : null);
    if (!entry) refuse("That provider isn't in the list any more.");
    const known = new Set(secretNames());
    const { plain, secrets: typed } = readForm(providerInputs(entry, old, known), args);
    const name = plain.name || old?.name || entry.name;
    if (!old && s.providers.some((p) => p.name.toLowerCase() === name.toLowerCase())) refuse(`There's already a provider called ${name}.`);
    const env = fill(entry.env, plain, hasKey(entry, old, typed, known));
    for (const k of Object.keys(env)) if (!ENV_NAME.test(k)) refuse(`${k} can't be set on a provider.`);
    if (env.ANTHROPIC_BASE_URL) env.ANTHROPIC_BASE_URL = env.ANTHROPIC_BASE_URL.replace(/\/+$/, "");
    if (old) samePlace(old.env ?? { ANTHROPIC_BASE_URL: old.base }, env, refsIn(env), typed);
    const label = new Map([...(entry.models ?? []), ...(old?.models ?? [])].map((m) => [m.id, m.label]));
    const { models: ids = [] } = plain;
    return { ...(old ? { id: old.id } : {}), catalog: entry.id === "custom" ? null : entry.id, name, env, secrets: typed, models: ids.map((id) => ({ id, label: label.get(id) || claudeName(id) || id.split("/").pop() })) };
  }
  function buildTool(s, args, old) {
    const entry = toolOf(old ? old.catalog ?? "custom" : args.catalog) ?? (old ? toolOf("custom") : null);
    if (!entry) refuse("That tool isn't in the list any more.");
    const known = new Set(secretNames());
    const inputs = [...entryInputs(entry, old, known), ...(old ? [] : [accessInput("all")])];
    const { plain, secrets: typed } = readForm(inputs, args, { keys: teamKeys() });
    const name = plain.name || old?.name || entry.name;
    if (!old && s.tools?.mcp.some((t) => t.name.toLowerCase() === name.toLowerCase())) refuse(`There's already a tool called ${name}.`);
    const values = { ...typed };
    // HTTP Basic wants the account and the token together, so what is saved is the two of them.
    for (const f of entry.inputs.filter((x) => x.basic)) {
      if (values[f.key]) values[f.key] = Buffer.from(`${plain[f.basic]}:${values[f.key]}`).toString("base64");
      else if (old && plain[f.basic] !== own(old.fields, f.basic)) refuse(`${f.label}: enter it again, it belongs to the other account.`);
    }
    const { access: who, name: _, ...fields } = plain;
    let server;
    if (entry.id === "custom" && plain.type === "stdio") {
      const [command, ...rest] = splitCommand(plain.command);
      if (!command) refuse("Command is empty.");
      server = { type: "stdio", command, args: rest, env: {} };
    } else server = fill(entry.server, plain, hasKey(entry, old, typed, known));
    // A header or variable typed by hand may be a key, so its value is kept as a secret and only its name is written down.
    const into = server.type === "stdio" ? (server.env ??= {}) : (server.headers ??= {});
    for (const f of entry.inputs.filter((x) => typeOf(x) === "pairs" && Array.isArray(plain[x.key])))
      fields[f.key] = plain[f.key].map(({ name: k, value }) => {
        const ref = value.match(/^(?:[A-Za-z]+ )?\$\{([A-Z][A-Z0-9_]*)\}$/);
        let v = value;
        if (!ref || !known.has(ref[1])) {
          const base = `${envName(old?.id ?? slugOf(name)).slice(0, 30)}_${envName(k).slice(0, 28)}`;
          let n = base;
          for (let x = 2; !old && known.has(n); x++) n = `${base}_${x}`;
          values[n] = secretLine(value, k);
          v = `\${${n}}`;
        }
        into[k] = v;
        return { name: k, value: v };
      });
    if (server.url) {
      if (!/^https?:\/\/[^\s]+$/.test(server.url)) refuse("Start the address with http:// or https://.");
    }
    if (old) {
      const was = entry.id === "custom" ? {} : fill(entry.server, old.fields, () => true);
      samePlace({ ...was.env, ...(server.url ? { url: old.target || own(old.fields, "url") } : {}) }, { ...server.env, url: server.url }, refsIn([server.headers, server.env]), values);
    }
    return { ...(old ? { id: old.id } : {}), catalog: entry.id === "custom" ? null : entry.id, name, access: old ? old.access : who, server, fields, secrets: values };
  }
  function buildMember(s, args, key) {
    const x = key ? own(team(), key) : null;
    if (key && (!x || !teamKeys().has(key))) refuse("They're not on the team any more.");
    const { plain } = readForm(memberInputs(s, x ? { ...x, key } : {}), args);
    if (!key && activeTeam().some((m) => m.name.toLowerCase() === plain.name.toLowerCase())) refuse(`${plain.name} is already on the team.`);
    if (!key && !/[\p{L}\p{N}]/u.test(plain.name)) refuse("Use at least one letter or digit in the name.");
    const { tools: t, ...rest } = plain;
    return { ...(key ? { key } : {}), ...rest, ...(t ? { tools: t } : {}) };
  }
  const slugArg = (v, what = "That") => (typeof v === "string" && ID.test(v) ? v : refuse(`${what} doesn't fit.`));
  // Each op a client may send → the op and arguments for the agent server.
  function toAgents(s, op, a) {
    const known = (l, id, what) => l?.find((x) => x.id === id) ?? refuse(`That ${what} is gone.`);
    const id = () => slugArg(a.id);
    const team = () => (teamKeys().has(a.key) ? a.key : refuse("They're not on the team any more."));
    const picked = (v) => (v === "" || v == null ? null : s.models.includes(v) ? v : refuse("That model isn't available any more."));
    const DO = {
      "provider.add": () => ["provider.save", buildProvider(s, a, null)],
      "provider.edit": () => ["provider.save", buildProvider(s, a, known(s.providers, a.id, "provider"))],
      "provider.delete": () => [op, { id: id() }],
      "provider.test": () => [op, { id: id() }],
      "tool.add": () => ["tool.save", buildTool(s, a, null)],
      "tool.edit": () => ["tool.save", buildTool(s, a, known(s.tools?.mcp, a.id, "tool"))],
      "tool.toggle": () => [op, { id: id(), on: (a.on ?? a.value) === true }],
      "tool.access": () => [op, { id: id(), access: readForm([accessInput("all")], a, { keys: teamKeys() }).plain.access }],
      "tool.delete": () => [op, { id: id() }],
      "tool.test": () => [op, { id: id() }],
      "skill.add": () => {
        const { plain } = readForm(skillAddInputs(), a);
        return plain.from === "github" ? ["skill.import", { url: plain.url.replace(/\/$/, "") }] : ["skill.save", { name: plain.name, about: plain.about, body: plain.body }];
      },
      "skill.edit": () => ["skill.save", { id: id(), ...readForm(SKILL_INPUTS(), a).plain }],
      "skill.toggle": () => [op, { id: id(), on: (a.on ?? a.value) === true }],
      "skill.delete": () => [op, { id: id() }],
      "member.add": () => ["member.save", buildMember(s, a, null)],
      "member.edit": () => ["member.save", buildMember(s, a, slugArg(a.key))],
      "member.remove": () => [op, { key: team() }],
      "member.restore": () => [op, { key: slugArg(a.key) }],
      "company.set": () => {
        const v = String(a.value ?? "").trim();
        if (!["name", "owner", "language", "lead"].includes(a.field) || !v || v.length > 60 || /[\u0000-\u001f]/.test(v) || (a.field === "lead" && !teamKeys().has(v))) refuse("That value doesn't fit.");
        return [op, { field: a.field, value: v }];
      },
      "discord.connect": () => {
        const f = readForm(DISCORD_INPUTS, a);
        return [op, { token: f.secrets.token, guild: f.plain.guild }];
      },
      "discord.disconnect": () => [op, {}],
      "github.connect": () => [op, { token: readForm(GITHUB_INPUTS, a).secrets.token }],
      "secret.set": () => {
        if (!SECRET_NAME.test(a.name ?? "")) refuse("Names use capital letters, digits and _, like STRIPE_API_KEY.");
        if (CLAUDE_LOGIN.test(a.name)) refuse("Sign in to Claude with Claude Code itself, or use an API key.");
        return [op, { name: a.name, value: secretLine(a.value) }];
      },
      "secret.delete": () => (SECRET_NAME.test(a.name ?? "") ? [op, { name: a.name }] : refuse("That secret doesn't exist.")),
      "model.member": () => [op, { key: team(), model: picked(a.model) }],
      "model.project": () => [op, { slug: slugArg(a.slug), model: picked(a.model) }],
      "runtime.set": () => {
        if (typeof a.field !== "string" || !Object.hasOwn(s.runtime.defaults, a.field) || !(a.value == null || typeof a.value === "string" || Number.isFinite(a.value))) refuse("That value doesn't fit.");
        return [op, { field: a.field, value: /Model$/.test(a.field) ? picked(a.value) : a.value ?? null }];
      },
      "service.restart": () => [op, { name: slugArg(a.name) }],
      "service.start": () => [op, { name: slugArg(a.name) }],
      "service.stop": () => [op, { name: slugArg(a.name) }],
      "runs.pause": () => [op, {}],
      "runs.resume": () => [op, {}],
      "manager.restart": () => [op, {}],
      // An agent waits for the owner: a yes or no, or answers to its questions ({ "<question id>": "text" or ["text", …] }).
      "run.answer": () => {
        if (typeof a.id !== "string" || a.id.length > 300) refuse("That was answered already.");
        if (isObj(a.answers)) return [op, { id: a.id, answers: a.answers }];
        if (typeof a.ok !== "boolean") refuse("Say yes or no.");
        return [op, { id: a.id, ok: a.ok, ...(a.always === true ? { always: true } : {}), ...(typeof a.text === "string" && a.text.trim() ? { text: a.text.trim().slice(0, 2000) } : {}) }];
      },
    };
    const make = own(DO, op);
    // One that the web app knows only by name (behind the agent server's own cards) goes through as it is. What the
    // snapshot lists but the web app has never heard of doesn't: an agent can write anything there.
    if (!make && (!own(OPS, op) || BUILT.has(op))) refuse("Unknown setting.");
    const [to, args] = make ? make() : [op, a];
    if (!may(s, to)) refuse("Unknown setting.");
    if (JSON.stringify(args).length > 120_000) refuse("That's too long.");
    return [to, args];
  }

  // ---------- Speak and voice typing ----------
  function voiceCfg() {
    const v = read(VOICE);
    if (!isObj(v)) return null;
    const o = obj(v.openai);
    const line = (x, ...keys) => Object.fromEntries(keys.map((k) => [k, str(x[k], 2000) || undefined]));
    const n = (x, ...keys) => Object.fromEntries(keys.map((k) => [k, num(x[k]) ?? undefined]));
    return {
      ...line(v, "provider", "ttsProvider", "ttsModel", "sttModel", "sttLanguage"), ...n(v, "tempo", "silenceMs"), sttOrder: names(v.sttOrder), sttKeyterms: names(v.sttKeyterms), voices: obj(v.voices), _voiceNames: obj(v._voiceNames),
      openai: { ...line(o, "ttsModel", "sttBatchModel", "instructions"), ...n(o, "speed"), voices: obj(o.voices) },
    };
  }
  const speakCache = new Map(); // hash → { buf, type }
  let speakCount = { hour: 0, n: 0 };
  const MAX_SOUND = 15 * 1024 * 1024;
  const plain = (t) =>
    String(t || "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/[*_~>#|]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 2500);
  const VENDOR = { elevenlabs: "ElevenLabs", openai: "OpenAI", custom: "The voice server" };
  // One request to a voice service. Redirects aren't followed: the key would go along to wherever they point.
  const call = (url, opts, ms) => fetch(url, { ...opts, redirect: "manual", signal: AbortSignal.timeout(ms) }).catch(() => null);
  async function speak(body) {
    const h = hq();
    const engine = h.speak.engine || "device";
    if (engine === "device") return json({ error: "Speak uses this device's voice." }, 409);
    const text = plain(body?.text);
    if (!text) return json({ error: "Nothing to read." }, 400);
    const v = voiceCfg() ?? {};
    const who = /^[a-z0-9-]{1,40}$/.test(body?.who || "") ? body.who : meta().lead ?? "";
    const hour = Math.floor(Date.now() / 3_600_000);
    if (speakCount.hour !== hour) speakCount = { hour, n: 0 };
    if (speakCount.n >= 120) return json({ error: "Speak is limited to 120 messages an hour." }, 429);
    const rate = h.speak.rate ?? 1;
    const c = h.speak.custom;
    let req;
    if (engine === "elevenlabs") {
      const key = secretValue("ELEVENLABS_API_KEY");
      if (!key) return json({ error: "ElevenLabs has no key. Add it in Settings, Providers." }, 409);
      const voiceId = [own(v.voices, who), own(v.voices, meta().lead), ...Object.values(v.voices || {})].find((x) => /^[A-Za-z0-9]{8,40}$/.test(x ?? "")) || "21m00Tcm4TlvDq8ikWAM";
      req = [`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_64`, { method: "POST", headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" }, body: JSON.stringify({ text, model_id: h.speak.model || "eleven_flash_v2_5", voice_settings: { speed: Math.max(0.7, Math.min(1.2, rate)) } }) }];
    } else if (engine === "openai") {
      const key = secretValue("OPENAI_API_KEY");
      if (!key) return json({ error: "OpenAI has no key. Add it in Settings, Providers." }, 409);
      const model = h.speak.openaiModel || "gpt-4o-mini-tts";
      req = ["https://api.openai.com/v1/audio/speech", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ model, voice: own(v.openai?.voices, who) || "alloy", input: text, speed: rate, response_format: "mp3", ...(model.startsWith("gpt-") && v.openai?.instructions ? { instructions: v.openai.instructions } : {}) }) }];
    } else {
      if (!c?.base) return json({ error: "The voice server isn't set up. Add its address in Settings, Voice." }, 409);
      const bad = await reachable(c.base);
      if (bad) return json({ error: bad }, 502);
      const key = voiceKeys().speak;
      req = [`${c.base}/audio/speech`, { method: "POST", headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), "Content-Type": "application/json" }, body: JSON.stringify({ model: c.model, voice: c.voice || "alloy", input: text, speed: rate, response_format: "mp3" }) }];
    }
    const id = createHash("sha256").update(JSON.stringify([engine, who, text, rate, h.speak.model, h.speak.openaiModel, c])).digest("hex");
    let hit = speakCache.get(id);
    if (!hit) {
      const r = await call(req[0], req[1], 45_000);
      if (!r || !r.ok) {
        const why = r ? (await r.text().catch(() => "")).slice(0, 2000) : "";
        const quota = /quota|credit|exceed/i.test(why);
        return json({ error: !r ? `${VENDOR[engine]} didn't answer.` : quota ? "The voice service is out of credit." : r.status === 401 || r.status === 403 ? `${VENDOR[engine]} refused the key.` : `${VENDOR[engine]} answered ${r.status}.` }, 502);
      }
      // Whatever comes back is played, never shown: only sound gets through, under a type picked here.
      const type = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!/^audio\/|^application\/octet-stream$/.test(type) || Number(r.headers.get("content-length") || 0) > MAX_SOUND) return json({ error: `${VENDOR[engine]} didn't send sound.` }, 502);
      const buf = new Uint8Array(await r.arrayBuffer());
      if (!buf.length || buf.length > MAX_SOUND) return json({ error: `${VENDOR[engine]} didn't send sound.` }, 502);
      hit = { buf, type: { "audio/wav": "audio/wav", "audio/x-wav": "audio/wav", "audio/ogg": "audio/ogg", "audio/opus": "audio/ogg", "audio/flac": "audio/flac", "audio/aac": "audio/aac" }[type] ?? "audio/mpeg" };
      speakCache.set(id, hit);
      while (speakCache.size > 40) speakCache.delete(speakCache.keys().next().value);
      speakCount.n++;
    }
    return new Response(hit.buf, { headers: { "Content-Type": hit.type, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
  }

  let dictCount = { hour: 0, n: 0 };
  async function transcribe(req) {
    const h = hq();
    const engine = h.dictation.engine || "device";
    if (engine === "device") return json({ error: "Voice typing uses this device." }, 409);
    const hour = Math.floor(Date.now() / 3_600_000);
    if (dictCount.hour !== hour) dictCount = { hour, n: 0 };
    if (dictCount.n >= 200) return json({ error: "Voice typing is limited to 200 clips an hour." }, 429);
    const form = await req.formData().catch(() => null);
    const file = form?.get("audio");
    if (!file || typeof file === "string" || !file.size) return json({ error: "No sound came through." }, 400);
    if (file.size > 20 * 1024 * 1024) return json({ error: "Keep a clip under 20 MB." }, 413);
    const lang = h.dictation.lang && h.dictation.lang !== "auto" ? h.dictation.lang : null;
    const v = voiceCfg() ?? {};
    const out = new FormData();
    let url, headers;
    if (engine === "elevenlabs") {
      const key = secretValue("ELEVENLABS_API_KEY");
      if (!key) return json({ error: "ElevenLabs has no key. Add it in Settings, Providers." }, 409);
      url = "https://api.elevenlabs.io/v1/speech-to-text";
      headers = { "xi-api-key": key };
      out.append("model_id", /^scribe_/.test(v.sttModel || "") ? v.sttModel : "scribe_v1");
      out.append("file", file, file.name || "clip.webm");
      out.append("tag_audio_events", "false");
      if (lang) out.append("language_code", lang);
    } else {
      const c = h.dictation.custom;
      const key = engine === "openai" ? secretValue("OPENAI_API_KEY") : voiceKeys().dictation;
      if (engine === "openai" && !key) return json({ error: "OpenAI has no key. Add it in Settings, Providers." }, 409);
      if (engine === "custom") {
        if (!c?.base) return json({ error: "The voice server isn't set up. Add its address in Settings, Voice." }, 409);
        const bad = await reachable(c.base);
        if (bad) return json({ error: bad }, 502);
      }
      url = engine === "openai" ? "https://api.openai.com/v1/audio/transcriptions" : `${c.base}/audio/transcriptions`;
      headers = key ? { Authorization: `Bearer ${key}` } : {};
      out.append("model", engine === "openai" ? v.openai?.sttBatchModel || "gpt-4o-transcribe" : c.model);
      out.append("file", file, file.name || "clip.webm");
      if (lang) out.append("language", lang);
    }
    const r = await call(url, { method: "POST", headers, body: out }, 90_000);
    if (!r || !r.ok) return json({ error: !r ? "The transcriber didn't answer." : r.status === 401 || r.status === 403 ? "The transcriber refused the key." : `The transcriber answered ${r.status}.` }, 502);
    if (Number(r.headers.get("content-length") || 0) > 2_000_000) return json({ error: "The transcriber's answer was too long." }, 502);
    const j = await r.json().catch(() => ({}));
    dictCount.n++;
    return json({ text: String(j?.text || "").trim().slice(0, 20_000) });
  }

  // ElevenLabs voice library for the voice pickers, cached for ten minutes.
  let voiceList = { at: 0, list: null };
  async function voices() {
    const key = secretValue("ELEVENLABS_API_KEY");
    if (!key) return json({ voices: [], error: "ElevenLabs has no key." });
    if (Date.now() - voiceList.at > 600_000 || !voiceList.list) {
      const r = await call("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": key } }, 15_000);
      if (!r?.ok) return json({ voices: voiceList.list || [], error: "ElevenLabs didn't send its voices." });
      const j = await r.json().catch(() => ({}));
      voiceList = { at: Date.now(), list: (j.voices || []).map((x) => ({ id: x.voice_id, name: x.name, about: [x.labels?.gender, x.labels?.accent, x.labels?.age].filter(Boolean).join(", "), preview: x.preview_url || null })).sort((a, b) => a.name.localeCompare(b.name)) };
    }
    return json({ voices: voiceList.list });
  }

  // ---------- http ----------
  async function handle(req, url, sameOrigin, ip) {
    const path = url.pathname;
    if (path === "/api/settings" && req.method === "GET") {
      const data = build(req);
      const v = createHash("sha1").update(JSON.stringify(data)).digest("hex").slice(0, 16);
      if (url.searchParams.get("v") === v) return json({ v, same: true });
      return json({ v, data });
    }
    if (path === "/api/settings/voices" && req.method === "GET") return voices();
    if (!sameOrigin(req, url) && req.method !== "GET") return json({ error: "Invalid origin." }, 403);
    if (path === "/api/speak" && req.method === "POST") return speak(clean(await req.json().catch(() => ({}))));
    if (path === "/api/transcribe" && req.method === "POST") return transcribe(req);
    if (path !== "/api/settings" || req.method !== "POST") return null;

    if (Number(req.headers.get("content-length") || 0) > 400_000) return json({ error: "That's too long." }, 413);
    const body = clean(await req.json().catch(() => null));
    const op = typeof body?.op === "string" ? body.op : "";
    const args = body?.args && typeof body.args === "object" && !Array.isArray(body.args) ? body.args : {};
    try {
      if (op === "hq.set") {
        setHq(String(args.field), args.value === "" && args.field !== "company" && args.field !== "owner" ? null : args.value ?? null);
        return json({ ok: true, message: "Saved." });
      }
      if (op === "hq.voice.server") {
        await setVoiceServer(String(args.for), args);
        return json({ ok: true, message: "Saved." });
      }
      if (op === "hq.setup.dismiss") {
        markSetup(() => ({ dismissed: true }));
        return json({ ok: true, message: "Hidden." });
      }
      // The team has been looked at (or the phone step skipped): nothing else would say so.
      if (op === "hq.setup.seen") {
        if (!["team", "phone"].includes(args.id)) refuse("That value doesn't fit.");
        markSetup((x) => ({ seen: [...new Set([...(x.seen ?? []), args.id])] }));
        return json({ ok: true, message: "Saved." });
      }
      if (op === "hq.report.delete") {
        const list = reports();
        if (!list.some((r) => r.id === args.id)) refuse("That report is gone.");
        saveReports(list.filter((r) => r.id !== args.id));
        return json({ ok: true, message: "Report deleted." });
      }
      if (op === "workspace.save") {
        const id = saveSpace(args);
        return json({ ok: true, id, message: args.id ? "Saved." : "Workspace created." });
      }
      if (op === "workspace.delete") {
        deleteSpace(String(args.id));
        return json({ ok: true, message: "Workspace deleted." });
      }
      if (op === "hq.password") {
        // Counted per signed-in device: a stolen session can't guess on from other addresses.
        const way = `password:${auth.current(req)}`;
        if (!limiter.take(way)) return json({ error: "Too many attempts. Try again in 15 minutes." }, 429);
        const r = await auth.changePassword(req, str(args.current, 1000), str(args.next, 1000), ip);
        if (!r.wrong) limiter.clear(way);
        if (r.error) return json({ error: r.error }, 400);
        return json({ ok: true, message: "Password changed. Other devices are signed out." }, 200, { "Set-Cookie": r.cookies });
      }
      if (op === "hq.signout-others") {
        const n = auth.revokeOthers(req);
        return json({ ok: true, message: n ? `Signed out ${plural(n, "other device")}.` : "No other devices." });
      }
      if (op === "hq.session.revoke") {
        if (auth.current(req) === args.id) return json({ error: "Use Sign out to leave this device." }, 400);
        return json(auth.revoke(String(args.id)) ? { ok: true, message: "Signed out." } : { error: "That device isn't signed in." }, 200);
      }
      const s = snap();
      if (!s) return json({ error: "The agent server isn't running, so nothing was saved." }, 503);
      const [to, send] = toAgents(s, op, args);
      // A provider or a member just added counts as having met the step in Get started.
      if (to === "member.save") markSetup((x) => ({ seen: [...new Set([...(x.seen ?? []), "team"])] }));
      let id;
      try {
        id = sendToAgents(to, send);
      } catch {
        return json({ error: "The settings outbox can't be written to." }, 503);
      }
      return json({ ok: true, job: id, message: snapFresh(s) ? "Applying…" : "Sent. The agent server applies it when it's back." });
    } catch (e) {
      if (e instanceof Refused) return json({ error: e.message }, 400);
      console.error("settings:", op, e?.code ?? e?.name ?? "error");
      return json({ error: "Couldn't save that." }, 500);
    }
  }

  const engines = () => {
    const h = hq();
    return { speak: h.speak.engine || "device", dictation: h.dictation.engine || "device", lang: h.dictation.lang || "auto" };
  };
  // For the rest of the web app: whether the agent server is there, and what a member's model is called.
  // An older server (v1) never says it is down here: its owner may run the team without the settings service.
  const agent = () => {
    const s = snap();
    const on = snapFresh(s);
    return { connected: on, known: !!s, down: s && !s.v2 ? false : !on, start: LOCAL ? null : START_COMMAND, local: LOCAL, engine: s?.engine ?? null, provider: s?.v2 ? hasProvider(s) : null, discord: s?.v2 ? !!s.discord && s.discord.state !== "off" : true, team: may(s, "member.save") };
  };
  function modelNames() {
    const s = snap();
    if (!s?.providers.length && !s?.agents.length) return {};
    return Object.fromEntries(s.models.filter((m) => m.includes("/")).map((m) => [m, { label: model(m, s).label, ...(model(m, s).logo ? { logo: model(m, s).logo } : {}) }]));
  }
  let reported = { hour: 0, n: 0 };
  function report(body) {
    const hour = Math.floor(Date.now() / 3_600_000);
    if (reported.hour !== hour) reported = { hour, n: 0 };
    if (reported.n >= 30) return json({ error: "That's 30 reports this hour. Try again later." }, 429);
    try {
      addReport(body ?? {});
    } catch (e) {
      if (e instanceof Refused) return json({ error: e.message }, 400);
      return json({ error: "The report couldn't be saved." }, 503);
    }
    reported.n++;
    return json({ ok: true });
  }
  // The name and company typed on the setup screen. The password is set by now, so nothing here may stop the sign-in: both
  // can be typed again in Settings.
  function firstRun(body) {
    for (const k of ["company", "owner"]) {
      const v = cut(plainText(str(body[k], 400)).replace(/\s+/g, " ").trim(), 40);
      try {
        if (v) setHq(k, v);
      } catch (e) {
        console.error("setup:", k, e?.code ?? "error");
      }
    }
  }
  return { handle, overrides, engines, workspaces, workspaceOf, setup, agent, modelNames, firstRun, report };
}

// ---------- password and sessions, kept in STATE_DIR/auth.json ----------
// The first password comes from CHATFORCE_PASSWORD, or from the setup screen when there is none. Once it's set there or
// changed in Settings, a scrypt hash in auth.json takes over. Each sign-in is a session with an id, so a device can be
// listed and signed out on its own. `secure(req)` says whether the session cookie may only travel over https.
export const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // nothing that reads as something else (0 O, 1 I L)
const newCode = () => Array.from({ length: 8 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join("");
const tidyCode = (c) => String(c ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32);
// Compared through a digest, so neither the length nor the first wrong letter shows in the time it takes.
const same = (a, b) => timingSafeEqual(createHash("sha256").update(String(a)).digest(), createHash("sha256").update(String(b)).digest());
const PAIR_MS = 5 * 60_000;
const APP_DAYS = 180; // a phone and the desktop app stay signed in; it can be signed out in Settings at any time

export function authModule({ STATE, PASSWORD, SESSION_DAYS, secure, createHmac }) {
  const FILE = join(STATE, "auth.json");
  let cache = null;
  const load = () => {
    if (cache) return cache;
    cache = obj(readJson(FILE));
    cache.sessions = obj(cache.sessions);
    return cache;
  };
  const save = () => {
    const tmp = join(STATE, `.${randomUUID()}.tmp`);
    writeFileSync(tmp, `${JSON.stringify(cache, null, 2)}\n`, { mode: 0o600 });
    replaceFile(tmp, FILE);
  };
  const secret = () => load().hash || PASSWORD;
  const key = () => createHmac("sha256", secret()).update("chatforce-hq-session-v2").digest();
  const sign = (exp, sid) => createHmac("sha256", key()).update(`owner.${exp}.${sid}`).digest("hex");
  // Sessions from before devices were listed: valid until they expire, unless every device was signed out since.
  const legacyKey = () => createHmac("sha256", PASSWORD).update("chatforce-hq-session-v1").digest();
  const legacySign = (exp) => createHmac("sha256", legacyKey()).update(`owner.${exp}`).digest("hex");

  const enabled = () => !!(PASSWORD || load().hash);
  // scrypt is slow on purpose, so it runs off the thread that serves everyone, two at a time, with a short line behind
  // them. When the line is full the answer is null: not looked at, try again. `first` goes to the front, line or no line.
  const LANES = 2, LINE = 10;
  const line = [];
  let running = 0;
  async function hashed(pass, salt, first) {
    if (running < LANES) running++;
    else if (!first && line.length >= LINE) return null;
    else await new Promise((go) => (first ? line.unshift(go) : line.push(go)));
    try {
      return await new Promise((ok, no) => scrypt(pass, salt, 32, (e, k) => (e ? no(e) : ok(k))));
    } finally {
      const next = line.shift();
      if (next) next();
      else running--;
    }
  }
  async function check(pass, first = false) {
    const { salt, hash } = load();
    if (hash) {
      const got = await hashed(pass.slice(0, 1000), Buffer.from(salt, "hex"), first);
      // The password may have been changed in the meantime.
      return got && timingSafeEqual(got, Buffer.from(hash, "hex")) && load().hash === hash;
    }
    return !!PASSWORD && same(pass, PASSWORD);
  }
  const eq = (a, b) => {
    const x = Buffer.from(a, "hex"), y = Buffer.from(b, "hex");
    return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
  };
  function parse(req) {
    const c = req.headers.get("cookie") || "";
    const m = c.match(/(?:^|;\s*)hq_session=(\d+)\.([a-f0-9]{16})\.([a-f0-9]{64})/);
    if (m) return { exp: Number(m[1]), sid: m[2], mac: m[3] };
    const o = c.match(/(?:^|;\s*)hq_session=(\d+)\.([a-f0-9]{64})/);
    return o ? { exp: Number(o[1]), sid: null, mac: o[2] } : null;
  }
  // Returns the session id ("legacy" for an old cookie) or null.
  function valid(req) {
    if (!enabled()) return null;
    const p = parse(req);
    if (!p || p.exp < Date.now()) return null;
    const a = load();
    if (p.sid) {
      const s = a.sessions[p.sid];
      if (!s || !eq(p.mac, sign(p.exp, p.sid))) return null;
      if (!s.seen || Date.now() - Date.parse(s.seen) > 60_000) {
        s.seen = new Date().toISOString();
        try {
          save();
        } catch {}
      }
      return p.sid;
    }
    if (a.hash || (a.epoch && p.exp - SESSION_DAYS * 86_400_000 < a.epoch)) return null;
    return eq(p.mac, legacySign(p.exp)) ? "legacy" : null;
  }
  // The phone app's requests come from the system's own HTTP client, not from a browser.
  const isAppUa = (ua) => (/Expo|CFNetwork|Darwin/.test(ua) || /^okhttp\//.test(ua)) && !/Safari|Mozilla/.test(ua);
  function device(ua, desktop) {
    ua = String(ua || "");
    if (isAppUa(ua)) return /okhttp|Android/.test(ua) ? "Chatforce for Android" : "Chatforce for iPhone";
    const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
    const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
    return desktop ? `Chatforce for ${os || "desktop"}` : os ? `${browser} on ${os}` : browser;
  }
  const maskIp = (ip) => (/^\d+\.\d+\.\d+\.\d+$/.test(ip) ? ip.replace(/\.\d+$/, ".x") : ip && ip !== "local" ? ip.replace(/:[0-9a-f]*:[0-9a-f]*$/i, ":…").slice(0, 60) : "");
  function start(req, ip, { name = "", app = false, desktop = false } = {}) {
    const a = load();
    const ua = req.headers.get("user-agent") || "";
    const sid = randomBytes(8).toString("hex");
    const phone = app || isAppUa(ua);
    const days = phone || desktop ? APP_DAYS : SESSION_DAYS;
    const exp = Date.now() + days * 86_400_000;
    const called = String(name).toWellFormed().normalize("NFC").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
    a.sessions[sid] = { at: new Date().toISOString(), seen: new Date().toISOString(), exp, device: called || device(ua, desktop), ip: maskIp(ip), ...(phone ? { app: true } : {}) };
    for (const [k, s] of Object.entries(a.sessions)) if (s.exp < Date.now()) delete a.sessions[k];
    const keep = Object.entries(a.sessions).sort((x, y) => y[1].at.localeCompare(x[1].at)).slice(0, 40);
    a.sessions = Object.fromEntries(keep);
    save();
    return `hq_session=${exp}.${sid}.${sign(exp, sid)}; HttpOnly;${secure(req) ? " Secure;" : ""} SameSite=Lax; Path=/; Max-Age=${days * 86400}`;
  }
  function end(req) {
    const p = parse(req);
    if (p?.sid && load().sessions[p.sid] && valid(req)) {
      delete cache.sessions[p.sid];
      save();
    }
  }
  function store(next) {
    if (next.length < 12) return "Use at least 12 characters.";
    if (next.length > 200) return "That's too long.";
    const old = load();
    const salt = randomBytes(16);
    cache = { ...old, salt: salt.toString("hex"), hash: scryptSync(next, salt, 32).toString("hex"), epoch: Date.now(), sessions: {} };
    try {
      save();
    } catch (e) {
      cache = old; // not written down, so not set either
      throw e;
    }
    codes.clear();
    return null;
  }

  // A browser that has signed in here gets a second cookie that says so. It opens nothing; it only gives that browser its
  // own count of wrong passwords, so strangers who share its address can't lock it out.
  const mark = (id) => createHmac("sha256", key()).update(`browser.${id}`).digest("hex");
  function remembered(req) {
    if (!enabled()) return null;
    const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)hq_browser=([a-f0-9]{16})\.([a-f0-9]{64})/);
    return m && eq(m[2], mark(m[1])) ? m[1] : null;
  }
  function remember(req) {
    const id = remembered(req) ?? randomBytes(8).toString("hex");
    return `hq_browser=${id}.${mark(id)}; HttpOnly;${secure(req) ? " Secure;" : ""} SameSite=Lax; Path=/api/login; Max-Age=${400 * 86400}`;
  }

  // The first password, set in the browser with the code from the log. New on every start, gone once it's used.
  let setupCode = enabled() ? null : newCode();
  // Codes that sign a phone in: single use, five minutes, only in memory. A new password drops them.
  const codes = new Map(); // code → expiry
  const live = () => {
    for (const [c, exp] of codes) if (exp < Date.now()) codes.delete(c);
    return codes;
  };
  return {
    enabled,
    check,
    valid,
    start,
    end,
    remembered,
    remember,
    isApp: (req) => isAppUa(req.headers.get("user-agent") || ""),
    setupCode: () => (enabled() ? null : setupCode),
    isSetupCode: (c) => !enabled() && !!setupCode && same(tidyCode(c), setupCode),
    firstPassword(next) {
      if (enabled()) return "This server already has a password.";
      const bad = store(next);
      if (!bad) setupCode = null;
      return bad;
    },
    pair() {
      const c = newCode();
      const all = live();
      all.set(c, Date.now() + PAIR_MS);
      while (all.size > 5) all.delete(all.keys().next().value);
      // The seconds too: the clock of whoever shows the countdown may be off.
      return { code: c, expires: new Date(all.get(c)).toISOString(), seconds: PAIR_MS / 1000 };
    },
    // Every open code is compared, so the time taken says nothing about any of them.
    claim(code) {
      const given = tidyCode(code);
      let hit = null;
      for (const c of live().keys()) if (same(given, c)) hit = c;
      return hit ? codes.delete(hit) : false;
    },
    current: (req) => parse(req)?.sid ?? null,
    custom: () => !!load().hash,
    sessions: () =>
      Object.entries(load().sessions)
        .filter(([, s]) => s.exp > Date.now())
        .map(([id, s]) => ({ id, ...s, app: s.app === true || /^Chatforce for /.test(s.device ?? "") }))
        .sort((a, b) => (b.seen || b.at).localeCompare(a.seen || a.at)),
    revoke(id) {
      if (!Object.hasOwn(load().sessions, id)) return false;
      delete cache.sessions[id];
      save();
      return true;
    },
    revokeOthers(req) {
      const me = parse(req)?.sid;
      const a = load();
      let n = 0;
      for (const k of Object.keys(a.sessions)) if (k !== me) (delete a.sessions[k], n++);
      a.epoch = Date.now(); // old-style cookies too
      codes.clear();
      save();
      return n;
    },
    async changePassword(req, current, next, ip = "") {
      if (!(await check(current, true))) return { error: "The current password is wrong.", wrong: true };
      const app = isAppUa(req.headers.get("user-agent") || "");
      const old = load().sessions[parse(req)?.sid];
      const bad = store(next);
      return bad ? { error: bad } : { cookies: [start(req, ip, { name: old?.device, app: old?.app || app }), ...(app ? [] : [remember(req)])] };
    },
  };
}
