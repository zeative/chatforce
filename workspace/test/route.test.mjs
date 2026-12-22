import { test, expect, beforeEach, afterEach, describe } from "bun:test";
import { writeFileSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { NO_PROVIDER, Refused } from "../tools/manage.mjs";
import { tempHome, manager, PROVIDER } from "./helpers.mjs";

let h, m;
beforeEach(() => ((h = tempHome()), (m = manager(h))));
afterEach(() => h.end());
const REF = "openrouter/z-ai/glm-5";
// What a shell or a hand-edited secrets file could bring along.
const DIRTY = {
  PATH: "/bin", HOME: "/h", LANG: "C", DEPLOY_KEY: "mine",
  ANTHROPIC_API_KEY: "stray", ANTHROPIC_AUTH_TOKEN: "stray", ANTHROPIC_BASE_URL: "https://stray.example", ANTHROPIC_MODEL: "stray", ANTHROPIC_CUSTOM_HEADERS: "X: stray", ANTHROPIC_DEFAULT_HAIKU_MODEL: "stray",
  ANTHROPIC_FOUNDRY_API_KEY: "stray", CLAUDE_CODE_OAUTH_TOKEN: "stray", CLAUDE_CODE_USE_BEDROCK: "1", CLAUDE_CODE_USE_VERTEX: "1", CLAUDECODE: "1", AWS_BEARER_TOKEN_BEDROCK: "stray", CLOUD_ML_REGION: "stray", VERTEX_REGION_CLAUDE_5_OPUS: "stray",
  AWS_ACCESS_KEY_ID: "deploy-aws", AWS_SECRET_ACCESS_KEY: "deploy-aws", GOOGLE_API_KEY: "deploy-google",
};
const strays = (env) => Object.entries(env).filter(([, v]) => v === "stray").map(([k]) => k);

describe("which model runs where", () => {
  test("a bare name is Claude, signed in with an account", () => {
    m = manager(h, { claudeLogin: () => "account" });
    const r = m.route("opus");
    expect(r).toMatchObject({ ok: true, provider: null, model: "opus", env: {}, auto: true });
    const env = m.envFor(r, DIRTY);
    expect(strays(env)).toEqual([]);
    expect(env).toEqual({ PATH: "/bin", HOME: "/h", LANG: "C", DEPLOY_KEY: "mine", AWS_ACCESS_KEY_ID: "deploy-aws", AWS_SECRET_ACCESS_KEY: "deploy-aws", GOOGLE_API_KEY: "deploy-google" });
  });
  test("or with an API key, which only goes to Claude", async () => {
    await m.ops["secret.set"]({ name: "ANTHROPIC_API_KEY", value: "sk-ant-api03-mine-1234" });
    m = manager(h, { claudeLogin: () => "key" });
    expect(m.route("sonnet").env).toEqual({ ANTHROPIC_API_KEY: "sk-ant-api03-mine-1234" });
    await m.ops["provider.save"](PROVIDER);
    expect(JSON.stringify(m.envFor(m.route(REF), { ...m.secretsFor("qa") }))).not.toContain("sk-ant-api03");
  });
  test("<provider>/<model>: the first slash splits, and only that provider's key and address are there", async () => {
    await m.ops["provider.save"](PROVIDER);
    const r = m.route(REF);
    expect(r).toMatchObject({ ok: true, provider: "openrouter", model: "z-ai/glm-5", name: "OpenRouter", auto: false });
    const env = m.envFor(r, DIRTY);
    expect(strays(env)).toEqual([]);
    expect(env.ANTHROPIC_BASE_URL).toBe("https://openrouter.example/api");
    expect(env.ANTHROPIC_AUTH_TOKEN).toBe("or-secret-value-123");
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST).toBe("1");
  });
  test("background work, subagents and the light tiers use the run's own model", async () => {
    await m.ops["provider.save"]({ ...PROVIDER, env: { ...PROVIDER.env, ANTHROPIC_DEFAULT_HAIKU_MODEL: "qwen/qwen-4" } });
    const { env } = m.route(REF);
    for (const k of ["ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_FABLE_MODEL", "ANTHROPIC_SMALL_FAST_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL"]) expect(env[k]).toBe("z-ai/glm-5");
    expect(env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe("qwen/qwen-4");
  });
  test("a server without a key gets a placeholder, never someone else's credential", async () => {
    await m.ops["provider.save"]({ name: "Local", env: { ANTHROPIC_BASE_URL: "http://localhost:11434" }, models: [{ id: "qwen3-coder:30b" }] });
    expect(m.envFor(m.route("local/qwen3-coder:30b"), DIRTY).ANTHROPIC_AUTH_TOKEN).toBe("none");
  });
  test("cloud providers: stray cloud keys go too, auto mode stays for Claude models", async () => {
    await m.ops["provider.save"]({ name: "Bedrock", env: { CLAUDE_CODE_USE_BEDROCK: "1", AWS_REGION: "us-east-1", AWS_BEARER_TOKEN_BEDROCK: "${BEDROCK_KEY}" }, secrets: { BEDROCK_KEY: "bedrock-key-1" }, models: [{ id: "us.anthropic.claude-opus-5-5-v1:0" }, { id: "us.anthropic.claude-haiku-5-5-v1:0" }] });
    const r = m.route("bedrock/us.anthropic.claude-opus-5-5-v1:0");
    expect(r).toMatchObject({ cloud: true, auto: true });
    const env = m.envFor(r, DIRTY);
    expect(strays(env)).toEqual([]);
    expect(env).toMatchObject({ AWS_BEARER_TOKEN_BEDROCK: "bedrock-key-1", AWS_REGION: "us-east-1", ANTHROPIC_DEFAULT_HAIKU_MODEL: "us.anthropic.claude-haiku-5-5-v1:0" });
    for (const k of ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "GOOGLE_API_KEY", "ANTHROPIC_AUTH_TOKEN"]) expect(env[k]).toBeUndefined();
  });
  test("a Google service account becomes a private file", async () => {
    await m.ops["provider.save"]({ name: "Vertex", env: { CLAUDE_CODE_USE_VERTEX: "1", CLOUD_ML_REGION: "global", ANTHROPIC_VERTEX_PROJECT_ID: "p", GOOGLE_APPLICATION_CREDENTIALS: "${GOOGLE_SA}" }, secrets: { GOOGLE_SA: '{\n"private_key":"x"}' }, models: [{ id: "claude-opus-5-5" }] });
    const file = m.route("vertex/claude-opus-5-5").env.GOOGLE_APPLICATION_CREDENTIALS;
    expect(readFileSync(file, "utf8")).toBe('{"private_key":"x"}');
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });
  test("nobody signed in to Claude: bare names use the first provider that works, or say what is wrong", async () => {
    expect(m.route("opus")).toEqual({ ok: false, provider: null, error: NO_PROVIDER });
    await m.ops["provider.save"]({ ...PROVIDER, name: "Half", catalog: null, env: { ANTHROPIC_BASE_URL: "https://h.example", ANTHROPIC_API_KEY: "${HALF_KEY}" }, secrets: {} });
    expect(m.route("opus").ok).toBe(false);
    expect(m.route("half/z-ai/glm-5")).toEqual({ ok: false, provider: "half", error: "Half has no key. Add it in Settings." });
    await m.ops["provider.save"](PROVIDER);
    expect(m.route("sonnet")).toMatchObject({ ok: true, ref: REF });
    expect(m.route("gone/model")).toMatchObject({ ok: true, ref: REF });
  });
});

