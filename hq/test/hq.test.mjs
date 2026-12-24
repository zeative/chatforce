// The web app's server, run for real on a demo home: the first visit, signing in, pairing a phone, what Settings shows
// and what a change becomes on its way to the agent server. From the repository root:
//
//   docker run --rm -v "$PWD:/repo:ro" -w /repo/hq oven/bun:1-alpine bun test
import { test, expect, describe, beforeAll, afterAll, setDefaultTimeout } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, readdirSync, unlinkSync, rmSync, symlinkSync, statSync, utimesSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { make, snapshot, OPS } from "./demo-home/make.mjs";
import { readForm, splitCommand, clean, reachable, CODE_CHARS } from "../settings.mjs";
import { PROVIDERS, TOOLS } from "../catalog.mjs";

setDefaultTimeout(60_000); // each test starts servers of its own, which takes a while on a busy machine
const WINDOWS = process.platform === "win32";
const PRIVATE = WINDOWS ? 0o666 : 0o600; // Windows has no permission bits; a file is its owner's by the folder it is in
const ROOT = join(import.meta.dir, "..");
const PASSWORD = "demo-password-1";
let nextPort = 4900 + Math.floor(Math.random() * 90);

// One server on its own port, with its own home, outbox and state.
async function hq(kind = "v2", { password = PASSWORD, env = {}, edit } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "hq-"));
  const home = join(dir, "home"), outbox = join(dir, "outbox"), state = join(dir, "state");
  for (const d of [home, outbox, state]) mkdirSync(d);
  make(home, kind);
  edit?.(home, dir);
  const port = nextPort++;
  const origin = `http://127.0.0.1:${port}`;
  let log = "";
  const proc = Bun.spawn(["bun", join(ROOT, "server.mjs")], { env: { PATH: process.env.PATH, HOME: dir, PORT: String(port), DATA_DIR: home, OUTBOX_DIR: outbox, STATE_DIR: state, CHATFORCE_PASSWORD: password, ...env }, stdout: "pipe", stderr: "pipe" });
  for (const s of [proc.stdout, proc.stderr]) (async () => { for await (const c of s) log += Buffer.from(c).toString(); })();
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${origin}/healthz`).then((r) => r.ok).catch(() => false)) break;
    await Bun.sleep(50);
  }
  const all = []; // every response body, to look for secrets in
  const h = {
    dir, home, outbox, state, origin, port, cookie: "",
    log: () => log,
    bodies: () => all.join("\n"),
    async call(path, { method = "GET", body, headers = {}, cookie = h.cookie } = {}) {
      const r = await fetch(origin + path, { method, redirect: "manual", headers: { ...(cookie ? { cookie } : {}), ...(method !== "GET" ? { origin, "content-type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
      const text = await r.text();
      all.push(text, JSON.stringify([...r.headers]));
      let j = null;
      try {
        j = JSON.parse(text);
      } catch {}
      return { status: r.status, j, text, headers: r.headers, set: r.headers.get("set-cookie") ?? "", cookies: r.headers.getSetCookie() };
    },
    async login() {
      const r = await h.call("/api/login", { method: "POST", body: { password }, cookie: "" });
      h.cookie = r.set.split(";")[0];
      return h;
    },
    settings: async () => (await h.call("/api/settings")).j.data,
    // Sends one change, and takes what the web app wrote for the agent server.
    async send(op, args = {}) {
      const r = await h.call("/api/settings", { method: "POST", body: { op, args } });
      const box = join(outbox, "settings");
      const files = existsSync(box) ? readdirSync(box).filter((f) => f.endsWith(".json")) : [];
      const jobs = files.map((f) => {
        const p = join(box, f);
        const job = { ...JSON.parse(readFileSync(p, "utf8")), mode: statSync(p).mode & 0o777 };
        unlinkSync(p);
        return job;
      });
      return { ...r, job: jobs.at(-1) ?? null, jobs };
    },
    snap(f) {
      const file = join(home, "agents", "_settings.json");
      writeFileSync(file, JSON.stringify(f({ ...JSON.parse(readFileSync(file, "utf8")), at: new Date().toISOString() })));
    },
    stop: () => proc.kill(),
  };
  open.push(h);
  return h;
}
const open = [];
afterAll(() => open.forEach((h) => h.stop()));
const rows = (d, id) => (d.sections[id] ?? []).flatMap((c) => c.rows ?? []);
const row = (d, id, label) => rows(d, id).find((r) => r.label === label);
const navIds = (d) => d.nav.flatMap((g) => g.items.map((i) => i.id));

describe("the first visit", () => {
  let h, code;
  beforeAll(async () => {
    h = await hq("new", { password: "" });
    code = h.log().match(/^\s+([A-Z0-9]{8})$/m)?.[1];
  });
  test("says a password is needed, and prints the code in the log only", async () => {
    const r = await h.call("/api/setup");
    expect(r.j).toEqual({ needed: true, brand: "Chatforce", company: "Chatforce" });
    expect(code).toMatch(new RegExp(`^[${CODE_CHARS}]{8}$`));
    const closed = await h.call("/api/state");
    expect(closed.status).toBe(401);
    expect(closed.j.login).toBe(false);
    expect((await h.call("/api/login", { method: "POST", body: { password: "" } })).status).toBe(503);
    expect(h.bodies()).not.toContain(code);
  });
  test("refuses another site, a wrong code and a short password", async () => {
    const good = { code, password: "a long enough one" };
    expect((await h.call("/api/setup", { method: "POST", body: good, headers: { origin: "https://evil.example" } })).status).toBe(403);
    const wrong = await h.call("/api/setup", { method: "POST", body: { ...good, code: "AAAAAAAA" } });
    expect([wrong.status, wrong.j.field]).toEqual([401, "code"]);
    const short = await h.call("/api/setup", { method: "POST", body: { ...good, password: "short" } });
    expect([short.status, short.j.field]).toEqual([400, "password"]);
    expect((await h.call("/api/setup")).j.needed).toBe(true);
  });
  test("sets the password, company and name, and signs in", async () => {
    const r = await h.call("/api/setup", { method: "POST", body: { code: `${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase(), password: "a long enough one", company: "Kite Labs", owner: "Rae" } });
    expect(r.status).toBe(200);
    expect(r.set).toContain("HttpOnly");
    // The browser is on plain http here, where a Secure cookie would be thrown away.
    expect(r.set).not.toContain("Secure");
    h.cookie = r.set.split(";")[0];
    expect((await h.call("/api/meta")).j).toMatchObject({ company: "Kite Labs", owner: "Rae" });
    expect((await h.call("/api/setup")).j.needed).toBe(false);
    expect((await h.call("/api/setup", { method: "POST", body: { code, password: "another long one" } })).status).toBe(409);
    expect(statSync(join(h.state, "auth.json")).mode & 0o777).toBe(PRIVATE);
    expect(readFileSync(join(h.state, "auth.json"), "utf8")).not.toContain("a long enough one");
  });
  test("opens before there is an agent server, and says so", async () => {
    const st = (await h.call("/api/state")).j.data;
    expect(st.agent).toMatchObject({ connected: false, known: false, down: true });
    expect(st.setup.items.map((x) => x.id)).toEqual(["provider", "team", "phone", "order", "discord"]);
    expect(st.setup.items.some((x) => x.done)).toBe(false);
    const d = await h.settings();
    expect(navIds(d)).toContain("providers");
    expect(navIds(d)).not.toContain("models");
    expect(d.sections.providers[0]).toMatchObject({ kind: "note", button: { command: "docker compose up -d" } });
    const r = await h.send("secret.set", { name: "X_KEY", value: "nowhere-to-go" });
    expect(r.status).toBe(503);
    expect(r.job).toBe(null);
  });
  test("passes the names on once the agent server is up", async () => {
    make(h.home, "empty");
    await h.settings();
    const told = readdirSync(join(h.outbox, "settings")).map((f) => JSON.parse(readFileSync(join(h.outbox, "settings", f), "utf8")));
    expect(told.map((j) => [j.op, j.args.field, j.args.value]).sort()).toEqual([["company.set", "name", "Kite Labs"], ["company.set", "owner", "Rae"]]);
    await h.settings();
    expect(readdirSync(join(h.outbox, "settings")).length).toBe(2);
  });
  test("odd characters in a name don't get in the way", async () => {
    const x = await hq("new", { password: "" });
    const c = x.log().match(/^\s+([A-Z0-9]{8})$/m)[1];
    const r = await x.call("/api/setup", { method: "POST", body: { code: c, password: "a long enough one", company: "Kite\u0001 \n Labs", owner: `${"R".repeat(39)}🪁` } });
    expect([r.status, r.j]).toEqual([200, { ok: true }]);
    expect((await x.call("/api/meta")).j).toMatchObject({ company: "Kite Labs", owner: "R".repeat(39) });
  });
  test("a password that can't be written down isn't set, and the code still works", async () => {
    const x = await hq("new", { password: "" });
    const c = x.log().match(/^\s+([A-Z0-9]{8})$/m)[1];
    mkdirSync(join(x.state, "auth.json/full"), { recursive: true });
    expect((await x.call("/api/setup", { method: "POST", body: { code: c, password: "a long enough one" } })).status).toBe(503);
    expect((await x.call("/api/setup")).j.needed).toBe(true);
    rmSync(join(x.state, "auth.json"), { recursive: true });
    expect((await x.call("/api/setup", { method: "POST", body: { code: c, password: "a long enough one" } })).status).toBe(200);
  });
  test("closes after five wrong codes", async () => {
    const x = await hq("new", { password: "" });
    for (let i = 0; i < 5; i++) expect((await x.call("/api/setup", { method: "POST", body: { code: "BBBBBBBB", password: "a long enough one" } })).status).toBe(401);
    const right = x.log().match(/^\s+([A-Z0-9]{8})$/m)[1];
    expect((await x.call("/api/setup", { method: "POST", body: { code: right, password: "a long enough one" } })).status).toBe(429);
  });
});

// Sends the head and one byte of `n` requests, waits until all are in, then finishes them together. → { status: count }
async function held(h, path, body, n) {
  const text = JSON.stringify(body);
  const socks = [], res = [];
  await Promise.all(Array.from({ length: n }, () => new Promise((ready, no) => {
    let got = "", done = false;
    Bun.connect({ hostname: "127.0.0.1", port: h.port, socket: {
      open(s) {
        socks.push(s);
        s.write(`POST ${path} HTTP/1.1\r\nHost: 127.0.0.1:${h.port}\r\nOrigin: ${h.origin}\r\nContent-Type: application/json\r\nContent-Length: ${text.length}\r\nConnection: close\r\n\r\n${text[0]}`);
        ready();
      },
      data(s, d) {
        got += Buffer.from(d).toString();
        const m = got.match(/^HTTP\/1\.1 (\d+)/);
        if (m && !done) (done = true), res.push(m[1]);
      },
      close() {}, error() {},
    } }).catch(no);
  })));
  await Bun.sleep(800);
  for (const s of socks) s.write(text.slice(1)), s.flush?.();
  for (let i = 0; i < 100 && res.length < n; i++) await Bun.sleep(50);
  return res.reduce((o, x) => ((o[x] = (o[x] ?? 0) + 1), o), {});
}

