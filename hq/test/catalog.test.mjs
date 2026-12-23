// What there is to add is well-formed:
//   docker run --rm -v "$PWD/hq:/app:ro" -w /app oven/bun:1-alpine bun test test/catalog.test.mjs
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { PROVIDERS, TOOLS, ROLES, SERVICES, brand, fill } from "../catalog.mjs";
import { check } from "../scripts/logos.mjs";

const LOGOS = new URL("../public/logos/", import.meta.url);
const SECRET = /^[A-Z][A-Z0-9_]{1,63}$/;
const ENV = /^((ANTHROPIC|CLAUDE_CODE|AWS|CLOUD_ML|GOOGLE|VERTEX|AZURE)_[A-Z0-9_]+|API_TIMEOUT_MS|DISABLE_PROMPT_CACHING)$/;
const TYPES = ["text", "secret", "multiline", "select", "toggle", "people", "pairs", "list", "emoji"];
const isSecret = (i) => i.type === "secret";
const strings = (v) => (typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...strings(x)]) : []);
const used = (v, re) => [...new Set(strings(v).flatMap((s) => [...s.matchAll(re)].map((m) => m[1])))];
const local = (u) => /^(http|ws):\/\/(host\.docker\.internal|localhost|127\.0\.0\.1|browser)(:\d+)?(\/|$)/.test(u);
const template = (e) => e.env ?? e.server;
const forms = [...PROVIDERS, ...TOOLS];
// A form filled in the ordinary way: defaults where there are any, else the example.
const filled = (e) => Object.fromEntries(e.inputs.filter((i) => !isSecret(i) && !["pairs", "list"].includes(i.type)).map((i) => [i.key, i.value ?? i.placeholder ?? "x"]));

