// code.mjs — a project's files, changes and repository, for the web app. The web app has no access to them itself: it
// leaves a question in OUTBOX/code/ and the daemon (agent.mjs) answers in agents/_code/<id>.json, with the engine's own
// calls for listing, searching, comparing and committing. hq/code.mjs is the other side; docs/code.md says what goes over.
//
//   { id, op, slug, at, …arguments }  →  { done: true, … } or { done: true, error, status } or { step } while it works
//
// Every path is checked here again: a question is only as trustworthy as whoever can write into the outbox.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, rmSync, statSync, watch, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { basename, dirname, join, relative, sep } from "node:path";
import { AGENTS, LOCAL, OUTBOX, PROJECTS, ROOT, TOOLS, config, readJson, writeJson } from "./lib.mjs";
import { BUN, WINDOWS, baseEnv, replaceFile, which } from "./os.mjs";

export const ASKED = join(OUTBOX, "code");
export const ANSWERED = join(AGENTS, "_code");
const MAX_TEXT = 2_000_000; // of a file that is shown as text
const MAX_BYTES = 25_000_000; // of a picture or a download
const MAX_PATCH = 6_000_000;
const KEEP_MS = 2 * 60_000; // an answer nobody fetched
const REPOS = 20;
const LISTED = 2000; // files in one list of changes, for the page
const GITHUB_API = process.env.CF_GITHUB_API || "https://api.github.com";

class Refused extends Error {
  constructor(message, status = 400, more = {}) {
    super(message);
    Object.assign(this, { status, more });
  }
}
const no = (message, status, more) => {
  throw new Refused(message, status, more);
};
const GONE = "That isn't there any more.";
// The team's board is in the project's folder, and in older projects also in its history. It changes all the time and is
// no part of the work: it is never shown as a change, never committed from here, and above all never discarded.
export const BOARD = "project.json";

// ---------- paths ----------
// "src/a b.txt" inside a project, and nothing that leaves it: not by its name and not through a link. A repository's own
// folder stays closed: its settings can hold a key, and could be made to run something.
function inside(root, path, { missing = false, folder = false } = {}) {
  const p = String(path ?? "").replace(/\/+$/, "");
  if (p.length > 4096 || /[\0\r\n]/.test(p) || /^[A-Za-z]:|^[\\/~]/.test(p) || String(path) === "/") no("That isn't a path in this project.");
  const parts = p.split("/").filter(Boolean);
  if (parts.some((x) => x === ".." || x === "." || x.toLowerCase() === ".git" || (WINDOWS && x.includes("\\")))) no("That isn't a path in this project.");
  const full = join(root, ...parts);
  const top = realpathSync(root);
  // The nearest part that exists decides where it really is.
  let real = full;
  while (!existsSync(real) && real !== root) real = dirname(real);
  real = realpathSync(real);
  if (real !== top && !real.startsWith(top + sep)) no("That is a link to somewhere outside this project.", 403);
  if (relative(top, real).split(sep).some((x) => x.toLowerCase() === ".git")) no("That isn't a path in this project.");
  const s = statSync(full, { throwIfNoEntry: false });
  if (!s && !missing) no(GONE, 404);
  if (s && (folder ? !s.isDirectory() : !s.isFile() && !missing)) no(folder ? "That isn't a folder." : "That isn't a file.");
  return { full, path: parts.join("/"), stat: s };
}
// The folders of a project that are repositories: its own first, then up to two levels down.
function reposOf(root) {
  const out = existsSync(join(root, ".git")) ? [""] : [];
  const look = (dir, depth) => {
    let list = [];
    try {
      list = readdirSync(join(root, dir), { withFileTypes: true });
    } catch {}
    for (const d of list) {
      if (!d.isDirectory() || d.name.startsWith(".") || d.name === "node_modules" || out.length >= REPOS) continue;
      const at = dir ? `${dir}/${d.name}` : d.name;
      if (existsSync(join(root, at, ".git"))) out.push(at);
      else if (depth < 2) look(at, depth + 1);
    }
  };
  look("", 1);
  return out;
}