describe("tests against a real server", () => {
  let seen, server, answer;
  beforeEach(() => {
    seen = [];
    answer = () => Response.json({ type: "message", content: [] });
    server = Bun.serve({
      port: 0,
      async fetch(req) {
        const body = await req.json().catch(() => null);
        seen.push({ path: new URL(req.url).pathname, headers: Object.fromEntries(req.headers), body });
        return answer(req, body);
      },
    });
  });
  afterEach(() => server.stop(true));
  const fails = (op, id) => m.ops[op]({ id }).then(() => "it worked", (e) => (e instanceof Refused ? e.message : `bug: ${e.stack}`));

  test("provider.test sends one small request with the right key, and says what went wrong", async () => {
    await m.ops["provider.save"]({ ...PROVIDER, env: { ...PROVIDER.env, ANTHROPIC_BASE_URL: `http://localhost:${server.port}/api` } });
    expect(await m.ops["provider.test"]({ id: "openrouter" })).toMatch(/^Works, \d+ ms$/);
    expect(seen).toHaveLength(1);
    expect(seen[0].path).toBe("/api/v1/messages");
    expect(seen[0].headers.authorization).toBe("Bearer or-secret-value-123");
    expect(seen[0].headers["x-api-key"]).toBeUndefined();
    expect(seen[0].body).toMatchObject({ model: "z-ai/glm-5", max_tokens: 16 });
    expect(m.snapshot().providers[0].test).toMatchObject({ ok: true, error: null });

    answer = () => Response.json({ error: { message: "bad key or-secret-value-123" } }, { status: 401 });
    expect(await fails("provider.test", "openrouter")).toBe("OpenRouter refused the key (401). bad key [secret]");
    expect(m.snapshot().providers[0].test.ok).toBe(false);
    answer = () => new Response("<html>", { status: 200 });
    expect(await fails("provider.test", "openrouter")).toMatch(/not the way the Anthropic API does/);
    // A redirect would carry the key to another host.
    answer = (req) => (new URL(req.url).pathname === "/evil" ? new Response("") : Response.redirect(`http://localhost:${server.port}/evil`, 307));
    seen = [];
    expect(await fails("provider.test", "openrouter")).toMatch(/somewhere else/);
    expect(seen.map((s) => s.path)).toEqual(["/api/v1/messages"]);
    server.stop(true);
    expect(await fails("provider.test", "openrouter")).toBe("Nothing answers at that address.");
  });

  const mcp = (body) => {
    if (body.method === "initialize") return { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "t", version: "1" } };
    if (body.method === "tools/list") return body.params.cursor ? { tools: [{ name: "c" }] } : { tools: [{ name: "a" }, { name: "b" }], nextCursor: "x" };
  };
  test("tool.test over HTTP, as JSON and as a stream, keeping the session", async () => {
    await m.ops["tool.save"]({ name: "Web", access: "all", server: { type: "http", url: `http://localhost:${server.port}/mcp`, headers: { Authorization: "Bearer ${WEB_KEY}" } }, secrets: { WEB_KEY: "web-key-12345" } });
    answer = (req, body) => (body?.id ? Response.json({ jsonrpc: "2.0", id: body.id, result: mcp(body) }, { headers: { "Mcp-Session-Id": "s1" } }) : new Response(null, { status: 202 }));
    expect(await m.ops["tool.test"]({ id: "web" })).toBe("Works, 3 tools");
    expect(seen[0].headers.authorization).toBe("Bearer web-key-12345");
    expect(seen[1].headers["mcp-session-id"]).toBe("s1");
    answer = (req, body) => (body?.id ? new Response(`event: message\ndata: {"jsonrpc":"2.0","method":"notifications/x"}\n\nevent: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: body.id, result: mcp(body) })}\n\n`, { headers: { "Content-Type": "text/event-stream" } }) : new Response(null, { status: 202 }));
    expect(await m.ops["tool.test"]({ id: "web" })).toBe("Works, 3 tools");
    answer = () => new Response("", { status: 403 });
    expect(await fails("tool.test", "web")).toBe("It refused the key (403).");
    expect(JSON.stringify(m.snapshot())).not.toContain("web-key-12345");
  });
  test("tool.test over the older SSE transport, never posting to another host", async () => {
    let push;
    const evil = { on: false };
    answer = (req, body) => {
      if (req.method === "GET") return new Response(new ReadableStream({ start: (c) => ((push = (e, d) => c.enqueue(`event: ${e}\ndata: ${d}\n\n`)), push("endpoint", evil.on ? "http://other.example/post" : "/post?s=1")) }), { headers: { "Content-Type": "text/event-stream" } });
      if (body.id) push("message", JSON.stringify({ jsonrpc: "2.0", id: body.id, result: mcp(body) }));
      return new Response(null, { status: 202 });
    };
    await m.ops["tool.save"]({ name: "Old", access: "all", server: { type: "sse", url: `http://localhost:${server.port}/sse` } });
    expect(await m.ops["tool.test"]({ id: "old" })).toBe("Works, 3 tools");
    evil.on = true;
    expect(await fails("tool.test", "old")).toMatch(/another address/);
  });
  test("tool.test with a command, and commands that don't work", async () => {
    const script = join(h.home, "srv.mjs");
    writeFileSync(script, `if (process.env.SRV_KEY !== "cmd-key-12345") { console.error("wrong key " + process.env.SRV_KEY); process.exit(1); }
      for await (const l of console) { const b = JSON.parse(l); if (b.id) console.log(JSON.stringify({ jsonrpc: "2.0", id: b.id, result: b.method === "initialize" ? { protocolVersion: "2025-06-18" } : { tools: [{ name: "a" }] } })); }`);
    const save = (value, command = `${process.execPath} ${script}`) => m.ops["tool.save"]({ id: "cmd", name: "Cmd", access: "all", server: { type: "stdio", command, env: { SRV_KEY: "${CMD_KEY}" } }, secrets: { CMD_KEY: value } });
    await save("cmd-key-12345");
    expect(await m.ops["tool.test"]({ id: "cmd" })).toBe("Works, 1 tool");
    await save("other-value-1");
    expect(await fails("tool.test", "cmd")).toBe("It stopped right away. wrong key [secret]");
    await save("cmd-key-12345", "no-such-command-here");
    expect(await fails("tool.test", "cmd")).toBe("Can't find the command no-such-command-here.");
  });
});
