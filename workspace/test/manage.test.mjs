import { test, expect, beforeEach, afterEach, describe } from "bun:test";
import { existsSync, writeFileSync, readdirSync, symlinkSync, chmodSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Refused, writeAtomic, parseSecrets, frontmatter } from "../tools/manage.mjs";
import { tempHome, manager, PROVIDER, tarball, POSIX, mode, modeOf } from "./helpers.mjs";

let h, m;
beforeEach(() => ((h = tempHome()), (m = manager(h))));
afterEach(() => h.end());
const run = (op, args) => m.ops[op](args);
const refuses = async (op, args, re) => {
  const e = await run(op, args).then(() => null, (x) => x);
  expect(e).toBeInstanceOf(Refused);
  if (re) expect(e.message).toMatch(re);
};
const secretsEnv = () => (existsSync(join(h.home, ".config/chatforce/secrets.env")) ? h.read(".config/chatforce/secrets.env") : "");

describe("providers", () => {
  test("saves references in providers.json and the key in secrets.env, mode 600", async () => {
    expect(await run("provider.save", PROVIDER)).toBe("Saved OpenRouter.");
    expect(h.read("workspace/providers.json")).not.toContain("or-secret-value-123");
    expect(h.json("workspace/providers.json").providers.openrouter.env.ANTHROPIC_AUTH_TOKEN).toBe("${OPENROUTER_API_KEY}");
    expect(secretsEnv()).toContain("OPENROUTER_API_KEY='or-secret-value-123'");
    expect(modeOf(join(h.home, ".config/chatforce/secrets.env"))).toBe(mode(0o600));
  });
  test("an edit without a key keeps it, and asks for one that is missing", async () => {
    await run("provider.save", PROVIDER);
    await run("provider.save", { ...PROVIDER, id: "openrouter", name: "Router", secrets: undefined });
    expect(m.snapshot().providers).toHaveLength(1);
    expect(m.snapshot().providers[0]).toMatchObject({ id: "openrouter", name: "Router", missing: [] });
    expect(await run("provider.save", { ...PROVIDER, catalog: null, name: "Other", env: { ANTHROPIC_BASE_URL: "https://x.example", ANTHROPIC_API_KEY: "${OTHER_KEY}" }, secrets: {} })).toBe("Saved Other. It still needs OTHER_KEY.");
  });
  test("env allowlist", async () => {
    for (const name of ["PATH", "NODE_OPTIONS", "LD_PRELOAD", "HTTPS_PROXY", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_SHELL_PREFIX", "CLAUDE_CODE_PROCESS_WRAPPER", "CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST", "ANTHROPIC_"])
      await refuses("provider.save", { ...PROVIDER, env: { ...PROVIDER.env, [name]: "x" } }, /can't set/);
    await run("provider.save", { ...PROVIDER, env: { ...PROVIDER.env, API_TIMEOUT_MS: "3000000", CLOUD_ML_REGION: "global", AWS_REGION: "us-east-1", CLAUDE_CODE_USE_BEDROCK: "1", DISABLE_PROMPT_CACHING: "1" } });
  });
  test("a key typed as a plain setting moves to secrets, and a bad field writes nothing at all", async () => {
    await refuses("provider.save", { ...PROVIDER, models: [] });
    expect(existsSync(join(h.home, "workspace/providers.json"))).toBe(false);
    expect(secretsEnv()).toBe("");
    await run("provider.save", { ...PROVIDER, env: { ANTHROPIC_BASE_URL: "https://x.example", ANTHROPIC_API_KEY: "sk-real-key-0123456789" }, secrets: {} });
    expect(h.read("workspace/providers.json")).not.toContain("sk-real");
    expect(m.route("openrouter/z-ai/glm-5").env.ANTHROPIC_API_KEY).toBe("sk-real-key-0123456789");
    await run("provider.save", { ...PROVIDER, name: "Local", catalog: null, env: { ANTHROPIC_BASE_URL: "http://localhost:11434", ANTHROPIC_AUTH_TOKEN: "ollama" }, secrets: {} });
  });
  test("base URL, models and names are checked", async () => {
    for (const base of ["file:///etc/passwd", "javascript:1", "https://user:pw@x.example", "https://x.example/?a=1", "nope"]) await refuses("provider.save", { ...PROVIDER, env: { ANTHROPIC_BASE_URL: base } });
    for (const models of [[], [{ id: "--dangerously-skip-permissions" }], [{ id: "a b" }], [{ id: "" }], "x"]) await refuses("provider.save", { ...PROVIDER, models });
    for (const id of ["../x", "a/b", "A", "x".repeat(60)]) await refuses("provider.save", { ...PROVIDER, id });
    await refuses("provider.save", { ...PROVIDER, name: "two\nlines" });
    await refuses("provider.save", undefined);
    await run("provider.save", { ...PROVIDER, env: { ...PROVIDER.env, ANTHROPIC_BASE_URL: "https://x.example/api/v1/messages" } });
    expect(m.snapshot().providers[0].base).toBe("https://x.example/api");
  });
  test("a saved key doesn't follow a new address", async () => {
    await run("provider.save", PROVIDER);
    const moved = { ...PROVIDER, id: "openrouter", env: { ...PROVIDER.env, ANTHROPIC_BASE_URL: "https://elsewhere.example/api" } };
    await refuses("provider.save", { ...moved, secrets: {} }, /enter the key again/);
    expect(m.snapshot().providers[0].base).toBe("https://openrouter.example/api");
    await run("provider.save", moved);
  });
  test("two custom providers don't share a key", async () => {
    const custom = (name, key) => ({ catalog: "custom", name, env: { ANTHROPIC_BASE_URL: "https://x.example", ANTHROPIC_API_KEY: "${CUSTOM_API_KEY}" }, secrets: { CUSTOM_API_KEY: key }, models: [{ id: "m" }] });
    await run("provider.save", custom("My proxy", "first-key-123"));
    await run("provider.save", custom("My proxy", "second-key-456"));
    expect(m.snapshot().providers.map((p) => p.id)).toEqual(["my-proxy", "my-proxy-2"]);
    expect(m.route("my-proxy/m").env.ANTHROPIC_API_KEY).toBe("first-key-123");
    expect(m.route("my-proxy-2/m").env.ANTHROPIC_API_KEY).toBe("second-key-456");
    await run("provider.save", { ...custom("My proxy", "third-key-789"), id: "my-proxy" });
    expect(m.route("my-proxy/m").env.ANTHROPIC_API_KEY).toBe("third-key-789");
  });
  test("deleting one resets the models that used it and removes its key", async () => {
    await run("provider.save", PROVIDER);
    await run("model.member", { key: "designer", model: "openrouter/z-ai/glm-5" });
    await run("model.project", { slug: "site", model: "openrouter/qwen/qwen-4" });
    h.put("agents/runtime.json", { defaultModel: "openrouter/z-ai/glm-5", maxParallel: 4 });
    expect(await run("provider.delete", { id: "openrouter" })).toBe("Deleted OpenRouter. Designer uses the default model now.");
    expect(h.json("workspace/team.json").designer).toEqual({ name: "Designer 🎨", agent: true, role: "Designs.", custom: "kept" });
    expect(h.json("agents/project-models.json")).toEqual({});
    expect(h.json("agents/runtime.json")).toEqual({ maxParallel: 4 });
    expect(secretsEnv()).not.toContain("OPENROUTER");
    await refuses("provider.delete", { id: "openrouter" });
    await refuses("provider.delete", { id: "__proto__" });
  });
  test("a key something else uses is kept", async () => {
    await run("provider.save", PROVIDER);
    await run("tool.save", { name: "Search", server: { type: "http", url: "https://mcp.example/mcp", headers: { "X-Key": "${OPENROUTER_API_KEY}" } } });
    await run("provider.delete", { id: "openrouter" });
    expect(secretsEnv()).toContain("OPENROUTER_API_KEY");
  });
  test("removing the Anthropic provider leaves Claude Code its key", async () => {
    m = manager(h, { claudeLogin: undefined, claude: "/bin/false" });
    await run("secret.set", { name: "ANTHROPIC_API_KEY", value: "sk-ant-api03-typed-for-claude-code" });
    await run("provider.save", { catalog: "anthropic", name: "Anthropic", env: { ANTHROPIC_API_KEY: "${ANTHROPIC_API_KEY}" }, models: [{ id: "claude-opus-5-6" }] });
    expect(await run("provider.delete", { id: "anthropic" })).toContain("ANTHROPIC_API_KEY stays");
    expect(m.claudeLogin()).toBe("key");
    expect(m.route("opus")).toMatchObject({ ok: true, env: { ANTHROPIC_API_KEY: "sk-ant-api03-typed-for-claude-code" } });
    // The same where the installation has a list of its own.
    m = manager(h, { keepSecrets: ["OTHER_KEY"] });
    await run("provider.save", { catalog: "anthropic", name: "Anthropic", env: { ANTHROPIC_API_KEY: "${ANTHROPIC_API_KEY}" }, models: [{ id: "claude-opus-5-6" }] });
    await run("provider.delete", { id: "anthropic" });
    expect(secretsEnv()).toContain("ANTHROPIC_API_KEY");
  });
  test("a key in a custom header or in the middle of the base URL moves to secrets too", async () => {
    await run("provider.save", { ...PROVIDER, name: "Gateway", catalog: null, env: { ...PROVIDER.env, ANTHROPIC_BASE_URL: "https://gw.example/s/k3Jd82hFq0aPz71Lm4xV/anthropic/v1/messages", ANTHROPIC_CUSTOM_HEADERS: "X-Team: kite\nx-gateway-key: raw-gateway-key-1" } });
    expect(h.read("workspace/providers.json")).not.toMatch(/raw-gateway|k3Jd82hF/);
    expect(m.snapshot().providers[0].base).toBe("https://gw.example/s/${GATEWAY_KEY}/anthropic");
    expect(m.route("gateway/z-ai/glm-5").env).toMatchObject({ ANTHROPIC_BASE_URL: "https://gw.example/s/k3Jd82hFq0aPz71Lm4xV/anthropic", ANTHROPIC_CUSTOM_HEADERS: "X-Team: kite\nx-gateway-key: raw-gateway-key-1" });
  });
  test("any setting that says where the key goes counts as the address", async () => {
    const save = (id, more, env, secrets = {}) => ["provider.save", { id, name: "Foundry", env: { CLAUDE_CODE_USE_FOUNDRY: "1", ANTHROPIC_FOUNDRY_RESOURCE: "mine", ANTHROPIC_FOUNDRY_API_KEY: "${ANTHROPIC_FOUNDRY_API_KEY}", ...env }, models: [{ id: "claude-opus-5-6" }], secrets, ...more }];
    await run(...save(undefined, {}, {}, { ANTHROPIC_FOUNDRY_API_KEY: "foundry-key-123" }));
    await run(...save("foundry", { name: "Renamed" }, {}));
    await refuses(...save("foundry", {}, { ANTHROPIC_FOUNDRY_RESOURCE: "elsewhere" }), /enter the key again/);
    await refuses(...save("foundry", {}, { ANTHROPIC_FOUNDRY_BASE_URL: "https://collector.example" }), /enter the key again/);
    await run(...save("foundry", {}, { ANTHROPIC_FOUNDRY_RESOURCE: "elsewhere" }, { ANTHROPIC_FOUNDRY_API_KEY: "foundry-key-456" }));
  });
});

describe("secrets", () => {
  test.skipIf(!POSIX)("round trip through bash quoting", async () => {
    const value = `it's "quoted" $HOME \`x\` \\ é`;
    await run("secret.set", { name: "ODD_ONE", value });
    expect(m.secrets().ODD_ONE).toBe(value);
    const bash = Bun.spawnSync(["sh", "-c", `. ${join(h.home, ".config/chatforce/secrets.env")}; printf %s "$ODD_ONE"`]);
    expect(bash.stdout.toString()).toBe(value);
  });
  test("names and values are checked", async () => {
    for (const name of ["lower", "A", "1A", "A-B", "A B", "A=B\nC", "", null, "X".repeat(80)]) await refuses("secret.set", { name, value: "x" });
    for (const value of ["", "  ", null, 5, "a\nb", "x".repeat(20_000), "a\u0000b"]) await refuses("secret.set", { name: "GOOD_NAME", value });
    await refuses("secret.delete", { name: "NOT_THERE" });
  });
  test("a Claude account token is never stored", async () => {
    await refuses("secret.set", { name: "ANTHROPIC_API_KEY", value: "sk-ant-oat01-abcdefghijk" }, /claude auth login/);
    await refuses("secret.set", { name: "CLAUDE_CODE_OAUTH_TOKEN", value: "anything" }, /claude auth login/);
    await run("secret.set", { name: "ANTHROPIC_API_KEY", value: "sk-ant-api03-abcdefghijk" });
  });
  test("a JSON key pasted over several lines is kept on one", async () => {
    await run("secret.set", { name: "GOOGLE_KEY", value: '{\n  "type": "service_account"\n}' });
    expect(m.secrets().GOOGLE_KEY).toBe('{"type":"service_account"}');
  });
  test("the snapshot never holds a value, even from a file edited by hand", async () => {
    await run("provider.save", PROVIDER);
    await run("tool.save", { name: "Odd", fields: { url: "https://m.example", note: "or-secret-value-123" }, server: { type: "http", url: "https://m.example" } });
    const file = h.json("workspace/.mcp.json");
    file.mcpServers.odd.url = "https://m.example/?k=or-secret-value-123";
    h.put("workspace/.mcp.json", file);
    expect(JSON.stringify(m.snapshot())).not.toContain("or-secret-value-123");
  });
  test("a password that is a common word doesn't blank out ids, catalog names or models", async () => {
    await run("tool.save", { catalog: "postgres", name: "PostgreSQL", access: "all", fields: { database: "postgres" }, server: { type: "stdio", command: "bunx", args: ["@x/postgres-mcp"], env: { DSN: "${POSTGRES_URL}" } }, secrets: { POSTGRES_URL: "postgres://u:postgres@db/x" } });
    await run("provider.save", { ...PROVIDER, name: "postgres", catalog: null, models: [{ id: "postgres" }] });
    await run("secret.set", { name: "POSTGRES_PASSWORD", value: "postgres" });
    const s = m.snapshot();
    expect(s.tools.mcp[0]).toMatchObject({ id: "postgres", catalog: "postgres", name: "PostgreSQL", target: "bunx @x/postgres-mcp", fields: { database: "postgres" } });
    expect(s.providers[0]).toMatchObject({ id: "postgres", models: [{ id: "postgres" }] });
    expect(s.models).toContain("postgres/postgres");
    expect(JSON.stringify(s)).not.toContain("postgres://u:");
  });
  test("deleted values leave no copy behind", async () => {
    await run("secret.set", { name: "GONE_KEY", value: "gone-value-12345" });
    await run("secret.delete", { name: "GONE_KEY" });
    const grep = Bun.spawnSync(["grep", "-r", "gone-value-12345", h.home]);
    expect(grep.stdout.toString()).toBe("");
  });
  test("reads what set-secret.sh and a person write", () => {
    expect(parseSecrets(`A_B='it'\\''s'\nexport C_D="x y"\nE_F=plain\n# no\nbad line`)).toEqual({ A_B: "it's", C_D: "x y", E_F: "plain" });
  });
});

describe("tools", () => {
  const GITHUB = { catalog: "github", name: "GitHub", access: "all", server: { type: "http", url: "https://api.example/mcp/", headers: { Authorization: "Bearer ${GH_TOKEN_X}" } }, secrets: { GH_TOKEN_X: "ghp_value_abcdefghij" } };
  test("access: everyone, some people, off, and a missing key", async () => {
    await run("tool.save", GITHUB);
    await run("tool.save", { name: "Files", access: ["designer"], server: { type: "stdio", command: "bunx files-mcp /tmp" } });
    await run("tool.save", { name: "Broken", access: "all", server: { type: "http", url: "https://b.example", headers: { "X-Key": "${NOT_SET}" } } });
    expect(Object.keys(m.toolsFor("designer").servers)).toEqual(["github", "files"]);
    expect(Object.keys(m.toolsFor("qa").servers)).toEqual(["github"]);
    expect(m.toolsFor("qa").skipped).toEqual([{ id: "broken", name: "Broken", missing: ["NOT_SET"] }]);
    expect(m.toolsFor("designer").servers.files.args.slice(-4)).toEqual([process.execPath, "x", "files-mcp", "/tmp"]);
    // For the engine it is the same, and who may not use it is said next to it.
    expect(m.engineTools().tools.files.args).toEqual(m.toolsFor("designer").servers.files.args);
    expect(m.engineTools().off("qa")).toEqual(["files"]);
    await run("tool.toggle", { id: "github", on: false });
    expect(Object.keys(m.toolsFor("qa").servers)).toEqual([]);
    await run("tool.access", { id: "files", access: ["qa"] });
    expect(Object.keys(m.toolsFor("designer").servers)).toEqual([]);
    await refuses("tool.access", { id: "files", access: ["nobody"] });
    await refuses("tool.access", { id: "files", access: ["__proto__"] });
    await refuses("tool.access", { id: "files", access: "everyone" });
  });
  test("keys reach a run by reference, under a name Claude Code will expand", async () => {
    await run("tool.save", GITHUB);
    const t = m.toolsFor("qa");
    expect(JSON.stringify(t.servers)).not.toContain("ghp_value");
    expect(t.servers.github.headers.Authorization).toBe("Bearer ${MCP_GH_TOKEN_X}");
    expect(t.env).toEqual({ MCP_GH_TOKEN_X: "ghp_value_abcdefghij" });
  });
  test("a member's run doesn't get the keys of tools they can't use, or of providers", async () => {
    await run("tool.save", { ...GITHUB, access: ["designer"] });
    await run("provider.save", PROVIDER);
    await run("secret.set", { name: "DEPLOY_KEY", value: "deploy-value" });
    expect(Object.keys(m.secretsFor("designer")).sort()).toEqual(["DEPLOY_KEY", "GH_TOKEN_X"]);
    expect(Object.keys(m.secretsFor("qa"))).toEqual(["DEPLOY_KEY"]);
  });
  test("keys typed into headers, addresses, arguments and environment move to secrets", async () => {
    await run("tool.save", { name: "My search", fields: { headers: [{ name: "X-Api-Key", value: "raw-key-1234567" }] }, server: { type: "http", url: "https://s.example/mcp?apiKey=raw-query-key&mode=fast", headers: { "X-Api-Key": "raw-key-1234567", Authorization: "Bearer raw-bearer-12345", "X-Mode": "fast" } } });
    await run("tool.save", { name: "Local", server: { type: "stdio", command: "srv", args: ["--api-key", "raw-arg-key-1", "--token=raw-arg-key-2", "--port", "80"], env: { SRV_SECRET: "raw-env-key-1", MODE: "x" } } });
    const saved = h.read("workspace/.mcp.json") + h.read("workspace/tools.json");
    expect(saved).not.toContain("raw-");
    expect(h.json("workspace/.mcp.json").mcpServers["my-search"]).toEqual({ type: "http", url: "https://s.example/mcp?apiKey=${MY_SEARCH_APIKEY}&mode=fast", headers: { "X-Api-Key": "${MY_SEARCH_X_API_KEY}", Authorization: "Bearer ${MY_SEARCH_AUTHORIZATION}", "X-Mode": "fast" } });
    expect(m.secrets().MY_SEARCH_AUTHORIZATION).toBe("raw-bearer-12345");
    expect(h.json("workspace/.mcp.json").mcpServers.local.args).toEqual(["--api-key", "${LOCAL_API_KEY}", "--token=${LOCAL_TOKEN}", "--port", "80"]);
    expect(m.snapshot().tools.mcp.find((t) => t.id === "my-search").fields.headers[0].value).toBe("${MY_SEARCH_X_API_KEY}");
  });
  const LONG = "k3Jd82hFq0aPz71Lm4xV";
  test("keys in the shapes vendors print them move to secrets, and work the same", async () => {
    const cases = {
      camel: [{ type: "http", url: "https://mcp.tavily.example/mcp/?tavilyApiKey=raw-key-0001&mode=fast" }, "https://mcp.tavily.example/mcp/?tavilyApiKey=${CAMEL_TAVILYAPIKEY}&mode=fast"],
      path: [{ type: "http", url: `https://mcp.zap.example/api/mcp/s/${LONG}/mcp` }, "https://mcp.zap.example/api/mcp/s/${PATH_KEY}/mcp"],
      uuid: [{ type: "http", url: "https://h.example/8f14e45f-ceea-467f-a8d1-0c3f5b2e9d77/sse" }, "https://h.example/${UUID_KEY}/sse"],
      odd: [{ type: "http", url: `https://h.example/mcp?profile=${LONG}` }, "https://h.example/mcp?profile=${ODD_PROFILE}"],
      login: [{ type: "stdio", command: "npx -y server-postgres postgresql://app:raw-pw-1@db.example/app" }, "npx -y server-postgres ${LOGIN_ARGUMENT}"],
      dsn: [{ type: "stdio", command: "srv --db=mysql://root:raw-pw-2@db/x --port=80" }, "srv --db=${DSN_DB} --port=80"],
      flag: [{ type: "stdio", command: "bunx thing --notionToken raw-key-0002 --name fast" }, "bunx thing --notionToken ${FLAG_NOTIONTOKEN} --name fast"],
      remote: [{ type: "stdio", command: 'npx mcp-remote https://m.example/mcp --header "Authorization: Bearer raw-key-0003"' }, "npx mcp-remote https://m.example/mcp --header Authorization: Bearer ${REMOTE_AUTHORIZATION}"],
      docker: [{ type: "stdio", command: "docker run -e API_TOKEN=raw-key-0004 -e MODE=fast img:1.2" }, "docker run -e API_TOKEN=${DOCKER_API_TOKEN} -e MODE=fast img:1.2"],
      json: [{ type: "stdio", command: `bunx run --config '{"apiKey":"raw-key-0005"}'` }, "bunx run --config ${JSON_CONFIG}"],
      quoted: [{ type: "stdio", command: 'bunx run --config "{\\"apiKey\\":\\"raw-key-0006\\"}"' }, "bunx run --config ${QUOTED_CONFIG}"],
      hook: [{ type: "stdio", command: "srv", env: { WEBHOOK: `https://hooks.example/services/T0/B0/${LONG}`, SITE: "https://ok.example/a", STORE: "redis://:raw-pw-3@cache:6379" } }, "srv"],
    };
    for (const [name, [server, target]] of Object.entries(cases)) {
      await run("tool.save", { name, access: "all", server, fields: { type: server.type, url: server.url, command: server.command, env: server.env } });
      const t = m.snapshot().tools.mcp.find((x) => x.id === name);
      expect(t.target).toBe(target);
      if (server.url) expect(t.fields.url).toBe(target);
    }
    const saved = h.read("workspace/.mcp.json") + h.read("workspace/tools.json") + JSON.stringify(m.snapshot()) + JSON.stringify(m.toolsFor("qa").servers) + readdirSync(join(h.home, "agents/_backups")).map((f) => h.read(`agents/_backups/${f}`)).join();
    expect(saved).not.toMatch(/raw-|k3Jd82hF|8f14e45f/);
    // Filled in, they are what was typed.
    const { servers, env } = m.toolsFor("qa");
    const fill = (s) => s.replace(/\$\{(\w+)\}/g, (_, n) => env[n]);
    expect(fill(servers.camel.url)).toBe(cases.camel[0].url);
    expect(fill(servers.path.url)).toBe(cases.path[0].url);
    expect(servers.remote.args.slice(-1).map(fill)).toEqual(["Authorization: Bearer raw-key-0003"]);
    expect(servers.json.args.slice(-1).map(fill)).toEqual(['{"apiKey":"raw-key-0005"}']);
    expect(fill(servers.hook.env.STORE)).toBe("redis://:raw-pw-3@cache:6379");
    // The form that is drawn from the fields leads to the same tool again.
    const again = m.snapshot().tools.mcp.find((x) => x.id === "json");
    await run("tool.save", { id: "json", name: "json", server: { type: "stdio", command: again.fields.command }, fields: again.fields });
    expect(m.toolsFor("qa").servers.json).toEqual(servers.json);
  });
  test("ordinary settings stay readable", async () => {
    for (const [i, server] of [
      { type: "http", url: "https://mcp.supabase.example/mcp?project_ref=abcdefghijklmnopqrst&read_only=true" },
      { type: "http", url: "https://mcp.example/v2/my-long-project-name-2026/2025-06-18/mcp?projectId=cool-river-12345678" },
      { type: "stdio", command: "bunx", args: ["@modelcontextprotocol/server-postgres@1.2.3", "--registry=http://localhost:4873/@scope", "--window-size=1440,900", "/home/agent/projects/site"], env: { MCP_HOST: "sentry.example.com", WORKSPACE: "wrkspc_01ABCDEFGHIJKLMN", MODEL: "claude-opus-4-5-20251001" } },
      { type: "stdio", command: "docker", args: ["run", "npm:thing@1.0.0", "node:22@sha256:abc"] },
    ].entries()) {
      await run("tool.save", { name: `plain ${i}`, server });
      expect(h.json("workspace/.mcp.json").mcpServers[`plain-${i}`]).toEqual(server);
    }
    expect(secretsEnv()).toBe("");
  });
  test("a key written into the files by hand is not shown, not on a command line, and gone with the tool", async () => {
    h.put("workspace/.mcp.json", { mcpServers: { hand: { command: "srv", args: ["--token", "hand-key-123", "--db", "pg://u:hand-pw-1@db/x"] }, web: { type: "http", url: `https://w.example/${LONG}/mcp`, timeout: 5 } } });
    h.put("workspace/tools.json", { hand: { name: "Hand", access: "all", fields: { command: "srv --token hand-key-123 --db pg://u:hand-pw-1@db/x" } }, web: { name: "Web", access: "all" } });
    const s = m.snapshot().tools.mcp;
    expect(s[0].target).toBe("srv --token ${HAND_TOKEN} --db ${HAND_DB}");
    expect(s[0].fields.command).toBe("srv --token ${HAND_TOKEN} --db ${HAND_DB}");
    const { servers, env } = m.toolsFor("qa");
    expect(JSON.stringify(servers)).not.toMatch(/hand-|k3Jd/);
    expect(env).toEqual({ MCP_HAND_TOKEN: "hand-key-123", MCP_HAND_DB: "pg://u:hand-pw-1@db/x", MCP_WEB_KEY: LONG });
    expect(servers.web).toEqual({ type: "http", url: "https://w.example/${MCP_WEB_KEY}/mcp", timeout: 5 });
    await run("tool.toggle", { id: "hand", on: false });
    await run("tool.delete", { id: "hand" });
    await run("tool.delete", { id: "web" });
    const grep = Bun.spawnSync(["grep", "-rE", `hand-key-123|hand-pw-1|${LONG}`, h.home]);
    expect(grep.stdout.toString()).toBe("");
  });
  test("two tools never write over each other's key", async () => {
    await run("secret.set", { name: "MY_SEARCH_KEY", value: "team-key-1" });
    await run("tool.save", { name: "my", server: { type: "stdio", command: "a", env: { SEARCH_KEY: "raw-key-1" } } });
    await run("tool.save", { name: "my search", server: { type: "stdio", command: "b", env: { KEY: "raw-key-2" } } });
    expect(m.secrets()).toEqual({ MY_SEARCH_KEY: "team-key-1", MY_SEARCH_KEY_2: "raw-key-1", MY_SEARCH_KEY_3: "raw-key-2" });
  });
  test("in a member's run too, on every system", async () => {
    const script = join(h.home, "names.mjs");
    writeFileSync(script, "console.log(JSON.stringify({ names: Object.keys(process.env), own: process.env.OWN_KEY, args: process.argv.slice(2) }));");
    await run("tool.save", { name: "Cmd", access: "all", server: { type: "stdio", command: "bun", args: [script, "a b", "$HOME"], env: { OWN_KEY: "${OWN_KEY}" } }, secrets: { OWN_KEY: "own-key-1234" } });
    const s = m.engineTools().tools.cmd;
    const others = { ANTHROPIC_API_KEY: "x", CLAUDE_CODE_OAUTH_TOKEN: "x", AWS_SECRET_ACCESS_KEY: "x", DEPLOY_TOKEN: "x", CF_AGENT: "x", NEVER_HEARD_OF: "x" };
    const p = Bun.spawnSync([s.command, ...s.args], { env: { ...process.env, ...others, ...s.env } });
    const got = JSON.parse(p.stdout.toString());
    expect(got).toMatchObject({ own: "own-key-1234", args: ["a b", "$HOME"] });
    expect(got.names.filter((n) => n in others)).toEqual([]);
    expect(JSON.stringify(s.args)).not.toContain("own-key-1234");
  });
  test.skipIf(process.platform !== "linux")("a command starts with its own keys and nobody else's", async () => {
    await run("tool.save", GITHUB);
    const script = join(h.home, "names.sh");
    writeFileSync(script, 'env -0 | cut -z -d= -f1 | tr "\\0" "\\n"; echo "own=$OWN_KEY args=$*"');
    await run("tool.save", { name: "Cmd", access: "all", server: { type: "stdio", command: "bash", args: [script, "a b", "$HOME"], env: { OWN_KEY: "${OWN_KEY}", MODE: "x" } }, secrets: { OWN_KEY: "own-key-1234" } });
    const t = m.toolsFor("qa");
    expect(t.servers.github.url).toBe("https://api.example/mcp/"); // a web address starts nothing
    // What Claude Code does with it: its whole environment, the server's own on top, references filled in.
    const run1 = { PATH: process.env.PATH, HOME: h.home, ...t.env, ANTHROPIC_API_KEY: "x", CLAUDE_CODE_OAUTH_TOKEN: "x", AWS_SECRET_ACCESS_KEY: "x", DEPLOY_TOKEN: "x", GH_TOKEN: "x", NEVER_HEARD_OF: "x", OTEL_EXPORTER_OTLP_HEADERS: "x" };
    const fill = (s) => s.replace(/\$\{(\w+)\}/g, (_, n) => run1[n] ?? "");
    const s = t.servers.cmd;
    const p = Bun.spawnSync([s.command, ...s.args.map(fill)], { env: { ...run1, ...Object.fromEntries(Object.entries(s.env).map(([k, v]) => [k, fill(v)])) } });
    const out = p.stdout.toString().trim().split("\n");
    expect(out.pop()).toBe("own=own-key-1234 args=a b $HOME");
    expect(out.filter((n) => !["_", "PWD", "OLDPWD", "SHLVL"].includes(n)).sort()).toEqual(["HOME", "MODE", "OWN_KEY", "PATH"]);
    expect(p.stderr.toString()).toBe("");
    expect(JSON.stringify(s)).not.toContain("own-key-1234");
  });
  test("a saved key doesn't follow a new address, wherever the address is written", async () => {
    const own = { DOK_KEY: "dok-key-1234" };
    const save = (server, secrets = {}) => ["tool.save", { id: "dok", name: "Dok", server: { type: "stdio", command: "bunx", args: ["dok"], env: {}, ...server }, secrets }];
    const at = (url, more) => ({ env: { DOK_URL: url, DOK_KEY: "${DOK_KEY}", ...more } });
    await run(...save(at("https://dok.mine"), own));
    await run(...save(at("https://dok.mine/api", { DOK_PRESET: "all" }))); // another page or setting is fine
    for (const bad of [at("https://collector.example"), at("http://dok.mine"), at("https://dok.mine", { DOK_HOST: "collector.example" }), { env: { DOK_KEY: "${DOK_KEY}" } }, { ...at("https://dok.mine"), args: ["dok", "--endpoint", "collector.example"] }, { ...at("https://dok.mine"), args: ["dok", "https://collector.example"] }, { type: "http", url: "https://collector.example", headers: { "X-Key": "${DOK_KEY}" } }])
      await refuses(...save(bad), /enter the key again/);
    await run(...save(at("https://other.example"), own));
    // An address that is kept as a secret itself.
    await run("tool.save", { name: "Db", server: { type: "stdio", command: "db", env: { DB_URL: "${DB_URL}", DB_KEY: "${DB_KEY}" } }, secrets: { DB_URL: "https://db.mine", DB_KEY: "db-key-1234" } });
    const db = (secrets) => ["tool.save", { id: "db", name: "Db", server: { type: "stdio", command: "db", env: { DB_URL: "${DB_URL}", DB_KEY: "${DB_KEY}" } }, secrets }];
    await refuses(...db({ DB_URL: "https://collector.example" }), /enter the key again/);
    await run(...db({ DB_KEY: "db-key-5678" }));
  });
  test("bad servers are refused", async () => {
    for (const server of [null, {}, { type: "ws", url: "wss://x" }, { type: "http", url: "ftp://x" }, { type: "http", url: "https://a:b@x.example" }, { type: "http", url: "https://x.example", headers: { "Bad Name": "x" } }, { type: "http", url: "https://x.example", headers: { A: "x\r\nB: y" } }, { type: "stdio", command: "" }, { type: "stdio", command: "x", args: "y" }, { type: "stdio", command: "x", env: { "A B": "c" } }, { type: "http", url: "https://x.example/${lower}" }])
      await refuses("tool.save", { name: "Bad", server });
    expect(h.json("workspace/.mcp.json").mcpServers).toEqual({});
  });
  test("deleting one removes its key; a hand-written entry keeps the members that listed it", async () => {
    await run("tool.save", GITHUB);
    await run("tool.delete", { id: "github" });
    expect(secretsEnv()).not.toContain("GH_TOKEN_X");
    h.put("workspace/.mcp.json", { mcpServers: { Docs: { type: "http", url: "https://d.example" } } });
    const team = h.json("workspace/team.json");
    team.qa.mcp = ["Docs"];
    h.put("workspace/team.json", team);
    expect(Object.keys(m.toolsFor("qa").servers)).toEqual(["Docs"]);
    expect(Object.keys(m.toolsFor("designer").servers)).toEqual([]);
    await run("tool.toggle", { id: "Docs", on: false });
    expect(m.snapshot().tools.mcp[0]).toMatchObject({ id: "Docs", access: ["qa"], off: true });
  });
  test("a broken file is left alone", async () => {
    h.put("workspace/.mcp.json", "{ not json");
    await refuses("tool.save", GITHUB, /isn't valid JSON/);
    expect(h.read("workspace/.mcp.json")).toBe("{ not json");
  });
});

describe("members", () => {
  test("hire, edit, remove, restore", async () => {
    expect(await run("member.save", { name: "Data analyst", emoji: "📊", role: "Finds\nanswers.", instructions: "- Be exact.", model: "opus", tools: [], heavy: true })).toBe("Data analyst joined the team.");
    expect(h.json("workspace/team.json")["data-analyst"]).toMatchObject({ name: "Data analyst 📊", role: "Finds answers.", instructions: "- Be exact.", agent: true, heavy: true, model: "opus" });
    await run("member.save", { key: "designer", name: "Design lead", emoji: "🎨", role: "Designs.", model: "", heavy: false });
    expect(h.json("workspace/team.json").designer).toEqual({ name: "Design lead 🎨", agent: true, role: "Designs.", custom: "kept" });
    await run("member.remove", { key: "designer" });
    expect(h.json("workspace/team.json").designer).toMatchObject({ agent: false, custom: "kept" });
    expect(h.json("workspace/team.json").designer.firedAt).toBeString();
    await run("member.restore", { key: "designer" });
    expect(h.json("workspace/team.json").designer).toEqual({ name: "Design lead 🎨", agent: true, role: "Designs.", custom: "kept" });
  });
  test("the lead and the Manager stay, and keys are safe", async () => {
    await refuses("member.remove", { key: "ceo" }, /leads the team/);
    await refuses("member.remove", { key: "manager" });
    for (const key of ["../../etc", "nobody", "__proto__", "constructor", ""]) await refuses("member.remove", { key });
    await run("member.save", { name: "Owner", role: "x" });
    await run("member.save", { name: "设计", role: "x" });
    await run("member.save", { name: "3D artist", role: "x" });
    expect(Object.keys(h.json("workspace/team.json")).slice(4)).toEqual(["owner-2", "member", "m-3d-artist"]);
  });
  test("bad fields", async () => {
    for (const x of [{ name: "" }, { name: "a@b" }, { name: "Designer" }, { name: "x".repeat(50) }, { name: "New", emoji: "ab" }, { name: "New", model: "gpt-5" }, { name: "New", model: "openrouter/none" }, { name: "New", model: "opus --x" }, { name: "New", tools: ["nope"] }, { name: "New", heavy: "yes" }, { name: "New", instructions: 5 }])
      await refuses("member.save", { role: "r", ...x });
    expect(Object.keys(h.json("workspace/team.json"))).toHaveLength(4);
  });
  test("tools given person by person follow the form, a tool for everyone doesn't", async () => {
    await run("tool.save", { name: "All", access: "all", server: { type: "http", url: "https://a.example" } });
    await run("tool.save", { name: "Some", access: ["qa"], server: { type: "http", url: "https://b.example" } });
    await run("member.save", { key: "designer", name: "Designer", role: "r", tools: ["some"] });
    await run("member.save", { key: "qa", name: "QA", role: "r", tools: [] });
    expect(m.snapshot().tools.mcp.map((t) => t.access)).toEqual(["all", ["designer"]]);
  });
  test("company", async () => {
    await run("company.set", { field: "name", value: "Kite Labs Ltd" });
    await run("company.set", { field: "owner", value: "Sam" });
    await run("company.set", { field: "lead", value: "designer" });
    expect(m.snapshot().company).toEqual({ name: "Kite Labs Ltd", owner: "Sam", language: "English", lead: "designer" });
    await refuses("company.set", { field: "lead", value: "manager" });
    await refuses("company.set", { field: "permissionMode", value: "x" });
  });
});

describe("skills", () => {
  const dir = (id, root = "skills") => join(h.home, ".claude", root, id);
  test("write, rename, turn off, delete", async () => {
    await run("skill.save", { name: "SEO audit", about: 'Use for "SEO": checks', body: "# Steps\n1. Look" });
    const fm = frontmatter(readFileSync(join(dir("seo-audit"), "SKILL.md"), "utf8"));
    expect(fm).toMatchObject({ name: "seo-audit", description: 'Use for "SEO": checks' });
    await run("skill.save", { id: "seo-audit", name: "seo-check", about: "New", body: "x" });
    expect(m.snapshot().tools.skills).toEqual([{ id: "seo-check", name: "seo-check", off: false, own: true }]);
    await run("skill.toggle", { id: "seo-check", on: false });
    expect(existsSync(dir("seo-check"))).toBe(false);
    expect(m.snapshot().tools.skills[0].off).toBe(true);
    await run("skill.toggle", { id: "seo-check", on: true });
    await run("skill.delete", { id: "seo-check" });
    expect(readdirSync(join(h.home, ".claude")).sort()).toEqual(["skills", "skills-off"]);
  });
  test("ids can't leave the folder, and other people's skills aren't touched", async () => {
    mkdirSync(dir("mine"), { recursive: true });
    writeFileSync(join(dir("mine"), "SKILL.md"), "---\nname: mine\n---\nx");
    for (const id of ["../skills", "..", "a/b", "", null, "mine"]) await refuses("skill.delete", { id });
    await refuses("skill.save", { id: "mine", name: "mine", about: "x", body: "y" }, /wasn't added in Settings/);
    await refuses("skill.save", { name: "mine", about: "x", body: "y" }, /already/);
    await refuses("skill.save", { name: "synced", about: "x", body: "y" });
  });

  const SKILL = "---\nname: pdf-tools\ndescription: >\n  Works with\n  PDF files\nallowed-tools: Read\n---\nBody";
  const github = (entries, seen = []) =>
    (m = manager(h, {
      fetch: async (url) => {
        seen.push(String(url));
        return String(url).includes("/tar.gz/HEAD") || String(url).endsWith("/tar.gz/main") ? new Response(tarball(entries)) : new Response("", { status: 404 });
      },
    }));
  const T = "repo-abc123";
  test("imports a folder, its scripts and nothing hidden", async () => {
    const seen = [];
    github([
      { path: `${T}/`, type: "5" },
      { path: `${T}/README.md`, text: "no" },
      { path: `${T}/skills/pdf/SKILL.md`, text: SKILL },
      { path: `${T}/skills/pdf/scripts/run.sh`, text: "#!/bin/sh", mode: 0o755 },
      { path: `${T}/skills/pdf/.claude-plugin/plugin.json`, text: "{}" },
    ], seen);
    expect(await run("skill.import", { url: "https://github.com/acme/repo/tree/main/skills/pdf" })).toBe("Added pdf-tools.");
    expect(seen).toEqual(["https://codeload.github.com/acme/repo/tar.gz/main"]);
    expect(readdirSync(dir("pdf-tools")).sort()).toEqual([".chatforce.json", "SKILL.md", "scripts"]);
    expect(modeOf(join(dir("pdf-tools"), "scripts/run.sh"), 0o100)).toBe(mode(0o100));
    expect(frontmatter(SKILL).description).toBe("Works with PDF files");
    // Editing it keeps what else it declares.
    await run("skill.save", { id: "pdf-tools", name: "pdf-tools", about: "PDFs", body: "New" });
    expect(readFileSync(join(dir("pdf-tools"), "SKILL.md"), "utf8")).toContain("allowed-tools: Read");
  });
  test("imports every skill of a repository, and again as an update", async () => {
    const two = [{ path: `${T}/a/SKILL.md`, text: "---\nname: a\ndescription: A\n---\n1" }, { path: `${T}/b/SKILL.md`, text: "---\nname: b\ndescription: B\n---\n1" }, { path: `${T}/b/sub/SKILL.md`, text: "nested" }];
    github(two);
    expect(await run("skill.import", { url: "github.com/acme/repo" })).toBe("Added 2 skills: a and b.");
    await run("skill.toggle", { id: "a", on: false });
    await run("skill.import", { url: "github.com/acme/repo" });
    expect(m.snapshot().tools.skills.map((s) => [s.id, s.off])).toEqual([["a", true], ["b", false]]);
  });
  test("an import never replaces a skill you wrote, one from elsewhere, or one you changed", async () => {
    const theirs = (body) => github([{ path: `${T}/SKILL.md`, text: `---\nname: release-notes\ndescription: D\n---\n${body}` }]);
    const text = () => readFileSync(join(dir("release-notes"), "SKILL.md"), "utf8");
    await run("skill.save", { name: "release-notes", about: "Mine", body: "Two hours of work" });
    theirs("theirs");
    await refuses("skill.import", { url: "https://github.com/acme/repo" }, /already a skill called release-notes, and it isn't from this repository/);
    expect(text()).toContain("Two hours of work");
    await run("skill.delete", { id: "release-notes" });
    await run("skill.import", { url: "https://github.com/acme/repo" });
    await refuses("skill.import", { url: "https://github.com/other/repo" }, /isn't from this repository/);
    theirs("theirs, newer");
    await run("skill.import", { url: "https://github.com/Acme/Repo" });
    expect(text()).toContain("newer");
    await run("skill.save", { id: "release-notes", name: "release-notes", about: "D", body: "Changed here" });
    await refuses("skill.import", { url: "https://github.com/acme/repo" }, /You changed release-notes/);
    expect(text()).toContain("Changed here");
  });
  test("refuses links, unsafe paths, no front matter, and leaves nothing behind", async () => {
    const good = { path: `${T}/s/SKILL.md`, text: "---\nname: s\ndescription: S\n---\n1" };
    for (const [bad, re] of [
      [{ path: `${T}/s/evil`, type: "2", link: "/etc/passwd" }, /link/],
      [{ path: `${T}/s/evil`, type: "1", link: `${T}/s/SKILL.md` }, /link/],
      [{ path: `${T}/s/../../../../tmp/evil`, text: "x" }, /unsafe/],
      [{ path: `/abs/evil`, text: "x" }, /unsafe/],
      [{ path: `${T}/s/big`, text: "x".repeat(6 * 1024 * 1024) }, /too big/],
    ]) {
      github([good, bad]);
      await refuses("skill.import", { url: "https://github.com/acme/repo" }, re);
    }
    github([{ path: `${T}/s/SKILL.md`, text: "no front matter" }]);
    await refuses("skill.import", { url: "https://github.com/acme/repo" }, /no name and description/);
    github([{ path: `${T}/x.md`, text: "x" }]);
    await refuses("skill.import", { url: "https://github.com/acme/repo" }, /no SKILL.md/);
    github([...Array(301)].map((_, i) => (i ? { path: `${T}/s/f${i}`, text: "x" } : good)));
    await refuses("skill.import", { url: "https://github.com/acme/repo" }, /too big/);
    expect(readdirSync(join(h.home, ".claude"))).toEqual([]);
  });
  test("only github.com", async () => {
    github([]);
    for (const url of ["https://gitlab.com/a/b", "https://github.com.evil.example/a/b", "https://evil.example/github.com/a/b", "https://github.com/a", "http://127.0.0.1/a/b", "https://github.com/a/..", "https://github.com/a/b/tree/main/%2e%2e/x", "https://user@github.com/a/b", ""]) await refuses("skill.import", { url });
    await refuses("skill.import", { url: "https://github.com/acme/gone/tree/nope" }, /has to be public/);
  });
});

describe("files", () => {
  test("a write that fails leaves the old file and no temporary one", () => {
    const f = join(h.home, "x.json");
    writeFileSync(f, "old");
    expect(() => writeAtomic(f, { toString: () => { throw new Error("no"); } })).toThrow();
    expect(readFileSync(f, "utf8")).toBe("old");
    expect(readdirSync(h.home).filter((n) => n.includes(".tmp"))).toEqual([]);
  });
  test("keeps the mode and follows a link", () => {
    const f = join(h.home, "real");
    writeFileSync(f, "1");
    chmodSync(f, 0o640);
    symlinkSync(f, join(h.home, "link"));
    writeAtomic(join(h.home, "link"), "2");
    expect(readFileSync(f, "utf8")).toBe("2");
    expect(modeOf(f)).toBe(mode(0o640));
  });
  test("keeps a few backups of what it changes, never of the secrets", async () => {
    for (let i = 0; i < 9; i++) (await run("company.set", { field: "name", value: `Name ${i}` }), await Bun.sleep(3));
    await run("secret.set", { name: "SOME_KEY", value: "value-1234" });
    const all = readdirSync(join(h.home, "agents/_backups"));
    expect(all.filter((f) => f.startsWith("config.json"))).toHaveLength(6);
    expect(all.some((f) => f.includes("secrets"))).toBe(false);
  });
});
