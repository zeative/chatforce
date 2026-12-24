// manage.mjs — everything Settings can change about the team: model providers, tools (MCP servers), skills, members,
// the company and secrets. Self-contained on purpose (only os.mjs is imported): createManager() takes every path it uses,
// so an installation with another folder layout runs this same file unchanged.
//
//   const m = createManager({ home, workspace, agents });
//   await m.ops["provider.save"]({ … })      the operations the web app sends; each returns a sentence, or throws Refused
//   m.snapshot()                             the matching part of ~/agents/_settings.json; never holds a secret value
//   m.route("openrouter/z-ai/glm-5")         which model a run uses, and the environment that reaches its provider
//   m.toolsFor("designer")                   the MCP servers a member gets, and the environment they need
//   m.redact(text), m.liveMask()             take secret values out of a text, or out of a run's output as it streams
//
// Everything is checked here, at the boundary, whatever the web app already checked. Files are replaced whole
// (temporary file, then rename), and the last few versions of a changed file are kept in agents/_backups. The secrets
// file is the exception: it gets no backup, because a key you replace or delete has to be gone.

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, copyFileSync, chmodSync, openSync, closeSync, fsyncSync, realpathSync, createReadStream, createWriteStream, mkdtempSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createGunzip } from "node:zlib";
import { randomUUID } from "node:crypto";
import { BUN, WINDOWS, baseEnv, groupOptions, killGroup, launch, replaceFile } from "./os.mjs";

// An error whose text is meant for the owner. Anything else that is thrown is a bug, and is reported without details.
export class Refused extends Error {}
const no = (message) => {
  throw new Refused(message);
};

// ---------- names ----------
export const SECRET_NAME = /^[A-Z][A-Z0-9_]{1,63}$/;
const REF = /\$\{([^}]*)\}/g; // ${NAME}
const ID = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const MODEL_ID = /^[A-Za-z0-9@][A-Za-z0-9._:/@[\]+~-]{0,199}$/; // never starts with "-": it goes on a command line
const CLAUDE_MODEL = /^(opus|sonnet|haiku|fable|claude-[a-z0-9][a-z0-9.[\]-]{0,80})$/;
const MEMBER = /^[a-z][a-z0-9-]{0,39}$/;
const RESERVED_MEMBERS = new Set(["owner", "founder", "system", "team", "everyone", "all", "general", "commands"]);
// Names Claude Code keeps for itself: a server or a skill called this would be skipped without a word.
const RESERVED_TOOLS = new Set(["workspace", "ide", "claude-in-chrome", "claude-preview", "computer-use"]);
const RESERVED_SKILLS = new Set(["synced", "anthropic-skills", "ship", "ship-local", "steward"]);

// What a provider may set. The prefixes are the variables Claude Code reads for choosing an endpoint, a credential and a
// model (code.claude.com/docs/en/env-vars); the exceptions would sign a Claude account in, or run another program.
const ENV_OK = /^(ANTHROPIC_|CLAUDE_CODE_|AWS_|CLOUD_ML_|GOOGLE_|VERTEX_|AZURE_)[A-Z0-9_]{1,80}$|^(API_TIMEOUT_MS|DISABLE_PROMPT_CACHING)$/;
const ENV_NEVER = /^CLAUDE_CODE_(OAUTH_|SHELL|PROCESS_WRAPPER|PLUGIN_|EVEN_MORE_|PROVIDER_MANAGED_BY_HOST|HOST_)/;
export const providerEnvAllowed = (name) => ENV_OK.test(name) && !ENV_NEVER.test(name);

// Variables that decide where Claude Code sends a request, with which credential and which model. They are all removed
// from a run before the chosen provider's own are added, so a key can never reach another provider's address.
const CLAUDE_VARS = /^(ANTHROPIC_|CLAUDE_CODE_|CLAUDECODE$|VERTEX_REGION_|CLOUD_ML_|AWS_BEARER_TOKEN_BEDROCK$|API_TIMEOUT_MS$|DISABLE_PROMPT_CACHING)/;
// Cloud credentials. A team may need its own AWS keys for a deployment, so these are only removed when the run itself
// goes through a cloud provider, where a stray key would sign the model requests.
const CLOUD_VARS = /^(AWS_|GOOGLE_|GCLOUD_|GCP_|AZURE_)/;
const CLOUD_SWITCH = /^CLAUDE_CODE_USE_(BEDROCK|MANTLE|VERTEX|FOUNDRY|ANTHROPIC_AWS|ANTHROPIC_GOOGLE_CLOUD)$/;
const isCloud = (env) => Object.entries(env).some(([k, v]) => CLOUD_SWITCH.test(k) && v && v !== "0" && v !== "false");

// Claude Code asks for other models by itself: session titles and summaries (Haiku), subagents, the reviewer of auto mode
// (Sonnet). On another provider those names don't exist, so each one points at the run's own model.
const MODEL_VARS = { ANTHROPIC_DEFAULT_OPUS_MODEL: /opus/i, ANTHROPIC_DEFAULT_SONNET_MODEL: /sonnet/i, ANTHROPIC_DEFAULT_HAIKU_MODEL: /haiku/i, ANTHROPIC_DEFAULT_FABLE_MODEL: /fable/i, ANTHROPIC_SMALL_FAST_MODEL: /haiku/i, CLAUDE_CODE_SUBAGENT_MODEL: null };
const claudeLike = (model) => /claude|^(opus|sonnet|haiku|fable)/i.test(model);

// ---------- telling a key from a setting ----------
// People paste keys wherever a vendor's page shows them: as an argument, in the middle of an address, in a connection
// string. Taking an ordinary value for a key costs nothing (it is kept with the secrets, and still works); the opposite
// puts a key on a page. So when in doubt, it is a key.
const SECRET_WORD = /(api[_-]?key|token|secret|password|passwd|pwd)$|(^|[_-])(key|pass|pat|auth|authorization|credentials?|cookie|dsn|jwt|bearer|sig|signature)$/i;
const looksSecret = (name) => SECRET_WORD.test(String(name).replace(/([a-z0-9])([A-Z])/g, "$1_$2")); // tavilyApiKey, notionToken
const KNOWN_KEYS = "sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|glpat-[A-Za-z0-9_-]{16,}|xox[a-z]-[A-Za-z0-9-]{16,}|AKIA[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{30,}";
const KNOWN_KEY = new RegExp(`(?<![A-Za-z0-9])(${KNOWN_KEYS})`);
// "3f9cK2…" changes between letters, capitals and digits all the time; "my-long-project-name-2026" hardly does.
function looksRandom(s) {
  if (!/^[A-Za-z0-9._~:=+%-]+$/.test(s)) return false;
  const t = s.replace(/%[0-9A-Fa-f]{2}/g, "").replace(/[^A-Za-z0-9]/g, "");
  if (t.length < 16) return false;
  const kind = (c) => (c < ":" ? 0 : c < "[" ? 1 : 2);
  let turns = 0;
  for (let i = 1; i < t.length; i++) if (kind(t[i]) !== kind(t[i - 1])) turns++;
  return turns / (t.length - 1) >= 0.25;
}
// user:password@host, with or without postgres:// in front; https://<token>@host; Password=… in a connection string.
const LOGIN = /^[a-z][a-z0-9+.-]*:\/\/([^\s/@:]*):(?!\d{1,5}\/)([^\s]+)@|^(?!npm:)([^\s/@:"'{}[\]]+):([^\s/@]+)@(?!sha\d+:)[^\s@]+/i;
const hasLogin = (s) => LOGIN.test(s) || /^https?:\/\/[^\s/@]+@/i.test(s) || /(^|[;?&\s])(password|pwd)=[^;&\s]/i.test(s);
const isKey = (s) => KNOWN_KEY.test(s) || looksRandom(s) || hasLogin(s);
const ADDRESS_WORD = /URL|HOST|RESOURCE|ENDPOINT|(^|[_-])(URI|DOMAIN|ADDRESS|ADDR)([_-]|$)/i; // settings that say where a key is sent
const SCHEME = /^(Bearer|Basic|Token|Api-?key|Key)\s+(\S.*)$/i; // in front of a key in a header
const DUMMY = /^(none|no-?key|not-needed|unused|dummy|local|ollama|lm-?studio|vllm|llama-?cpp)$/i; // for servers that want no key

// Claude Code starts a tool that is a command with the whole environment of the run: the provider's key, the team's
// secrets, every other tool's key. This puts a step in between that keeps the names it is given and drops the rest, by
// what is really there at that moment, wherever it came from. Only names are on the command line. Windows has no bash, so
// there alone.mjs does it.
const ALONE = 'keep=" $1 "; shift; for n in $(compgen -e); do case $keep in *" $n "*) ;; *) unset "$n" 2>/dev/null ;; esac; done; exec -- "$@"';
const BASICS = ["HOME", "PATH", "PWD", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "LC_CTYPE", "TERM", "TZ", "TMPDIR", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS", "BUN_INSTALL_CACHE_DIR", "PLAYWRIGHT_MCP_EXECUTABLE_PATH", "PLAYWRIGHT_BROWSERS_PATH"];

export const NO_PROVIDER = "No model provider is connected. Add one in Settings.";

// ---------- small helpers ----------
const now = () => new Date().toISOString();
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const refsIn = (v) => {
  const out = new Set();
  const walk = (x) => {
    if (typeof x === "string") for (const m of x.matchAll(REF)) out.add(m[1]);
    else if (x && typeof x === "object") Object.values(x).forEach(walk);
  };
  walk(v);
  return out;
};
function checkRefs(v) {
  for (const n of refsIn(v)) if (!SECRET_NAME.test(n)) no(`\${${n.slice(0, 40)}} isn't a secret's name.`);
}
const expand = (s, get) => String(s).replace(REF, (_, n) => get(n) ?? "");
const slug = (s, max = 40) => String(s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, max).replace(/-+$/, "");
function unique(base, taken) {
  if (!taken(base)) return base;
  for (let i = 2; ; i++) if (!taken(`${base}-${i}`)) return `${base}-${i}`;
}
function line(v, what, max, { optional = false } = {}) {
  const s = v === undefined || v === null ? "" : typeof v === "string" ? v.trim() : no(`${what} must be text.`);
  if (!s && !optional) no(`${what} is empty.`);
  if (s.length > max) no(`${what} is longer than ${max} characters.`);
  if (/[\u0000-\u001f\u007f]/.test(s)) no(`${what} must be one line.`);
  return s;
}
function longText(v, what, max, { optional = false } = {}) {
  const s = v === undefined || v === null ? "" : typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : no(`${what} must be text.`);
  if (!s && !optional) no(`${what} is empty.`);
  if (s.length > max) no(`${what} is longer than ${max} characters.`);
  if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(s)) no(`${what} has characters that can't be saved.`);
  return s;
}
const safeJson = (t) => {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
};
const attempt = (f) => (s) => {
  try {
    return f(s);
  } catch {
    return s;
  }
};
const [encoded, decoded] = [attempt(encodeURIComponent), attempt(decodeURIComponent)];
// The same value with every text in it changed.
const mapTexts = (v, f) => (typeof v === "string" ? f(v) : Array.isArray(v) ? v.map((x) => mapTexts(x, f)) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mapTexts(x, f)])) : v);
const list = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