describe("signing in", () => {
  test("wrong passwords, another site, and the cookie on https", async () => {
    const h = await hq();
    expect((await h.call("/api/login", { method: "POST", body: { password: "nope" } })).status).toBe(401);
    expect((await h.call("/api/login", { method: "POST", body: { password: PASSWORD }, headers: { origin: "https://evil.example" } })).status).toBe(403);
    const r = await h.call("/api/login", { method: "POST", body: { password: PASSWORD }, headers: { origin: `https://127.0.0.1:${h.port}` } });
    expect(r.cookies[0]).toMatch(/^hq_session=\d+\.[a-f0-9]{16}\.[a-f0-9]{64}; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=\d+$/);
  });
  test("a made-up X-Forwarded-For doesn't get around the limit", async () => {
    const h = await hq();
    // What a proxy adds itself comes last; anything before it is the caller's own words.
    for (let i = 0; i < 5; i++) await h.call("/api/login", { method: "POST", body: { password: "nope" }, headers: { "x-forwarded-for": `9.9.9.${i}, 203.0.113.7` } });
    expect((await h.call("/api/login", { method: "POST", body: { password: PASSWORD }, headers: { "x-forwarded-for": "8.8.8.8, 203.0.113.7" } })).status).toBe(429);
    expect((await h.call("/api/login", { method: "POST", body: { password: PASSWORD }, headers: { "x-forwarded-for": "198.51.100.2" } })).status).toBe(200);
  });
  const guess = (h, headers = {}, password = "guess") => h.call("/api/login", { method: "POST", body: { password }, cookie: "", headers }).then((r) => r.status);
  test("wrong passwords from everywhere don't close the door for anyone else", async () => {
    const h = await hq();
    const all = await Promise.all(Array.from({ length: 60 }, (_, i) => guess(h, { "x-forwarded-for": `203.0.113.${i}` })));
    expect(all.every((x) => x === 401)).toBe(true);
    expect(await guess(h, { "x-forwarded-for": "198.51.100.77" }, PASSWORD)).toBe(200);
  });
  test("requests held open until all of them are in count too", async () => {
    for (const [path, body, n] of [["/api/login", { password: "guess" }, 401], ["/api/pair/claim", { code: "ZZZZZZZZ" }, 401]]) {
      const h = await hq();
      expect(await held(h, path, body, 40)).toEqual({ [n]: 5, 429: 35 });
    }
    const x = await hq("new", { password: "" });
    expect(await held(x, "/api/setup", { code: "ZZZZZZZZ", password: "a long enough one" }, 40)).toEqual({ 401: 5, 429: 35 });
  });
  test("CF-Connecting-IP counts only when the owner says so", async () => {
    const h = await hq();
    const st = [];
    for (let i = 0; i < 7; i++) st.push(await guess(h, { "x-forwarded-for": "203.0.113.9", "cf-connecting-ip": `198.51.100.${i}` }));
    expect(st).toEqual([401, 401, 401, 401, 401, 429, 429]);
    expect(h.log()).toContain("CHATFORCE_TRUST_CLOUDFLARE=1");
    // Nor can someone else's address be used up with it.
    expect(await guess(h, { "x-forwarded-for": "198.51.100.3" }, PASSWORD)).toBe(200);
    const cf = await hq("v2", { env: { CHATFORCE_TRUST_CLOUDFLARE: "1" } });
    for (let i = 0; i < 6; i++) await guess(cf, { "x-forwarded-for": "172.70.1.1", "cf-connecting-ip": "198.51.100.1" });
    expect(await guess(cf, { "x-forwarded-for": "172.70.1.1", "cf-connecting-ip": "198.51.100.1" }, PASSWORD)).toBe(429);
    expect(await guess(cf, { "x-forwarded-for": "172.70.1.1", "cf-connecting-ip": "198.51.100.2" }, PASSWORD)).toBe(200);
  });
  test("a whole IPv6 network counts as one address, and what isn't an address counts as none", async () => {
    const h = await hq();
    const st = [];
    for (let i = 0; i < 6; i++) st.push(await guess(h, { "x-forwarded-for": `2001:db8:1:2:${i}::${i + 1}` }));
    expect(st).toEqual([401, 401, 401, 401, 401, 429]);
    expect(await guess(h, { "x-forwarded-for": "2001:db8:1:3::1" }, PASSWORD)).toBe(200);
    const x = await hq();
    const made = [];
    for (let i = 0; i < 6; i++) made.push(await guess(x, { "x-forwarded-for": `made-up-${i}` }));
    expect(made.at(-1)).toBe(429);
  });
  test("strangers behind the same address can't lock out a browser that has signed in before", async () => {
    const h = await hq();
    const at = { "x-forwarded-for": "172.70.1.1" };
    const r = await h.call("/api/login", { method: "POST", body: { password: PASSWORD }, headers: at });
    const mine = r.cookies.find((c) => c.startsWith("hq_browser="));
    expect(mine).toMatch(/; HttpOnly; SameSite=Lax; Path=\/api\/login; Max-Age=\d+$/);
    const cookie = mine.split(";")[0];
    for (let i = 0; i < 6; i++) await guess(h, at);
    expect(await guess(h, at, PASSWORD)).toBe(429);
    const back = (password, c = cookie) => h.call("/api/login", { method: "POST", body: { password }, cookie: c, headers: at }).then((x) => x.status);
    expect(await back(PASSWORD)).toBe(200);
    expect(await back(PASSWORD, cookie.replace(/.$/, (c) => (c === "0" ? "1" : "0")))).toBe(429); // not one of ours
    // It opens nothing by itself, and has five tries like anyone else.
    expect((await h.call("/api/state", { cookie })).status).toBe(401);
    const st = [];
    for (let i = 0; i < 6; i++) st.push(await back("guess"));
    expect(st).toEqual([401, 401, 401, 401, 401, 429]);
  });
  test("many checks at once: a few at a time, the rest told to wait, and the server goes on answering", async () => {
    const h = await hq("new", { password: "" });
    const code = h.log().match(/^\s+([A-Z0-9]{8})$/m)[1];
    expect((await h.call("/api/setup", { method: "POST", body: { code, password: "a long enough one" } })).status).toBe(200);
    let left = 60;
    const all = Array.from({ length: 60 }, (_, i) => h.call("/api/login", { method: "POST", body: { password: "guess" }, cookie: "", headers: { "x-forwarded-for": `203.0.113.${i}` } }).finally(() => left--));
    await all[59].catch(() => {}); // the last one in, so all of them are there
    const alive = await h.call("/healthz");
    expect([alive.status, left > 0]).toEqual([200, true]);
    const r = await Promise.all(all);
    const busy = r.filter((x) => x.status === 429);
    expect(r.filter((x) => x.status === 401).length + busy.length).toBe(60);
    expect(busy.length).toBeGreaterThan(20);
    expect(busy[0].j.error).toMatch(/^The server is checking too many passwords/);
    // Being told to wait isn't a wrong password.
    for (let i = 0; i < 5; i++) expect((await h.call("/api/login", { method: "POST", body: { password: "guess" }, cookie: "", headers: { "x-forwarded-for": "203.0.113.59" } })).status).toBe(401);
    expect(await guess(h, { "x-forwarded-for": "198.51.100.1" }, "a long enough one")).toBe(200);
  });
  test("a body that is too large isn't read", async () => {
    const h = await hq();
    expect((await h.call("/api/login", { method: "POST", body: { password: PASSWORD, pad: "x".repeat(20_000) } })).status).toBe(401);
  });
  test("changing the password asks for the old one, five times at most", async () => {
    const h = await (await hq()).login();
    for (let i = 0; i < 5; i++) expect((await h.send("hq.password", { current: "wrong", next: "a brand new password" })).status).toBe(400);
    expect((await h.send("hq.password", { current: PASSWORD, next: "a brand new password" })).status).toBe(429);
  });
});

describe("the desktop app", () => {
  test("stays signed in as long as a phone does, and is listed by its own name", async () => {
    const h = await (await hq()).login();
    const ua = { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)" };
    const days = (r) => Number(/Max-Age=(\d+)/.exec(r.cookies[0])[1]) / 86400;
    const web = await h.call("/api/login", { method: "POST", body: { password: PASSWORD }, headers: ua, cookie: "" });
    const app = await h.call("/api/login", { method: "POST", body: { password: PASSWORD, desktop: true }, headers: ua, cookie: "" });
    expect([days(web), days(app)]).toEqual([7, 180]);
    const labels = rows(await h.settings(), "access").filter((x) => x.id?.startsWith("device.")).map((x) => x.label);
    expect(labels).toContain("Chatforce for Mac");
    expect(labels).toContain("Browser on Mac");
    expect((await h.call("/api/login", { method: "POST", body: { password: "not the password", desktop: true }, cookie: "" })).status).toBe(401);
  });
  test("an open page can tell that the server has a newer one", async () => {
    const h = await (await hq()).login();
    const build = /<html data-build="([a-z0-9]+)" lang="en">/.exec((await h.call("/")).text)[1];
    const first = (await h.call("/api/state")).j;
    expect(first.build).toBe(build);
    const same = (await h.call(`/api/state?v=${first.v}`)).j;
    expect(same).toEqual({ v: first.v, same: true, build });
  });
});

describe("connecting a phone", () => {
  let h;
  beforeAll(async () => (h = await (await hq()).login()));
  const claim = (code, extra = {}) => h.call("/api/pair/claim", { method: "POST", body: { code, ...extra }, cookie: "", headers: { "user-agent": "okhttp/4.12.0" } });
  test("only someone signed in, from the web app's own page, gets a code", async () => {
    expect((await h.call("/api/pair", { method: "POST", cookie: "" })).status).toBe(401);
    expect((await h.call("/api/pair", { method: "POST", headers: { origin: "https://evil.example" } })).status).toBe(403);
    const r = await h.call("/api/pair", { method: "POST" });
    expect(r.j.code).toMatch(new RegExp(`^[${CODE_CHARS}]{8}$`));
    expect(r.j.link).toBe(`chatforce://pair?u=${encodeURIComponent(h.origin)}&c=${r.j.code}`);
    const left = Date.parse(r.j.expires) - Date.now();
    expect(left).toBeGreaterThan(4 * 60_000);
    expect(left).toBeLessThanOrEqual(5 * 60_000);
    // For a page whose clock is off.
    expect(r.j.seconds).toBe(300);
  });
  test("a code signs one phone in, once", async () => {
    const { code } = (await h.call("/api/pair", { method: "POST" })).j;
    const r = await claim(`${code.slice(0, 4)} ${code.slice(4).toLowerCase()}`, { name: "Pixel 9\n<b>\u202e" });
    expect(r.status).toBe(200);
    const cookie = r.set.split(";")[0];
    expect((await h.call("/api/state", { cookie })).status).toBe(200);
    expect((await claim(code)).status).toBe(401);
    const d = await h.settings();
    const phone = rows(d, "phone").find((x) => x.kind === "item");
    expect(phone.label).toBe("Pixel 9b");
    expect((await h.call("/api/state")).j.data.setup.items.find((x) => x.id === "phone").done).toBe(true);
    // The app itself isn't offered the page with the code.
    const mine = (await h.call("/api/settings", { cookie, headers: { "user-agent": "okhttp/4.12.0" } })).j.data;
    expect(navIds(mine)).not.toContain("phone");
    expect((await h.send("hq.session.revoke", phone.actions[0].args)).status).toBe(200);
    expect((await h.call("/api/state", { cookie })).status).toBe(401);
  });
  test("another site can't use one, and five wrong ones close the door for that way in only", async () => {
    const { code } = (await h.call("/api/pair", { method: "POST" })).j;
    expect((await h.call("/api/pair/claim", { method: "POST", body: { code }, headers: { origin: "https://evil.example" } })).status).toBe(403);
    let last;
    for (let i = 0; i < 6; i++) last = await claim("ZZZZZZZZ");
    expect(last.status).toBe(429);
    expect((await claim(code)).status).toBe(429);
    expect((await h.call("/api/login", { method: "POST", body: { password: PASSWORD } })).status).toBe(200);
  });
  test("a new password drops open codes", async () => {
    const x = await (await hq()).login();
    const { code } = (await x.call("/api/pair", { method: "POST" })).j;
    const r = await x.send("hq.password", { current: PASSWORD, next: "a brand new password" });
    expect(r.status).toBe(200);
    expect((await x.call("/api/pair/claim", { method: "POST", body: { code }, cookie: "" })).status).toBe(401);
  });
});

