// Chatforce on someone's own computer, whole: the supervisor, the web app and the services, with the stand-in engine.
import { test, expect, beforeEach, afterEach, describe, setDefaultTimeout } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHmac, randomBytes } from "node:crypto";
import { delimiter, join, resolve } from "node:path";
import { tmpdir } from "node:os";

setDefaultTimeout(40_000);
const LOCAL = resolve(import.meta.dir, "../tools/local.mjs");
let home, procs;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "chatforce local ")); // a user's folder can have a space in it
  procs = [];
});
afterEach(async () => {
  for (const p of procs) p.stdin.end();
  await Promise.all(procs.map((p) => Promise.race([p.exited, Bun.sleep(12_000).then(() => p.kill("SIGKILL"))])));
  // Windows lets go of files a moment later, and Bun doesn't always wait as long as it is told to.
  for (let left = 60; ; left--) {
    try {
      return rmSync(home, { recursive: true, force: true });
    } catch (e) {
      if (!left || !["EBUSY", "EPERM", "ENOTEMPTY"].includes(e.code)) throw e;
      await Bun.sleep(250);
    }
  }
});
const ROOT = () => join(home, ".chatforce");
async function open(more = {}) {
  const secret = randomBytes(32).toString("hex");
  const p = Bun.spawn([process.execPath, LOCAL], { env: { PATH: [join(home, ".local/bin"), process.env.PATH].join(delimiter), HOME: home, USERPROFILE: home, CF_ENGINE: join(import.meta.dir, "engine.mjs"), CF_MERGE_MS: "50", CF_LOCK_WAIT_MS: "800", ...more }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  procs.push(p);
  p.stdin.write(`${JSON.stringify({ secret, version: "1.2.3" })}\n`);
  p.stdin.flush();
  const said = [];
  const lines = (async () => {
    let buf = "";
    const dec = new TextDecoder();
    for await (const c of p.stdout) {
      buf += dec.decode(c, { stream: true });
      for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) said.push(JSON.parse(buf.slice(0, i)));
    }
  })();
  for (let i = 0; i < 300 && !said.some((s) => s.state !== "starting") && p.exitCode === null; i++) await Bun.sleep(100);
  if (p.exitCode !== null) await lines;
  return { p, secret, said, url: said.at(-1)?.url };
}
const mac = (secret, text) => createHmac("sha256", secret).update(text).digest("hex");
const ticket = (secret, at = Date.now(), nonce = randomBytes(16).toString("hex")) => `${at}.${nonce}.${mac(secret, `enter.${at}.${nonce}`)}`;
async function enter({ url, secret }) {
  const r = await fetch(`${url}/api/local/enter?t=${ticket(secret)}`, { redirect: "manual" });
  return r.headers.get("set-cookie").split(";")[0];
}

describe("on someone's own computer", () => {
  test("it opens without anything set up, and only for the app that started it", async () => {
    const c = await open();
    expect(c.said).toEqual([{ state: "starting" }, { state: "ready", url: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/) }]);
    const get = (path, headers = {}, more = {}) => fetch(c.url + path, { redirect: "manual", headers, ...more });
    expect(await (await get("/api/meta")).json()).toMatchObject({ app: "chatforce", local: true, id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect((await get("/api/state")).status).toBe(401);

    const good = ticket(c.secret);
    const r = await get(`/api/local/enter?t=${good}`);
    expect([r.status, r.headers.get("location")]).toEqual([302, "/"]);
    const set = r.headers.get("set-cookie");
    expect(set).toContain(`chatforce_${new URL(c.url).port}=`);
    expect(set).toContain("HttpOnly; SameSite=Strict");
    expect(set).not.toContain("Secure"); // a web view drops such a cookie on plain http
    for (const bad of [good, ticket(c.secret, Date.now() - 90_000), ticket(randomBytes(32).toString("hex")), "", "x"]) expect((await get(`/api/local/enter?t=${bad}`)).status).toBe(403);

    const cookie = set.split(";")[0];
    const state = await (await get("/api/state", { cookie })).json();
    expect(state.data.members.length).toBeGreaterThan(5);
    expect(state.data.agent.local).toBe(true);
    // A name on the internet that points at this computer gets nothing, not even with the cookie.
    expect((await get("/api/state", { cookie, host: "evil.example" })).status).toBe(421);
    expect((await get("/", { host: `localhost:${new URL(c.url).port}` })).status).toBe(421);
    for (const p of ["/api/setup", "/api/login", "/api/pair", "/api/pair/claim"]) expect((await get(p, { cookie, origin: c.url }, { method: "POST", body: "{}" })).status).toBe(404);
    // Another page on this computer can't write with the person's cookie.
    expect((await get("/api/settings", { cookie, origin: "http://127.0.0.1:1", "content-type": "application/json" }, { method: "POST", body: JSON.stringify({ op: "runs.pause", args: {} }) })).status).toBe(403);
    expect((await (await get(`/api/local/proof?c=${"ab".repeat(16)}`)).json()).proof).toBe(mac(c.secret, `proof.${"ab".repeat(16)}`));
  });

  test("an order runs on the agent this computer has, and the answer comes back", async () => {
    mkdirSync(ROOT(), { recursive: true });
    writeFileSync(join(ROOT(), "agents.json"), JSON.stringify({ codex: { installed: true, status: "ready", models: [{ slug: "gpt-x", name: "GPT X" }] } }));
    writeFileSync(join(ROOT(), "answer"), "All set.");
    // Codex is asked whether its sandbox works here.
    mkdirSync(join(home, ".local/bin"), { recursive: true });
    writeFileSync(join(home, ".local/bin/codex"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const c = await open();
    const cookie = await enter(c);
    const send = await fetch(`${c.url}/api/dm/qa`, { method: "POST", headers: { cookie, origin: c.url, "content-type": "application/json" }, body: JSON.stringify({ text: "Is it ready?" }) });
    expect(send.status).toBe(202);
    let chat = [];
    for (let i = 0; i < 200 && !chat.some((m) => m.kind === "done"); i++) {
      await Bun.sleep(100);
      chat = (await (await fetch(`${c.url}/api/dm/qa`, { headers: { cookie } })).json()).data?.messages ?? [];
    }
    expect(chat.map((m) => [m.from, m.kind ?? m.text])).toEqual([["owner", "Is it ready?"], ["qa", "tool"], ["qa", "All set."], ["qa", "done"]]);
    const call = JSON.parse(readFileSync(join(ROOT(), "calls.jsonl"), "utf8").split("\n")[0]);
    expect(call).toMatchObject({ instance: "qa--codex", mode: "auto" });
    expect(call.input).toContain("This is a person's own computer");
    // What it runs finds this Chatforce: a project goes in its folder, not in the person's own.
    expect(call.env).toMatchObject({ CF_AGENT: "qa", CF_HOME: ROOT(), CF_LOCAL: "1" });
    const made = Bun.spawnSync([process.execPath, resolve(import.meta.dir, "../tools/board.mjs"), "new", "shop", "Shop", "A shop"], { env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home, ...call.env, CF_AGENT: "ceo" } });
    expect(made.stdout.toString()).toContain("OK: project shop created");
    expect(existsSync(join(ROOT(), "projects/shop/project.json"))).toBe(true);
    expect(existsSync(join(home, "projects"))).toBe(false);
  });

  test("the page keeps its address, and there is one Chatforce per person", async () => {
    const a = await open();
    const second = await open();
    expect(await second.p.exited).toBe(75);
    expect(second.said.at(-1)).toEqual({ state: "failed", error: "Chatforce is already running on this computer." });
    writeFileSync(join(ROOT(), "workspace/team.json"), readFileSync(join(ROOT(), "workspace/team.json"), "utf8").replace("Leads the team.", "Mine."));
    a.p.stdin.end();
    expect(await a.p.exited).toBe(0);
    const b = await open();
    expect(b.url).toBe(a.url);
    expect(readFileSync(join(ROOT(), "workspace/team.json"), "utf8")).toContain("Mine."); // the team is theirs
  });

  test("when it is killed, nothing it started runs on, and it can start again", async () => {
    const c = await open();
    await enter(c);
    c.p.kill("SIGKILL");
    await c.p.exited;
    let up = true;
    for (let i = 0; i < 120 && up; i++) {
      await Bun.sleep(100);
      up = await fetch(`${c.url}/healthz`).then(() => true, () => false);
    }
    expect(up).toBe(false);
    const again = await open();
    expect(again.said.at(-1).state).toBe("ready");
    expect(existsSync(join(ROOT(), "agents/logs/agents.log"))).toBe(true);
  });
});