describe("every list", () => {
  for (const [name, list] of Object.entries({ PROVIDERS, TOOLS, ROLES, SERVICES })) {
    test(`${name}: ids are unique slugs, names are there and unique`, () => {
      expect(new Set(list.map((e) => e.id)).size).toBe(list.length);
      expect(new Set(list.map((e) => e.name)).size).toBe(list.length);
      for (const e of list) {
        expect(e.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
        expect(e.name.length).toBeGreaterThan(0);
        expect(e.name.length).toBeLessThanOrEqual(40);
      }
    });
  }
  test("Custom comes last, on its own", () => {
    for (const list of [PROVIDERS, TOOLS]) {
      expect(list.at(-1).id).toBe("custom");
      expect(list.filter((e) => e.group === "Custom").map((e) => e.id)).toEqual(["custom"]);
    }
  });
  test("a group's entries stand together", () => {
    for (const list of [PROVIDERS, TOOLS]) {
      const runs = list.map((e) => e.group).filter((g, i, all) => g !== all[i - 1]);
      expect(new Set(runs).size).toBe(runs.length);
    }
  });
});

describe("forms", () => {
  for (const e of forms)
    test(e.id === "custom" ? `custom ${e.env ? "provider" : "tool"}` : e.id, () => {
      const keys = e.inputs.map((i) => i.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const i of e.inputs) {
        expect(i.label).toBeTruthy();
        expect(TYPES).toContain(i.type ?? "text");
        if (isSecret(i)) expect(i.key).toMatch(SECRET);
        else expect(i.key).toMatch(/^[a-z][a-zA-Z0-9]*$/);
        if (i.type === "select") expect(i.options.map((o) => o.value)).toContain(i.value);
        if (i.pattern) {
          expect(i.error).toBeTruthy();
          for (const x of [i.value, i.placeholder].filter(Boolean)) expect(x).toMatch(new RegExp(i.pattern));
        }
        if (i.when) expect(keys).toContain(i.when.key);
        if (i.basic) expect(keys).toContain(i.basic);
      }
      // Whatever env / server mentions is asked for, and whatever is asked for is used.
      const plain = used(template(e), /\{\{(\w+)\}\}/g), secrets = used(template(e), /\$\{(\w+)\}/g);
      for (const k of plain) expect(e.inputs.find((i) => i.key === k && !isSecret(i))).toBeTruthy();
      for (const k of secrets) expect(e.inputs.find((i) => i.key === k && isSecret(i))).toBeTruthy();
      for (const i of e.inputs.filter(isSecret)) expect(secrets).toContain(i.key);
      if (e.id !== "custom") for (const i of e.inputs.filter((x) => !isSecret(x) && x.key !== "models" && !e.inputs.some((y) => y.when?.key === x.key || y.basic === x.key))) expect(plain).toContain(i.key);
      // No value of a key in here, only its name.
      for (const s of strings(template(e))) expect(s).not.toMatch(/\b(sk-|xox[bp]-|gh[ps]_|github_pat_|glpat-|AIza)/);
    });
  test("one secret name means one thing", () => {
    const by = new Map();
    for (const e of [...forms, ...SERVICES.map((s) => ({ ...s, inputs: [{ key: s.secret, type: "secret" }] }))])
      for (const i of e.inputs.filter(isSecret)) by.set(i.key, [...(by.get(i.key) ?? []), e.logo ?? e.id]);
    for (const [name, brands] of by) expect([name, new Set(brands).size]).toEqual([name, 1]);
  });
});

describe("providers", () => {
  test("only variables a provider may set, and a key or a cloud switch in each", () => {
    for (const p of PROVIDERS) {
      const env = fill(p.env, filled(p));
      for (const k of Object.keys(env)) expect(k).toMatch(ENV);
      expect(env.ANTHROPIC_BASE_URL || env.ANTHROPIC_API_KEY || Object.keys(env).some((k) => k.startsWith("CLAUDE_CODE_USE_"))).toBeTruthy();
      if (env.ANTHROPIC_BASE_URL) expect(env.ANTHROPIC_BASE_URL).not.toMatch(/\/(v1(\/messages)?\/?)?$/);
    }
  });
  test("a Claude subscription can't be entered", () => {
    for (const s of strings(PROVIDERS)) expect(s).not.toMatch(/OAUTH|setup-token|sk-ant-oat/i);
  });
  test("hosted ones suggest models, self-hosted ones ask for them", () => {
    for (const p of PROVIDERS) {
      if (p.group === "Popular" || p.group === "Cloud") {
        expect(p.models.length).toBeGreaterThanOrEqual(2);
        expect(p.models.length).toBeLessThanOrEqual(6);
      } else expect(p.inputs.some((i) => i.key === "models" && i.type === "list")).toBe(true);
      expect(new Set(p.models.map((m) => m.id)).size).toBe(p.models.length);
      for (const m of p.models) expect(m.id && m.label).toBeTruthy();
      if (p.env.ANTHROPIC_DEFAULT_HAIKU_MODEL) expect(p.env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toMatch(/flash/i);
    }
  });
});

describe("tools", () => {
  test("a web address or a pinned command", () => {
    for (const t of TOOLS) {
      const s = fill(t.server, filled(t));
      if (s.type === "stdio") {
        expect(s.command).toBe("bunx");
        expect(s.args[0]).toMatch(/^(@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+$/);
      } else {
        expect(s.type).toBe("http");
        expect(URL.canParse(s.url)).toBe(true);
      }
      expect(JSON.stringify(s)).not.toContain("{{");
    }
  });
});

test("every address is https, except on the computer itself", () => {
  const urls = [...forms, ...SERVICES].flatMap((e) => [e.keyUrl, ...strings(e.env ?? {}), ...strings(e.server ?? {}), ...(e.inputs ?? []).flatMap((i) => [i.value, i.placeholder, ...(i.options ?? []).map((o) => o.value)])]).filter((x) => typeof x === "string" && /^[a-z]+:\/\//i.test(x) && !/^(postgres|mysql|cloudinary):/.test(x));
  expect(urls.length).toBeGreaterThan(80);
  for (const u of urls) if (!local(u)) expect(u).toMatch(/^https:\/\//);
});

describe("logos", () => {
  const files = readdirSync(LOGOS).filter((f) => f.endsWith(".svg"));
  test("every entry has one, and so does every name brand() knows", () => {
    for (const e of [...forms, ...SERVICES]) if (e.id !== "custom") expect([e.id, existsSync(new URL(`${e.logo}.svg`, LOGOS))]).toEqual([e.id, true]);
    for (const e of [...forms, ...SERVICES]) if (e.id !== "custom") expect([e.name, brand(e.name)]).toEqual([e.name, expect.any(String)]);
  });
  test("a secret wears its own brand's logo", () => {
    for (const e of [...forms, ...SERVICES]) {
      const names = e.secret ? [e.secret] : e.inputs.filter(isSecret).map((i) => i.key);
      for (const n of names.filter((x) => !x.startsWith("CUSTOM_"))) expect([n, existsSync(new URL(`${brand(n)}.svg`, LOGOS))]).toEqual([n, true]);
    }
  });
  test("a model wears its maker's logo", () => {
    const seen = Object.fromEntries(["opus", "claude-sonnet-5-6", "openrouter/z-ai/glm-5.4", "vercel/moonshotai/kimi-k3.1-pro", "deepseek/deepseek-flash", "alibaba/qwen4-max", "minimax/MiniMax-M4", "bedrock/global.anthropic.claude-opus-5-6"].map((m) => [m, brand(m)]));
    expect(Object.values(seen)).toEqual(["claude", "claude", "zai", "kimi", "deepseek", "qwen", "minimax", "aws"]);
  });
  test("files are safe to show on the web and on the phone", () => {
    for (const f of files) expect([f, check(readFileSync(new URL(f, LOGOS), "utf8").trim())]).toEqual([f, null]);
  });
  test("the phone app has the same ones (node hq/scripts/logos.mjs)", () => {
    const ts = readFileSync(new URL("../mobile/src/logos.ts", import.meta.url), "utf8");
    for (const f of files) expect(ts).toContain(`: ${JSON.stringify(readFileSync(new URL(f, LOGOS), "utf8").trim())},`);
  });
});

test("roles have something to say, in the length the form takes", () => {
  expect(ROLES.length).toBeGreaterThanOrEqual(12);
  for (const r of ROLES) {
    expect(r.emoji).toMatch(/\p{Extended_Pictographic}/u);
    expect(r.role.length).toBeLessThanOrEqual(240);
    expect(r.instructions.split("\n").length).toBeGreaterThanOrEqual(4);
  }
});

describe("fill", () => {
  const server = { type: "http", url: "https://x.example/mcp?a={{a}}&ro={{ro}}", headers: { Authorization: "Bearer ${KEY}", "x-a": "{{a}}" } };
  test("puts the values in, escaped in an address", () => {
    expect(fill(server, { a: "b c&d", ro: true })).toEqual({ type: "http", url: "https://x.example/mcp?a=b%20c%26d&ro=true", headers: { Authorization: "Bearer ${KEY}", "x-a": "b c&d" } });
  });
  test("drops what depends on something empty", () => {
    expect(fill(server, { a: " ", ro: false }, () => false)).toEqual({ type: "http", url: "https://x.example/mcp", headers: {} });
    expect(fill({ type: "stdio", command: "bunx", args: ["p@1.0.0", "--to={{to}}"], env: { K: "${K}" } }, {}, () => false)).toEqual({ type: "stdio", command: "bunx", args: ["p@1.0.0"], env: {} });
    expect(fill({ A: "{{a}}", "{{name}}": "${K}", C: "1" }, { name: "B" })).toEqual({ B: "${K}", C: "1" });
  });
  test("a trailing slash doesn't double up", () => {
    expect(fill({ type: "http", url: "{{host}}/api/v4/mcp" }, { host: "https://git.example.com/" }).url).toBe("https://git.example.com/api/v4/mcp");
  });
});