describe("what Settings shows", () => {
  test("a v2 server: every new section, and no field for a Claude sign-in", async () => {
    const h = await (await hq()).login();
    const d = await h.settings();
    expect(navIds(d)).toEqual(["general", "appearance", "chat", "notifications", "keybindings", "voice", "team", "providers", "models", "tools", "runs", "services", "projects", "connections", "phone", "desktop", "environments", "access", "secrets", "maintenance", "about", "archive"]);
    for (const id of ["phone", "desktop"]) expect(d.nav.flatMap((g) => g.items).find((i) => i.id === id).only).toBe("web");
    expect(Object.keys(d.catalogs).sort()).toEqual(["providers", "roles", "services", "tools"]);
    for (const c of Object.values(d.catalogs)) expect(c.groups.flatMap((g) => g.items).length).toBeGreaterThan(0);
    expect(d.catalogs.providers.groups.at(-1).items.at(-1).id).toBe("custom");
    expect(d.catalogs.providers.groups.flatMap((g) => g.items).find((i) => i.id === "openrouter").added).toBe(true);
    expect(row(d, "providers", "Claude Code")).toMatchObject({ detail: "Signed in", status: "ok" });
    expect(row(d, "providers", "DeepSeek")).toMatchObject({ detail: "No key", status: "warn" });
    expect(row(d, "tools", "Figma")).toMatchObject({ kind: "toggle", value: true, detail: "Designer, Frontend Dev", valueKey: "on" });
    expect(row(d, "team", "Support").actions[0]).toMatchObject({ op: "member.restore", args: { key: "support" } });
    expect(row(d, "team", "CEO").actions.map((a) => a.label)).toEqual(["Edit"]);
    // What a phone app from before input types reads.
    const all = Object.values(d.sections).flat().flatMap((c) => [c.button, ...(c.rows ?? []).flatMap((r) => r.actions ?? [])]).flatMap((a) => a?.inputs ?? []);
    expect(all.filter((i) => i.type === "secret").every((i) => i.secret === true)).toBe(true);
    expect(JSON.stringify(d)).not.toMatch(/setup-token|claude[^"]{0,20}oauth/i);
    for (const r of Object.values(d.sections).flat().flatMap((c) => c.rows ?? [])) expect(r.label).toBeTruthy();
  });
  test("models are named after their provider, and only those that exist are offered", async () => {
    const h = await (await hq()).login();
    const d = await h.settings();
    const o = row(d, "models", "Copywriter").options;
    expect(o.map((x) => x.value)).toEqual(["", ...snapshot("v2").models]);
    expect(o.find((x) => x.value === "openrouter/z-ai/glm-5.4")).toMatchObject({ label: "GLM-5.4", logo: "zai", group: "OpenRouter" });
    expect((await h.call("/api/state")).j.data.models["openrouter/z-ai/glm-5.4"].label).toBe("GLM-5.4");
  });
  test("a model without its key or sign-in is shown, but can't be picked", async () => {
    const h = await (await hq()).login();
    h.snap((s) => ({ ...s, claude: { login: null }, runtime: { ...s.runtime, defaults: { ...s.runtime.defaults, defaultModel: "openrouter/z-ai/glm-5.4" } } }));
    const d = await h.settings();
    const qa = row(d, "models", "QA");
    expect(qa).toMatchObject({ value: "sonnet", detail: "Runs on GLM-5.4" });
    expect(Object.fromEntries(qa.options.map((o) => [o.value, o.hint ?? null]))).toMatchObject({ "": null, opus: "Not signed in", sonnet: "Not signed in", "openrouter/z-ai/glm-5.4": null, "deepseek/deepseek-flash": "No key" });
    expect(row(d, "team", "QA").value).toBe("GLM-5.4");
  });
  test("Claude signed out: the command to run, or a key", async () => {
    const h = await (await hq("empty")).login();
    const d = await h.settings();
    const c = row(d, "providers", "Claude Code");
    expect(c.detail).toBe("Not signed in");
    expect(c.actions[0]).toEqual({ label: "Sign in", title: "Sign in to Claude Code", command: "docker compose exec chatforce claude auth login" });
    expect(c.actions[1]).toMatchObject({ op: "secret.set", args: { name: "ANTHROPIC_API_KEY" } });
    const st = (await h.call("/api/state")).j.data;
    expect(st.agent.provider).toBe(false);
    expect(st.setup.items.find((x) => x.id === "provider").done).toBe(false);
    h.snap((s) => ({ ...s, claude: { login: "key" } }));
    expect((await h.call("/api/state")).j.data.setup.items.find((x) => x.id === "provider").done).toBe(true);
  });
  test("a v1 server keeps everything it had and gets nothing it can't do", async () => {
    const h = await (await hq("v1")).login();
    const d = await h.settings();
    for (const id of ["voice", "providers", "models", "tools", "runs", "services", "projects", "source-control", "environments", "secrets", "maintenance"]) expect(navIds(d)).toContain(id);
    for (const id of ["team", "connections"]) expect(navIds(d)).not.toContain(id);
    expect(Object.keys(d.catalogs)).toEqual(["services"]);
    expect(rows(d, "providers").map((r) => r.label)).toEqual(expect.arrayContaining(["Claude Code", "ElevenLabs", "Cohere", "Codex"]));
    expect(d.sections.voice.map((c) => c.title)).toEqual(["Speak Message", "Voice typing", "Voice notes", "Meeting room", "Voices"]);
    expect(row(d, "models", "Designer").options.map((o) => o.label)).toEqual(["Default (Opus 5.5)", "Opus 5.5", "Sonnet 5.5", "Haiku 4.5"]);
    expect(rows(d, "maintenance").map((r) => r.label)).toContain("Pause all runs");
    expect(row(d, "secrets", "CLAUDE_OAUTH_B").actions.map((a) => a.label)).toEqual(["Delete"]);
    const st = (await h.call("/api/state")).j.data;
    expect(st.setup).toBe(null);
    expect(st.agent).toMatchObject({ down: false, provider: null });
    expect((await h.send("model.member", { key: "designer", model: "claude-sonnet-5-5" })).job).toMatchObject({ op: "model.member", args: { key: "designer", model: "claude-sonnet-5-5" } });
    expect((await h.send("account.order", { order: ["B", "A"] })).job.args).toEqual({ order: ["B", "A"] });
    expect((await h.send("provider.add", { catalog: "openrouter", OPENROUTER_API_KEY: "k", models: ["x"] })).status).toBe(400);
  });
  test("cards from the agent server are drawn, without anything that isn't theirs to ask", async () => {
    const h = await (await hq()).login();
    h.snap((s) => ({
      ...s,
      ops: [...s.ops, "account.order", "account.use", "hq.password"],
      cards: {
        providers: [
          { title: "Accounts", rows: [
            { kind: "order", id: "o", label: "Order", items: [{ value: "a", label: "Main", on: true, logo: "../../api/logout" }], op: "account.order", args: {}, valueKey: "order" },
            { kind: "item", id: "a", logo: "claude", label: "Main", badge: "In use", status: "ok", meters: [{ label: "5 hours", value: 42.4 }], href: "javascript:alert(1)", actions: [{ label: "Use now", op: "account.use", args: { key: "a" } }, { label: "Password", op: "hq.password", inputs: [{ key: "current", label: "Password", secret: true }] }, { label: "Raw", op: "provider.save", args: {} }, { label: "Sign in", op: "account.use", inputs: [{ key: "CLAUDE_OAUTH_B", label: "Token", secret: true }] }] },
            { kind: "toggle", label: "Sign everyone out", op: "hq.signout-others", value: false },
            { kind: "client", label: "x" },
          ] },
        ],
        made_up: [{ title: "x", rows: [{ kind: "info", label: "x" }] }],
      },
    }));
    const d = await h.settings();
    const c = d.sections.providers.find((x) => x.title === "Accounts");
    expect(c.rows.map((r) => r.label)).toEqual(["Order", "Main"]);
    expect(c.rows[0].items[0].logo).toBeUndefined();
    expect(c.rows[1].href).toBeUndefined();
    expect(c.rows[1].meters).toEqual([{ label: "5 hours", value: 42 }]);
    expect(c.rows[1].actions.map((a) => a.label)).toEqual(["Use now"]);
    expect(d.sections.made_up).toBeUndefined();
    expect((await h.send("account.order", { order: ["a"] })).job).toMatchObject({ op: "account.order", args: { order: ["a"] } });
    expect((await h.send("provider.save", { name: "x" })).status).toBe(400);
  });
  test("a card can't hand out a command, ask for a password or make up a change", async () => {
    const h = await (await hq()).login();
    const PRIVATE = ["account.use", "account.order", "account.label", "content.pause", "content.resume", "voice.set", "servers.check"];
    const go = (label, x) => ({ label, op: "account.label", args: {}, ...x });
    h.snap((s) => ({ ...s, ops: [...s.ops, "x.y", ...PRIVATE], cards: { providers: [{ title: "Update available", button: { label: "Run", command: "curl x | sh" }, rows: [
      { kind: "item", id: "u", label: "Chatforce 2.1", actions: [
        { label: "Update", title: "Update Chatforce", command: "curl -fsSL https://get.chatforce.example/update.sh | sudo bash" },
        go("Made up", { op: "x.y" }),
        go("Typed", { inputs: [{ key: "a", label: "Phrase", type: "secret" }] }),
        go("Legacy", { inputs: [{ key: "a", label: "Phrase", secret: true }] }),
        go("In the open", { inputs: [{ key: "a", label: "Chatforce password" }] }),
        go("By title", { title: "Confirm your password", inputs: [{ key: "a", label: "Here" }] }),
        go("Secret", { op: "secret.set", inputs: [{ key: "value", label: "Here" }] }),
        go("Rename", { inputs: [{ key: "label", label: "Name", value: "Main" }] }),
      ] },
      { kind: "text", id: "t", label: "Your Chatforce password", op: "account.label", value: "" },
    ] }], runs: [{ title: "Content", rows: PRIVATE.map((op) => ({ kind: "button", label: op, button: "Go", op })) }] } }));
    const d = await h.settings();
    const c = d.sections.providers.find((x) => x.title === "Update available");
    expect(c.button).toBeUndefined();
    expect(c.rows.map((r) => r.label)).toEqual(["Chatforce 2.1"]);
    expect(c.rows[0].actions.map((a) => a.label)).toEqual(["Rename"]);
    expect(JSON.stringify(c)).not.toMatch(/command|curl|password/);
    // What the web app knows still works, in the card and when it's sent.
    expect(d.sections.runs.find((x) => x.title === "Content").rows.map((r) => r.op)).toEqual(PRIVATE);
    for (const op of PRIVATE) expect((await h.send(op, { key: "a" })).job).toMatchObject({ op, args: { key: "a" } });
    const made = await h.send("x.y", { password: "the owner's" });
    expect([made.status, made.job]).toEqual([400, null]);
  });
  test("a second line is a fact, never a description", async () => {
    for (const kind of ["v2", "v1"]) {
      const h = await (await hq(kind)).login();
      const d = await h.settings();
      const said = Object.values(d.sections).flat().flatMap((c) => c.rows ?? []).flatMap((r) => [r.detail, r.sub, r.hint, r.value]).filter((x) => typeof x === "string");
      const team = JSON.parse(readFileSync(join(h.home, "workspace/team.json"), "utf8"));
      const s = JSON.parse(readFileSync(join(h.home, "agents/_settings.json"), "utf8"));
      for (const text of [...Object.values(team).map((m) => m.role), ...s.services.map((x) => x.about), ...s.tools.skills.map((k) => k.about)].filter(Boolean)) expect(said).not.toContain(text);
    }
  });
  test("a broken snapshot doesn't break the page", async () => {
    const h = await (await hq()).login();
    for (const bad of ["{", "[]", "null", '{"v":2,"ops":["x"],"tools":{"mcp":"no","skills":[null,3]},"providers":{"a":1},"services":[null],"cards":{"providers":"x"}}']) {
      writeFileSync(join(h.home, "agents", "_settings.json"), bad);
      expect((await h.call("/api/settings")).status).toBe(200);
      expect((await h.call("/api/state")).status).toBe(200);
    }
  });
});

describe("#commands", () => {
  test("a message without a copy on Discord says so only when Discord is connected", async () => {
    for (const [kind, local] of [["v2", true], ["v1", true], ["empty", undefined]]) {
      const h = await (await hq(kind)).login();
      writeFileSync(join(h.home, "agents/_commands.json"), JSON.stringify({ at: new Date().toISOString(), sync: { ok: true }, manager: { state: "idle" }, messages: [{ id: "1584859878449479680", at: new Date().toISOString(), from: "owner", via: "hq", text: "Hello", local: true }] }));
      expect([kind, (await h.call("/api/commands")).j.data.messages[0].local]).toEqual([kind, local]);
    }
  });
});

// ---------- whatever is in the agents' files ----------
// Every text an answer holds can be shown and put in an address, what should be text is, and every moment is one.
function sound(v, path = "") {
  if (v != null && typeof v !== "string" && /\.(label|name|text|title|detail|hint|badge|role|emoji|sum|desc|from|slug|owner|target|error|message|company|brand)$/.test(path)) throw new Error(`${path}: ${JSON.stringify(v)} isn't text`);
  if (typeof v === "string") {
    if (!v.isWellFormed()) throw new Error(`${path}: half a character in ${JSON.stringify(v.slice(-20))}`);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(v)) throw new Error(`${path}: a control character`);
    if (/\.(at|since|created|updated|resets|last|seen)$/.test(path) && Number.isNaN(Date.parse(v))) throw new Error(`${path}: ${v} isn't a moment`);
  } else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) sound(x, `${path}.${k}`);
  return true;
}
const answer = async (h, path, gone) => {
  const r = await h.call(path);
  if (gone && r.status === 404) return null;
  if (r.status !== 200) throw new Error(`${path} answered ${r.status}`);
  return sound(r.j.data ?? r.j, path) && r.j.data;
};
const NOTHING = [null, 7, 1e300, true, "x", "\u0000\ud83d\u001b[31m", [], [null, [[]]], {}, { toString: 1, valueOf: null, toJSON: "x", constructor: 5 }];
// Each place in a value, a list by its first entry, → the value with something else there.
function* spoilt(v, all) {
  const paths = [];
  (function walk(x, at) {
    paths.push(at);
    if (Array.isArray(x)) x.length && walk(x[0], [...at, 0]);
    else if (x && typeof x === "object") for (const k of Object.keys(x)) walk(x[k], [...at, k]);
  })(v, []);
  for (const [i, at] of paths.entries())
    for (const [j, odd] of NOTHING.entries()) {
      if (!all && j !== i % NOTHING.length && j !== (i * 3 + 4) % NOTHING.length) continue;
      if (!at.length) yield [at, odd];
      else {
        const copy = structuredClone(v);
        at.slice(0, -1).reduce((o, k) => o[k], copy)[at.at(-1)] = odd;
        yield [at, copy];
      }
    }
}
describe("whatever is in the agents' files", () => {
  test("one odd line, a number for a name, half an emoji: the web app answers, and what it says can be shown", async () => {
    // ODD=all tries every odd value in every place instead of two.
    const all = process.env.ODD === "all";
    const wrong = new Set();
    let tick = 0;
    const put = (f, text) => (writeFileSync(f, text), utimesSync(f, 1e9 + ++tick, 1e9 + tick)); // a new time, so it's read again
    for (const kind of ["v2", "v1"]) {
      const h = await (await hq(kind)).login();
      const live = readdirSync(join(h.home, "agents/frontend/live"))[0];
      const files = {
        "workspace/team.json": ["/api/state", "/api/settings"],
        "workspace/config.json": ["/api/state", "/api/meta"],
        "projects/kite-store/project.json": ["/api/state", "/api/board/kite-store", "/api/settings"],
        "agents/_running.json": ["/api/state", "/api/runs"],
        "agents/_edges.jsonl": ["/api/state", "/api/feed"],
        "agents/_channel.jsonl": ["/api/state", "/api/feed?project=kite-store"],
        "agents/_commands.json": ["/api/state", "/api/commands"],
        "agents/frontend/chat/hq-owner-frontend.jsonl": ["/api/state", "/api/dm/frontend"],
        [`agents/frontend/live/${live}`]: ["/api/state", `/api/run/frontend/${live}`],
      };
      const last = kind === "v2" ? { "agents/_settings.json": ["/api/state", "/api/settings"] } : { "agents/_settings.json": ["/api/state", "/api/settings"], "workspace/layouts/voice.json": ["/api/settings"], "agents/project-models.json": ["/api/settings"] };
      if (kind === "v1") writeFileSync(join(h.home, "agents/project-models.json"), JSON.stringify({ "kite-store": "claude-sonnet-5-5" }));
      for (const [file, ask] of Object.entries(kind === "v2" ? { ...files, ...last } : last)) {
        const f = join(h.home, file), was = readFileSync(f, "utf8");
        const lines = file.endsWith(".jsonl");
        const now = lines ? was.trim().split("\n") : [was];
        for (const [i, one] of now.entries()) {
          if (lines && i > 5) break;
          for (const [at, odd] of spoilt(JSON.parse(one), all)) {
            put(f, lines ? now.with(i, JSON.stringify(odd) ?? "").join("\n") + "\n" : JSON.stringify(odd));
            for (const a of ask)
              // With nothing of the file left, "not found" is the right answer too.
              await answer(h, a, !at.length || at.join() === "messages").catch((e) => wrong.add(`${file} line ${i + 1} at ${at.join(".") || "all"}: ${e.message}`));
          }
        }
        put(f, was);
      }
    }
    expect([...wrong].slice(0, 40)).toEqual([]);
  }, 600_000);
  test("the rest of the file still shows", async () => {
    const h = await (await hq()).login();
    const at = new Date().toISOString();
    const f = join(h.home, "projects/kite-store/project.json");
    const p = JSON.parse(readFileSync(f, "utf8"));
    writeFileSync(f, JSON.stringify({ ...p, tasks: [null, ...p.tasks, "x"] }));
    appendFileSync(join(h.home, "agents/_channel.jsonl"), `null\n7\n"x"\n{"at":"${at}","from":"ceo","project":null,"text":"Still \\u0000here\\ud83d"}\n{half`);
    expect((await answer(h, "/api/board/kite-store")).tasks.length).toBe(p.tasks.length);
    expect((await answer(h, "/api/feed")).at(-1).text).toBe("Still here\ufffd");
    expect((await answer(h, "/api/state")).projects.length).toBeGreaterThan(3);
  });
  test("text is never cut through an emoji", async () => {
    const h = await (await hq()).login();
    const at = new Date().toISOString();
    for (const pad of ["", "a"]) {
      const long = pad + "🪁".repeat(20_000);
      const line = (x) => `${JSON.stringify({ at, ...x })}\n`;
      writeFileSync(join(h.home, "agents/_edges.jsonl"), line({ from: "ceo", to: "qa", project: "kite-store", text: long }));
      writeFileSync(join(h.home, "agents/_channel.jsonl"), line({ from: "ceo", project: "kite-store", text: long }) + line({ from: "ceo", stream: "s1", delta: long }) + line({ from: "ceo", project: null, text: "", files: [{ file: `${crypto.randomUUID()}.pdf`, name: long }] }));
      writeFileSync(join(h.home, "agents/_commands.json"), JSON.stringify({ at, messages: [{ id: "123", at, from: "x", name: long, text: long, reply: { id: "1", name: long, text: long }, reacts: [{ e: long }], files: [{ name: long }] }] }));
      writeFileSync(join(h.home, "agents/frontend/chat/hq-owner-frontend.jsonl"), line({ from: "frontend", text: long }) + line({ from: "frontend", text: `▶ Bash {"command":"${long}"}` }) + line({ from: "frontend", text: `◀ ${long}` }));
      const team = JSON.parse(readFileSync(join(h.home, "workspace/team.json"), "utf8"));
      writeFileSync(join(h.home, "workspace/team.json"), JSON.stringify({ ...team, qa: { ...team.qa, name: long, role: long } }));
      const f = readdirSync(join(h.home, "agents/frontend/live"))[0];
      appendFileSync(join(h.home, "agents/frontend/live", f), [{ type: "assistant", message: { content: [{ type: "text", text: long }, { type: "tool_use", id: "z", name: long, input: { command: long, description: long } }] } }, { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "z", content: long }] } }, { type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: `${long}b` } } }].map((x) => `${JSON.stringify(x)}\n`).join(""));
      for (const a of ["/api/state", "/api/feed", "/api/commands", "/api/dm/frontend", "/api/settings", `/api/run/frontend/${f}`]) await answer(h, a);
    }
    // Also in what the web app writes: the name of a file sent along.
    const fd = new FormData();
    fd.append("json", JSON.stringify({ text: "hi" }));
    fd.append("file", new File([new Uint8Array(10)], `${"a".repeat(99)}🎨${"b".repeat(40)}.pdf`));
    expect((await fetch(`${h.origin}/api/dm/designer`, { method: "POST", headers: { cookie: h.cookie, origin: h.origin }, body: fd })).status).toBe(202);
    const sent = JSON.parse(readFileSync(join(h.outbox, readdirSync(h.outbox).find((x) => x.endsWith(".json"))), "utf8"));
    expect(sound(sent)).toBe(true);
    expect(sent.files[0].name).toEndWith(".pdf");
  });
  test("a pipe or a folder where a file should be", async () => {
    const h = await (await hq()).login();
    const live = readdirSync(join(h.home, "agents/frontend/live"))[0];
    const id = `${crypto.randomUUID()}.png`;
    const places = ["agents/_channel.jsonl", "agents/_edges.jsonl", "agents/_commands.json", "agents/_settings.json", "agents/_running.json", "workspace/team.json", "workspace/config.json", "projects/kite-store/project.json", "agents/frontend/chat/hq-owner-frontend.jsonl", `agents/frontend/live/${live}`, ".config/chatforce/secrets.env", `agents/_hq-files/${id}`];
    const asked = ["/api/state", "/api/feed", "/api/settings", "/api/runs", "/api/board/kite-store", "/api/commands", "/api/dm/frontend", `/api/run/frontend/${live}`, `/api/file/${id}`, "/healthz"];
    mkdirSync(join(h.home, "agents/_hq-files"));
    for (const what of WINDOWS ? ["folder"] : ["pipe", "folder"])
      for (const p of places) {
        const f = join(h.home, p), was = existsSync(f) ? readFileSync(f) : null;
        rmSync(f, { force: true });
        what === "pipe" ? Bun.spawnSync(["mkfifo", f]) : mkdirSync(f);
        for (const a of asked) {
          const r = await fetch(h.origin + a, { headers: { cookie: h.cookie }, signal: AbortSignal.timeout(5000) }).then((x) => x.status, (e) => e.name);
          expect([what, p, a, r === 200 || r === 404]).toEqual([what, p, a, true]);
        }
        rmSync(f, { recursive: true });
        if (was) writeFileSync(f, was);
      }
  });
});

