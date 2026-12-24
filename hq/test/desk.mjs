// The agents' side of a project's files and changes (workspace/tools/code.mjs) without the engine: a few lines of Git
// answer what the desk would ask it. For code.test.mjs, and for looking at the page:
//   CF_HOME=<home> CF_OUTBOX=<outbox> bun desk.mjs [slug of a project an agent works in]
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { createDesk } from "../../workspace/tools/code.mjs";

const busy = process.argv[2];
let index = null; // another index than the repository's own, to look without changing it
function git(cwd, ...args) {
  const r = spawnSync("git", ["-c", "core.quotepath=off", ...args], { cwd, env: { ...process.env, ...(index ? { GIT_INDEX_FILE: index } : {}) }, encoding: "utf8", windowsHide: true, maxBuffer: 64e6 });
  if (r.status !== 0 && !args.includes("--no-index")) throw new Error(r.stderr || r.stdout || "git failed");
  return r.stdout;
}
const has = (cwd, ref) => spawnSync("git", ["rev-parse", "-q", "--verify", ref], { cwd }).status === 0;
const EMPTY = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const KIND = { A: "new", D: "deleted", M: "change", T: "change" };
function compare(cwd, from, to, w) {
  const space = w ? ["-w"] : [];
  const kinds = git(cwd, "diff", "-M", "--name-status", "-z", ...space, from, ...to).split("\0").filter(Boolean);
  const files = [];
  while (kinds.length) {
    const k = kinds.shift(), one = kinds.shift(), two = /^[RC]/.test(k) ? kinds.shift() : null;
    files.push({ path: two ?? one, previousPath: two ? one : null, changeType: two ? (k === "R100" ? "rename-pure" : "rename-changed") : (KIND[k] ?? "change"), additions: 0, deletions: 0 });
  }
  for (const l of git(cwd, "diff", "-M", "--numstat", "-z", ...space, from, ...to).replace(/\t\0([^\0]+)\0([^\0]+)\0/g, "\t$2\0").split("\0").filter(Boolean)) {
    const [add, del, path] = l.split("\t");
    Object.assign(files.find((f) => f.path === path) ?? {}, { additions: Number(add) || 0, deletions: Number(del) || 0 });
  }
  return { files, diff: git(cwd, "diff", "-M", ...space, from, ...to) };
}
const local = (cwd) => git(cwd, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n").filter(Boolean);
const branch = (cwd) => spawnSync("git", ["symbolic-ref", "--short", "-q", "HEAD"], { cwd, encoding: "utf8" }).stdout.trim() || null;
const CALL = {
  "vcs.refreshStatus": ({ cwd }) => ({ isRepo: true, refName: branch(cwd), isDefaultRef: branch(cwd) === "main", headSha: has(cwd, "HEAD") ? git(cwd, "rev-parse", "HEAD").trim() : undefined, pr: null }),
  // Like the engine: a patch is cut after so many characters, a single file is asked for by its name, and with too many
  // new files (here: a file called "too many") there is no list at all.
  "review.getDiffPreview": (q) => {
    const { sources: [s] } = CALL.compared(q);
    if (q.file) return { sources: [{ ...s, files: undefined, diff: s.diff.split(/^(?=diff --git )/m).filter((p) => p.includes(` b/${q.file.path}\n`)).join("") }] };
    const most = Number(process.env.PATCH_MAX) || 120_000;
    return { sources: [{ ...s, ...(existsSync(join(q.cwd, "too many")) ? { files: undefined, truncated: true } : {}), ...(s.diff.length > most ? { diff: `${s.diff.slice(0, most)}\n\n[truncated]`, truncated: true } : {}) }] };
  },
  compared: ({ cwd, sourceKind, commitSha, ignoreWhitespace }) => {
    if (commitSha) return { sources: [{ kind: "commit", title: "Commit", commitSubject: git(cwd, "log", "-1", "--format=%s", commitSha).trim(), baseRef: null, headRef: commitSha, ...compare(cwd, has(cwd, `${commitSha}^`) ? `${commitSha}^` : EMPTY, [commitSha], ignoreWhitespace) }] };
    const base = sourceKind === "branch-range" ? "main" : "HEAD";
    // New files are compared as well, on a list of their own: the repository's stays as it is.
    const own = join(git(cwd, "rev-parse", "--absolute-git-dir").trim(), "index");
    if (existsSync(own)) copyFileSync(own, `${own}.look`);
    index = `${own}.look`;
    try {
      // The engine leaves out a repository without a commit further down, and shows one with a commit.
      const bare = readdirSync(cwd, { recursive: true }).map(String).filter((p) => p.endsWith(`${sep}.git`)).map((p) => dirname(p).replaceAll("\\", "/")).filter((p) => !has(join(cwd, p), "HEAD"));
      git(cwd, "add", "--intent-to-add", "--all", "--", ".", ...bare.map((p) => `:(exclude)${p}`));
      return look();
    } finally {
      index = null;
      rmSync(`${own}.look`, { force: true });
    }
    function look() {
      return { sources: [{ kind: sourceKind, title: "Uncommitted", baseRef: base, headRef: null, ...compare(cwd, has(cwd, base) ? base : EMPTY, [], ignoreWhitespace) }] };
    }
  },
  "vcs.listRefs": ({ cwd, query }) => ({ refs: local(cwd).filter((n) => !query || n.includes(query)).map((name) => ({ name, current: name === branch(cwd), isDefault: name === "main" })), nextCursor: null }),
  "vcs.createRef": ({ cwd, refName }) => (git(cwd, "switch", "-q", "-c", refName), { refName }),
  "vcs.switchRef": ({ cwd, refName }) => (git(cwd, "switch", "-q", refName), { refName }),
  "vcs.init": ({ cwd }) => (git(cwd, "init", "-q", "-b", "main"), {}),
  "projects.listEntries": ({ cwd, directoryPath }) => ({ entries: readdirSync(join(cwd, directoryPath), { withFileTypes: true }).filter((d) => d.name !== ".git").map((d) => ({ path: [directoryPath, d.name].filter(Boolean).join("/"), kind: d.isDirectory() ? "directory" : "file" })), truncated: false }),
  "projects.searchEntries": ({ cwd, query }) => ({ entries: readdirSync(cwd, { recursive: true }).map((p) => String(p).replaceAll("\\", "/")).filter((p) => !/^\.git(\/|$)/.test(p) && p.includes(query)).map((path) => ({ path, kind: "file" })), truncated: false }),
  "projects.searchContents": ({ cwd, query }) => ({ matches: spawnSync("git", ["grep", "-n", "-F", "--untracked", query], { cwd, encoding: "utf8" }).stdout.split("\n").filter(Boolean).map((l) => l.match(/^(.*?):(\d+):(.*)$/)).map((m) => ({ path: m[1], lineNumber: Number(m[2]), lineContent: m[3], matchRanges: [{ start: m[3].indexOf(query), end: m[3].indexOf(query) + query.length }] })), truncated: false }),
  "git.runStackedAction": async ({ cwd, action, commitMessage, filePaths }, each) => {
    if (action === "create_pr") throw Object.assign(new Error("Text generation failed in generatePrContent: no model"), { tag: "TextGenerationError" });
    const result = { branch: {}, commit: {}, push: {}, pr: {} };
    if (action.startsWith("commit")) {
      each({ kind: "phase_started", phase: "commit" });
      if (!commitMessage) throw Object.assign(new Error("Text generation failed in generateCommitMessage: no model"), { tag: "TextGenerationError" });
      if (commitMessage === "slow") await Bun.sleep(3000);
      if (filePaths) git(cwd, "reset", "-q"); // only these, whatever was staged before
      git(cwd, "add", "--all", ...(filePaths ? ["--", ...filePaths] : []));
      git(cwd, "commit", "-q", "-m", commitMessage);
      result.commit = { status: "created", commitSha: git(cwd, "rev-parse", "HEAD").trim(), subject: commitMessage };
    }
    if (/push/.test(action)) {
      each({ kind: "phase_started", phase: "push" });
      git(cwd, "push", "-u", "origin", "HEAD");
      result.push = { status: "pushed", branch: branch(cwd) };
    }
    each({ kind: "action_finished", result });
  },
  "orchestration.getTurnDiff": () => ({ diff: 'diff --git "a/caf\\303\\251.txt" "b/caf\\303\\251.txt"\nnew file mode 100644\n--- /dev/null\n+++ "b/caf\\303\\251.txt"\n@@ -0,0 +1,2 @@\n+one\n+++ two\n' }),
};
createDesk({
  engine: { project: async () => {}, call: async (tag, payload, each) => CALL[tag](payload, each) },
  account: async () => ({ github: "right-token" }), busy: (slug) => slug === busy, log: (m) => process.env.LOUD && console.log(m),
}).open();
