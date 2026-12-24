// A project's files, changes and repository, from the browser's request to the disk and back: the web server, the desk on
// the agents' side (workspace/tools/code.mjs) and real repositories. Only the engine is a stand-in (desk.mjs).
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { make } from "./demo-home/make.mjs";

setDefaultTimeout(60_000);
const WINDOWS = process.platform === "win32";
const ROOT = join(import.meta.dir, ".."), PASSWORD = "demo-password-1", SLUG = "kite-store";
let dir, home, root, origin, cookie, board, procs = [];
const P = `/api/code/${SLUG}`;
const git = (cwd, ...args) => {
  const r = spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
};
const put = (path, text) => (mkdirSync(join(root, path, ".."), { recursive: true }), writeFileSync(join(root, path), text));
async function ask(path, { body, headers = {}, as = cookie } = {}) {
  const r = await fetch(origin + path, { method: body ? "POST" : "GET", headers: { ...(as ? { cookie: as } : {}), ...(body ? { origin, "content-type": "application/json" } : {}), ...headers }, body: body && JSON.stringify(body) });
  const text = await r.text();
  let j = null;
  try {
    j = JSON.parse(text);
  } catch {}
  return { status: r.status, j, text, headers: r.headers };
}
const get = async (path) => (await ask(`${P}/${path}`)).j;
// As the page does it: asked again until it is done.
async function act(op, args = {}, slug = SLUG) {
  let r = await ask(`/api/code/${slug}`, { body: { op, ...args } });
  const steps = [];
  while (r.j?.waiting) steps.push(r.j.step), (r = await ask(`/api/code/${slug}/wait?id=${r.j.waiting}`));
  return { status: r.status, steps, ...r.j };
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "cf-code-"));
  home = join(dir, "home");
  const outbox = join(dir, "outbox"), state = join(dir, "state");
  for (const d of [home, outbox, state]) mkdirSync(d);
  make(home, "v2");
  root = join(home, "projects", SLUG);
  writeFileSync(join(dir, "gitconfig"), "[user]\n\tname = Owner\n\temail = owner@example.com\n[core]\n\tautocrlf = false\n");
  git(dir, "init", "-q", "--bare", "-b", "main", "remote.git");
  git(root, "init", "-q", "-b", "main");
  put("a.txt", "one\ntwo\nthree\n");
  put("src/index.js", "console.log(1);\n");
  put("docs/old name.md", "# Old\n\nSome text that stays the same.\n");
  // An older project has the team's board in its history, and the board has changed since.
  git(root, "add", "a.txt", "src", "docs", "project.json");
  git(root, "commit", "-qm", "First");
  board = `${readFileSync(join(root, "project.json"), "utf8")}\n\n`;
  put("project.json", board);
  git(root, "remote", "add", "origin", join(dir, "remote.git"));
  const port = 5900 + Math.floor(Math.random() * 90);
  origin = `http://127.0.0.1:${port}`;
  const env = { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_GLOBAL: join(dir, "gitconfig"), ...(WINDOWS ? { SystemRoot: process.env.SystemRoot, USERPROFILE: dir, TEMP: process.env.TEMP } : {}) };
  procs = [
    Bun.spawn(["bun", join(ROOT, "server.mjs")], { env: { ...env, PORT: String(port), DATA_DIR: home, OUTBOX_DIR: outbox, STATE_DIR: state, CHATFORCE_PASSWORD: PASSWORD }, stdout: "ignore", stderr: "inherit" }),
    Bun.spawn(["bun", join(import.meta.dir, "desk.mjs"), "field-app"], { env: { ...env, CF_HOME: home, CF_OUTBOX: outbox, ...(process.env.LOUD ? { LOUD: "1" } : {}) }, stdout: "inherit", stderr: "inherit" }),
  ];
  for (let i = 0; i < 100 && !(await fetch(`${origin}/healthz`).then((r) => r.ok, () => false)); i++) await Bun.sleep(50);
  const r = await ask("/api/login", { body: { password: PASSWORD }, as: "" });
  cookie = r.headers.get("set-cookie").split(";")[0];
});
afterAll(async () => {
  for (const p of procs) p.kill();
  await Promise.all(procs.map((p) => p.exited));
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

describe("files", () => {
  test("agents of an older Chatforce, that don't have this", async () => {
    const there = join(home, "agents/_code"), away = join(home, "agents/_code-away");
    renameSync(there, away);
    try {
      expect((await ask(`${P}/git`)).status).toBe(404);
      expect((await act("push")).status).toBe(404);
      expect(readdirSync(join(dir, "outbox/code"))).toEqual([]);
    } finally {
      renameSync(away, there);
    }
  });
  test("a folder, names and text", async () => {
    put(".env", "KEY=1\n");
    const top = await get("files?path=");
    expect(top.entries.filter((e) => e.kind === "folder").map((e) => e.path)).toEqual(["docs", "src"]);
    expect(top.entries.at(-1).kind).toBe("file");
    expect((await get("files?path=docs")).entries).toEqual([{ path: "docs/old name.md", kind: "file", ignored: false }]);
    expect((await get("find?q=index")).entries.map((e) => e.path)).toEqual(["src/index.js"]);
    expect((await get("find?q=console&in=text")).matches).toEqual([{ path: "src/index.js", line: 1, text: "console.log(1);", ranges: [[0, 7]] }]);
    expect(await get("find?q=%20")).toEqual({ entries: [], more: false });
  });
  test("reads text as it is, and knows what isn't text", async () => {
    put("odd.txt", "a\u0007b\r\nc\u001b[0m é 🎨\n");
    expect(await get("file?path=odd.txt")).toMatchObject({ path: "odd.txt", text: "a\u0007b\r\nc\u001b[0m é 🎨\n", cut: false, readOnly: false });
    writeFileSync(join(root, "pic.png"), Buffer.from("89504e470d0a1a0a0000", "hex"));
    expect(await get("file?path=pic.png")).toEqual({ path: "pic.png", size: 10, binary: true, type: "image/png" });
    put("page.html", "<script>alert(1)</script>");
    const pic = await ask(`${P}/raw?path=pic.png`), page = await ask(`${P}/raw?path=page.html`), saved = await ask(`${P}/raw?path=pic.png&download=1`);
    expect([pic.headers.get("content-type"), pic.headers.get("content-disposition").split(";")[0]]).toEqual(["image/png", "inline"]);
    expect(pic.headers.get("content-security-policy")).toContain("sandbox");
    for (const r of [page, saved]) expect([r.headers.get("content-type"), r.headers.get("content-disposition").split(";")[0]]).toEqual(["application/octet-stream", "attachment"]);
    rmSync(join(root, "page.html"));
  });
  test("saves, but never over somebody else's change, and keeps the line ends", async () => {
    const f = await get("file?path=a.txt");
    expect(await act("save", { path: "a.txt", text: "one\n2\nthree\n", was: f.hash })).toMatchObject({ status: 200, ok: true });
    expect(await act("save", { path: "a.txt", text: "mine", was: f.hash })).toMatchObject({ status: 409, changed: true });
    expect(await act("save", { path: "a.txt", text: "mine", was: null })).toMatchObject({ status: 409, changed: true });
    expect(readFileSync(join(root, "a.txt"), "utf8")).toBe("one\n2\nthree\n");
    put("dos.txt", "a\r\nb\r\n");
    await act("save", { path: "dos.txt", text: "a\nb\nc\n", was: (await get("file?path=dos.txt")).hash });
    expect(readFileSync(join(root, "dos.txt"), "utf8")).toBe("a\r\nb\r\nc\r\n");
    expect(await act("save", { path: "new/deep/n.txt", text: "n", was: null })).toMatchObject({ ok: true });
    for (const p of ["odd.txt", "dos.txt", "pic.png", ".env", "new"]) rmSync(join(root, p), { recursive: true });
  });
  test("nothing outside the project, and nothing of the repository itself", async () => {
    writeFileSync(join(home, "secret.txt"), "the secret");
    if (!WINDOWS) symlinkSync(join(home, "secret.txt"), join(root, "link.txt")), symlinkSync(home, join(root, "way-out")), symlinkSync(".git", join(root, "repo"));
    const bad = ["../field-app/project.json", "src/../../field-app/project.json", "..", ".git/config", "src/../.git/config", ".GIT/config", "/etc/passwd", "~/x", "C:\\Windows\\win.ini", "a.txt\0", ...(WINDOWS ? ["src\\..\\..\\field-app\\project.json"] : ["link.txt", "way-out/secret.txt", "way-out/projects/field-app/project.json", "repo/config"])];
    for (const path of bad) {
      for (const what of ["file", "raw", "files"]) {
        const r = await ask(`${P}/${what}?path=${encodeURIComponent(path)}`);
        expect([what, path, r.status >= 400, /the secret|\[core\]|Field App/.test(r.text)]).toEqual([what, path, true, false]);
      }
      expect([path, (await act("save", { path, text: "x", force: true })).status >= 400]).toEqual([path, true]);
    }
    expect(readFileSync(join(home, "secret.txt"), "utf8")).toBe("the secret");
    expect(existsSync(join(home, "projects", "field-app", "x"))).toBe(false);
    if (!WINDOWS) for (const l of ["link.txt", "way-out", "repo"]) rmSync(join(root, l));
  });
});

describe("changes", () => {
  test("what is there, without the team's board", async () => {
    git(root, "mv", "docs/old name.md", "docs/new name.md");
    put("made.txt", "made\n");
    const g = await get("git");
    expect(g).toMatchObject({ repos: [""], is: true, branch: "main", main: true, upstream: false, busy: false, pr: null });
    expect(g.files.map((f) => [f.path, f.from, f.kind, f.add, f.del]).sort()).toEqual([["a.txt", null, "change", 1, 1], ["docs/new name.md", "docs/old name.md", "rename-pure", 0, 0], ["made.txt", null, "new", 1, 0]]);
    const d = await get("diff?of=changes");
    expect(d.files).toHaveLength(3);
    expect(d.patch).toContain("-two\n+2\n");
    expect(d.patch).not.toContain("project.json");
    expect(g.add).toBe(2);
  });
  test("a commit, and nothing that could be an option of Git", async () => {
    const { commits } = await get("commits");
    expect(commits).toEqual([{ sha: expect.any(String), subject: "First", at: expect.any(String), by: "Test" }]);
    expect(await get(`diff?of=${commits[0].sha}`)).toMatchObject({ title: "First", files: [{ path: "a.txt", kind: "new" }, { path: "docs/old name.md" }, { path: "src/index.js" }] });
    for (const of of ["--output=x", "HEAD", "main..x", ""]) expect((await ask(`${P}/diff?of=${encodeURIComponent(of)}`)).status).toBe(400);
  });
  test("what one run changed", async () => {
    const live = join(home, "agents/frontend/live"), file = `2026-01-02T03-04-05-000Z__${SLUG}.jsonl`;
    writeFileSync(join(live, file), `${JSON.stringify({ type: "cf_start", agent: "frontend", project: SLUG, at: "2026-01-02T03:04:05.000Z" })}\n${JSON.stringify({ type: "cf_end", code: 0, at: "2026-01-02T03:05:05.000Z", changed: { files: 1, add: 2, del: 0 }, turn: { thread: "t", from: 0, to: 1 } })}\n`);
    expect(await get(`diff?of=run:frontend/${file}`)).toMatchObject({ files: [{ path: "café.txt", from: null, kind: "new", add: 2, del: 0 }], cut: false });
    expect((await ask(`${P}/diff?of=run:frontend/${file.replace("2026-01-02", "2026-01-03")}`)).status).toBe(404);
    expect((await ask(`${P}/diff?of=${encodeURIComponent("run:../../x/y.jsonl")}`)).status).toBe(404);
    expect(await get(`diff?of=run:frontend/${file}&path=${encodeURIComponent("café.txt")}`)).toMatchObject({ path: "café.txt", cut: false, patch: expect.stringContaining("+one") });
    const run = async () => (await ask("/api/runs")).j;
    let seen;
    for (let i = 0; i < 20 && !seen; i++) seen = JSON.stringify(await run()).includes('"changed":{"files":1,"add":2,"del":0}');
    expect(seen).toBe(true);
    rmSync(join(live, file));
  });
});

describe("the repository", () => {
  test("discard, and undo", async () => {
    const d = await act("discard", { files: ["made.txt", "docs/new name.md"] });
    expect([d.ok, /^[0-9a-f]{40}$/.test(d.undo)]).toEqual([true, true]);
    expect((await get("git")).files.map((f) => f.path)).toEqual(["a.txt"]);
    expect(existsSync(join(root, "docs/old name.md"))).toBe(true);
    expect(await act("undo", { id: d.undo })).toMatchObject({ ok: true });
    expect((await get("git")).files.map((f) => f.path).sort()).toEqual(["a.txt", "docs/new name.md", "made.txt"]);
    expect((await act("undo", { id: d.undo })).status).toBe(404);
    expect(git(root, "stash", "list")).toBe("");
    for (const files of [["nope.txt"], ["project.json"]]) expect((await act("discard", { files })).status).toBe(400);
    // Everything, except the board: it is the team's, and would go back to an older state of the work.
    const all = await act("discard", { files: null });
    expect([(await get("git")).files, readFileSync(join(root, "a.txt"), "utf8"), readFileSync(join(root, "project.json"), "utf8") === board]).toEqual([[], "one\ntwo\nthree\n", true]);
    expect((await act("discard", { files: null })).error).toBe("There is nothing to discard.");
    expect(await act("undo", { id: all.undo })).toMatchObject({ ok: true });
    expect((await get("git")).files).toHaveLength(3);
  });
  test("commits the ticked files, says where it is, and writes a message when there is none", async () => {
    const one = await act("commit", { message: "slow", files: ["a.txt"] });
    expect(one).toMatchObject({ ok: true, commit: { subject: "slow" }, pushed: false });
    expect(one.steps).toContain("commit");
    expect(git(root, "show", "--name-only", "--format=", "HEAD").trim()).toBe("a.txt");
    expect(await act("commit", { message: "", files: ["docs/new name.md"] })).toMatchObject({ commit: { subject: "Update docs/new name.md and 1 more" } });
    expect(git(root, "show", "-M", "--name-status", "--format=", "HEAD")).toMatch(/^R100/);
    expect(await act("commit", { message: "The rest", files: null, push: true })).toMatchObject({ ok: true, pushed: true, branch: "main" });
    expect(await get("git")).toMatchObject({ files: [], upstream: true, ahead: 0 });
    expect(git(join(dir, "remote.git"), "log", "--format=%s", "main").trim().split("\n")[0]).toBe("The rest");
    expect(git(root, "log", "--format=%s", "--", "project.json").trim()).toBe("First");
    expect(await act("commit", { message: "x", files: null })).toMatchObject({ status: 400, error: "There is nothing to commit." });
    expect(readFileSync(join(root, "project.json"), "utf8")).toBe(board);
  });
  test("branches", async () => {
    expect(await act("branch", { name: "feature/x" })).toMatchObject({ ok: true, branch: "feature/x" });
    for (const name of ["", "-x", "a b", "a..b", "x.lock", "@{1}", "--force"]) expect([name, (await act("branch", { name })).status]).toEqual([name, 400]);
    expect((await get("branches")).branches.map((b) => [b.name, b.current])).toEqual([["feature/x", true], ["main", false]]);
    expect(await act("switch", { name: "main" })).toMatchObject({ branch: "main" });
    expect(await act("pull")).toMatchObject({ ok: true, pulled: false });
  });
  test("others in its folder are left alone, and don't stop it", async () => {
    // One with a commit and one without: Git would add a bare reference to the first and refuse because of the second.
    for (const d of ["apps/one", "two"]) mkdirSync(join(root, d), { recursive: true }), git(join(root, d), "init", "-q", "-b", "main"), put(`${d}/index.html`, "hi\n");
    git(join(root, "apps/one"), "add", "."), git(join(root, "apps/one"), "commit", "-qm", "One");
    // A newer project, whose board Git was told to ignore from the start.
    git(root, "rm", "-q", "--cached", "project.json"), git(root, "commit", "-qm", "No board");
    put("a.txt", "again\n"), put("more.txt", "more\n");
    const changed = async () => (await get("git")).files.map((f) => f.path);
    expect(await changed()).toEqual(["a.txt", "more.txt"]);
    expect((await get("diff?of=changes")).patch).not.toContain("Subproject");
    const all = await act("discard", { files: null });
    expect([all.status, await changed(), git(root, "stash", "list").split("\n").length]).toEqual([200, [], 2]);
    expect(await act("undo", { id: all.undo })).toMatchObject({ ok: true });
    expect(await act("commit", { message: "Without them", files: null })).toMatchObject({ ok: true, commit: { subject: "Without them" } });
    expect(git(root, "show", "--name-only", "--format=", "HEAD").trim().split("\n")).toEqual(["a.txt", "more.txt"]);
    expect([await changed(), readFileSync(join(root, "project.json"), "utf8") === board, existsSync(join(root, "two/index.html")), git(join(root, "apps/one"), "status", "--short")]).toEqual([[], true, true, ""]);
    for (const d of ["apps", "two"]) rmSync(join(root, d), { recursive: true });
  });
  test("more than one patch or one list has room for", async () => {
    // The engine cuts a long patch in the middle of a file, and says nothing about files when there are too many new ones.
    const long = (c) => `${`${c}\n`.repeat(45_000)}`;
    git(root, "mv", "made.txt", "z moved.txt"), put("a.txt", "3\n"), put("b.txt", long("b")), put("c.txt", long("c")), put("too many", "\n");
    expect((await get("git")).files.map((f) => [f.path, f.from, f.kind, f.add, f.del])).toEqual([["a.txt", null, "change", 1, 1], ["z moved.txt", "made.txt", "rename-pure", 0, 0], ["b.txt", null, "new", 0, 0], ["c.txt", null, "new", 0, 0], ["too many", null, "new", 0, 0]]);
    rmSync(join(root, "too many"));
    const g = await get("git");
    expect([g.count, g.files.length, g.add]).toEqual([4, 4, 90_001]);
    const d = await get("diff?of=changes");
    expect([d.cut, d.count, d.add, d.files.map((f) => f.path)]).toEqual([true, 4, 90_001, ["a.txt", "b.txt", "c.txt", "z moved.txt"]]);
    expect(d.patch.match(/^diff --git .*$/gm)).toEqual(["diff --git a/a.txt b/a.txt"]); // no half of a file
    const one = await get("diff?of=changes&path=b.txt");
    expect([one.path, one.cut, one.patch.match(/^\+b$/gm).length]).toEqual(["b.txt", false, 45_000]);
    expect(await get("diff?of=changes&path=nope.txt")).toMatchObject({ patch: "", cut: false });
    for (const path of ["../field-app/x", ".git/config"]) expect((await ask(`${P}/diff?of=changes&path=${encodeURIComponent(path)}`)).status).toBe(400);
    await act("discard", { files: null });
  });
  test("a second one further down, and a project without any", async () => {
    mkdirSync(join(root, "site"));
    git(join(root, "site"), "init", "-q", "-b", "main");
    put("site/index.html", "hi\n");
    expect(await get("git?repo=site")).toMatchObject({ repos: ["", "site"], repo: "site", sha: null, files: [{ path: "index.html" }] });
    expect(await act("push", { repo: "site" })).toMatchObject({ error: expect.any(String) });
    expect((await act("commit", { repo: "../field-app", message: "x" })).status).toBe(404);
    const field = "/api/code/field-app";
    expect((await ask(`${field}/git`)).j).toMatchObject({ is: false, repos: [] });
    expect((await ask(`${field}/diff?of=changes`)).status).toBe(404);
    expect(await act("init", {}, "field-app")).toMatchObject({ ok: true });
    expect((await ask(`${field}/git`)).j).toMatchObject({ is: true, busy: true, files: [] });
    // An agent works there: nothing is taken away under its hands.
    for (const [op, args] of [["discard", {}], ["switch", { name: "main" }]]) expect([op, (await act(op, args, "field-app")).status]).toEqual([op, 409]);
  });
});

test("only for someone signed in, from the page itself, and for what is there", async () => {
  expect((await ask(`${P}/git`, { as: "" })).status).toBe(401);
  expect((await ask(P, { body: { op: "pull" }, headers: { origin: "https://evil.example" } })).status).toBe(403);
  for (const path of ["/api/code/nope/git", "/api/code/..%2Fagents/git", `${P}/secrets`, `${P}/constructor`, `${P}/wait?id=x`]) expect([path, (await ask(path)).status]).toEqual([path, 404]);
  for (const op of ["constructor", "git", "", null]) expect((await ask(P, { body: { op } })).status).toBe(400);
  // Nothing stays behind in the outbox.
  expect(readdirSync(join(dir, "outbox", "code"))).toEqual([]);
});