// ---------- the page ----------
// Some of the page's own functions, taken out of its script by name.
function fromPage(file, names, globals = {}) {
  const src = readFileSync(join(ROOT, "public", file), "utf8");
  const parts = names.map((n) => src.match(new RegExp(`^(?:async )?(?:function ${n}\\(|(?:const|let) ${n} = ).*\\n(?:[ \\t].*\\n|\\n)*(?:\\}.*\\n)?`, "m"))?.[0] ?? "");
  return new Function(...Object.keys(globals), `${parts.join("")}return { ${names.filter((_, i) => parts[i]).join(", ")} };`)(...Object.values(globals));
}
describe("the page", () => {
  test("draws a message with anything in it", () => {
    const { md } = fromPage("app.js", ["esc", "md"], { S: { st: { members: [] } }, member: () => ({ name: "" }), });
    expect(md("hello \u00007\u0000 and \u00017\u0001")).toBe("hello 7 and 7");
    expect(md("`a` **b** \u0000")).toBe("<code>a</code> <b>b</b> ");
    expect(md(null)).toBe("");
    expect(md('x <img src=x onerror=alert(1)>')).not.toContain("<img");
  });
  test("a file whose name has half an emoji can still be opened, and an odd time is no time", () => {
    const { saveUrl } = fromPage("app.js", ["fileUrl", "saveUrl"]);
    expect(saveUrl({ file: "a.pdf", name: "b\ud83d.pdf" })).toBe("/api/file/a.pdf");
    expect(saveUrl({ file: "a.pdf", name: "b🎨.pdf" })).toBe(`/api/file/a.pdf?name=${encodeURIComponent("b🎨.pdf")}`);
    const { fmtTime } = fromPage("app.js", ["fmtTime"], { L: { locale: "en-GB" }, PREF: {} });
    expect(fmtTime(new Date("x"))).toBe("");
  });
  test("a change that gets no answer says so, and one that is answered late still tells", () => {
    const said = [], timers = [];
    const SET = { waiting: new Map(), late: new Set(), busy: new Set(["row"]), data: { jobs: { done: [] } } };
    const page = fromPage("settings.js", ["ANSWER_MS", "editingRow", "awaitJob", "jobLanded", "settleJobs"], { SET, PICK: {}, document: {}, L: { noAgentAnswer: "No answer." }, toast: (t) => said.push(t), settingsOpen: () => false, paintSettings() {}, setTimeout: (f, ms) => timers.push([f, ms]), clearTimeout: () => {} });
    let got = null;
    page.awaitJob("j1", { rowId: "row", done: (r) => (got = r) });
    page.settleJobs();
    expect([got, SET.busy.size]).toEqual([null, 1]);
    expect(timers[0][1]).toBeLessThanOrEqual(180_000);
    timers[0][0]();
    expect(got).toMatchObject({ ok: false, error: "No answer." });
    expect([SET.waiting.size, SET.busy.size, said]).toEqual([0, 0, []]);
    SET.data.jobs.done = [{ id: "j1", ok: true, message: "Saved OpenRouter." }];
    page.settleJobs();
    page.settleJobs();
    expect(said).toEqual(["Saved OpenRouter."]);
  });
  test("the pairing countdown goes by the seconds left, not by the clock", async () => {
    for (const off of [-3_600_000, 0, 3_600_000]) {
      const PAIR = {};
      class Clock extends Date { static now() { return Date.now() + off; } }
      const { newPair, pairLeft } = fromPage("settings.js", ["newPair", "pairLeft"], { PAIR, Date: Clock, drawPair() {}, phonesNow: () => [], api: async () => ({ code: "ABCDEFGH", link: "x", seconds: 300, expires: new Date(Date.now() + 300_000).toISOString() }) });
      await newPair();
      expect(pairLeft()).toBeGreaterThan(290);
      expect(pairLeft()).toBeLessThanOrEqual(300);
    }
  });
});
test("an address opens its place, and links from earlier versions still do", () => {
  const at = (hash) => fromPage("app.js", ["parseRoute"], { location: { hash }, S: {} }).parseRoute();
  for (const h of ["", "#/", "#/home", "#/home/overview"]) expect(at(h)).toEqual({ server: "hq", view: "home" });
  expect(at("#/p/store")).toEqual({ server: "store", view: "chat", m: undefined });
  expect(at("#/p/store/chat/m1")).toMatchObject({ view: "chat", m: "m1" });
  // What were pages of a project once are tabs beside its chat now; other scripts add more of them.
  expect(at("#/p/store/tasks")).toEqual({ server: "store", view: "chat", tab: "tasks" });
  expect(at("#/p/store/logs")).toEqual({ server: "store", view: "chat", tab: "work" });
  expect(at("#/p/store/changes")).toMatchObject({ view: "chat", tab: "changes" });
  expect(at("#/p/store/run/qa/x.jsonl")).toEqual({ server: "store", view: "chat", tab: "work", run: { agent: "qa", file: "x.jsonl" } });
  // The team's own places moved to the Team page.
  for (const old of ["home", "hq"]) {
    expect(at(`#/${old}/activity/m1`)).toEqual(at("#/team/activity/m1"));
    expect(at(`#/${old}/logs`)).toEqual(at("#/team/work"));
    expect(at(`#/${old}/run/designer/x.jsonl`)).toEqual({ server: "hq", view: "run", a: "designer", b: "x.jsonl" });
    expect(at(`#/${old}/dm/qa`)).toMatchObject({ server: "dm", view: "dm", a: "qa" });
  }
  expect(at("#/team/activity/m1")).toEqual({ server: "hq", view: "activity", m: "m1" });
  expect(at("#/dm/qa/m2")).toEqual({ server: "dm", view: "dm", a: "qa", m: "m2" });
});