function readText(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}
// For showing and running: a missing or broken file reads as empty.
function peek(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, "utf8")) ?? fallback;
  } catch {
    return fallback;
  }
}
// For changing: a broken file is never overwritten.
function load(file, fallback) {
  const text = readText(file);
  if (text === null || !text.trim()) return structuredClone(fallback);
  try {
    return JSON.parse(text);
  } catch {
    no(`${basename(file)} isn't valid JSON on the server, so nothing was changed.`);
  }
}
// Replace a file whole. A reader sees the old version or the new one, never half of one; a full disk leaves the old one.
export function writeAtomic(file, data, mode) {
  let target = file;
  try {
    target = realpathSync(file); // keep a symlinked file a symlink
  } catch {}
  mkdirSync(dirname(target), { recursive: true });
  const tmp = join(dirname(target), `.${basename(target)}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`);
  const m = mode ?? (existsSync(target) ? statSync(target).mode & 0o777 : 0o644);
  try {
    const fd = openSync(tmp, "wx", m);
    try {
      writeFileSync(fd, data);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    chmodSync(tmp, m);
    replaceFile(tmp, target);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

// secrets.env is also sourced by bash (bin/run-manager.sh) and written by bin/set-secret.sh: NAME='value'.
export function parseSecrets(text) {
  const out = {};
  for (const l of String(text ?? "").split("\n")) {
    const m = l.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!m) continue;
    const v = m[2].trim();
    out[m[1]] = /^'.*'$/.test(v) ? v.slice(1, -1).replaceAll("'\\''", "'") : /^".*"$/.test(v) ? v.slice(1, -1).replace(/\\(["\\$`])/g, "$1") : v;
  }
  return out;
}
const quote = (v) => `'${v.replaceAll("'", `'\\''`)}'`;

// YAML front matter of a SKILL.md: top-level keys as { raw, value }, everything else untouched.
export function frontmatter(text) {
  const t = String(text ?? "").replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
  const m = t.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (!m) return null;
  const keys = [];
  for (const l of m[1].split("\n")) {
    const k = l.match(/^([A-Za-z0-9_-]+):(.*)$/);
    if (k) keys.push({ key: k[1], raw: [l], first: k[2].trim() });
    else if (keys.length) keys.at(-1).raw.push(l);
  }
  const value = (k) => {
    const x = keys.find((y) => y.key === k);
    if (!x) return "";
    const rest = x.raw.slice(1).map((s) => s.trim()).filter(Boolean).join(" ");
    const s = /^[|>][+-]?$/.test(x.first) ? rest : [x.first, rest].filter(Boolean).join(" ");
    try {
      if (/^".*"$/s.test(s)) return JSON.parse(s);
    } catch {}
    return /^'.*'$/s.test(s) ? s.slice(1, -1).replaceAll("''", "'") : s;
  };
  return { keys, name: value("name"), description: value("description"), body: t.slice(m[0].length) };
}

export function createManager(opts) {
  const home = opts.home;
  const agents = opts.agents ?? join(home, "agents");
  const workspace = opts.workspace ?? join(home, "workspace");
  const F = {
    secrets: opts.secretsFile ?? join(home, ".config", "chatforce", "secrets.env"),
    team: opts.teamFile ?? join(workspace, "team.json"),
    config: opts.configFile === undefined ? join(workspace, "config.json") : opts.configFile, // null: no company settings here
    mcp: opts.mcpFile ?? join(workspace, ".mcp.json"),
    providers: opts.providersFile ?? join(workspace, "providers.json"),
    tools: opts.toolsFile ?? join(workspace, "tools.json"), // what .mcp.json has no place for: name, logo, access, off
    runtime: opts.runtimeFile ?? join(agents, "runtime.json"),
    projectModels: opts.projectModelsFile ?? join(agents, "project-models.json"),
    state: opts.stateFile ?? join(agents, "_manage.json"), // results of the last tests
    skills: opts.skillsDir ?? join(home, ".claude", "skills"),
    skillsOff: opts.skillsOffDir ?? join(home, ".claude", "skills-off"),
    projects: opts.projectsDir ?? join(home, "projects"),
    backups: opts.backupsDir ?? join(agents, "_backups"),
  };
  const claudeModels = opts.claudeModels ?? ["opus", "sonnet", "haiku"];
  const http = opts.fetch ?? globalThis.fetch;
  const claude = () => [typeof opts.claude === "function" ? opts.claude() : (opts.claude ?? "claude")].flat(); // [file, …arguments]
  // What a program started from here gets to see: the basics, and never a key.
  const plain = () => ({ ...baseEnv(), HOME: home, ...(opts.path ? { PATH: opts.path } : {}), LANG: "C.UTF-8" });
  // Secrets the web app or another part of the system uses by itself, so deleting a provider or a tool never takes them
  // along. Claude Code's own key is always one: the "Anthropic" provider shares it.
  const keepSecrets = new Set([...(opts.keepSecrets ?? ["OPENAI_API_KEY", "ELEVENLABS_API_KEY"]), "ANTHROPIC_API_KEY"]);

  const backupName = (file) => basename(file).replace(/^\./, "");
  const backupsOf = (file) => (existsSync(F.backups) ? readdirSync(F.backups).filter((f) => f.startsWith(`${backupName(file)}.`)).sort().map((f) => join(F.backups, f)) : []);
  function backup(file, keep = 6) {
    if (!existsSync(file)) return;
    mkdirSync(F.backups, { recursive: true, mode: 0o700 });
    copyFileSync(file, join(F.backups, `${backupName(file)}.${now().replace(/[:.]/g, "-")}`));
    for (const old of backupsOf(file).slice(0, -keep)) rmSync(old, { force: true });
  }
  // The two files of the tools are kept together, before either changes. A tool written by hand, or by a version that
  // didn't recognise its key, may hold one in plain, and a copy of that must not outlive the key: the copies get its name.
  function backupTools() {
    backup(F.mcp);
    backup(F.tools);
    const plain = new Map(); // tool → what stands there → what to write instead
    const cleaned = (servers) =>
      Object.fromEntries(
        Object.entries(servers).map(([id, s]) => {
          const t = takeKeys(id, s);
          plain.set(id, new Map([...(plain.get(id) ?? []), ...t.raws]));
          return [id, t.server];
        }),
      );
    const rewrite = (f, value) => {
      const text = JSON.stringify(value, null, 2) + "\n";
      if (text !== readText(f)) writeAtomic(f, text);
    };
    cleaned(mcpServers());
    for (const f of backupsOf(F.mcp)) {
      const old = peek(f, null);
      if (isObj(old?.mcpServers)) rewrite(f, { ...old, mcpServers: cleaned(old.mcpServers) });
    }
    for (const f of backupsOf(F.tools)) {
      const old = peek(f, null);
      if (isObj(old)) rewrite(f, Object.fromEntries(Object.entries(old).map(([id, t]) => [id, isObj(t?.fields) ? { ...t, fields: withoutKeys(t.fields, plain.get(id) ?? []) } : t])));
    }
  }
  function save(file, value, { back = true } = {}) {
    if (back) backup(file);
    writeAtomic(file, JSON.stringify(value, null, 2) + "\n");
  }

  // ---------- secrets ----------
  let secretCache = { stamp: null, v: {} };
  function secrets() {
    let stamp = "none";
    try {
      const s = statSync(F.secrets);
      stamp = `${s.mtimeMs}:${s.size}:${s.ino}`;
    } catch {}
    if (secretCache.stamp !== stamp) secretCache = { stamp, v: parseSecrets(readText(F.secrets)) };
    return secretCache.v;
  }
  const has = (name) => !!secrets()[name];
  function checkSecret(name, value) {
    if (!SECRET_NAME.test(String(name ?? ""))) no("A secret's name uses capital letters, digits and _ only.");
    if (typeof value !== "string" || !value.trim()) no(`${name} is empty.`);
    let v = value.trim();
    if (/[\r\n]/.test(v)) {
      // A service account's JSON file is the one multi-line secret people have; on one line it means the same.
      try {
        v = JSON.stringify(JSON.parse(v));
      } catch {
        no(`${name} must be one line.`);
      }
    }
    if (v.length > 16_384) no(`${name} is longer than 16 KB.`);
    if (/[\u0000-\u001f\u007f]/.test(v)) no(`${name} has characters that can't be saved.`);
    // A Claude subscription is only ever used through Claude Code's own sign-in, never through a token saved here.
    if (/^CLAUDE_CODE_OAUTH_/.test(name) || /^sk-ant-(oat|ort)/.test(v)) no("That's a Claude account token. Sign in with `claude auth login` on the server instead.");
    return v;
  }
  function writeSecrets(change) {
    const lines = (readText(F.secrets) ?? "").split("\n");
    const nameOf = (l) => l.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=/)?.[1];
    const out = lines.filter((l) => l !== "" && !(nameOf(l) in change));
    for (const [k, v] of Object.entries(change)) if (v !== null) out.push(`${k}=${quote(v)}`);
    mkdirSync(dirname(F.secrets), { recursive: true, mode: 0o700 });
    writeAtomic(F.secrets, out.length ? out.join("\n") + "\n" : "", 0o600);
  }
  // Checked but not yet written, so nothing is half saved when a later field is wrong. An empty value means "keep".
  function checkSecrets(typed, used) {
    if (typed === undefined || typed === null) return {};
    if (!isObj(typed)) no("The secrets aren't in the right form.");
    const out = {};
    for (const [name, value] of Object.entries(typed)) {
      if (value === "" || value === null || value === undefined) continue;
      out[name] = checkSecret(name, value);
      if (!used.has(name)) no(`${name} isn't used here.`);
    }
    return out;
  }

  // ---------- keeping values out of texts ----------
  // The ways a secret can turn up: as it is, inside JSON (and JSON inside JSON, which is how a program's output reaches a
  // work log), in a web address, and the parts of one that are keys themselves: the private key in a service account's
  // file, the password in a connection string. Values under 8 characters are left alone: they are in every other word.
  let formCache = { of: null, all: [], first: new Map() };
  function forms() {
    const of = secrets();
    if (formCache.of === of) return formCache;
    const out = new Set();
    const add = (v) => {
      if (v.length < 8) return;
      for (let i = 0, x = v; i < 4; i++) {
        out.add(x);
        const next = JSON.stringify(x).slice(1, -1);
        if (next === x) break;
        x = next;
      }
      for (const x of [encoded(v), decoded(v)]) if (x.length >= 8) out.add(x);
    };
    const part = (v) => !/^[a-z]*$/.test(v) && add(v); // "postgres" as a password is a word, not something to look for
    const inside = (o) => {
      for (const [k, x] of Object.entries(o))
        if (x && typeof x === "object") inside(x);
        else if (typeof x === "string" && (looksSecret(k) || isKey(x) || x.includes("\n"))) {
          part(x);
          for (const l of x.split("\n")) if (l.length >= 32) add(l);
        }
    };
    for (const v of Object.values(of)) {
      add(v);
      const json = v.startsWith("{") ? safeJson(v) : null;
      if (json) inside(json);
      const login = v.match(LOGIN);
      if (login) part(login[2] ?? login[4]);
    }
    const all = [...out].sort((a, b) => b.length - a.length);
    return (formCache = { of, all, first: Map.groupBy(all, (x) => x[0]) });
  }
  const KNOWN_ANYWHERE = new RegExp(KNOWN_KEY.source, "g");
  function redact(text) {
    let s = String(text);
    if (s.length < 8) return s;
    for (const x of forms().all) s = s.replaceAll(x, "[secret]");
    return s.replace(KNOWN_ANYWHERE, "[secret]");
  }
  // For something that will be JSON: change its texts, not the JSON, so it stays readable whatever a secret looks like.
  const redactDeep = (v) => (typeof v === "string" ? redact(v) : Array.isArray(v) ? v.map(redactDeep) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [redact(k), redactDeep(x)])) : v);
  // How much of a text that is still coming in can be written down: nothing that could be the start of a secret, and
  // nothing out of the middle of one.
  function settledLength(text) {
    const { all, first } = forms();
    let cut = text.length;
    while (cut > 0 && /[A-Za-z0-9_-]/.test(text[cut - 1])) cut--; // the last word may go on
    for (let i = 0; i < cut; i++) if (first.get(text[i])?.some((f) => f.length > text.length - i && f.startsWith(text.slice(i)))) cut = i;
    for (let again = true; again; ) {
      again = false;
      for (const f of all)
        for (let at = text.indexOf(f); at >= 0 && at < cut; at = text.indexOf(f, at + 1))
          if (at + f.length > cut) (cut = at), (again = true);
    }
    return cut;
  }
  // For a run's output (`claude -p --output-format stream-json`), which is written down line by line while it runs. A text
  // arrives in small pieces, so a key can be spread over several lines: the end of each piece waits until what follows
  // shows that it isn't one. line(l) and end() return the lines to write.
  function liveMask() {
    const PIECES = { text_delta: "text", thinking_delta: "thinking", input_json_delta: "partial_json" };
    const open = new Map(); // a text that is still coming in → { ev, field, text }
    const write = ({ ev, field }, text) => (text ? [JSON.stringify({ ...ev, event: { ...ev.event, delta: { ...ev.event.delta, [field]: redact(text) } } })] : []);
    const close = (key) => {
      const o = open.get(key);
      open.delete(key);
      return o ? write(o, o.text) : [];
    };
    return {
      line(l) {
        const ev = safeJson(l);
        if (!isObj(ev)) return [redact(l)];
        const e = ev.type === "stream_event" && isObj(ev.event) ? ev.event : null;
        if (!e) return [JSON.stringify(redactDeep(ev))];
        const key = `${ev.parent_tool_use_id ?? ""}|${e.index ?? ""}`;
        const field = e.type === "content_block_delta" ? PIECES[e.delta?.type] : undefined;
        if (!field || typeof e.delta[field] !== "string") return [...close(key), JSON.stringify(redactDeep(ev))];
        const before = open.get(key)?.field === field ? [] : close(key);
        const text = (open.get(key)?.text ?? "") + e.delta[field];
        const cut = settledLength(text);
        open.set(key, { ev, field, text: text.slice(cut) });
        return [...before, ...write({ ev, field }, text.slice(0, cut))];
      },
      end: () => [...open.keys()].flatMap(close),
    };
  }
  // For the snapshot, where a form reads its values back from: the name instead of the value, so saving it again works. An
  // ordinary word is left alone, or the password "postgres" would be found in "@x/postgres-mcp" and in a database's name.
  function named(v) {
    const all = Object.entries(secrets()).filter(([, x]) => x.length >= 8 && !/^[a-z]{1,15}$/.test(x)).sort((a, b) => b[1].length - a[1].length);
    return mapTexts(v, (s) => {
      for (const [n, x] of all) for (const form of new Set([x, encoded(x)])) s = s.replaceAll(form, () => `\${${n}}`);
      return s.replace(KNOWN_ANYWHERE, "[secret]");
    });
  }

  // ---------- taking keys out of what is saved ----------
  // Everything but secrets.env can be read by the web app, so a key typed into a header, an address, an argument or a
  // variable is kept there under a name of its own (<thing>_<setting>), and only ${NAME} stays where it was.
  function keyTaker(id, taken = () => false) {
    const found = {}; // name → value
    const raws = []; // [what stood there, ${NAME}]
    const hide = (what, value) => {
      const base = `${envName(id).slice(0, 30)}_${envName(what).slice(0, 28)}`;
      let n = base;
      for (let i = 2; (Object.hasOwn(found, n) && found[n] !== value) || taken(n, value); i++) n = `${base}_${i}`;
      found[n] = value;
      raws.push([value, `\${${n}}`]);
      if (/%[0-9a-f]{2}/i.test(value)) raws.push([decoded(value), `\${${n}}`]);
      return `\${${n}}`;
    };
    const plain = (v) => !!v && !v.includes("${") && !DUMMY.test(v);
    const url = (v) => {
      const at = v.search(/[?#]/);
      const [head, tail] = at < 0 ? [v, ""] : [v.slice(0, at), v.slice(at)];
      const m = head.match(/^([a-z][a-z0-9+.-]*:\/\/)(?:([^/@]*)@)?([^/]*)(.*)$/i);
      if (!m) return v;
      const path = m[4].split("/").map((x) => (plain(x) && isKey(decoded(x)) ? hide("key", x) : x)).join("/");
      const query = tail.replace(/([?&#])([^=&#]+)=([^&#]*)/g, (all, sep, k, x) => (plain(x) && (looksSecret(decoded(k)) || isKey(decoded(x))) ? `${sep}${k}=${hide(k, x)}` : all));
      return `${m[1]}${m[2] === undefined ? "" : `${plain(m[2]) ? hide("login", m[2]) : m[2]}@`}${m[3]}${path}${query}`;
    };
    // The value of a header, a variable or an argument called `name`.
    const value = (name, v) => {
      if (typeof v !== "string" || !plain(v)) return v;
      const scheme = v.match(SCHEME);
      if (scheme) return plain(scheme[2]) ? `${scheme[1]} ${hide(name, scheme[2])}` : v;
      if (looksSecret(name) || hasLogin(v)) return hide(name, v);
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return url(v);
      const json = /^\s*[{[]/.test(v) ? safeJson(v) : null;
      const holdsKey = (o) => Object.entries(o).some(([k, x]) => (x && typeof x === "object" ? holdsKey(x) : typeof x === "string" && plain(x) && (looksSecret(k) || isKey(x))));
      return isKey(v) || (json && holdsKey(json)) ? hide(name, v) : v;
    };
    const pairs = (o) => (isObj(o) ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, value(k, v)])) : o);
    const args = (list) =>
      Array.isArray(list)
        ? list.map((a, i) => {
            if (typeof a !== "string" || !plain(a)) return a;
            const set = a.match(/^(-{0,2}[A-Za-z][\w.-]*)=(.+)$/s) ?? a.match(/^([A-Za-z][\w-]*: *)(?!\/\/)(.+)$/s); // --token=…, TOKEN=…, "Authorization: Bearer …"
            if (set && (SCHEME.test(set[2]) || looksSecret(set[1].replace(/[: ]+$/, "")) || set[1].startsWith("-"))) return `${a.slice(0, a.length - set[2].length)}${value(set[1].replace(/[: ]+$/, ""), set[2])}`;
            const flag = /^--?[A-Za-z][\w-]*$/.test(list[i - 1] ?? "") && !a.startsWith("-") ? list[i - 1] : "argument";
            return value(flag, a);
          })
        : list;
    return { hide, plain, url, value, pairs, args, found, raws };
  }
  // A server without the keys in it: { server, found, raws }. Never refuses, so it also reads what was written by hand.
  function takeKeys(id, s, taken) {
    const k = keyTaker(id, taken);
    if (!isObj(s)) return { server: s, found: {}, raws: [] };
    const server = { ...s };
    if (typeof s.url === "string") server.url = k.url(s.url);
    if (s.headers) server.headers = k.pairs(s.headers);
    if (s.args) server.args = k.args(s.args);
    if (s.env) server.env = k.pairs(s.env);
    return { server, found: k.found, raws: k.raws };
  }
  const withoutKeys = (v, raws) => {
    const all = [...raws].sort((a, b) => b[0].length - a[0].length);
    return mapTexts(v, (s) => all.reduce((t, [raw, ref]) => (t === raw ? ref : raw.length > 3 ? t.replaceAll(raw, () => ref) : t), s));
  };
  // A name that already belongs to something else must not be written over.
  const takenBut = (own) => {
    const mine = refsIn(own);
    return (n, value) => has(n) && secrets()[n] !== value && !mine.has(n);
  };

  // ---------- what is saved ----------
  // Without a prototype, so an id like "constructor" from the web app finds nothing.
  const own = (o) => Object.assign(Object.create(null), isObj(o) ? o : {});
  const providers = () => own(peek(F.providers, {}).providers);
  const mcpServers = () => own(peek(F.mcp, {}).mcpServers);
  const toolMeta = () => own(peek(F.tools, {}));
  const team = () => own(peek(F.team, {}));
  const state = () => ({ tests: {}, ...peek(F.state, {}) });
  function saveTest(key, result) {
    const s = state();
    if (result) s.tests[key] = result;
    else delete s.tests[key];
    save(F.state, s, { back: false });
  }
  // Where a secret is used, so it is deleted with the last thing that needs it and not before.
  function usersOf(name) {
    return [...Object.values(providers()).filter((p) => refsIn(p.env).has(name)), ...Object.values(mcpServers()).filter((s) => refsIn(s).has(name))].length;
  }
  function dropUnused(names) {
    const shared = opts.sharedSecrets?.() ?? [];
    const gone = [...names].filter((n) => has(n) && !keepSecrets.has(n) && !shared.includes(n) && !usersOf(n));
    if (gone.length) writeSecrets(Object.fromEntries(gone.map((n) => [n, null])));
    return gone;
  }
  const missingOf = (v) => [...refsIn(v)].filter((n) => !has(n));

  // ---------- models ----------
  function parseRef(ref) {
    const s = String(ref ?? "");
    const i = s.indexOf("/");
    return i < 0 ? { provider: null, model: s } : { provider: s.slice(0, i), model: s.slice(i + 1) };
  }
  // Coding agents on this computer besides Claude Code, as the engine reports them: Codex, OpenCode and so on. Their
  // models are <agent>/<model>, and they sign in by themselves.
  const coders = () => own(Object.fromEntries((opts.coders?.() ?? []).filter((a) => a.id !== "claude").map((a) => [a.id, a])));
  function isModel(ref) {
    if (typeof ref !== "string") return false;
    const { provider, model } = parseRef(ref);
    if (!provider) return CLAUDE_MODEL.test(model);
    if (coders()[provider]) return !!coders()[provider].models?.some((m) => m.id === model);
    return !!providers()[provider]?.models?.some((m) => m.id === model);
  }
  const models = () => [...claudeModels, ...[...Object.entries(coders()), ...Object.entries(providers())].flatMap(([id, p]) => (p.models ?? []).map((m) => `${id}/${m.id}`))];
  const ready = (id) => !!providers()[id]?.models?.length && !missingOf(providers()[id].env).length;

  // How the built-in Claude provider is signed in: Claude Code's own login first, then an ANTHROPIC_API_KEY secret.
  // Someone who has both means the login for "opus", and picks the provider with the key by its own name.
  let login = { at: 0, ok: false };
  function claudeLogin() {
    if (opts.claudeLogin) return opts.claudeLogin();
    if (Date.now() - login.at > (login.ok ? 60_000 : 10_000)) {
      let ok = false;
      try {
        const r = spawnSync(claude()[0], [...claude().slice(1), "auth", "status"], { env: plain(), windowsHide: true, encoding: "utf8", timeout: 20_000, stdio: ["ignore", "pipe", "ignore"] });
        ok = JSON.parse(r.stdout || "{}").loggedIn === true;
      } catch {}
      login = { at: Date.now(), ok };
    }
    return login.ok ? "account" : has("ANTHROPIC_API_KEY") ? "key" : null;
  }

  const forgetLogin = () => void (login = { at: 0, ok: false });

  // A model reference → how to run it: { ok, ref, model, provider, name, env, auto } or { ok: false, error, provider }.
  // A bare name (opus) is the built-in Claude provider; <provider>/<model> is one added in Settings. While Claude isn't
  // signed in, bare names run on the first provider that works, so a team set up with only an OpenRouter key works too.
  // `driver` is the agent that does it. `auto` says whether it can review its own risky actions: Claude Code only with a
  // Claude model as the reviewer.
  function route(ref) {
    const all = providers();
    let { provider, model } = parseRef(ref);
    if (provider && !all[provider] && coders()[provider]) return agentRun(coders()[provider], model);
    if (provider && !all[provider]) ({ provider, model } = { provider: null, model: claudeModels[0] });
    if (!provider) {
      const how = claudeLogin();
      if (how) return { ok: true, ref: model, model, provider: null, driver: "claudeAgent", name: "Claude", env: how === "key" ? { ANTHROPIC_API_KEY: secrets().ANTHROPIC_API_KEY } : {}, auto: true };
      const first = Object.keys(all).find(ready);
      const other = Object.values(coders()).find((a) => a.state === "ready" && a.models?.length);
      if (!first && other) return agentRun(other, other.models[0].id);
      if (!first) return { ok: false, provider: null, error: NO_PROVIDER };
      provider = first;
      model = all[first].models[0].id;
    }
    const p = all[provider];
    const lacks = missingOf(p.env);
    if (lacks.length) return { ok: false, provider, error: `${p.name} has no key. Add it in Settings.` };
    return { ok: true, ref: `${provider}/${model}`, model, provider, driver: "claudeAgent", name: p.name, ...providerRun(provider, p, model) };
  }
  function agentRun(a, model) {
    if (a.state === "signed_out") return { ok: false, provider: a.id, error: `${a.name} isn't signed in.` };
    if (a.state !== "ready") return { ok: false, provider: a.id, error: `${a.name} isn't on this computer.` };
    const m = a.models?.some((x) => x.id === model) ? model : a.models?.[0]?.id;
    if (!m) return { ok: false, provider: a.id, error: `${a.name} has no models.` };
    return { ok: true, ref: `${a.id}/${m}`, model: m, provider: a.id, driver: a.driver, name: a.name, env: {}, auto: a.auto === true };
  }
  function providerRun(id, p, model) {
    const env = {};
    for (const [k, v] of Object.entries(p.env ?? {})) if (providerEnvAllowed(k)) env[k] = expand(v, (n) => secrets()[n]);
    if (env.GOOGLE_APPLICATION_CREDENTIALS?.startsWith("{")) env.GOOGLE_APPLICATION_CREDENTIALS = keyFile(id, env.GOOGLE_APPLICATION_CREDENTIALS);
    const cloud = isCloud(env);
    const anthropic = !cloud && (!env.ANTHROPIC_BASE_URL || hostOf(env.ANTHROPIC_BASE_URL) === "api.anthropic.com");
    if (!anthropic) {
      const known = (re) => (re && claudeLike(model) ? p.models?.find((m) => re.test(m.id))?.id : undefined);
      for (const [k, re] of Object.entries(MODEL_VARS)) env[k] ??= known(re) ?? model;
      // A server that wants no key still gets a placeholder, so Claude Code never looks for another credential to send.
      if (!cloud && !env.ANTHROPIC_AUTH_TOKEN && !env.ANTHROPIC_API_KEY) env.ANTHROPIC_AUTH_TOKEN = "none";
    }
    // "The host picks the provider": an `env` block in a settings.json can't change the address or the key any more.
    env.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST = "1";
    return { env, cloud, auto: (cloud || anthropic) && claudeLike(model) };
  }
  const hostOf = (url) => {
    try {
      return new URL(url).host;
    } catch {
      return "";
    }
  };
  // Google's libraries want a service account as a file, not as a value.
  function keyFile(id, json) {
    const file = join(dirname(F.secrets), `${id}-google.json`);
    if (readText(file) !== json) writeAtomic(file, json, 0o600);
    return file;
  }
  // The environment of a run: `base` without any variable that picks a provider, a key or a model, plus the route's own.
  function envFor(r, base) {
    const env = {};
    const cloudy = r.cloud || Object.keys(r.env).some((k) => CLOUD_VARS.test(k));
    for (const [k, v] of Object.entries(base)) if (v !== undefined && !CLAUDE_VARS.test(k) && !(cloudy && CLOUD_VARS.test(k))) env[k] = v;
    return { ...env, ...r.env };
  }

  // Members, projects and defaults set to a model that is gone go back to the default. Returns the members' names.
  function dropModels(gone) {
    const t = load(F.team, {});
    const names = [];
    for (const m of Object.values(t)) if (m?.model && gone(m.model)) (names.push(plainName(m)), delete m.model);
    if (names.length) save(F.team, t);
    for (const file of [F.projectModels, F.runtime]) {
      const o = load(file, {});
      const keys = Object.keys(o).filter((k) => typeof o[k] === "string" && gone(o[k]));
      keys.forEach((k) => delete o[k]);
      if (keys.length) save(file, o, { back: false });
    }
    return names;
  }

  // A key stays with the address it was typed for: sending it somewhere else takes typing it again. An address is a web
  // address, or any setting that says which host or resource is meant; one that is added or removed changes it too.
  const WEB = /^[a-z][a-z0-9+.-]*:\/\//i;
  function addressesOf(v, get) {
    const out = {};
    const host = (s) => {
      const u = s.match(/^([a-z][a-z0-9+.-]*:\/\/)(?:[^/]*@)?([^/?#]*)/i);
      return (u ? u[1] + u[2] : s).trim().toLowerCase();
    };
    const put = (k, x) => {
      const h = host(expand(x, get));
      if (h) out[k] = h;
    };
    if (!v) return out;
    if (v.url) put("url", v.url);
    for (const [k, x] of Object.entries(isObj(v.env) ? v.env : {})) if (typeof x === "string" && (ADDRESS_WORD.test(k) || WEB.test(x))) put(k, x);
    (Array.isArray(v.args) ? v.args : []).forEach((a, i, all) => {
      const set = String(a).match(/^--?([\w-]+)=(.*)$/s);
      const flag = set ? set[1] : (String(all[i - 1] ?? "").match(/^--?([\w-]+)$/)?.[1] ?? "");
      const x = set ? set[2] : String(a);
      if (ADDRESS_WORD.test(flag) && (set || !x.startsWith("-"))) put(`argument ${flag}`, x);
      else if (WEB.test(x)) put(`argument ${host(expand(x, get))}`, x);
    });
    return out;
  }
  function sameAddress(old, next, typed) {
    if (!old) return;
    const a = addressesOf(old, (n) => secrets()[n]);
    const b = addressesOf(next, (n) => typed[n] ?? secrets()[n]);
    const moved = [...new Set([...Object.keys(a), ...Object.keys(b)])].some((k) => a[k] !== b[k]);
    if (moved && [...refsIn(next)].some((n) => has(n) && !(n in typed))) no("The address changed, so enter the key again.");
  }

  // ---------- providers ----------
  const theProvider = (id) => providers()[id] ?? no("That provider isn't there any more.");
  // The web app's "Custom" forms all name their key the same; each saved one gets a name of its own, or two would share
  // a key.
  const envName = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^([^A-Z])/, "X_$1") || "X";
  const ownKey = (id, name) => (/^CUSTOM_(API|TOOL)_KEY$/.test(name) ? `${envName(id).slice(0, 50)}_${name.slice(7)}` : name);
  function renameKeys(id, value, typed) {
    const swap = (s) => s.replace(REF, (_, n) => `\${${ownKey(id, n)}}`);
    const walk = (x) => (typeof x === "string" ? swap(x) : Array.isArray(x) ? x.map(walk) : isObj(x) ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)])) : x);
    return [walk(value), isObj(typed) ? Object.fromEntries(Object.entries(typed).map(([k, v]) => [ownKey(id, k), v])) : typed];
  }
  function pickId(id, catalog, name, taken, fallback) {
    if (id !== undefined && id !== null && id !== "") return taken(String(id)) || ID.test(String(id)) ? String(id) : no("That id isn't valid.");
    return unique(slug(catalog && catalog !== "custom" ? catalog : name) || fallback, taken);
  }
  const checkCatalog = (c) => (c === undefined || c === null || c === "" ? null : ID.test(String(c)) ? String(c) : no("That catalog entry isn't valid."));

  function checkBase(url) {
    let u;
    try {
      u = new URL(url.replace(REF, "x"));
    } catch {
      no("The base URL isn't a web address.");
    }
    if (!/^https?:$/.test(u.protocol)) no("The base URL starts with http:// or https://.");
    if (u.username || u.password) no("Leave the user name and password out of the base URL.");
    if (u.search || u.hash) no("The base URL can't have ? or # in it.");
    // Claude Code adds /v1/messages itself; people paste the whole address.
    return url.replace(/\/+$/, "").replace(/\/v1(\/messages)?$/, "").replace(/\/+$/, "");
  }
  // The environment without the keys in it. Also for showing one that was edited by hand.
  function takeEnvKeys(key, env, taken) {
    const k = keyTaker(key, taken);
    const out = {};
    for (const [name, v] of Object.entries(isObj(env) ? env : {})) {
      const path = name === "GOOGLE_APPLICATION_CREDENTIALS" && String(v).startsWith("/");
      if (typeof v !== "string" || path || CLOUD_SWITCH.test(name)) out[name] = v;
      else if (name === "ANTHROPIC_CUSTOM_HEADERS") out[name] = v.split("\n").map((l) => l.replace(/^([\w-]+:\s*)(.+)$/, (_, h, x) => h + k.value(h.replace(/:\s*$/, ""), x.trim()))).join("\n");
      else if (/(KEY|TOKEN|SECRET|PASSWORD|CREDENTIALS|BEDROCK)$/.test(name) && k.plain(v)) out[name] = k.hide(name, v);
      else out[name] = /URL$/.test(name) ? k.url(v) : v;
    }
    return { env: out, found: k.found };
  }
  function checkProviderEnv(key, env, old) {
    if (!isObj(env) || Object.keys(env).length > 40) no("The provider's settings aren't in the right form.");
    checkRefs(env);
    const out = {};
    for (const [k, raw] of Object.entries(env)) {
      if (!providerEnvAllowed(k)) no(`A provider can't set ${String(k).slice(0, 60)}.`);
      if (typeof raw !== "string") no(`${k} must be text.`);
      const v = k === "ANTHROPIC_CUSTOM_HEADERS" ? longText(raw, k, 4000) : line(raw, k, 2000);
      out[k] = /BASE_URL$/.test(k) && !v.startsWith("${") ? checkBase(v) : v;
    }
    const t = takeEnvKeys(key, out, takenBut(old));
    return { env: t.env, found: Object.fromEntries(Object.entries(t.found).map(([n, v]) => [n, checkSecret(n, v)])) };
  }
  function checkModels(ms) {
    if (!Array.isArray(ms) || !ms.length) no("Add at least one model.");
    if (ms.length > 200) no("200 models is the most.");
    const out = new Map();
    for (const m of ms) {
      const id = line(typeof m === "string" ? m : m?.id, "A model's id", 200);
      if (!MODEL_ID.test(id)) no(`${id.slice(0, 60)} isn't a model id.`);
      out.set(id, { id, label: line(m?.label, "A model's name", 80, { optional: true }) || id });
    }
    return [...out.values()];
  }

  const providerOps = {
    "provider.save": ({ id, catalog, name, env, secrets: typed, models: ms }) => {
      const file = load(F.providers, { providers: {} });
      file.providers ??= {};
      const label = line(name, "The name", 40);
      const cat = checkCatalog(catalog);
      const key = pickId(id, cat, label, (x) => Object.hasOwn(file.providers, x), "provider");
      const [ownEnv, ownTyped] = renameKeys(key, env, typed);
      const old = Object.hasOwn(file.providers, key) ? file.providers[key] : null;
      const checked = checkProviderEnv(key, ownEnv, old?.env);
      const next = { catalog: cat, name: label, env: checked.env, models: checkModels(ms) };
      const add = { ...checkSecrets(ownTyped, refsIn(next.env)), ...checked.found };
      sameAddress(old, next, add);
      if (Object.keys(add).length) writeSecrets(add);
      file.providers[key] = next;
      save(F.providers, file);
      if (old) {
        dropUnused([...refsIn(old.env)].filter((n) => !refsIn(next.env).has(n)));
        const left = new Set(next.models.map((m) => `${key}/${m.id}`));
        dropModels((ref) => ref.startsWith(`${key}/`) && !left.has(ref));
      }
      saveTest(`provider:${key}`, null);
      const lacks = missingOf(next.env);
      return lacks.length ? `Saved ${label}. It still needs ${list(lacks)}.` : `Saved ${label}.`;
    },
    "provider.delete": ({ id }) => {
      const p = theProvider(id);
      const file = load(F.providers, { providers: {} });
      delete file.providers[id];
      save(F.providers, file);
      const names = dropModels((ref) => ref.startsWith(`${id}/`));
      dropUnused(refsIn(p.env));
      const kept = refsIn(p.env).has("ANTHROPIC_API_KEY") && has("ANTHROPIC_API_KEY") ? " ANTHROPIC_API_KEY stays, because Claude Code can use it too. Delete it under Secrets if you don't need it." : "";
      rmSync(join(dirname(F.secrets), `${id}-google.json`), { force: true });
      saveTest(`provider:${id}`, null);
      return `Deleted ${p.name}.${names.length ? ` ${list(names)} ${names.length > 1 ? "use" : "uses"} the default model now.` : ""}${kept}`;
    },
    "provider.test": async ({ id }) => {
      const p = theProvider(id);
      return timed(`provider:${id}`, async () => {
        const r = route(`${id}/${p.models?.[0]?.id ?? ""}`);
        if (!r.ok) no(r.error);
        return r.cloud ? testWithClaude(r) : testMessages(r);
      });
    },
  };

  // Run a test, keep its result for the snapshot, and turn whatever went wrong into a plain sentence.
  async function timed(key, test) {
    const t = Date.now();
    try {
      const extra = await test();
      const ms = Date.now() - t;
      saveTest(key, { ok: true, at: now(), ms, error: null });
      return `Works, ${extra || `${ms} ms`}`;
    } catch (e) {
      const error = redact(e instanceof Refused ? e.message : netError(e)).slice(0, 300);
      saveTest(key, { ok: false, at: now(), ms: Date.now() - t, error });
      throw new Refused(error);
    }
  }
  function netError(e) {
    const s = `${e?.name ?? ""} ${e?.code ?? ""} ${e?.message ?? ""}`;
    if (/Timeout|timed out|AbortError/i.test(s)) return "No answer in time.";
    if (/ENOTFOUND|EAI_AGAIN|FailedToOpenSocket|resolve/i.test(s)) return "Can't find that address.";
    if (/ECONNREFUSED|ConnectionRefused|Unable to connect/i.test(s)) return "Nothing answers at that address.";
    if (/ECONNRESET|ConnectionClosed|socket/i.test(s)) return "The connection was cut off.";
    if (/CERT|SSL|TLS|self.signed/i.test(s)) return "Its security certificate isn't valid.";
    return "The test didn't work.";
  }
  // What a server says about a failed request, cut to one short line.
  async function detail(res) {
    try {
      const t = (await res.text()).slice(0, 20_000);
      let m = "";
      try {
        const j = JSON.parse(t);
        m = j?.error?.message ?? j?.message ?? j?.error ?? "";
      } catch {}
      return typeof m === "string" ? redact(m).replace(/\s+/g, " ").trim().slice(0, 200) : "";
    } catch {
      return "";
    }
  }
  async function testMessages({ env, model, name }) {
    const base = env.ANTHROPIC_BASE_URL || "https://api.anthropic.com";
    const headers = { "Content-Type": "application/json", Accept: "application/json", "anthropic-version": "2023-06-01" };
    for (const l of (env.ANTHROPIC_CUSTOM_HEADERS ?? "").split("\n")) {
      const m = l.match(/^([A-Za-z0-9-]+):\s*(.*)$/);
      if (m) headers[m[1]] = m[2];
    }
    if (env.ANTHROPIC_AUTH_TOKEN) headers.Authorization = `Bearer ${env.ANTHROPIC_AUTH_TOKEN}`;
    else if (env.ANTHROPIC_API_KEY) headers["x-api-key"] = env.ANTHROPIC_API_KEY;
    // Some providers refuse a limit under 16 tokens. A redirect isn't followed: it would carry the key along.
    const body = JSON.stringify({ model: model.replace(/\[1m\]$/, ""), max_tokens: 16, messages: [{ role: "user", content: "Say OK." }] });
    const res = await http(`${base}/v1/messages`, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(30_000) });
    if (res.ok) {
      const j = await res.json().catch(() => null);
      if (j?.type === "message" || Array.isArray(j?.content)) return "";
      no("That address answers, but not the way the Anthropic API does.");
    }
    const say = await detail(res);
    const more = say ? ` ${say}` : "";
    if (res.status >= 300 && res.status < 400) no("That address sends you somewhere else. Use the final address as the base URL.");
    if (res.status === 401 || res.status === 403) no(`${name} refused the key (${res.status}).${more}`);
    if (res.status === 402) no(`The ${name} account is out of credit (402).${more}`);
    if (res.status === 404) no(`Nothing there for ${model} (404). Check the base URL and the model id.${more}`);
    if (res.status === 429) no(`${name} has too many requests right now (429).${more}`);
    no(`${name} answered with an error (${res.status}).${more}`);
  }
  // Bedrock, Vertex and Foundry sign their requests in their own ways, so Claude Code itself makes this one.
  async function testWithClaude(r) {
    const env = envFor(r, { ...plain(), DISABLE_AUTOUPDATER: "1" });
    env.CLAUDE_CODE_MAX_RETRIES ??= "1";
    const args = ["-p", "--output-format", "json", "--model", r.model, "--tools", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--setting-sources", "", "--no-session-persistence", "--system-prompt", "Answer with OK."];
    const out = await runCommand(claude()[0], [...claude().slice(1), ...args], { env, input: "Say OK.", timeout: 90_000 });
    let j = null;
    try {
      j = JSON.parse(out.stdout.trim().split("\n").at(-1));
    } catch {}
    if (j && !j.is_error) return "";
    no(String(j?.result || out.stderr.trim().split("\n").at(-1) || "Claude Code gave no answer.").replace(/\s*·?\s*(Please )?[Rr]un \/login.*$/, "").slice(0, 250));
  }
  // A child process in a group of its own, so whatever it started ends with it.
  function runCommand(cmd, args, { env, input, timeout, cwd = home }) {
    return new Promise((resolve, reject) => {
      const child = spawn(cmd, args, { env, cwd, ...groupOptions, stdio: ["pipe", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => (killGroup(child.pid, "SIGKILL"), reject(new Refused("No answer in time."))), timeout);
      child.on("error", (e) => (clearTimeout(timer), reject(e.code === "ENOENT" ? new Refused(`Can't find the command ${cmd}.`) : e)));
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr = (stderr + d).slice(-8000)));
      child.on("close", (code) => (clearTimeout(timer), resolve({ code, stdout, stderr })));
      child.stdin.on("error", () => {});
      child.stdin.end(input ?? "");
    });
  }
  // ---------- tools (MCP servers) ----------
  // The server itself is in .mcp.json, in Claude Code's own format; tools.json says who may use it.
  function toolOf(id) {
    const server = mcpServers()[id];
    if (!server) return null;
    const m = toolMeta()[id] ?? {};
    // Written by hand, before tools.json knew it: the members whose "mcp" list names it.
    const access = m.access ?? Object.entries(team()).filter(([, x]) => Array.isArray(x?.mcp) && x.mcp.includes(id)).map(([k]) => k);
    return { id, server, catalog: m.catalog ?? null, name: m.name ?? id, fields: isObj(m.fields) ? m.fields : {}, access, off: m.off === true };
  }
  const theTool = (id) => toolOf(String(id ?? "")) ?? no("That tool isn't there any more.");
  const allows = (tool, member) => tool.access === "all" || tool.access.includes(member);
  function saveMeta(id, change, { back = true } = {}) {
    const all = load(F.tools, {});
    if (back) backupTools();
    if (change === null) delete all[id];
    else {
      const t = toolOf(id);
      all[id] = { catalog: t?.catalog ?? null, name: t?.name ?? id, fields: t?.fields ?? {}, access: t?.access ?? [], off: t?.off ?? false, ...all[id], ...change };
    }
    save(F.tools, all, { back: false });
  }
  function checkAccess(access) {
    if (access === "all") return "all";
    if (!Array.isArray(access) || access.length > 200) no("Say who may use it.");
    const t = team();
    for (const k of access) if (typeof k !== "string" || !Object.hasOwn(t, k)) no(`There's no team member called ${String(k).slice(0, 40)}.`);
    return [...new Set(access)];
  }
  const splitCommand = (s) => [...s.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g)].map((m) => m[1]?.replace(/\\(.)/g, "$1") ?? m[2] ?? m[3]);

  // Check a server that comes from the web app, and take the keys out of it.
  function checkServer(id, s, old) {
    if (!isObj(s)) no("The tool's settings aren't in the right form.");
    checkRefs(s);
    const pairs = (o, what, nameOk) => {
      if (o === undefined || o === null) return {};
      if (!isObj(o) || Object.keys(o).length > 40) no(`${what} aren't in the right form.`);
      for (const k of Object.keys(o)) if (!nameOk.test(k)) no(`${k.slice(0, 60) || "An empty name"} can't be used in ${what.toLowerCase()}.`);
      return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, line(v, k, 4000, { optional: true })]));
    };
    const done = (server) => takeKeys(id, server, takenBut(old));
    if (s.type === "http" || s.type === "sse") {
      const url = line(s.url, "The address", 2000);
      let u;
      try {
        u = new URL(url.replace(REF, "x"));
      } catch {
        no("The address isn't a web address.");
      }
      if (!/^https?:$/.test(u.protocol)) no("The address starts with http:// or https://.");
      if (u.username || u.password) no("Put the user name and password in a header, not in the address.");
      const headers = pairs(s.headers, "Headers", /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,80}$/);
      return done({ type: s.type, url, ...(Object.keys(headers).length ? { headers } : {}) });
    }
    if (s.type !== "stdio") no("A tool is a web address (http, sse) or a command (stdio).");
    let command = line(s.command, "The command", 1000);
    let args = s.args ?? [];
    if (!Array.isArray(args) || args.length > 60) no("The arguments aren't in the right form.");
    args = args.map((a) => line(a, "An argument", 4000, { optional: true }));
    // "bunx some-server --flag" typed as one line.
    if (!args.length && /\s/.test(command)) [command, ...args] = splitCommand(command);
    const env = pairs(s.env, "Environment", /^[A-Za-z_][A-Za-z0-9_]{0,80}$/);
    return done({ type: "stdio", command, args, ...(Object.keys(env).length ? { env } : {}) });
  }
  // The values the form was filled in with, for editing later: no secret, whatever the web app sent along.
  function checkFields(fields, typed, { raws, server }, given) {
    if (fields === undefined || fields === null) return {};
    if (!isObj(fields) || JSON.stringify(fields).length > 16_000) no("The tool's settings aren't in the right form.");
    const rest = Object.fromEntries(Object.entries(fields).filter(([k]) => !SECRET_NAME.test(k)));
    const out = named(withoutKeys(rest, [...raws, ...Object.entries(typed).map(([n, v]) => [v, `\${${n}}`])]));
    if (server.url && rest.url === given.url) out.url = server.url;
    // A command is typed as one line, where a key with quotes in it looks different from the argument it becomes.
    const words = [server.command, ...(server.args ?? [])];
    if (typeof out.command === "string" && server.command && splitCommand(out.command).join("\n") !== words.join("\n")) out.command = words.map((w) => (/^[^\s"'\\]+$/.test(w) ? w : `"${w.replace(/["\\]/g, "\\$&")}"`)).join(" ");
    return out;
  }

  const toolOps = {
    "tool.save": ({ id, catalog, name, access, server, fields, secrets: typed }) => {
      const file = load(F.mcp, { mcpServers: {} });
      file.mcpServers ??= {};
      load(F.tools, {}); // readable, before anything is written
      const label = line(name, "The name", 60);
      const cat = checkCatalog(catalog);
      const key = pickId(id, cat, label, (x) => Object.hasOwn(file.mcpServers, x) || RESERVED_TOOLS.has(x), "tool");
      if (RESERVED_TOOLS.has(key)) no("Pick another name.");
      const [ownServer, ownTyped] = renameKeys(key, server, typed);
      const old = Object.hasOwn(file.mcpServers, key) ? file.mcpServers[key] : null;
      const next = checkServer(key, ownServer, old);
      const who = checkAccess(access ?? toolOf(key)?.access ?? "all");
      const add = { ...checkSecrets(ownTyped, refsIn(next.server)), ...Object.fromEntries(Object.entries(next.found).map(([n, v]) => [n, checkSecret(n, v)])) };
      sameAddress(old, next.server, add);
      const filled = checkFields(fields, add, next, ownServer);
      if (Object.keys(add).length) writeSecrets(add);
      backupTools();
      file.mcpServers[key] = next.server;
      save(F.mcp, file, { back: false });
      saveMeta(key, { catalog: cat, name: label, fields: filled, access: who }, { back: false });
      if (old) dropUnused([...refsIn(old)].filter((n) => !refsIn(next.server).has(n)));
      saveTest(`tool:${key}`, null);
      const lacks = missingOf(next.server);
      return lacks.length ? `Saved ${label}. It still needs ${list(lacks)}.` : `Saved ${label}.`;
    },
    "tool.toggle": ({ id, on }) => {
      const t = theTool(id);
      if (typeof on !== "boolean") no("Say on or off.");
      saveMeta(id, { off: !on });
      return `Turned ${t.name} ${on ? "on" : "off"}.`;
    },
    "tool.access": ({ id, access }) => {
      const t = theTool(id);
      saveMeta(id, { access: checkAccess(access) });
      return `Saved who can use ${t.name}.`;
    },
    "tool.delete": ({ id }) => {
      const t = theTool(id);
      const file = load(F.mcp, { mcpServers: {} });
      delete file.mcpServers[id];
      backupTools();
      save(F.mcp, file, { back: false });
      saveMeta(id, null, { back: false });
      dropUnused(refsIn(t.server));
      saveTest(`tool:${id}`, null);
      return `Deleted ${t.name}.`;
    },
    "tool.test": async ({ id }) => {
      const t = theTool(id);
      return timed(`tool:${id}`, async () => {
        const lacks = missingOf(t.server);
        if (lacks.length) no(`It still needs ${list(lacks)}.`);
        const n = t.server.type === "stdio" || t.server.command ? await testCommand(t.server) : t.server.type === "sse" ? await testSse(t.server) : await testHttp(t.server);
        return `${n} tool${n === 1 ? "" : "s"}`;
      });
    },
  };

  // The MCP servers for a member's run. A tool that is off, or whose key is missing, is left out instead of failing the
  // run. Every secret goes in under an MCP_ name: Claude Code reads some names (AWS_…, ANTHROPIC_…, NPM_TOKEN) as empty
  // when they appear in a server's address or headers. A command starts with its own keys and no others (see ALONE).
  function toolsFor(member) {
    const servers = {};
    const env = {};
    const skipped = [];
    for (const id of Object.keys(mcpServers())) {
      const t = toolOf(id);
      if (t.off || !allows(t, member)) continue;
      const lacks = missingOf(t.server);
      if (lacks.length) {
        skipped.push({ id, name: t.name, missing: lacks });
        continue;
      }
      // A key someone wrote into .mcp.json by hand doesn't go on Claude Code's command line either.
      const { server, found } = takeKeys(id, t.server, takenBut(null));
      for (const n of refsIn(server)) env[`MCP_${n}`] = found[n] ?? secrets()[n];
      const s = JSON.parse(JSON.stringify(server).replace(REF, (_, n) => `\${MCP_${n}}`));
      servers[id] = s.command ? { ...s, ...alone(s) } : s;
    }
    return { servers, env, skipped };
  }
  // The command of a tool: bunx is Bun itself, which is always there.
  function commandOf(s) {
    if (s.command === "bunx") return [BUN, "x", ...(s.args ?? [])];
    if (s.command === "bun") return [BUN, ...(s.args ?? [])];
    return [s.command, ...(s.args ?? [])];
  }
  // The same with the step in front that leaves everyone else's keys out.
  function alone(s) {
    const names = [...new Set([...BASICS, ...Object.keys(opts.toolEnv ?? {}), ...Object.keys(s.env ?? {})])].join(" ");
    const [command, ...args] = WINDOWS ? [BUN, join(import.meta.dir, "alone.mjs"), names] : ["bash", "-c", ALONE, "tool", names];
    return { command, args: [...args, ...commandOf(s)] };
  }
  // All tools for the engine, with their keys filled in, and which of them each member may not use. The engine keeps the
  // keys in its own store.
  function engineTools() {
    const tools = {};
    const access = {};
    const skipped = [];
    for (const id of Object.keys(mcpServers())) {
      const t = toolOf(id);
      if (t.off) continue;
      const lacks = missingOf(t.server);
      if (lacks.length) {
        skipped.push({ id, name: t.name, missing: lacks });
        continue;
      }
      const s = fillIn(t.server);
      const name = /^[a-z]/.test(id) ? id : `t-${id}`; // the engine wants a letter first
      tools[name] = s.url ? { url: s.url, headers: s.headers ?? {} } : { ...alone(s), env: { ...opts.toolEnv, ...s.env } };
      access[name] = t.access;
    }
    const off = (member) => Object.keys(access).filter((n) => !(access[n] === "all" || access[n].includes(member)));
    return { tools, off, skipped };
  }
  // The secrets a member's run gets as plain variables: all of them, except providers' keys (route() adds the one the run
  // needs) and the keys of tools this member may not use.
  function secretsFor(member) {
    const hidden = new Set(Object.values(providers()).flatMap((p) => [...refsIn(p.env)]));
    const open = new Set();
    for (const id of Object.keys(mcpServers())) {
      const t = toolOf(id);
      for (const n of refsIn(t.server)) (!t.off && allows(t, member) ? open : hidden).add(n);
    }
    const shared = new Set(opts.sharedSecrets?.() ?? []);
    return Object.fromEntries(Object.entries(secrets()).filter(([n]) => !CLAUDE_VARS.test(n) && (shared.has(n) || open.has(n) || !hidden.has(n))));
  }

  // ---------- a small MCP client, only for tool.test: initialize, then tools/list ----------
  const HELLO = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "Chatforce", version: "1.0" } };
  const fillIn = (v) => JSON.parse(JSON.stringify(v), (_, x) => (typeof x === "string" ? expand(x, (n) => secrets()[n]) : x));
  async function countTools(call) {
    let n = 0;
    let cursor;
    for (let page = 0; page < 20; page++) {
      const r = await call("tools/list", cursor ? { cursor } : {});
      n += Array.isArray(r?.tools) ? r.tools.length : 0;
      cursor = r?.nextCursor;
      if (!cursor) break;
    }
    return n;
  }
  const rpcError = (e) => new Refused(`It answered with an error: ${redact(String(e?.message ?? "no details")).slice(0, 200)}`);
  // Server-sent events, one { event, data } at a time.
  async function* events(res) {
    const dec = new TextDecoder();
    let buf = "";
    for await (const chunk of res.body) {
      buf = (buf + dec.decode(chunk, { stream: true })).replace(/\r\n/g, "\n");
      if (buf.length > 8_000_000) no("It sent too much to read.");
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, i).split("\n");
        buf = buf.slice(i + 2);
        const get = (k) => block.filter((l) => l.startsWith(`${k}:`)).map((l) => l.slice(k.length + 1).replace(/^ /, "")).join("\n");
        yield { event: get("event") || "message", data: get("data") };
      }
    }
  }
  async function refused(res) {
    if (res.status >= 300 && res.status < 400) no("That address sends you somewhere else. Use the final address.");
    if (res.status === 401 || res.status === 403) no(`It refused the key (${res.status}).`);
    if (res.status === 404) no("There's no MCP server at that address (404).");
    const say = await detail(res);
    no(`It answered with an error (${res.status}).${say ? ` ${say}` : ""}`);
  }
  async function testHttp(server) {
    const s = fillIn(server);
    const signal = AbortSignal.timeout(30_000);
    const session = {};
    let id = 0;
    const post = (msg) => http(s.url, { method: "POST", redirect: "manual", signal, headers: { ...s.headers, "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...session }, body: JSON.stringify({ jsonrpc: "2.0", ...msg }) });
    const call = async (method, params) => {
      const mine = ++id;
      const res = await post({ id: mine, method, params });
      if (!res.ok) await refused(res);
      const sid = res.headers.get("mcp-session-id");
      if (sid) session["Mcp-Session-Id"] = sid;
      let answer = null;
      if ((res.headers.get("content-type") ?? "").includes("text/event-stream")) {
        for await (const e of events(res)) {
          const j = safeJson(e.data);
          if (j?.id === mine) {
            answer = j;
            break;
          }
        }
      } else answer = safeJson(await res.text());
      if (!answer) no("That address answers, but not the way an MCP server does.");
      if (answer.error) throw rpcError(answer.error);
      return answer.result;
    };
    const hi = await call("initialize", HELLO);
    if (!hi?.protocolVersion) no("That address answers, but not the way an MCP server does.");
    session["MCP-Protocol-Version"] = hi.protocolVersion;
    await (await post({ method: "notifications/initialized" })).body?.cancel();
    const n = await countTools(call);
    if (session["Mcp-Session-Id"]) http(s.url, { method: "DELETE", headers: { ...s.headers, ...session }, signal: AbortSignal.timeout(5000) }).catch(() => {});
    return n;
  }
  // Match answers to questions by id, for the two transports where they come back on another stream.
  function rpc(send) {
    const waiting = new Map();
    let id = 0;
    return {
      take(msg) {
        const w = waiting.get(msg?.id);
        if (!w) return;
        waiting.delete(msg.id);
        msg.error ? w.reject(rpcError(msg.error)) : w.resolve(msg.result);
      },
      fail(e) {
        for (const w of waiting.values()) w.reject(e);
        waiting.clear();
      },
      call: (method, params) =>
        new Promise((resolve, reject) => {
          waiting.set(++id, { resolve, reject });
          Promise.resolve(send({ jsonrpc: "2.0", id, method, params })).catch(reject);
        }),
    };
  }
  // The older HTTP + SSE transport: a stream to listen on, whose first event names the address to post to.
  async function testSse(server) {
    const s = fillIn(server);
    const stop = new AbortController();
    const signal = AbortSignal.any([AbortSignal.timeout(30_000), stop.signal]);
    const res = await http(s.url, { headers: { ...s.headers, Accept: "text/event-stream" }, redirect: "manual", signal });
    if (!res.ok) await refused(res);
    let postTo;
    const send = async (msg) => {
      const r = await http(postTo, { method: "POST", redirect: "manual", signal, headers: { ...s.headers, "Content-Type": "application/json" }, body: JSON.stringify(msg) });
      if (!r.ok) await refused(r);
    };
    const c = rpc(send);
    try {
      let begin;
      const started = new Promise((ok) => (begin = ok));
      const reader = (async () => {
        for await (const e of events(res)) {
          if (e.event === "endpoint") {
            const to = new URL(e.data, s.url);
            // Our headers carry the key, so they only ever go to the server they were saved for.
            if (to.origin !== new URL(s.url).origin) no("It asks to send messages to another address.");
            postTo = to.href;
            begin();
          } else c.take(safeJson(e.data));
        }
        throw new Refused("The connection was cut off.");
      })();
      reader.catch((e) => c.fail(e));
      await Promise.race([started, reader]);
      await c.call("initialize", HELLO);
      await send({ jsonrpc: "2.0", method: "notifications/initialized" });
      return await countTools(c.call);
    } finally {
      stop.abort();
    }
  }
  // A command: JSON lines over its input and output. The first run may download a package, so it gets longer.
  async function testCommand(server) {
    const s = fillIn(server);
    const [command, ...rest] = commandOf(s);
    const [file, ...first] = opts.path ? [command] : launch(command);
    const child = spawn(file, [...first, ...rest], { cwd: home, env: { ...plain(), ...opts.toolEnv, ...s.env }, ...groupOptions, stdio: ["pipe", "pipe", "pipe"] });
    child.stdin.on("error", () => {});
    const c = rpc((msg) => void child.stdin.write(`${JSON.stringify(msg)}\n`));
    let err = "";
    let buf = "";
    child.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
    child.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        c.take(safeJson(buf.slice(0, i)));
        buf = buf.slice(i + 1);
      }
    });
    const ended = new Promise((_, reject) => {
      child.on("error", (e) => reject(e.code === "ENOENT" ? new Refused(`Can't find the command ${s.command}.`) : e));
      child.on("close", () => {
        const last = err.trim().split("\n").filter((l) => l.trim()).at(-1);
        reject(new Refused(`It stopped right away.${last ? ` ${redact(last).slice(0, 200)}` : ""}`));
      });
    });
    let timer;
    const late = new Promise((_, reject) => (timer = setTimeout(() => reject(new Refused("No answer in 90 seconds.")), 90_000)));
    const work = (async () => {
      await c.call("initialize", HELLO);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
      return countTools(c.call);
    })();
    try {
      return await Promise.race([work, ended, late]);
    } finally {
      clearTimeout(timer);
      ended.catch(() => {});
      work.catch(() => {});
      killGroup(child.pid, "SIGKILL");
    }
  }

  // ---------- skills ----------
  // A skill is a folder with a SKILL.md. `claude -p` loads personal skills from ~/.claude/skills in every folder it runs
  // in (code.claude.com/docs/en/skills, "Choose where skills load"), so that is where they go; a skill that is off waits
  // in a folder Claude Code doesn't read. A marker file says which ones were written or imported in the web app.
  const MARK = ".chatforce.json";
  function skillDir(id) {
    for (const [root, off] of [[F.skills, false], [F.skillsOff, true]]) if (existsSync(join(root, id, "SKILL.md"))) return { path: join(root, id), off };
    return null;
  }
  function skillList() {
    const out = [];
    for (const [root, off] of [[F.skills, false], [F.skillsOff, true]]) {
      let names = [];
      try {
        names = readdirSync(root);
      } catch {}
      for (const id of names) {
        if (id.startsWith(".") || id === "synced" || !existsSync(join(root, id, "SKILL.md"))) continue;
        out.push({ id, name: frontmatter(readText(join(root, id, "SKILL.md")))?.name || id, off, own: existsSync(join(root, id, MARK)) });
      }
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }
  function ownSkill(id) {
    const s = /^[a-z0-9][a-z0-9-]{0,63}$/.test(String(id ?? "")) ? skillDir(id) : null;
    if (!s) no("That skill isn't there any more.");
    if (!existsSync(join(s.path, MARK))) no("That skill wasn't added in Settings, so it can't be changed here.");
    return s;
  }
  // Put a finished folder in place of the skill's old one. `tmp` is on the same disk, so each step is one rename.
  function placeSkill(tmp, id, off) {
    const to = join(off ? F.skillsOff : F.skills, id);
    mkdirSync(dirname(to), { recursive: true });
    const old = `${tmp}.old`;
    const had = existsSync(to);
    if (had) replaceFile(to, old);
    try {
      replaceFile(tmp, to);
    } catch (e) {
      if (had) replaceFile(old, to);
      throw e;
    }
    rmSync(old, { recursive: true, force: true });
  }
  const skillTmp = () => {
    mkdirSync(dirname(F.skills), { recursive: true });
    return mkdtempSync(join(dirname(F.skills), ".skill-"));
  };

  const skillOps = {
    "skill.save": ({ id, name, about, body }) => {
      const label = line(name, "The name", 64);
      const next = slug(label, 64);
      if (!next || RESERVED_SKILLS.has(next)) no("Pick another name, with letters or digits.");
      const old = id ? ownSkill(id) : null;
      if ((!old || next !== id) && skillDir(next)) no(`There's already a skill called ${next}.`);
      const desc = longText(about, "When to use it", 1500).replace(/\s*\n\s*/g, " ");
      const text = longText(body, "The instructions", 200_000);
      // Keep whatever else an imported skill declares (allowed-tools, say) and change only these two.
      const kept = (old ? (frontmatter(readText(join(old.path, "SKILL.md")))?.keys ?? []) : []).filter((k) => k.key !== "name" && k.key !== "description").flatMap((k) => k.raw);
      const file = ["---", `name: ${next}`, `description: ${JSON.stringify(desc)}`, ...kept, "---", "", text, ""].join("\n");
      if (old) {
        writeAtomic(join(old.path, "SKILL.md"), file);
        writeAtomic(join(old.path, MARK), JSON.stringify({ from: null, ...peek(join(old.path, MARK), {}), at: now(), edited: true }) + "\n");
        if (next !== id) replaceFile(old.path, join(dirname(old.path), next));
        return `Saved ${next}.`;
      }
      const tmp = skillTmp();
      try {
        chmodSync(tmp, 0o755);
        writeFileSync(join(tmp, "SKILL.md"), file);
        writeFileSync(join(tmp, MARK), JSON.stringify({ at: now(), from: null }) + "\n");
        placeSkill(tmp, next, false);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
      return `Added ${next}.`;
    },
    "skill.import": async ({ url }) => {
      const src = parseGithub(url);
      const work = skillTmp();
      try {
        const archive = join(work, "repo.tgz");
        const where = await download(src, archive);
        const found = await unpackSkills(archive, where, src, work);
        const from = `https://github.com/${src.owner}/${src.repo}`;
        // Everything is checked before the first one is put in place.
        for (const s of found) {
          const old = skillDir(s.id);
          // Only its own earlier import is replaced: not a skill you wrote, one from elsewhere, or one you changed since.
          if (old) {
            const mark = peek(join(old.path, MARK), {});
            if (String(mark.from ?? "").toLowerCase() !== from.toLowerCase()) no(`There's already a skill called ${s.id}, and it isn't from this repository. Rename or delete it first.`);
            if (mark.edited) no(`You changed ${s.id} after it was imported. Rename or delete it first, or your changes are lost.`);
          }
          s.off = old?.off ?? false;
          writeFileSync(join(s.dir, MARK), JSON.stringify({ at: now(), from }) + "\n");
        }
        for (const s of found) placeSkill(s.dir, s.id, s.off);
        return found.length === 1 ? `Added ${found[0].id}.` : `Added ${found.length} skills: ${list(found.map((s) => s.id))}.`;
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
    },
    "skill.toggle": ({ id, on }) => {
      if (typeof on !== "boolean") no("Say on or off.");
      const s = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(String(id ?? "")) ? skillDir(id) : null;
      if (!s) no("That skill isn't there any more.");
      if (s.off === on) {
        const to = join(on ? F.skills : F.skillsOff, id);
        if (existsSync(to)) no(`There's already a skill called ${id} there.`);
        mkdirSync(dirname(to), { recursive: true });
        replaceFile(s.path, to);
      }
      return `Turned ${id} ${on ? "on" : "off"}.`;
    },
    "skill.delete": ({ id }) => {
      rmSync(ownSkill(id).path, { recursive: true, force: true });
      return `Deleted ${id}.`;
    },
  };

  // ---------- importing skills from GitHub ----------
  // Someone else's archive: only github.com, only public, capped in size at every step, and nothing in it can name a
  // place outside the skill's own folder.
  const MAX_ARCHIVE = 40 * 1024 * 1024;
  const MAX_UNPACKED = 400 * 1024 * 1024;
  const MAX_SKILLS = 50;
  const MAX_FILES = 300;
  const MAX_FILE = 5 * 1024 * 1024;
  const MAX_SKILL = 20 * 1024 * 1024;
  function parseGithub(url) {
    const s = line(url, "The address", 500).replace(/[?#].*$/, "").replace(/\/+$/, "");
    const m = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})(?:\/(?:tree|blob)\/(.+))?$/);
    if (!m) no("Use a github.com address, like https://github.com/owner/repo.");
    const repo = m[2].replace(/\.git$/, "");
    let rest = [];
    try {
      rest = (m[3] ?? "").split("/").filter(Boolean).map(decodeURIComponent);
    } catch {
      no("That address isn't valid.");
    }
    if (/^\.*$/.test(repo) || rest.some((x) => /^\.\.?$/.test(x) || /[\u0000-\u001f\\]/.test(x) || x.includes("/"))) no("That address isn't valid.");
    if (rest.length > 1 && rest.at(-1) === "SKILL.md") rest.pop();
    return { owner: m[1], repo, rest };
  }
  // A branch may have slashes in its name, and the address doesn't say where it ends: try the short reading first.
  async function download({ owner, repo, rest }, file) {
    const tries = rest.length ? rest.slice(0, 4).map((_, i) => [rest.slice(0, i + 1).join("/"), rest.slice(i + 1).join("/")]) : [["HEAD", ""]];
    const signal = AbortSignal.timeout(90_000); // for all of them together: the web app waits two minutes for an answer
    for (const [ref, path] of tries) {
      let res;
      try {
        res = await http(`https://codeload.github.com/${owner}/${repo}/tar.gz/${ref.split("/").map(encodeURIComponent).join("/")}`, { redirect: "manual", signal });
      } catch {
        no("Couldn't reach github.com.");
      }
      if (res.status === 404) {
        await res.body?.cancel();
        continue;
      }
      if (!res.ok) no(`GitHub answered with an error (${res.status}).`);
      let size = 0;
      const out = createWriteStream(file, { flags: "wx", mode: 0o600 });
      try {
        for await (const chunk of res.body) {
          size += chunk.length;
          if (size > MAX_ARCHIVE) no("That repository is too big. The most is 40 MB.");
          if (!out.write(chunk)) await new Promise((ok, bad) => (out.once("drain", ok), out.once("error", bad)));
        }
      } catch (e) {
        throw e instanceof Refused ? e : new Refused("The download was cut off. Try again.");
      } finally {
        await new Promise((ok) => out.end(ok));
      }
      return path;
    }
    no("Can't find that on GitHub. The repository has to be public.");
  }
  // Read a .tar.gz front to back without unpacking it: { path, type, size, mode, read() } per entry.
  async function* entries(file) {
    const src = createReadStream(file).pipe(createGunzip());
    const it = src[Symbol.asyncIterator]();
    let buf = Buffer.alloc(0);
    let total = 0;
    const more = async () => {
      const { value, done } = await it.next().catch(() => no("That archive can't be read."));
      if (done) return null;
      total += value.length;
      if (total > MAX_UNPACKED) no("That repository is too big once unpacked.");
      return value;
    };
    const take = async (n) => {
      const parts = [buf];
      let have = buf.length;
      while (have < n) {
        const c = await more();
        if (!c) return null;
        parts.push(c);
        have += c.length;
      }
      const all = parts.length > 1 ? Buffer.concat(parts) : buf;
      buf = all.subarray(n);
      return all.subarray(0, n);
    };
    const skip = async (n) => {
      while (n > 0) {
        if (!buf.length) {
          const c = await more();
          if (!c) return;
          buf = c;
        }
        const k = Math.min(n, buf.length);
        buf = buf.subarray(k);
        n -= k;
      }
    };
    const text = (h, at, len) => {
      const b = h.subarray(at, at + len);
      const end = b.indexOf(0);
      return b.toString("utf8", 0, end < 0 ? len : end);
    };
    const number = (h, at, len) => (h[at] & 0x80 ? no("That archive can't be read.") : parseInt(text(h, at, len).trim() || "0", 8) || 0);
    let next = {};
    try {
      for (;;) {
        const h = await take(512);
        if (!h || h.every((x) => x === 0)) return;
        const type = String.fromCharCode(h[156] || 48);
        const size = next.size ?? number(h, 124, 12);
        const pad = (512 - (size % 512)) % 512;
        if (type === "x" || type === "L") {
          if (size > 1_000_000) no("That archive can't be read.");
          const body = (await take(size)) ?? no("That archive can't be read.");
          await skip(pad);
          if (type === "L") next.path = text(body, 0, size);
          else
            for (let i = 0; i < size; ) {
              const sp = body.indexOf(32, i);
              const len = Number(body.toString("latin1", i, sp));
              if (sp < 0 || !Number.isInteger(len) || len < 4) break;
              const [, k, v] = body.toString("utf8", sp + 1, i + len - 1).match(/^([^=]*)=([\s\S]*)$/) ?? [];
              if (k === "path") next.path = v;
              if (k === "size") next.size = Number(v) || 0;
              i += len;
            }
          continue;
        }
        const prefix = text(h, 257, 5) === "ustar" ? text(h, 345, 155) : "";
        const path = next.path ?? (prefix ? `${prefix}/` : "") + text(h, 0, 100);
        const mode = number(h, 100, 8);
        next = {};
        let left = size;
        if (type !== "g")
          yield {
            path, type, size, mode,
            read: async () => {
              left = 0;
              return (await take(size)) ?? no("That archive can't be read.");
            },
          };
        await skip(left + pad);
      }
    } finally {
      src.destroy();
    }
  }
  async function unpackSkills(archive, where, src, work) {
    // First pass: what is in there. GitHub puts everything in one top folder, <repo>-<commit>/.
    const files = new Map();
    const links = [];
    let count = 0;
    for await (const e of entries(archive)) {
      if (++count > 50_000) no("That repository has too many files.");
      const parts = e.path.replace(/\/+$/, "").split("/");
      if (e.path.startsWith("/") || /[\u0000-\u001f\\]/.test(e.path) || parts.some((p) => p === ".." || p === "." || p === "")) no("That archive has a file with an unsafe path, so nothing was imported.");
      const path = parts.slice(1).join("/");
      if (e.type === "0" || e.type === "7") files.set(path, e);
      else if (e.type !== "5") links.push(path);
    }
    const inside = (dir, p) => !dir || p.startsWith(`${dir}/`);
    const isSkill = (p) => p === "SKILL.md" || p.endsWith("/SKILL.md");
    const dirOf = (p) => p.split("/").slice(0, -1).join("/");
    let dirs = files.has(where ? `${where}/SKILL.md` : "SKILL.md") ? [where] : [...files.keys()].filter((p) => isSkill(p) && inside(where, p)).map(dirOf);
    dirs = dirs.sort((a, b) => a.length - b.length).filter((d, i, all) => !all.slice(0, i).some((o) => o !== d && inside(o, d)));
    if (!dirs.length) no("There's no SKILL.md there.");
    if (dirs.length > MAX_SKILLS) no(`There are ${dirs.length} skills there. Use the address of one folder.`);
    const found = [];
    const owner = new Map(); // file in the archive → { skill, rel }
    for (const dir of dirs) {
      const label = dir.split("/").at(-1) || src.repo;
      if (links.some((p) => inside(dir, p))) no(`${label} has a link in it instead of a file, so it wasn't imported.`);
      const skill = { label, dir: join(work, `s${found.length}`), files: 0, bytes: 0 };
      for (const [p, e] of files) {
        if (!inside(dir, p)) continue;
        const rel = dir ? p.slice(dir.length + 1) : p;
        // Hidden files stay out: .git leftovers, and .claude-plugin, which would let a skill bring hooks along.
        if (rel.split("/").some((x) => x.startsWith("."))) continue;
        if (rel.length > 300 || e.size > MAX_FILE) no(`${label} has a file that is too big (${rel.slice(0, 80)}).`);
        skill.files++;
        skill.bytes += e.size;
        if (skill.files > MAX_FILES || skill.bytes > MAX_SKILL) no(`${label} is too big. The most is ${MAX_FILES} files and 20 MB.`);
        owner.set(p, { skill, rel });
      }
      found.push(skill);
    }
    // Second pass: copy just those files.
    for await (const e of entries(archive)) {
      const o = owner.get(e.path.replace(/\/+$/, "").split("/").slice(1).join("/"));
      if (!o || !(e.type === "0" || e.type === "7")) continue;
      const to = join(o.skill.dir, o.rel);
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, await e.read(), { flag: "wx", mode: e.mode & 0o100 ? 0o755 : 0o644 });
    }
    const seen = new Set();
    for (const s of found) {
      const fm = frontmatter(readText(join(s.dir, "SKILL.md")));
      if (!fm || !(fm.description || fm.name)) no(`${s.label}/SKILL.md has no name and description at the top, so it wasn't imported.`);
      s.id = slug(fm.name || s.label, 64);
      if (!s.id || RESERVED_SKILLS.has(s.id) || seen.has(s.id)) no(`${s.label} has a name that can't be used.`);
      seen.add(s.id);
    }
    return found;
  }

  // ---------- members ----------
  // The emoji is part of the name in team.json ("Designer 🎨"), which is how Discord and the web app show it.
  const nameParts = (m) => {
    const x = String(m?.name ?? "").match(/^(.+?)\s+([^\s\p{L}\p{N}]+)$/u);
    return x ? { name: x[1], emoji: x[2] } : { name: String(m?.name ?? ""), emoji: "" };
  };
  const plainName = (m) => nameParts(m).name;
  const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d]*$/u;
  const lead = () => (opts.lead ? opts.lead() : (F.config ? peek(F.config, {}).lead : null) ?? "ceo");
  const theMember = (t, key) => (MEMBER.test(String(key ?? "")) && Object.hasOwn(t, key) ? t[key] : no("There's no such team member."));
  const checkModel = (model) => (model === null || model === "" || model === undefined ? null : isModel(model) ? model : no("That model isn't available. Add it to a provider first."));

  const memberOps = {
    "member.save": ({ key, name, emoji, role, instructions, model, tools, heavy }) => {
      const t = load(F.team, {});
      const old = key ? theMember(t, key) : null;
      const label = line(name, "The name", 40);
      if (/[@#:`<>*_]/.test(label)) no("The name can't have @ # : ` < > * or _ in it.");
      const face = emoji === undefined ? nameParts(old).emoji : line(emoji, "The emoji", 16, { optional: true });
      if (face && !EMOJI.test(face)) no("The emoji must be one emoji.");
      const next = { ...old };
      next.name = face ? `${label} ${face}` : label;
      if (Object.entries(t).some(([k, m]) => k !== key && !m.firedAt && plainName(m).toLowerCase() === label.toLowerCase())) no(`There's already someone called ${label}.`);
      if (role !== undefined || !old) next.role = longText(role, "The role", 500).replace(/\s*\n\s*/g, " ");
      if (instructions !== undefined) {
        const text = longText(instructions, "The instructions", 30_000, { optional: true });
        if (text) next.instructions = text;
        else delete next.instructions;
      }
      if (model !== undefined) {
        // A model that was picked before and is still written there may stay, even if it isn't on today's list.
        const m = old?.model && model === old.model ? old.model : checkModel(model);
        if (m) next.model = m;
        else delete next.model;
      }
      if (heavy !== undefined) {
        if (typeof heavy !== "boolean") no("Heavy is on or off.");
        if (heavy) next.heavy = true;
        else delete next.heavy;
      }
      let id = key;
      if (!old) {
        id = unique((slug(label) || "member").replace(/^(?=[^a-z])/, "m-").slice(0, 40), (x) => Object.hasOwn(t, x) || RESERVED_MEMBERS.has(x));
        next.agent = true;
        next.avatar ??= `https://api.dicebear.com/9.x/bottts/png?seed=${encodeURIComponent(id)}`;
      }
      const access = tools === undefined ? [] : memberTools(id, tools);
      t[id] = next;
      save(F.team, t);
      access.forEach(([tool, who], i) => saveMeta(tool, { access: who }, { back: !i }));
      return old ? `Saved ${label}.` : `${label} joined the team.`;
    },
    // They stop getting work; their folder, chats and work logs stay, and restore brings them back.
    "member.remove": ({ key }) => {
      const t = load(F.team, {});
      const m = theMember(t, key);
      if (key === lead()) no(`${plainName(m)} leads the team. Make someone else the lead first.`);
      if (m.agent !== true) no(`${plainName(m)} can't be removed.`);
      t[key] = { ...m, agent: false, firedAt: now() };
      save(F.team, t);
      return `${plainName(m)} left the team.`;
    },
    "member.restore": ({ key }) => {
      const t = load(F.team, {});
      const m = theMember(t, key);
      if (!m.firedAt) no(`${plainName(m)} is already on the team.`);
      const { firedAt, ...rest } = m;
      t[key] = { ...rest, agent: true };
      save(F.team, t);
      return `${plainName(m)} is back on the team.`;
    },
    "model.member": ({ key, model }) => {
      const t = load(F.team, {});
      const m = theMember(t, key);
      const next = checkModel(model);
      if (next) m.model = next;
      else delete m.model;
      save(F.team, t);
      return `Saved. ${plainName(m)}'s next run uses it.`;
    },
    "model.project": ({ slug: project, model }) => {
      if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(String(project ?? "")) || !existsSync(join(F.projects, project, "project.json"))) no("There's no such project.");
      const o = load(F.projectModels, {});
      const next = checkModel(model);
      if (next) o[project] = next;
      else delete o[project];
      save(F.projectModels, o, { back: false });
      return "Saved. The next run in this project uses it.";
    },
  };
  // A member's tool list only decides about tools that are given out person by person. One that everyone has stays
  // everyone's: leaving it out of a form must not quietly take it away from the next person who is hired.
  function memberTools(key, tools) {
    if (!Array.isArray(tools)) no("The tools aren't in the right form.");
    for (const id of tools) theTool(id);
    const want = new Set(tools);
    const out = [];
    for (const id of Object.keys(mcpServers())) {
      const t = toolOf(id);
      if (t.access === "all" || want.has(id) === t.access.includes(key)) continue;
      out.push([id, want.has(id) ? [...t.access, key] : t.access.filter((k) => k !== key)]);
    }
    return out;
  }

  // ---------- company ----------
  const companyOps = {
    "company.set": ({ field, value }) => {
      const c = load(F.config, {});
      if (field === "name") c.company = line(value, "The name", 60);
      else if (field === "owner") c.owner = { ...(isObj(c.owner) ? c.owner : {}), title: line(value, "The name", 40) };
      else if (field === "language") c.language = line(value, "The language", 40);
      else if (field === "lead") {
        const m = theMember(team(), value);
        if (m.agent !== true) no(`${plainName(m)} can't lead the team.`);
        c.lead = value;
      } else no("Unknown setting.");
      save(F.config, c);
      return "Saved.";
    },
  };
  function company() {
    const c = peek(F.config, {});
    return { name: c.company ?? null, owner: c.owner?.title ?? null, language: c.language ?? null, lead: lead() };
  }

  const secretOps = {
    "secret.set": ({ name, value }) => {
      const v = checkSecret(name, value);
      const had = has(name);
      writeSecrets({ [name]: v });
      return `${had ? "Replaced" : "Added"} ${name}.`;
    },
    "secret.delete": ({ name }) => {
      if (!SECRET_NAME.test(String(name ?? "")) || !Object.hasOwn(secrets(), name)) no("That secret isn't there any more.");
      writeSecrets({ [name]: null });
      return `Deleted ${name}.`;
    },
  };

  // ---------- together ----------
  // `args` always arrives as an object, so a missing one reads as a missing field and not as a crash.
  const all = { ...providerOps, ...toolOps, ...skillOps, ...memberOps, ...(F.config ? companyOps : {}), ...secretOps };
  const ops = Object.fromEntries(Object.entries(all).map(([k, f]) => [k, async (args) => f(isObj(args) ? args : {})]));

  function snapshot() {
    const tests = state().tests;
    const servers = Object.keys(mcpServers()).map(toolOf);
    const target = (s) => (s.url ? s.url : [s.command, ...(s.args ?? [])].join(" "));
    // Nothing here should hold a value. If a file was edited by hand and does, its name is shown instead. Ids, catalog
    // names and models are left as they are: the web app needs them to edit and remove the thing.
    const provider = ([id, p]) => {
      const env = named(takeEnvKeys(id, p.env ?? {}).env);
      return { id, catalog: p.catalog ?? null, name: p.name ?? id, base: Object.entries(env).find(([k]) => /BASE_URL$/.test(k))?.[1] ?? null, env, models: p.models ?? [], missing: missingOf(p.env), test: tests[`provider:${id}`] ?? null };
    };
    const tool = (t) => {
      const { server, raws } = takeKeys(t.id, t.server);
      return {
        id: t.id, catalog: t.catalog, name: t.name, type: t.server.type ?? (t.server.url ? "http" : "stdio"), target: named(target(server)).slice(0, 500),
        fields: named(withoutKeys(t.fields, raws)), access: t.access, off: t.off, missing: missingOf(t.server), test: tests[`tool:${t.id}`] ?? null,
      };
    };
    return {
      claude: { login: claudeLogin() },
      providers: Object.entries(providers()).map(provider),
      models: models(),
      tools: { mcp: servers.map(tool), skills: skillList() },
      ...(F.config ? { company: company() } : {}),
    };
  }

  return {
    ops,
    // Operations that talk to another server or start a program: run these beside the queue, not in it.
    slow: new Set(["provider.test", "tool.test", "skill.import"]),
    can: ["provider", "tool", "skill", "member", ...(F.config ? ["company"] : [])],
    snapshot, route, envFor, toolsFor, engineTools, secretsFor, secrets, redact, redactDeep, liveMask, isModel, models, claudeLogin, forgetLogin,
    setSecrets: (values) => writeSecrets(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v === null ? null : checkSecret(k, v)]))),
    files: F,
  };
}