// ---------- files ----------
const hashOf = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 32);
const TYPES = [
  ["image/png", (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47],
  ["image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ["image/gif", (b) => b.toString("latin1", 0, 4) === "GIF8"],
  ["image/webp", (b) => b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP"],
  ["image/avif", (b) => /^ftypavi[fs]/.test(b.toString("latin1", 4, 12))],
  ["application/pdf", (b) => b.toString("latin1", 0, 5) === "%PDF-"],
];
const typeOf = (head) => TYPES.find(([, is]) => is(head))?.[0] ?? null;
function start(full, n) {
  const fd = openSync(full, "r");
  try {
    const b = Buffer.alloc(n);
    return b.subarray(0, readSync(fd, b, 0, n, 0));
  } finally {
    closeSync(fd);
  }
}
const isText = (buf) => {
  if (buf.subarray(0, 8192).includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf, { stream: true }); // half a letter at the end is fine
    return true;
  } catch {
    return false;
  }
};
function readFile(root, path) {
  const f = inside(root, path);
  const size = f.stat.size;
  const cut = size > MAX_TEXT;
  const buf = cut ? start(f.full, MAX_TEXT) : readFileSync(f.full);
  if (!isText(buf)) return { path: f.path, size, binary: true, type: typeOf(buf.subarray(0, 16)) };
  return { path: f.path, text: new TextDecoder().decode(buf), size, hash: cut ? null : hashOf(buf), cut, readOnly: cut };
}
function saveFile(root, { path, text, was, force }) {
  if (typeof text !== "string" || text.length > MAX_TEXT) no("That is too much text for one file.");
  const f = inside(root, path, { missing: true });
  if (!f.path) no("That isn't a file.");
  if (f.stat && !f.stat.isFile()) no("That isn't a file.");
  const old = f.stat ? readFileSync(f.full) : null;
  if (!force && (old ? hashOf(old) : null) !== (was ?? null)) no("The file has changed since you opened it.", 409, { changed: true });
  // A text field in a browser knows one kind of line end; the file keeps its own.
  const crlf = !!old && /\r\n/.test(old.toString("utf8")) && !/(^|[^\r])\n/.test(old.toString("utf8"));
  const buf = Buffer.from(crlf ? text.replace(/\r?\n/g, "\r\n") : text);
  mkdirSync(dirname(f.full), { recursive: true });
  // In place, so that it keeps its rights and stays what a link points at.
  writeFileSync(f.full, buf);
  return { hash: hashOf(buf) };
}

// ---------- git, for the little the engine has no call for ----------
// What Git needs to work for the team, given to the engine as settings of its own process: the GitHub account from
// Settings as the sign-in, main as the first branch (as board.mjs makes it), and a name for whoever commits when this
// computer has none.
export function gitEnv() {
  const quoted = (v) => `'${String(v).replaceAll("\\", "/").replaceAll("'", "'\\''")}'`;
  const set = [["init.defaultBranch", "main"], ["credential.https://github.com.helper", `!${[BUN, join(TOOLS, "github-key.mjs"), ROOT, LOCAL ? 1 : 0].map(quoted).join(" ")}`]];
  const mail = spawnSync(which("git") ?? "git", ["config", "--global", "user.email"], { encoding: "utf8", windowsHide: true, timeout: 10_000 });
  if (!mail.stdout?.trim()) set.push(["user.name", String(config().owner.name ?? config().owner.title)], ["user.email", "owner@chatforce.local"]);
  return Object.fromEntries([["GIT_CONFIG_COUNT", String(set.length)], ...set.flatMap(([k, v], i) => [[`GIT_CONFIG_KEY_${i}`, k], [`GIT_CONFIG_VALUE_${i}`, v]])]);
}
let own = null;
const FORMAT = "%H%x1f%s%x1f%aI%x1f%an";
function git(cwd, args, { ok = false, paths = null, ms = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    // Looking never writes, and nothing waits for a password.
    const env = { ...baseEnv(), ...(own ??= gitEnv()), ...(process.env.GIT_CONFIG_GLOBAL ? { GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL } : {}), GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" };
    const p = spawn(which("git") ?? "git", ["-c", "core.quotepath=off", ...args, ...(paths ? ["--pathspec-from-file=-", "--pathspec-file-nul"] : [])], { cwd, env, windowsHide: true, stdio: [paths ? "pipe" : "ignore", "pipe", "pipe"], timeout: ms });
    // Any number of files: a command line has room for a few hundred on Windows.
    if (paths) p.stdin.on("error", () => {}), p.stdin.end(paths.join("\0"));
    const out = [];
    let err = "";
    let n = 0;
    p.stdout.on("data", (d) => ((n += d.length) <= MAX_BYTES ? out.push(d) : p.kill()));
    p.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
    p.on("error", (e) => reject(e.code === "ENOENT" ? new Refused("Git isn't installed on this computer.") : e));
    p.on("close", (code) => {
      if (code === 0 || ok) return resolve({ code, out: Buffer.concat(out).toString("utf8"), err });
      reject(Object.assign(new Refused(sayGit(err)), { detail: `git ${args[0]}: ${err}` }));
    });
  });
}
const lines = (r) => r.out.split("\n").filter(Boolean);
const ignored = async (cwd, path) => (await git(cwd, ["check-ignore", "-q", "--", path], { ok: true })).code === 0;
// Repositories of their own in this one's folder, as a tool leaves them that starts a project in a project. Git takes
// them for files that are new, and then adds an empty reference, or refuses to do anything at all.
const strangers = async (cwd) => (await git(cwd, ["ls-files", "-z", "--others", "--exclude-standard"], { ok: true })).out.split("\0").filter((f) => f.endsWith("/")).map((f) => f.slice(0, -1));
const shelf = async (cwd) => lines(await git(cwd, ["stash", "list", "--format=%H"], { ok: true }));

// What went wrong, in words for someone who doesn't use Git: by what Git or the engine said.
const SAID = [
  [/authentication failed|could not read username|permission denied \(publickey|terminal prompts disabled|invalid credentials|HTTP 40[13]|not signed in|no github credential/i, "The remote repository refused the sign-in. Connect GitHub in Settings."],
  [/non-fast-forward|fetch first|tip of your current branch is behind|push_rejected_non|has commits this branch doesn't have/i, "The remote repository has newer commits. Pull first."],
  [/name already exists on this account/i, "There is a repository with that name already."],
  [/exceeds GitHub's file size limit|large files detected/i, "A file is too large for GitHub. It takes up to 100 MB."],
  [/push protection|contains secrets/i, "GitHub refused it, because there is a secret in a commit."],
  [/repository not found|does not appear to be a git repository/i, "The remote repository can't be found, or this account may not see it."],
  [/could not resolve host|unable to access|connection (timed out|refused)|remote_unreachable/i, "The remote repository can't be reached."],
  [/no configured push destination|no (git )?remote|has no upstream|no tracking information|no such remote|does not have a remote/i, "This repository has no remote yet."],
  [/local changes to the following files would be overwritten|commit your changes or stash|working tree has|uncommitted/i, "There are changes that aren't committed yet. Commit or discard them first."],
  [/have the initial commit yet|src refspec|unknown revision|ambiguous argument 'HEAD'|bad revision 'HEAD'/i, "There is no commit in this repository yet."],
  [/is the base branch|detached head/i, "A pull request needs a branch of its own. Make a new branch first."],
  [/already exists/i, "A branch with that name is there already."],
  [/not a valid branch name|invalid (ref|branch)/i, "That isn't a name for a branch."],
  [/please tell me who you are|unable to auto-detect email/i, "Git doesn't know who commits. Set your name and email in Git first."],
  [/nothing to commit|no changes/i, "There is nothing to commit."],
  [/index\.lock|another git process/i, "Another program is working in this repository. Try again in a moment."],
  [/conflict/i, "There are conflicts that have to be solved first."],
  [/not a git repository/i, "This isn't a repository."],
  [/hook/i, "A hook of this repository stopped it."],
];
// The engine's own sentence first, and then the reason behind it.
const sayGit = (text, why = "") => [text, why].map((t) => SAID.find(([is]) => is.test(t))?.[1]).find(Boolean) ?? "Git couldn't do that.";
const wholeOf = (e) => [e.message, e.why].filter(Boolean).join(" ");

// ---------- answering ----------
// engine: createEngine() of engine.mjs. busy(slug): whether an agent works there now. ready(): why the engine can't be
// asked yet, or null. account(): gives the engine the GitHub account of Settings, as it is now, and says
// { github: its token }. writer(): what writes commit messages, set up in the engine. redact: hides the team's secrets.
export function createDesk({ engine, busy = () => false, ready = () => null, account = async () => {}, writer = async () => {}, redact = (s) => s, log = console.log }) {
  const prs = new Map(); // folder → what the remote said last: { pr, at }
  const steps = new Map(); // question → where it is, for work that takes longer

  const projectOf = (slug) => {
    if (typeof slug !== "string" || !/^[\p{L}\p{N}][\p{L}\p{N}._ -]{0,99}$/u.test(slug) || !existsSync(join(PROJECTS, slug, "project.json"))) no("There is no such project.", 404);
    return join(PROJECTS, slug);
  };
  // The repository a question is about. The board is ours, and no part of the project's history.
  function repoOf(root, repo) {
    const at = String(repo ?? "");
    if (!reposOf(root).includes(at)) no("This isn't a repository.", 404);
    const cwd = at ? inside(root, at, { folder: true }).full : root;
    if (!at) hideBoard(root);
    return cwd;
  }
  const call = async (tag, payload, each) => {
    try {
      return await engine.call(tag, payload, each);
    } catch (e) {
      log(`code: ${tag}: ${redact(wholeOf(e))}`);
      throw new Refused(sayGit(e.message, e.why));
    }
  };
  // The engine compares only in folders it knows as a project.
  const known = (root, slug) => engine.project(root, slug);

  async function changedFiles(root, slug, cwd) {
    await known(root, slug);
    const [r, not] = await Promise.all([call("review.getDiffPreview", { cwd, sourceKind: "working-tree", metadataOnly: true }), apart(root, cwd)]);
    return (await filesOf(cwd, r.sources?.find((s) => s.kind === "working-tree"))).filter((f) => !not.includes(f.path));
  }
  // The engine leaves the list out when there are too many new files (5,000, or 256 MB of them). Git's own list has no
  // such limit, but doesn't say how long a new file is.
  async function filesOf(cwd, s) {
    if (!s || s.files) return (s?.files ?? []).map(fileOf);
    const base = s.kind === "branch-range" ? s.mergeBase : (await git(cwd, ["rev-parse", "-q", "--verify", "HEAD"], { ok: true })).code === 0 ? "HEAD" : EMPTY;
    const [known, others] = await Promise.all([base ? git(cwd, ["diff", "-M", "--raw", "--numstat", "-z", base, "--"]) : { out: "" }, git(cwd, ["ls-files", "-z", "--others", "--exclude-standard"])]);
    return [...rawFiles(known.out), ...others.out.split("\0").filter(Boolean).map((p) => ({ path: p.replace(/\/$/, ""), from: null, kind: "new", add: 0, del: 0 }))];
  }
  // What lies in the folder and is no part of its repository: the team's board, and other repositories.
  const apart = async (root, cwd) => [...(cwd === root ? [BOARD] : []), ...(await strangers(cwd))];
  const fileOf = (f) => ({ path: f.path, from: f.previousPath && f.previousPath !== f.path ? f.previousPath : null, kind: f.changeType ?? "change", add: f.additions, del: f.deletions });

  const ops = {
    async git({ root, slug, repo, fresh }) {
      const repos = reposOf(root);
      const at = repos.includes(repo ?? "") ? (repo ?? "") : (repos[0] ?? "");
      const base = { repos, repo: at, busy: !!busy(slug) };
      if (!repos.length) return { ...base, is: false };
      const cwd = repoOf(root, at);
      if (fresh) await account();
      const [st, files, count, url] = await Promise.all([
        call("vcs.refreshStatus", fresh ? { cwd } : { cwd, localOnly: true }),
        changedFiles(root, slug, cwd),
        git(cwd, ["rev-list", "--left-right", "--count", "@{upstream}...HEAD"], { ok: true }),
        git(cwd, ["remote", "get-url", "origin"], { ok: true }),
      ]);
      if (fresh) prs.set(cwd, { pr: st.pr ?? null, branch: st.refName });
      const seen = prs.get(cwd);
      const pr = seen?.branch === st.refName ? seen?.pr : null;
      const [behind, ahead] = count.code === 0 ? count.out.trim().split(/\s+/).map(Number) : [0, 0];
      return {
        ...base, is: true, branch: st.refName ?? null, main: !!st.isDefaultRef, sha: st.headSha ?? null,
        remote: url.code === 0 ? remoteOf(url.out.trim(), st.sourceControlProvider) : null,
        upstream: count.code === 0, ahead, behind,
        files: files.slice(0, LISTED).map(({ path, from, kind, add, del }) => ({ path, from, kind, add, del })),
        ...sums(files),
        pr: pr ? { number: pr.number, title: pr.title, url: pr.url, state: pr.state, draft: !!pr.isDraft } : null,
      };
    },
    // With a path: the patch of that file alone, for one the whole patch had no room for. `from`: its name before.
    async diff({ root, slug, repo, of, space, path, from }) {
      if (String(of).startsWith("run:")) return runDiff(String(of).slice(4), slug, space, path);
      const cwd = repoOf(root, repo);
      for (const p of [path, from]) if (p) inside(root, repo ? `${repo}/${p}` : p, { missing: true });
      await known(root, slug);
      const which = of === "changes" ? { sourceKind: "working-tree" } : of === "branch" ? { sourceKind: "branch-range" } : /^[0-9a-f]{7,64}$/.test(of) ? { commitSha: of } : no("That isn't something to compare.");
      const file = path ? { file: { path, previousPath: from || null, sourceKind: which.commitSha ? "commit" : which.sourceKind } } : {};
      const [r, not] = await Promise.all([call("review.getDiffPreview", { cwd, ...which, ...file, ...(space ? { ignoreWhitespace: true } : {}) }), apart(root, cwd)]);
      const s = r.sources?.find((x) => (which.commitSha ? x.kind === "commit" : x.kind === which.sourceKind));
      if (path) return { of, path, ...onePatch(s?.diff ?? "", s?.truncated) };
      return { of, title: s?.commitSubject ?? s?.title ?? "", base: s?.baseRef ?? null, head: s?.headRef ?? null, ...patchOf(s?.diff ?? "", await filesOf(cwd, s), s?.truncated, not) };
    },
    async commits({ root, repo }) {
      const r = await git(repoOf(root, repo), ["log", "-n", "101", `--format=${FORMAT}`], { ok: true });
      const list = r.code === 0 ? lines(r).map((l) => l.split("\x1f")).map(([sha, subject, at, by]) => ({ sha, subject, at, by })) : [];
      return { commits: list.slice(0, 100), more: list.length > 100 };
    },
    async branches({ root, repo, q }) {
      const cwd = repoOf(root, repo);
      const ask = { cwd, limit: 100, ...(q ? { query: String(q).slice(0, 200) } : {}) };
      const r = await call("vcs.listRefs", ask);
      return { branches: r.refs.map((b) => ({ name: b.name, current: b.current, main: b.isDefault, remote: !!b.isRemote })), more: r.nextCursor !== null };
    },
    async files({ root, path }) {
      const at = inside(root, path, { folder: true }).path;
      const r = await call("projects.listEntries", { cwd: root, directoryPath: at });
      return { path: at, entries: entriesOf(r.entries), more: r.truncated };
    },
    async find({ root, q, in: where }) {
      const query = String(q ?? "").slice(0, 200);
      if (!query.trim()) return where === "text" ? { matches: [], more: false } : { entries: [], more: false };
      if (where === "text") {
        const r = await call("projects.searchContents", { cwd: root, query, limit: 200, caseSensitive: false, wholeWord: false, useRegex: false });
        return { matches: r.matches.map((m) => ({ path: m.path, line: m.lineNumber, text: m.lineContent.slice(0, 500), ranges: m.matchRanges.map((x) => [x.start, x.end]) })), more: r.truncated };
      }
      const r = await call("projects.searchEntries", { cwd: root, query: query.trim(), limit: 100 });
      return { entries: entriesOf(r.entries, false), more: r.truncated };
    },
    file: ({ root, path }) => readFile(root, path),
    // The bytes go next to the answer, as they are.
    raw({ root, path, id }) {
      const f = inside(root, path);
      if (f.stat.size > MAX_BYTES) no("That file is too large to show here.", 413);
      const buf = readFileSync(f.full);
      writeFileSync(join(ANSWERED, `${id}.bin`), buf, { mode: 0o640 });
      return { path: f.path, name: basename(f.path), size: buf.length, type: typeOf(buf.subarray(0, 16)) ?? (/\.svg$/i.test(f.path) && isText(buf) ? "image/svg+xml" : null) };
    },
    save: ({ root, ...a }) => saveFile(root, a),

    // The pull request is a step of its own: when it fails, what is committed and pushed is still said to be.
    async commit(a) {
      const done = await stacked(a, a.push || a.pr ? "commit_push" : "commit");
      if (!a.pr) return done;
      return openPr(a).then((r) => ({ ...done, pr: r.pr }), (e) => ({ ...done, note: e.message }));
    },
    push: (a) => stacked(a, "push"),
    pr: (a) => openPr(a),
    // The engine's own pull gives up as soon as both sides have something new. Then this puts them together, and when the
    // same lines changed on both, everything stays as it was.
    async pull({ root, repo }) {
      const cwd = repoOf(root, repo);
      const merging = async () => (await git(cwd, ["rev-parse", "-q", "--verify", "MERGE_HEAD"], { ok: true })).code === 0;
      if (await merging()) no("There are conflicts that have to be solved first.", 409);
      const up = await git(cwd, ["rev-parse", "-q", "--verify", "@{upstream}"], { ok: true });
      if (up.code !== 0) no(sayGit("no upstream"));
      await git(cwd, ["fetch", "-q"], { ms: 5 * 60_000 });
      const behind = Number((await git(cwd, ["rev-list", "--count", "HEAD..@{upstream}"])).out);
      if (!behind) return { pulled: false };
      const r = await git(cwd, ["merge", "-q", "--no-edit", "@{upstream}"], { ok: true, ms: 60_000 });
      if (r.code === 0) return { pulled: true };
      if (!(await merging())) no(sayGit(r.err));
      await git(cwd, ["merge", "--abort"]);
      no("The same lines changed here and in the remote repository. Ask an agent to pull and solve it.", 409);
    },
    async branch({ root, repo, name }) {
      return { branch: (await call("vcs.createRef", { cwd: repoOf(root, repo), refName: branchName(name), switchRef: true })).refName };
    },
    async switch({ root, repo, name, slug }) {
      if (busy(slug)) no("An agent is working in this project. Switch when it is done.", 409);
      return { branch: (await call("vcs.switchRef", { cwd: repoOf(root, repo), refName: branchName(name) })).refName };
    },
    async init({ root }) {
      if (reposOf(root).includes("")) no("This is a repository already.", 409);
      await call("vcs.init", { cwd: root });
      hideBoard(root);
      return {};
    },
    async publish({ root, repo, name, private: hidden }) {
      if (!/^[A-Za-z0-9._-]{1,100}(\/[A-Za-z0-9._-]{1,100})?$/.test(String(name ?? ""))) no("That isn't a name for a repository.");
      const cwd = repoOf(root, repo);
      const has = async (ref) => (await git(cwd, ["rev-parse", "-q", "--verify", ref], { ok: true })).code === 0;
      if ((await git(cwd, ["remote", "get-url", "origin"], { ok: true })).code === 0) no("This repository has a remote already.", 409);
      if (!(await has("HEAD"))) no("There is no commit in this repository yet.");
      const [short, owner] = name.split("/").reverse();
      const mine = !owner || owner.toLowerCase() === (await github("/user")).login.toLowerCase();
      const made = await github(mine ? "/user/repos" : `/orgs/${owner}/repos`, { name: short, private: hidden !== false });
      await git(cwd, ["remote", "add", "origin", made.clone_url]);
      // What GitHub gets first is its main branch, so that one goes before the branch somebody is on.
      const now = (await git(cwd, ["symbolic-ref", "-q", "--short", "HEAD"], { ok: true })).out.trim();
      const main = (await has("refs/heads/main")) ? "main" : (await has("refs/heads/master")) ? "master" : null;
      for (const b of new Set([main, now].filter(Boolean))) await git(cwd, ["push", "-q", "-u", "origin", `refs/heads/${b}:refs/heads/${b}`], { ms: 9 * 60_000 });
      return { url: made.html_url };
    },
    // Nothing is thrown away: it goes on Git's own shelf (the stash), where Undo takes it from.
    async discard({ root, slug, repo, files }) {
      const cwd = repoOf(root, repo);
      if (busy(slug)) no("An agent is working in this project. Discard when it is done.", 409);
      const paths = await withOldNames(root, slug, cwd, files);
      // Git stops when it is told to leave out something it ignores, as it does the board of a newer project.
      const not = paths ? [] : [...(cwd === root && !(await ignored(cwd, BOARD)) ? [BOARD] : []), ...(await strangers(cwd))];
      const only = { paths: paths ? paths.map((p) => `:(top,literal)${p}`) : [":(top)", ...not.map((p) => `:(top,exclude,literal)${p}`)] };
      await git(cwd, ["reset", "-q"], only); // the stash finds neither a renamed file nor some new ones while they are staged
      const before = await shelf(cwd);
      await git(cwd, ["stash", "push", "--include-untracked", "-m", "Discarded in Chatforce"], only);
      const [undo] = await shelf(cwd);
      return undo && undo !== before[0] ? { undo } : no("There is nothing to discard.");
    },
    async undo({ root, repo, undo }) {
      const cwd = repoOf(root, repo);
      if (!/^[0-9a-f]{40,64}$/.test(String(undo))) no(GONE, 404);
      const n = (await shelf(cwd)).indexOf(undo);
      if (n < 0) no(GONE, 404);
      await git(cwd, ["stash", "apply", undo]);
      await git(cwd, ["stash", "drop", `stash@{${n}}`], { ok: true });
      return {};
    },
  };

  // Commit and push in one go, the way the engine does it: it writes the message when there is none, makes a branch when
  // asked, runs the hooks, and says where it is.
  async function stacked({ root, slug, repo, id, message, files, branch }, action) {
    const cwd = repoOf(root, repo);
    await Promise.all([known(root, slug), account()]);
    const paths = action.startsWith("commit") ? await withOldNames(root, slug, cwd, files ?? ((await strangers(cwd)).length || (cwd === root && (await changesBoard(cwd))) ? (await changedFiles(root, slug, cwd)).map((f) => f.path) : null)) : null;
    const text = typeof message === "string" ? message.trim().slice(0, 10_000) : "";
    if (!text) await writer().catch((e) => log(`code: the writer: ${redact(e.message)}`));
    let result = null;
    const go = async (commitMessage) =>
      engine.call("git.runStackedAction", { actionId: randomUUID(), cwd, action, ...(commitMessage ? { commitMessage } : {}), ...(paths ? { filePaths: paths } : {}), ...(branch ? { featureBranch: true } : {}) }, (v) => {
        if (v.kind === "phase_started") steps.get(id)?.({ step: v.phase });
        if (v.kind === "action_finished") result = v.result;
      });
    const kept = async (e) => {
      // No model to write the message: then it says what changed, plainly.
      if (text || !action.startsWith("commit") || !unwritten(e)) throw e;
      log(`code: the message: ${redact(wholeOf(e))}`);
      const all = await changedFiles(root, slug, cwd);
      const names = paths ?? all.map((f) => f.path);
      if (!names.length) no("There is nothing to commit.");
      await go(`Update ${names[0]}${names.length > 1 ? ` and ${names.length - 1} more` : ""}`);
    };
    try {
      await go(text).catch(kept);
    } catch (e) {
      if (e instanceof Refused || (action === "create_pr" && unwritten(e))) throw e;
      log(`code: ${action}: ${redact(wholeOf(e))}`);
      throw new Refused(sayGit(e.message, e.why));
    }
    if (result?.pr?.url) prs.set(cwd, { branch: result.pr.headBranch ?? result.branch?.name, pr: { number: result.pr.number, title: result.pr.title, url: result.pr.url, state: "open" } });
    if (action === "commit" && result?.commit?.status === "skipped_no_changes") no("There is nothing to commit.");
    return {
      commit: result?.commit?.commitSha ? { sha: result.commit.commitSha, subject: result.commit.subject ?? "" } : null,
      branch: result?.branch?.name ?? result?.push?.branch ?? null, pushed: result?.push?.status === "pushed",
      pr: result?.pr?.url ? { number: result.pr.number ?? null, url: result.pr.url, title: result.pr.title ?? "" } : null,
    };
  }
  // Nobody was there to write a text: no agent that is signed in, or one that has reached its limit.
  const unwritten = (e) => e.tag === "TextGenerationError";
  async function openPr(a) {
    try {
      return await stacked({ ...a, branch: false }, "create_pr");
    } catch (e) {
      if (e instanceof Refused) throw e;
      log(`code: create_pr: ${redact(wholeOf(e))}`);
    }
    // Then the commits say what it is about.
    const cwd = repoOf(a.root, a.repo);
    const said = async (...args) => (await git(cwd, args)).out.trim();
    const repo = remoteOf(await said("remote", "get-url", "origin"))?.url?.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)$/)?.[1];
    if (!repo) no("Nobody could write the pull request. Sign in to an agent first.");
    const at = await said("rev-parse", "--abbrev-ref", "HEAD");
    const { default_branch: base } = await github(`/repos/${repo}`);
    const commits = (await said("log", "--reverse", "-n", "50", "--format=%s", `origin/${base}..HEAD`)).split("\n").filter(Boolean);
    if (!commits.length) no("There is nothing new in this branch.");
    const name = at.split("/").at(-1).replace(/[-_]+/g, " ").trim();
    const title = commits.length === 1 ? commits[0] : name.charAt(0).toUpperCase() + name.slice(1);
    const pr = await github(`/repos/${repo}/pulls`, { title: title.slice(0, 250), head: (await said("rev-parse", "--abbrev-ref", "@{upstream}")).replace(/^origin\//, ""), base, body: commits.length === 1 ? "" : commits.map((c) => `- ${c}`).join("\n") });
    prs.set(cwd, { branch: at, pr: { number: pr.number, title: pr.title, url: pr.html_url, state: "open" } });
    return { commit: null, branch: at, pushed: false, pr: { number: pr.number, url: pr.html_url, title: pr.title } };
  }
  async function github(path, body) {
    const token = (await account())?.github ?? spawnSync(which("gh") ?? "gh", ["auth", "token"], { encoding: "utf8", windowsHide: true, timeout: 10_000 }).stdout?.trim();
    if (!token) no(sayGit("not signed in"));
    const res = await fetch(GITHUB_API + path, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "Chatforce" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20_000) }).catch(() => no("The remote repository can't be reached."));
    const j = await res.json().catch(() => ({}));
    if (res.ok) return j;
    const why = [j.message, ...(j.errors ?? []).map((x) => x.message ?? "")].filter(Boolean).join(" ");
    log(`code: github ${path}: ${res.status} ${redact(why)}`);
    no(res.status === 401 ? sayGit("not signed in") : res.status === 403 || res.status === 404 ? "This account may not do that there." : sayGit(why));
  }
  const changesBoard = async (cwd) => !!(await git(cwd, ["status", "--porcelain", "--", `:(top,literal)${BOARD}`], { ok: true })).out.trim();
  // The files somebody ticked; one with a new name brings its old one along. null means all of them.
  async function withOldNames(root, slug, cwd, files) {
    if (!Array.isArray(files)) return null;
    if (!files.length) no("There is nothing to commit.");
    if (files.length > 200_000 || !files.every((f) => typeof f === "string" && f && f.length <= 4096 && !f.includes("\0"))) no("Those aren't files of this project.");
    const all = new Map((await changedFiles(root, slug, cwd)).map((f) => [f.path, f]));
    const out = files.filter((f) => all.has(f)).flatMap((f) => [f, ...(all.get(f).from ? [all.get(f).from] : [])]);
    return out.length ? out : no("Those files haven't changed.");
  }
  // What one run changed: the engine keeps the files as they were before and after every turn.
  async function runDiff(name, slug, space, path) {
    const m = name.match(/^([a-z0-9_-]{1,60})\/([0-9A-Za-z._-]{1,200}\.jsonl)$/);
    const end = m && lastLine(join(AGENTS, m[1], "live", m[2]));
    if (!end?.turn) no("What this run changed isn't known any more.", 404);
    const { thread, from, to } = end.turn;
    const r = await call("orchestration.getTurnDiff", { threadId: thread, fromTurnCount: from, toTurnCount: to, ...(space ? { ignoreWhitespace: true } : {}) });
    const more = (r.repositories ?? []).filter((x) => x.diff);
    const patch = [without(r.diff, [BOARD, ...more.map((x) => x.relativePath)]), ...more.map((x) => moved(x.diff, x.relativePath))].filter(Boolean).join("\n");
    if (path) return { of: `run:${name}`, path, ...onePatch(patch.split(/^(?=diff --git )/m).find((p) => filesIn(p)[0]?.path === path) ?? "", false) };
    return { of: `run:${name}`, title: "", base: null, head: null, ...patchOf(patch, filesIn(patch), false, []) };
  }

  // ---------- the desk itself ----------
  const at = (id) => join(ANSWERED, `${id}.json`);
  const answer = (id, v) => writeJson(at(id), v);
  async function take(name) {
    const file = join(ASKED, name);
    const q = readJson(file, null);
    rmSync(file, { force: true });
    const id = name.slice(0, -5);
    if (!q || !/^[0-9a-f-]{36}$/.test(id) || Date.now() - Date.parse(q.at) > KEEP_MS) return;
    const { op, slug, at: _, id: __, ...args } = q;
    let out;
    steps.set(id, (s) => answer(id, s));
    try {
      if (!Object.hasOwn(ops, op)) no("That isn't something to ask.");
      const root = projectOf(slug);
      const wait = OWN.has(op) ? null : ready();
      if (wait) no(wait, 503, { starting: true });
      out = { done: true, ...(await ops[op]({ ...args, id, slug, root })) };
    } catch (e) {
      if (!(e instanceof Refused) || e.detail) log(`code: ${op}: ${redact(e.detail ?? e.stack ?? e.message)}`);
      out = { done: true, error: e instanceof Refused ? e.message : "That didn't work.", status: e.status ?? 500, ...e.more };
    }
    steps.delete(id);
    answer(id, out);
    setTimeout(() => (rmSync(at(id), { force: true }), rmSync(join(ANSWERED, `${id}.bin`), { force: true })), KEEP_MS).unref?.();
  }
  function open() {
    // The web app runs as the same user in the other container, or as the same process owner here.
    mkdirSync(ASKED, { recursive: true });
    rmSync(ANSWERED, { recursive: true, force: true });
    mkdirSync(ANSWERED, { recursive: true });
    const look = () => {
      let list = [];
      try {
        list = readdirSync(ASKED).filter((f) => f.endsWith(".json"));
      } catch {}
      for (const f of list) take(f).catch((e) => log(`code: ${e.message}`));
    };
    look();
    try {
      watch(ASKED, look).on("error", () => {});
    } catch {}
    return setInterval(look, 1000); // for a system that tells nothing about changes in a folder
  }
  return { open, ops };
}
const OWN = new Set(["file", "raw", "save"]); // these need no engine

const branchName = (name) => {
  const n = String(name ?? "").trim();
  if (!n || n.length > 200 || /^[-/.]|[\s~^:?*[\\\0]|\.\.|@\{|\/\/|[/.]$|\.lock$/.test(n)) no("That isn't a name for a branch.");
  return n;
};
const entriesOf = (list, sorted = true) => {
  const out = list.map((e) => ({ path: e.path, kind: e.kind === "directory" ? "folder" : "file", ignored: !!e.ignored }));
  return sorted ? out.sort((a, b) => (a.kind === b.kind ? a.path.localeCompare(b.path, "en", { numeric: true }) : a.kind === "folder" ? -1 : 1)) : out;
};
// An address without the sign-in it may carry, as a page to open.
function remoteOf(url, provider) {
  const m = url.match(/^(?:https?:\/\/(?:[^@/]*@)?|ssh:\/\/(?:[^@/]*@)?|[^@/\s]+@)([^/:]+)(?::\d+(?=\/))?[/:](.+?)(?:\.git)?\/?$/);
  const host = m?.[1] ?? "";
  const kind = provider?.kind ?? (/(^|\.)github\.com$/.test(host) ? "github" : /gitlab/.test(host) ? "gitlab" : /bitbucket/.test(host) ? "bitbucket" : "git");
  return { kind, name: provider?.name ?? { github: "GitHub", gitlab: "GitLab", bitbucket: "Bitbucket" }[kind] ?? (host || "origin"), url: m ? `https://${host}/${m[2]}` : null };
}
// A patch without the part about the board.
const without = (patch, not) => patch.split(/^(?=diff --git )/m).filter((p) => !not.some((f) => p.startsWith(`diff --git a/${f} b/${f}\n`))).join("");
function patchOf(text, files, cut, not) {
  if (not.length) (text = without(text, not)), (files = files.filter((f) => !not.includes(f.path)));
  let patch = text.replace(TRUNCATED, "\n");
  cut = !!cut || patch.length !== text.length || patch.length > MAX_PATCH;
  // Only whole files: the page asks for the others one by one.
  if (cut) patch = patch.slice(0, patch.lastIndexOf("\ndiff --git ", MAX_PATCH) + 1);
  return { files: files.slice(0, LISTED), ...sums(files), patch, cut };
}
// Of all of them, also of those a list has no room for.
const sums = (files) => ({ count: files.length, add: files.reduce((n, f) => n + f.add, 0), del: files.reduce((n, f) => n + f.del, 0) });
const TRUNCATED = /\n\n\[truncated\]\s*$/;
const onePatch = (text, cut) => (cut || TRUNCATED.test(text) || text.length > MAX_PATCH ? { patch: "", cut: true } : { patch: text, cut: false });
// What `git diff --raw --numstat -z` says: every file's kind first, then its numbers.
function rawFiles(out) {
  const files = new Map();
  const t = out.split("\0");
  for (let i = 0; t[i]; ) {
    const one = t[i++];
    if (one[0] === ":") {
      const how = one.split(" ")[4];
      const was = t[i++];
      const path = /^[RC]/.test(how) ? t[i++] : was;
      files.set(path, { path, from: path === was ? null : was, kind: path !== was ? (how === "R100" ? "rename-pure" : "rename-changed") : ({ A: "new", D: "deleted" }[how[0]] ?? "change"), add: 0, del: 0 });
    } else {
      const [add, del, name] = one.split("\t");
      Object.assign(files.get(name || (i++, t[i++])) ?? {}, { add: Number(add) || 0, del: Number(del) || 0 });
    }
  }
  return [...files.values()];
}
const EMPTY = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"; // Git's name for a folder with nothing in it
// The files a patch is about, for one that comes without a list.
export function filesIn(patch) {
  const out = [];
  let f = null;
  let left = [0, 0]; // lines of the current hunk still to come, old and new: text can look like a header
  for (const l of patch.split("\n")) {
    if (left[0] > 0 || left[1] > 0) {
      if (l[0] === "+") f.add++, left[1]--;
      else if (l[0] === "-") f.del++, left[0]--;
      else if (l[0] !== "\\") left[0]--, left[1]--;
      continue;
    }
    if (l.startsWith("diff --git ")) out.push((f = { path: names(l), from: null, kind: "change", add: 0, del: 0 }));
    else if (!f) continue;
    else if (l.startsWith("new file")) f.kind = "new";
    else if (l.startsWith("deleted file")) f.kind = "deleted";
    else if (l.startsWith("rename from ")) (f.from = plain(l.slice(12))), (f.kind = "rename-pure");
    else if (l.startsWith("rename to ")) f.path = plain(l.slice(10));
    else if (l.startsWith("+++ ") && !/^\+\+\+ \/dev\/null/.test(l)) f.path = plain(l.slice(4).replace(/\t$/, "")).replace(/^b\//, "");
    else if (l.startsWith("--- ") && f.kind === "deleted") f.path = plain(l.slice(4).replace(/\t$/, "")).replace(/^a\//, "");
    else if (l.startsWith("@@")) {
      const h = l.match(/^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/);
      if (h) left = [Number(h[1] ?? 1), Number(h[2] ?? 1)];
      if (f.kind === "rename-pure") f.kind = "rename-changed";
    }
  }
  return out;
}
const names = (l) => plain(l.match(/ ("?)b\/(.*)$/)?.[0].trim() ?? "").replace(/^b\//, "");
// Git puts a name with odd characters in quotes, its bytes as octal numbers.
function plain(name) {
  if (!/^".*"$/.test(name)) return name;
  const bytes = [];
  const text = name.slice(1, -1);
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "\\") bytes.push(...Buffer.from(text[i]));
    else if (/[0-7]/.test(text[i + 1])) bytes.push(parseInt(text.slice(i + 1, i + 4), 8)), (i += 3);
    else bytes.push(({ n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11 })[text[++i]] ?? text.charCodeAt(i));
  }
  return Buffer.from(bytes).toString("utf8");
}
// A patch of a repository further down, with the names as the project sees them.
const moved = (patch, folder) => (folder ? patch.replace(/^(diff --git a\/)(.*?)( b\/)/gm, `$1${folder}/$2$3${folder}/`).replace(/^(--- a\/|\+\+\+ b\/|rename from |rename to )/gm, `$1${folder}/`) : patch);
function lastLine(file) {
  try {
    const size = statSync(file).size;
    const fd = openSync(file, "r");
    const b = Buffer.alloc(Math.min(size, 200_000));
    readSync(fd, b, 0, b.length, size - b.length);
    closeSync(fd);
    return JSON.parse(b.toString("utf8").trimEnd().split("\n").at(-1));
  } catch {
    return null;
  }
}
// Git doesn't see the board, unless it is in the history already.
export function hideBoard(root) {
  try {
    const file = join(root, ".git", "info", "exclude");
    if (!statSync(join(root, ".git")).isDirectory()) return;
    const have = existsSync(file) ? readFileSync(file, "utf8") : "";
    if (/^\/project\.json$/m.test(have)) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, `${have}${have && !have.endsWith("\n") ? "\n" : ""}/project.json\n`);
    replaceFile(`${file}.tmp`, file);
  } catch {}
}