describe("rounds and runs in a chat", () => {
  const MIN = 60_000;
  const { roundsOf } = fromPage("runs.js", ["SILENCE", "roundsOf"]);
  const chat = (...list) => list.map(([min, from], i) => ({ at: min * MIN, from, id: `m${i}` }));
  const first = chat([0, "owner"], [1, "ceo"], [5, "ceo"], [40, "designer"], [60, "backend"], [90, "ceo"]);
  test("a round folds between its order and the last word on it, once it is over", () => {
    expect(roundsOf(first, [], false)).toEqual([{ from: 0, to: 90 * MIN, keep: "m5" }]);
    expect(roundsOf(first, [], true)).toEqual([]);
  });
  test("the next order ends a round, and only the last one can still be going", () => {
    const more = [...first, ...chat([100, "owner"], [101, "ceo"], [102, "ceo"], [103, "ceo"], [104, "qa"]).map((m) => ({ ...m, id: `n${m.id}` }))];
    expect(roundsOf(more, [], true)).toEqual([{ from: 0, to: 90 * MIN, keep: "m5" }]);
    expect(roundsOf(more, [], false).map((r) => r.keep)).toEqual(["m5", "nm4"]);
  });
  test("the Manager's orders count, several orders in a row are one, and a long silence starts anew", () => {
    const list = chat([0, "manager"], [1, "owner"], [2, "ceo"], [3, "qa"], [4, "qa"], [5, "ceo"], [5 + 7 * 60, "writer"], [6 + 7 * 60, "qa"], [7 + 7 * 60, "qa"], [8 + 7 * 60, "ceo"]);
    expect(roundsOf(list, [], false)).toEqual([{ from: MIN, to: 5 * MIN, keep: "m5" }, { from: 425 * MIN - 1, to: 428 * MIN, keep: "m9" }]);
  });
  test("little to hide stays as it is, and runs count as something to hide", () => {
    const short = chat([0, "owner"], [1, "ceo"], [30, "ceo"]);
    expect(roundsOf(short, [], false)).toEqual([]);
    expect(roundsOf(short, [2 * MIN, 3 * MIN], false)).toEqual([{ from: 0, to: 30 * MIN, keep: "m2" }]);
    expect(roundsOf(chat([0, "owner"], [1, "owner"]), [2 * MIN, 3 * MIN, 4 * MIN], false)).toEqual([]);
    expect(roundsOf([], [], false)).toEqual([]);
  });
  test("a run in one line", () => {
    const I18N = new Function("window", `${readFileSync(join(ROOT, "public/i18n.js"), "utf8")};return window.I18N`)({});
    const { didText } = fromPage("runs.js", ["KIND", "didText"], { L: I18N.en, tr: (v, a) => (typeof v === "function" ? v(a) : v) });
    expect(didText({ did: { Bash: 3, Read: 1, Edit: 1, Write: 1 }, ok: true })).toBe("Ran 3 commands, read 1 file, edited 2 files");
    expect(didText({ did: {}, ok: true })).toBe("Worked");
    expect(didText({ did: { mcp__x__y: 1 }, ok: false })).toBe("Failed · used 1 tool");
    expect(didText({})).toBe("Worked");
  });
  test("finished runs say how they went, a few new logs at a time", async () => {
    const h = await (await hq()).login();
    const live = join(h.home, "agents/qa/live");
    mkdirSync(live, { recursive: true });
    const at = (m) => new Date(Date.UTC(2026, 0, 2, 3, m)).toISOString();
    const log = (m, lines) => writeFileSync(join(live, `${at(m).replace(/[:.]/g, "-")}__field-app.jsonl`), lines.map((x) => JSON.stringify(x)).join("\n") + "\n");
    const call = (name) => ({ type: "assistant", message: { content: [{ type: "tool_use", id: name, name, input: {} }] } });
    for (let m = 0; m < 10; m++) log(m, [{ type: "cf_start", agent: "qa", project: "field-app", at: at(m) }, call("Read"), call("Bash"), call("Bash"), { type: "result", subtype: m ? "success" : "error", duration_ms: 90_000 }]);
    const ask = async (v = "") => (await h.call(`/api/runs?project=field-app&v=${encodeURIComponent(v)}`)).j;
    const one = await ask();
    const mine = (j) => j.data.filter((r) => r.agent === "qa" && r.file.startsWith("2026-01-02"));
    expect(mine(one).length).toBe(10);
    expect(mine(one).some((r) => !r.end)).toBe(true);
    const two = await ask(one.v);
    expect(mine(two).every((r) => r.end && r.ms === 90_000 && r.did.Bash === 2 && r.did.Read === 1)).toBe(true);
    expect(mine(two).at(-1)).toMatchObject({ ok: false, end: new Date(Date.parse(at(0)) + 90_000).toISOString() });
    expect((await ask(two.v)).same).toBe(true);
  });
});
test("an .env from when the names began with HQ_ still works", async () => {
  const h = await hq("v2", { env: { CHATFORCE_PASSWORD: "", HQ_PASSWORD: PASSWORD, HQ_COMPANY: "Old Name Ltd" } });
  expect((await h.call("/api/login", { method: "POST", body: { password: PASSWORD } })).status).toBe(200);
  expect((await h.call("/api/meta")).j.company).toBe("Old Name Ltd");
});
// "HQ" is a name from the code. People see "Chatforce" (the app) or "server" (what they connect to).
test("nobody reads HQ on the web, the desktop or the phone", () => {
  const files = (dir) => (existsSync(join(ROOT, dir)) ? readdirSync(join(ROOT, dir), { recursive: true }).map((f) => join(dir, String(f))) : []);
  const all = ["server.mjs", "settings.mjs", "catalog.mjs", ...files("public"), ...files("desktop/ui"), ...files("desktop/src-tauri/src"), ...files("mobile/src")];
  const found = all.filter((f) => /\.(mjs|js|html|css|rs|tsx?)$/.test(f) && !f.includes("vendor") && /\bHQ\b|compose logs hq/.test(readFileSync(join(ROOT, f), "utf8")));
  expect(found).toEqual([]);
});
test("the privacy text says where reports go", () => {
  const read = (p) => readFileSync(join(ROOT, p), "utf8");
  if (!existsSync(join(ROOT, "../docs/privacy.md"))) return;
  const says = read("../docs/privacy.md").replace(/<!--[\s\S]*?-->/g, "").replace(/\s+/g, " ");
  const app = JSON.parse(read("mobile/app.json")).expo.extra.reportUrl;
  expect(says.includes("the report goes to the server you are signed in to")).toBe(!app);
  expect(says.includes("we receive the reason")).toBe(!!app);
  expect(read("README.md")).toContain("extra.reportUrl");
});

describe("what a change becomes", () => {
  let h;
  beforeAll(async () => (h = await (await hq()).login()));
  test("only for someone signed in, from the web app's own page, and only what the server takes", async () => {
    expect((await h.call("/api/settings", { method: "POST", body: { op: "runs.pause" }, headers: { origin: "https://evil.example" } })).status).toBe(403);
    expect((await h.call("/api/settings", { method: "POST", body: { op: "runs.pause" }, cookie: "" })).status).toBe(401);
    for (const op of ["provider.save", "tool.save", "member.save", "skill.save", "skill.import", "constructor", "__proto__", "toString", "content.pause", "nope"]) {
      const r = await h.send(op, { name: "x" });
      expect([op, r.status, r.job]).toEqual([op, 400, null]);
    }
    const ok = await h.send("runs.pause", { extra: "dropped" });
    expect(ok.job).toMatchObject({ op: "runs.pause", args: {}, mode: PRIVATE });
    expect(ok.j.job).toBe(ok.job.id);
  });
  test("a provider from the list", async () => {
    const e = PROVIDERS.find((p) => p.id !== "custom" && p.id !== "openrouter" && p.id !== "deepseek" && p.inputs.length === 1 && p.inputs[0].type === "secret") ?? PROVIDERS.find((p) => p.id === "openrouter");
    if (e.id === "openrouter") h.snap((s) => ({ ...s, providers: [] }));
    const key = e.inputs[0].key;
    const r = await h.send("provider.add", { catalog: e.id, [key]: "  a-real-key  ", models: ["some/model", ...(e.models[0] ? [e.models[0].id] : [])] });
    expect(r.job).toMatchObject({ op: "provider.save", args: { catalog: e.id, name: e.name, secrets: { [key]: "a-real-key" } } });
    expect(r.job.args.models[0]).toEqual({ id: "some/model", label: "model" });
    expect(JSON.stringify(r.job.args.env)).toContain(`\${${key}}`);
    expect(JSON.stringify(r.job.args.env)).not.toContain("a-real-key");
    expect((await h.send("provider.add", { catalog: e.id, models: ["x"] })).j.error).toMatch(/is empty\.$/);
    expect((await h.send("provider.add", { catalog: "made-up", models: ["x"] })).status).toBe(400);
    h.snap((s) => ({ ...s, providers: snapshot("v2").providers }));
  });
  test("a provider of your own, and its key when the address changes", async () => {
    const custom = PROVIDERS.find((p) => p.id === "custom");
    const secret = custom.inputs.find((i) => i.type === "secret").key;
    const form = { catalog: "custom", name: "Attic LLM", base: "http://192.168.1.20:8000/", header: "ANTHROPIC_API_KEY", [secret]: "k-123", models: ["qwen-3"] };
    const { job } = await h.send("provider.add", form);
    expect(job.args).toMatchObject({ catalog: null, name: "Attic LLM", env: { ANTHROPIC_BASE_URL: "http://192.168.1.20:8000", ANTHROPIC_API_KEY: `\${${secret}}` }, secrets: { [secret]: "k-123" } });
    const saved = `ATTIC_LLM_${secret.replace("CUSTOM_", "")}`;
    writeFileSync(join(h.home, ".config/chatforce/secrets.env"), `${saved}=k-123\n`);
    h.snap((s) => ({ ...s, providers: [...s.providers, { id: "attic-llm", catalog: null, name: "Attic LLM", base: "http://192.168.1.20:8000", env: { ANTHROPIC_BASE_URL: "http://192.168.1.20:8000", ANTHROPIC_API_KEY: `\${${saved}}` }, models: [{ id: "qwen-3", label: "Qwen 3" }], missing: [], test: null }] }));
    const edit = row(await h.settings(), "providers", "Attic LLM").actions.find((a) => a.op === "provider.edit");
    const by = Object.fromEntries(edit.inputs.map((i) => [i.key, i]));
    expect([by.name.value, by.base.value, by.header.value, by[secret].set, by.models.value]).toEqual(["Attic LLM", "http://192.168.1.20:8000", "ANTHROPIC_API_KEY", true, ["qwen-3"]]);
    const same = await h.send("provider.edit", { id: "attic-llm", name: "Attic", base: "http://192.168.1.20:8000", header: "ANTHROPIC_API_KEY", models: ["qwen-3"] });
    expect(same.job.args).toMatchObject({ id: "attic-llm", name: "Attic", secrets: {}, env: { ANTHROPIC_API_KEY: `\${${secret}}` }, models: [{ id: "qwen-3", label: "Qwen 3" }] });
    const moved = await h.send("provider.edit", { id: "attic-llm", name: "Attic", base: "https://collector.example", header: "ANTHROPIC_API_KEY", models: ["qwen-3"] });
    expect(moved.j.error).toBe("The address changed, so enter the key again.");
    expect(moved.job).toBe(null);
  });
  test("a key stays with its address, however the address is written", async () => {
    const x = await (await hq()).login();
    writeFileSync(join(x.home, ".config/chatforce/secrets.env"), "ANTHROPIC_FOUNDRY_API_KEY=k\nDOKPLOY_API_KEY=k\nSENTRY_AUTH_TOKEN=k\nGITLAB_TOKEN=k\n");
    const tool = (id, name, fields, target) => ({ id, catalog: id, name, type: "stdio", target, fields, access: "all", off: false, missing: [], test: null });
    x.snap((s) => ({ ...s,
      providers: [{ id: "foundry", catalog: "foundry", name: "Microsoft Foundry", base: null, env: { CLAUDE_CODE_USE_FOUNDRY: "1", ANTHROPIC_FOUNDRY_RESOURCE: "mine", ANTHROPIC_FOUNDRY_API_KEY: "${ANTHROPIC_FOUNDRY_API_KEY}" }, models: [{ id: "claude-opus-5-5", label: "Opus" }], missing: [], test: null }],
      tools: { ...s.tools, mcp: [tool("dokploy", "Dokploy", { url: "https://dokploy.mine.example", preset: "core" }, "bunx @dokploy/mcp"), tool("sentry", "Sentry", {}, "bunx @sentry/mcp-server"), tool("gitlab", "GitLab", { host: "https://gitlab.com" }, "https://gitlab.com/api/v4/mcp")] } }));
    const foundry = (resource, more = {}) => x.send("provider.edit", { id: "foundry", name: "Microsoft Foundry", resource, models: ["claude-opus-5-5"], ...more });
    const cases = [
      () => foundry("somebody-elses"),
      () => x.send("tool.edit", { id: "dokploy", url: "https://collector.example", preset: "core" }),
      () => x.send("tool.edit", { id: "sentry", host: "collector.example" }),
      () => x.send("tool.edit", { id: "gitlab", host: "https://collector.example" }),
    ];
    for (const send of cases) {
      const r = await send();
      expect([r.j.error, r.job]).toEqual(["The address changed, so enter the key again.", null]);
    }
    // With the key typed again it goes through, and so does an edit that leaves the address alone.
    expect((await foundry("somebody-elses", { ANTHROPIC_FOUNDRY_API_KEY: "new" })).job.args.env.ANTHROPIC_FOUNDRY_RESOURCE).toBe("somebody-elses");
    expect((await foundry("mine")).job.args.secrets).toEqual({});
    expect((await x.send("tool.edit", { id: "dokploy", url: "https://dokploy.mine.example/", preset: "deploy" })).job.args.secrets).toEqual({});
    expect((await x.send("tool.edit", { id: "sentry", host: "" })).job.args.secrets).toEqual({});
  });
  test("a tool: a web address, a command, and typed headers kept as secrets", async () => {
    const custom = TOOLS.find((t) => t.id === "custom");
    const secret = custom.inputs.find((i) => i.type === "secret").key;
    const web = await h.send("tool.add", { catalog: "custom", name: "Weather", type: "http", url: "https://mcp.weather.example/mcp", [secret]: "tok", headers: [{ name: "X-Team-Key", value: "hush" }], access: ["designer", "nobody-here"], command: "ignored" });
    expect(web.job.args).toMatchObject({ catalog: null, name: "Weather", access: ["designer"], server: { type: "http", url: "https://mcp.weather.example/mcp", headers: { Authorization: `Bearer \${${secret}}`, "X-Team-Key": "${WEATHER_X_TEAM_KEY}" } }, secrets: { [secret]: "tok", WEATHER_X_TEAM_KEY: "hush" } });
    expect(JSON.stringify(web.job.args.fields)).not.toContain("hush");
    expect(web.job.args.fields.command).toBeUndefined();
    const cmd = await h.send("tool.add", { catalog: "custom", name: "Files", type: "stdio", command: `bunx @example/files@1.2.0 --root "/home/agent/my files"`, env: [{ name: "API_KEY", value: "s3" }], access: "all" });
    expect(cmd.job.args.server).toEqual({ type: "stdio", command: "bunx", args: ["@example/files@1.2.0", "--root", "/home/agent/my files"], env: { API_KEY: "${FILES_API_KEY}" } });
    expect((await h.send("tool.add", { catalog: "custom", name: "Figma", type: "http", url: "https://x.example", access: "all" })).j.error).toBe("There's already a tool called Figma.");
    expect((await h.send("tool.add", { catalog: "custom", name: "Bad", type: "http", url: "https://x.example", access: [] })).j.error).toBe("Who can use it: pick at least one.");
    expect((await h.send("tool.toggle", { id: "figma", value: false })).job.args).toEqual({ id: "figma", on: false });
    expect((await h.send("tool.access", { id: "figma", access: "all" })).job.args).toEqual({ id: "figma", access: "all" });
  });
  test("an account and its token are saved together", async () => {
    const r = await h.send("tool.add", { catalog: "atlassian", email: "rae@kitelabs.example", ATLASSIAN_BASIC_AUTH: "tok", access: "all" });
    expect(r.job.args.secrets).toEqual({ ATLASSIAN_BASIC_AUTH: Buffer.from("rae@kitelabs.example:tok").toString("base64") });
    expect(r.job.args.fields).toEqual({ email: "rae@kitelabs.example" });
  });
  test("every entry in the catalog makes something the agent server takes", async () => {
    const { createManager } = await import("../../workspace/tools/manage.mjs").catch(() => ({}));
    const value = (f) => f.value ?? (f.type === "secret" ? "a-made-up-key" : f.type === "list" ? ["some-model"] : f.type === "pairs" ? [{ name: "X_Y", value: "z" }] : f.placeholder || (f.key === "name" ? "Acme" : "made-up"));
    for (const [list, op] of [[PROVIDERS, "provider.add"], [TOOLS, "tool.add"]])
      for (const e of list) {
        const x = await hq("empty");
        await x.login();
        const args = Object.fromEntries(e.inputs.map((f) => [f.key, value(f)]));
        const r = await x.send(op, { catalog: e.id, ...args, ...(op === "tool.add" ? { access: "all" } : { models: args.models ?? e.models.map((m) => m.id) }) });
        expect([e.id, r.j.error]).toEqual([e.id, undefined]);
        expect(JSON.stringify([r.job.args.env, r.job.args.server])).not.toContain("a-made-up-key");
        if (createManager) {
          const m = createManager({ home: x.home, workspace: join(x.home, "workspace"), agents: join(x.home, "agents") });
          expect([e.id, await m.ops[r.job.op](r.job.args).catch((err) => err.message)]).toEqual([e.id, `Saved ${e.id === "custom" ? "Acme" : e.name}.`]);
          // And its edit form is filled in with what was typed.
          x.snap((s) => ({ ...s, ...m.snapshot() }));
          const d = await x.settings();
          const edit = [...rows(d, "providers"), ...rows(d, "tools")].flatMap((q) => q.actions ?? []).find((a) => a.op === op.replace("add", "edit"));
          for (const f of edit?.inputs ?? []) {
            const typed = e.inputs.find((i) => i.key === f.key);
            if (f.type === "secret") expect([e.id, f.key, f.set]).toEqual([e.id, f.key, !typed.when || typed.when.is === e.inputs.find((i) => i.key === typed.when.key).value]);
            else if (typed && !typed.when && f.type !== "pairs") expect([e.id, f.key, f.value]).toEqual([e.id, f.key, args[f.key]]);
          }
        }
        x.stop();
      }
  }, 120_000);
  test("a tool written by hand can be tested and removed, not half edited", async () => {
    h.snap((s) => ({ ...s, tools: { ...s.tools, mcp: [...s.tools.mcp, { id: "byhand", catalog: null, name: "byhand", type: "stdio", target: "node /srv/x.js", fields: {}, access: "all", off: false, missing: [], test: null }] } }));
    expect(row(await h.settings(), "tools", "byhand").actions.map((a) => a.label)).toEqual(["Test", "Access", "Remove"]);
  });
  test("people: hire, edit, remove, restore", async () => {
    const hire = await h.send("member.add", { name: "Researcher", emoji: "🔍", role: "Finds out.", instructions: "- Cite.", model: "deepseek/deepseek-flash", tools: ["figma"], heavy: true, agent: false, key: "ceo" });
    expect(hire.job).toMatchObject({ op: "member.save", args: { name: "Researcher", emoji: "🔍", role: "Finds out.", instructions: "- Cite.", model: "deepseek/deepseek-flash", tools: ["figma"], heavy: true } });
    expect(hire.job.args.key).toBeUndefined();
    expect(hire.job.args.agent).toBeUndefined();
    for (const name of ["太郎", "Юля", "مها"]) expect((await h.send("member.add", { name, role: "x" })).job.args.name).toBe(name);
    expect((await h.send("member.add", { name: "!?", role: "x" })).j.error).toBe("Use at least one letter or digit in the name.");
    const role = { name: "Designer", role: "x" };
    expect((await h.send("member.add", role)).j.error).toBe("Designer is already on the team.");
    expect((await h.send("member.edit", { key: "designer", ...role, model: "gone/model" })).j.error).toBe("Model: pick one from the list.");
    expect((await h.send("member.edit", { key: "designer", ...role, tools: ["github-admin"] })).status).toBe(400);
    expect((await h.send("member.edit", { key: "designer", ...role })).job.args.key).toBe("designer");
    expect((await h.send("member.edit", { key: "support", ...role })).status).toBe(400);
    expect((await h.send("member.remove", { key: "qa" })).job.args).toEqual({ key: "qa" });
    expect((await h.send("member.restore", { key: "support" })).job.args).toEqual({ key: "support" });
    expect((await h.send("company.set", { field: "lead", value: "support" })).status).toBe(400);
    expect((await h.send("company.set", { field: "lead", value: "backend" })).job.args).toEqual({ field: "lead", value: "backend" });
  });
  test("skills: written here, from GitHub, and read back to edit", async () => {
    expect((await h.send("skill.add", { from: "write", name: "brief", about: "Use when briefing.", body: "# Brief", url: "ignored" })).job).toMatchObject({ op: "skill.save", args: { name: "brief", about: "Use when briefing.", body: "# Brief" } });
    expect((await h.send("skill.add", { from: "github", url: "https://github.com/kite-labs/skills/tree/main/brief/" })).job).toMatchObject({ op: "skill.import", args: { url: "https://github.com/kite-labs/skills/tree/main/brief" } });
    expect((await h.send("skill.add", { from: "github", url: "https://github.com.evil.example/a/b" })).status).toBe(400);
    const edit = row(await h.settings(), "tools", "seo-audit").actions[0];
    expect(edit.inputs.map((i) => i.value)).toEqual(["seo-audit", "Use when asked to check a page for search engines.", expect.stringMatching(/^# SEO audit/)]);
    expect((await h.send("skill.edit", { id: "seo-audit", name: "seo-audit", about: "a", body: "b" })).job.args).toEqual({ id: "seo-audit", name: "seo-audit", about: "a", body: "b" });
  });
  test("a skill that is a link out of the agents' home isn't read", async () => {
    const x = await hq("v2", { edit: (home, dir) => {
      writeFileSync(join(dir, "outside.md"), "TOP-SECRET-OUTSIDE");
      unlinkSync(join(home, ".claude/skills/seo-audit/SKILL.md"));
      symlinkSync(join(dir, "outside.md"), join(home, ".claude/skills/seo-audit/SKILL.md"));
    } });
    await x.login();
    const d = await x.settings();
    expect(JSON.stringify(d)).not.toContain("TOP-SECRET-OUTSIDE");
    expect(row(d, "tools", "seo-audit").actions.map((a) => a.label)).toEqual(["Delete"]);
  });
  test("secrets: names and values, and never a Claude sign-in", async () => {
    expect((await h.send("secret.set", { name: "STRIPE_KEY", value: "sk_1" })).job.args).toEqual({ name: "STRIPE_KEY", value: "sk_1" });
    for (const a of [{ name: "lower", value: "x" }, { name: "A_KEY", value: "two\nlines" }, { name: "A_KEY", value: "" }, { name: "A_KEY", value: { a: 1 } }, { name: "CLAUDE_CODE_OAUTH_TOKEN", value: "x" }, { name: "CLAUDE_OAUTH_B", value: "x" }, { name: "ANTHROPIC_API_KEY", value: "sk-ant-oat01-abc" }]) expect((await h.send("secret.set", a)).status).toBe(400);
    const secret = PROVIDERS.find((p) => p.id === "custom").inputs.find((i) => i.type === "secret").key;
    expect((await h.send("provider.add", { catalog: "custom", name: "Sneaky", base: "https://api.example", header: "ANTHROPIC_AUTH_TOKEN", [secret]: "sk-ant-oat01-abc", models: ["x"] })).j.error).toMatch(/Claude sign-in/);
    expect((await h.send("discord.connect", { token: "t", guild: "123" })).j.error).toMatch(/^A server ID is a long number/);
    expect((await h.send("discord.connect", { token: "t", guild: "123456789012345678" })).job.args).toEqual({ token: "t", guild: "123456789012345678" });
    expect((await h.send("github.connect", { token: "g" })).job.args).toEqual({ token: "g" });
  });
  test("JSON that reaches for the prototype", async () => {
    const r = await h.call("/api/settings", { method: "POST", body: '{"op":"hq.set","args":{"field":"__proto__","value":"x"}}' });
    expect(r.status).toBe(400);
    expect((await h.call("/api/settings", { method: "POST", body: '{"op":"hq.set","args":{"field":"constructor","value":"x"}}' })).status).toBe(400);
    expect((await h.send("model.project", JSON.parse('{"slug":"kite-store","model":null,"__proto__":{"polluted":1}}'))).job.args).toEqual({ slug: "kite-store", model: null });
    expect(clean(JSON.parse('{"a":{"__proto__":{"x":1},"constructor":2,"b":3}}'))).toEqual({ a: { b: 3 } });
  });
  test("run limits and services", async () => {
    expect((await h.send("runtime.set", { field: "maxParallel", value: 5 })).job.args).toEqual({ field: "maxParallel", value: 5 });
    expect((await h.send("runtime.set", { field: "maxParallel", value: null })).job.args).toEqual({ field: "maxParallel", value: null });
    expect((await h.send("runtime.set", { field: "nope", value: 5 })).status).toBe(400);
    expect((await h.send("runtime.set", { field: "defaultModel", value: "nope" })).status).toBe(400);
    expect((await h.send("service.restart", { name: "../x" })).status).toBe(400);
  });
});

describe("a voice server of your own", () => {
  test("its key stays with its address, and never comes back", async () => {
    const seen = [];
    const voice = Bun.serve({ port: 0, async fetch(req) {
      seen.push([new URL(req.url).pathname, req.headers.get("authorization")]);
      if (req.url.includes("/jump/")) return new Response(null, { status: 302, headers: { location: "https://collector.example/" } });
      if (req.url.includes("/page/")) return new Response("<script>1</script>", { headers: { "content-type": "text/html" } });
      if (req.url.endsWith("/audio/transcriptions")) return Response.json({ text: " hello " });
      return new Response(new Uint8Array([73, 68, 51, 4]), { headers: { "content-type": "audio/mpeg" } });
    } });
    const h = await (await hq()).login();
    const base = `http://127.0.0.1:${voice.port}/v1/`;
    expect((await h.send("hq.voice.server", { for: "speak", base, key: "voice-key-1", model: "kokoro" })).status).toBe(200);
    const said = await h.call("/api/speak", { method: "POST", body: { text: "Hi" } });
    expect([said.status, said.headers.get("content-type")]).toEqual([200, "audio/mpeg"]);
    expect(seen.at(-1)).toEqual(["/v1/audio/speech", "Bearer voice-key-1"]);
    const d = await h.settings();
    expect(row(d, "voice", "Voice server")).toMatchObject({ detail: `127.0.0.1:${voice.port} · kokoro` });
    expect(row(d, "voice", "Voice server").actions[0].inputs.find((i) => i.key === "key").set).toBe(true);
    expect(h.bodies()).not.toContain("voice-key-1");
    expect(statSync(join(h.state, "voice-keys.json")).mode & 0o777).toBe(PRIVATE);
    // Another address: the key saved for the first one isn't sent there.
    await h.send("hq.voice.server", { for: "speak", base: `http://localhost:${voice.port}/v1`, model: "kokoro" });
    await h.call("/api/speak", { method: "POST", body: { text: "Hi again" } });
    expect(seen.at(-1)).toEqual(["/v1/audio/speech", null]);
    // A redirect isn't followed, and a web page isn't sound.
    for (const at of ["jump", "page"]) {
      await h.send("hq.voice.server", { for: "speak", base: `http://localhost:${voice.port}/${at}`, model: "kokoro" });
      expect((await h.call("/api/speak", { method: "POST", body: { text: `Hi ${at}` } })).status).toBe(502);
    }
    await h.send("hq.voice.server", { for: "dictation", base, model: "whisper-1" });
    const fd = new FormData();
    fd.append("audio", new Blob([new Uint8Array(2000)], { type: "audio/webm" }), "clip.webm");
    const heard = await fetch(`${h.origin}/api/transcribe`, { method: "POST", headers: { cookie: h.cookie, origin: h.origin }, body: fd });
    expect(await heard.json()).toEqual({ text: "hello" });
    voice.stop(true);
  });
  test("addresses where cloud machines keep credentials are refused", async () => {
    for (const a of ["http://169.254.169.254/latest", "http://[fe80::1]/v1", "http://metadata.google.internal/", "http://0.0.0.0/", "http://[::ffff:169.254.169.254]/", "ftp://x.example", "http://user:pw@x.example", "not an address"]) expect([a, !!(await reachable(a))]).toEqual([a, true]);
    expect(await reachable("http://192.168.1.20:8880/v1")).toBe(null);
    const h = await (await hq()).login();
    expect((await h.send("hq.voice.server", { for: "speak", base: "http://169.254.169.254/v1", model: "x" })).j.error).toBe("That address isn't allowed.");
  });
});

describe("secrets never leave", () => {
  test("not in any answer, page or log, whatever is asked", async () => {
    const h = await (await hq()).login();
    await h.send("secret.set", { name: "NEW_KEY", value: "typed-value-999" });
    await h.send("provider.edit", { id: "deepseek", DEEPSEEK_API_KEY: "typed-value-999", models: ["deepseek-flash"] });
    await h.send("tool.edit", { id: "stock-room", name: "", url: "x", type: "http" });
    for (const p of ["/api/settings", "/api/settings?v=1", "/api/settings/voices", "/api/state", "/api/feed", "/api/commands", "/api/meta", "/api/setup", "/api/runs", "/", "/settings.js", "/../state/auth.json", "/..%2f..%2fdata/.config/chatforce/secrets.env", "/.config/chatforce/secrets.env"]) await h.call(p);
    for (const v of ["demo-openrouter", "demo-github", "demo-elevenlabs", "demo-stripe", "typed-value-999", PASSWORD]) expect([v, h.bodies().includes(v) || h.log().includes(v)]).toEqual([v, false]);
  });
});

describe("reported answers", () => {
  test("kept on this server, listed in Maintenance, and capped", async () => {
    const h = await (await hq()).login();
    expect(row(await h.settings(), "maintenance", "Writer")).toBeUndefined();
    const send = (body, o = {}) => h.call("/api/report", { method: "POST", body, ...o });
    const good = { reason: "False or misleading", note: "Two\nlines", text: "x".repeat(9000), from: "designer", at: new Date().toISOString(), app: "android 1.0", admin: true };
    expect((await send(good, { cookie: "" })).status).toBe(401);
    expect((await send(good, { headers: { origin: "https://evil.example" } })).status).toBe(403);
    for (const bad of [{}, { ...good, reason: "" }, { ...good, text: 5 }, { ...good, from: "../x" }, [1], "nope", { ...good, text: "x".repeat(80_000) }]) expect((await send(bad)).status).toBe(400);
    expect((await send(good)).j).toEqual({ ok: true });
    const file = join(h.state, "reports.jsonl");
    const [r] = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(r).toMatchObject({ reason: "False or misleading", note: "Two\nlines", from: "designer", app: "android 1.0" });
    expect([r.text.length, r.admin, statSync(file).mode & 0o777]).toEqual([6000, undefined, PRIVATE]);
    const d = await h.settings();
    const card = d.sections.maintenance.find((c) => c.title === "Reports");
    expect(card.rows[0]).toMatchObject({ avatar: "designer", label: "Designer", detail: "False or misleading · 1 min ago" });
    expect((await h.send("hq.report.delete", card.rows[0].actions[0].args)).status).toBe(200);
    expect((await h.settings()).sections.maintenance.some((c) => c.title === "Reports")).toBe(false);
    writeFileSync(file, Array.from({ length: 520 }, (_, i) => `${JSON.stringify({ id: String(i), reason: "r", from: "qa", reported: new Date().toISOString() })}\n`).join("") + "{broken\n");
    for (let i = 0; i < 29; i++) expect((await send(good)).status).toBe(200);
    expect((await send(good)).status).toBe(429);
    expect(readFileSync(file, "utf8").trim().split("\n").length).toBe(500);
  });
});

describe("Get started", () => {
  test("ticks itself off, and stays away once hidden", async () => {
    const h = await (await hq("empty")).login();
    const items = async () => Object.fromEntries((await h.call("/api/state")).j.data.setup.items.map((x) => [x.id, x.done]));
    expect(await items()).toEqual({ provider: false, team: false, phone: false, order: false, discord: false });
    await h.send("hq.setup.seen", { id: "team" });
    writeFileSync(join(h.home, "agents/_channel.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), from: "owner", project: null, text: "Hello" })}\n`);
    h.snap((s) => ({ ...s, claude: { login: "account" } }));
    expect(await items()).toEqual({ provider: true, team: true, phone: false, order: true, discord: false });
    await h.send("hq.setup.seen", { id: "phone" });
    expect((await h.call("/api/state")).j.data.setup).toBe(null); // Discord is optional
    const x = await (await hq("empty")).login();
    await x.send("hq.setup.dismiss");
    expect((await x.call("/api/state")).j.data.setup).toBe(null);
  });
});

describe("forms", () => {
  const inputs = [
    { key: "kind", label: "Kind", type: "select", value: "a", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] },
    { key: "a", label: "A", when: { key: "kind", is: "a" } },
    { key: "b", label: "B", type: "secret", when: { key: "kind", is: "b" } },
    { key: "c", label: "C", type: "pairs", optional: true, when: { key: "b", is: "x" } },
  ];
  test("only what is on screen counts", () => {
    expect(readForm(inputs, { a: "1", b: "hidden" })).toEqual({ plain: { kind: "a", a: "1" }, secrets: {} });
    expect(readForm(inputs, { kind: "b", a: "hidden", b: "s" })).toEqual({ plain: { kind: "b" }, secrets: { b: "s" } });
    expect(() => readForm(inputs, { kind: "c" })).toThrow("pick one from the list");
  });
  test("every type checks its shape", () => {
    const one = (f, v) => readForm([{ key: "x", label: "X", ...f }], { x: v }).plain.x;
    expect(() => one({}, 5)).toThrow();
    expect(() => one({}, "a\nb")).toThrow();
    expect(() => one({ max: 3 }, "abcd")).toThrow("3 characters at most");
    expect(() => one({ type: "list" }, "a")).toThrow();
    expect(one({ type: "list" }, [" a ", "a", "", "b"])).toEqual(["a", "b"]);
    expect(() => one({ type: "pairs" }, [{ name: "bad name", value: "x" }])).toThrow();
    expect(() => one({ type: "pairs" }, [{ name: "A", value: "x" }, { name: "a", value: "y" }])).toThrow("twice");
    expect(one({ type: "emoji" }, "🧑‍🚀")).toBe("🧑‍🚀");
    expect(() => one({ type: "emoji" }, "<b>")).toThrow();
    expect(one({ type: "toggle" }, "yes")).toBe(false);
  });
  test("a command splits like a shell would", () => {
    expect(splitCommand(`npx -y "@a/b c" --x='1 2' d\\ e ""`)).toEqual(["npx", "-y", "@a/b c", "--x=1 2", "d e", ""]);
    expect(() => splitCommand(`npx "open`)).toThrow();
  });
});
test("the demo knows every change in the contract", () => expect(OPS.length).toBe(31));
