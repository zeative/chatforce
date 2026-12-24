#!/usr/bin/env node
// Writes a made-up agents' home for Kite Labs, with every time counted back from now, so the web app and the phone app
// can be run and tested without a real agent server. Works with node or bun.
//
//   node make.mjs <folder> [--v2 | --v1 | --empty | --new]
//
//   --v2     (default) a working team: projects, feeds, a live run, #commands and a v2 settings snapshot
//   --v1     the same team with the older snapshot (no `can`, `ops` or `providers`), as servers before Chatforce 2 send it
//   --empty  a server that has just been installed: the default team, no projects, nobody signed in to Claude
//   --new    no agent server yet: the folder is there and has nothing in it
//
// `agents.mjs` next to this file then plays the agent server: it applies what the web app writes to the outbox.
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { pathToFileURL } from "node:url";

export const OPS = [
  "provider.save", "provider.delete", "provider.test", "tool.save", "tool.toggle", "tool.access", "tool.delete", "tool.test",
  "skill.save", "skill.import", "skill.toggle", "skill.delete", "member.save", "member.remove", "member.restore", "company.set",
  "discord.connect", "discord.disconnect", "github.connect", "secret.set", "secret.delete", "model.member", "model.project",
  "runtime.set", "runs.pause", "runs.resume", "run.answer", "service.restart", "service.stop", "service.start", "manager.restart",
];
export const CAN = ["provider", "tool", "skill", "member", "company", "discord", "github"];
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

const TEAM = {
  manager: { name: "Manager 🧭", agent: false, role: "Runs around the clock, takes your orders and hands the work to the lead." },
  ceo: { name: "CEO 👔", agent: true, role: "Leads the team: turns an order into a plan, splits it into tasks and reports back.", instructions: "- Turn an order into tasks with one owner each.\n- Answer blockers quickly; decide rather than ask." },
  designer: { name: "Designer 🎨", agent: true, role: "UI/UX: flows, screens, the design system and assets.", instructions: "- Start from the brief and the spec.\n- Design every state: loading, empty, error, success." },
  frontend: { name: "Frontend Dev 🖥️", agent: true, heavy: true, role: "Builds the web interface from the design and the API contract.", instructions: "- Build from docs/design and docs/api.\n- Every state exists, from phone to desktop." },
  backend: { name: "Backend Dev ⚙️", agent: true, heavy: true, role: "Builds the API, the data model and integrations.", instructions: "- Write the contract first.\n- Validate input at the edge; never log secrets." },
  devops: { name: "DevOps 🚀", agent: true, heavy: true, role: "Deployment, infrastructure, CI, domains and monitoring.", instructions: "- Keep deployment repeatable.\n- Ask before anything destructive." },
  qa: { name: "QA 🧪", agent: true, heavy: true, model: "sonnet", role: "Tests what was built and reports bugs with clear steps.", instructions: "- Test like a user.\n- Keep it proportional to the change." },
  writer: { name: "Copywriter ✍️", agent: true, model: "openrouter/z-ai/glm-5.4", role: "Product copy, release notes and help articles.", instructions: "- Plain words, short sentences." },
};
const FORMER = { support: { name: "Support 💬", agent: true, role: "Answers customers and files what they report." } };

const task = (id, owner, title, status, deps = [], note = null, h = 5) => ({ id, owner, title, status, deps, note, h });
const PROJECTS = [
  { slug: "kite-store", name: "Kite Store", created: 9, tasks: [
    task(1, "designer", "Product page, phone and desktop", "done", [], null, 70), task(2, "backend", "Cart and checkout API contract", "done", [], null, 66),
    task(3, "backend", "Cart endpoints with stock checks", "done", [2], null, 30), task(4, "frontend", "Cart page with quantity editing", "doing", [1, 3], null, 0.2),
    task(5, "frontend", "Checkout form and address lookup", "todo", [4]), task(6, "backend", "Payment webhooks", "blocked", [2], "Needs the payment provider's test key.", 3),
    task(7, "qa", "Full purchase on a phone", "todo", [5, 6]), task(8, "writer", "Product descriptions for 24 kites", "done", [], null, 20),
  ] },
  { slug: "field-app", name: "Field App", created: 5, tasks: [
    task(1, "ceo", "Plan and milestones", "done", [], null, 90), task(2, "designer", "Wind map and spot list", "done", [1], null, 40), task(3, "backend", "Forecast service with caching", "doing", [1], null, 1),
    task(4, "frontend", "Offline map tiles", "todo", [2]), task(5, "qa", "Battery use over a full day", "todo", [4]),
  ] },
  { slug: "help-center", name: "Help Center", created: 3, tasks: [
    task(1, "writer", "Twelve articles from the support inbox", "doing", [], null, 2), task(2, "frontend", "Search with typo tolerance", "done", [], null, 12), task(3, "designer", "Article template", "done", [], null, 26),
  ] },
  { slug: "brand-refresh", name: "Brand Refresh", created: 1, tasks: [
    task(1, "designer", "Three logo directions", "doing", [], null, 0.6), task(2, "writer", "Tone of voice, one page", "todo", [1]), task(3, "devops", "Preview site for the new brand", "done", [], null, 6),
  ] },
  { slug: "spring-launch", name: "Spring Launch", created: 60, status: "closed", tasks: [task(1, "writer", "Launch post", "done", [], null, 900)] },
];

// [minutes ago, from, to, kind, project, text]
const EDGES = [
  [300, "ceo", "designer", "wake", "kite-store", "Product page is approved. Next: the cart, phone first."],
  [262, "designer", "ceo", "msg", "kite-store", "Cart screens are in docs/design, with the empty and sold-out states."],
  [240, "ceo", "frontend", "wake", "kite-store", "Cart page is ready to build. Stock checks are in the API contract."],
  [190, "backend", "ceo", "msg", "kite-store", "Payment webhooks are blocked: I need the provider's test key."],
  [150, "ceo", "writer", "wake", "help-center", "Start with the five questions customers ask most."],
  [96, "writer", "ceo", "msg", "help-center", "Seven of twelve articles are ready for a read-through."],
  [70, "qa", "backend", "msg", "field-app", "Forecast returns yesterday's wind after midnight UTC. Steps are in the task."],
  [52, "backend", "qa", "msg", "field-app", "Found it: the cache key ignored the date. Fix is on the way."],
  [36, "ceo", "designer", "wake", "brand-refresh", "Three directions for the logo, please. Keep the kite."],
  [13, "ceo", "frontend", "wake", "kite-store", "Quantity editing should not reload the page."],
  [12, "ceo", "backend", "wake", "kite-store", "Return the new total with every quantity change."],
  [11, "ceo", "qa", "wake", "kite-store", "Try the cart on a phone while it is being built."],
  [6, "backend", "frontend", "msg", "kite-store", "The PATCH answer now carries the new total, so one request is enough."],
];
const POSTS = [
  [310, "owner", "kite-store", "Can customers change the quantity in the cart without leaving the page?", ["ceo"]],
  [308, "ceo", "kite-store", "Not yet. I'll have it designed first, then built on the new endpoints."],
  [176, "ceo", "kite-store", "The cart is designed and its endpoints are live:\n\n- Screens for phone and desktop, with the empty and sold-out states\n- Stock is checked on every change\n\nThe page itself is being built. One thing is stuck: payment webhooks need the provider's **test key**."],
  [14, "owner", "kite-store", "Good. Quantity editing should feel instant, also on a phone.", ["ceo"]],
  [44, "designer", "brand-refresh", "Direction A is ready: a single folded kite that also reads as an arrow. B and C follow today."],
  [30, "owner", "brand-refresh", "A looks good. Try it in one color too.", ["designer"]],
  [28, "designer", "brand-refresh", "Will do. One color works better at small sizes anyway."],
  [18, "backend", "field-app", "Forecast cache is fixed and covered by a test. Wind now matches the station within 2 minutes."],
];
const COMMANDS = [
  [330, "owner", "hq", "Morning. What's holding up the store?"],
  [329, "manager", null, "One thing: payment webhooks wait for the provider's **test key**. Everything else is moving:\n\n- Cart page: being built now\n- Checkout: next, after the cart\n- Product descriptions: done"],
  [40, "owner", "discord", "Start the brand refresh too, but keep the store first."],
  [39, "manager", null, "Started **Brand Refresh** with Designer on three logo directions. The store keeps priority: Frontend and Backend stay on it."],
];
const DMS = { frontend: [[25, "owner", "Is the cart fast on a slow phone?"], [24, "frontend", "It is so far: 1.1 s to usable on a throttled mid-range phone. I'll measure again once quantity editing is in."]] };

export function snapshot(kind = "v2") {
  const now = new Date().toISOString();
  const base = {
    at: now,
    services: [
      { name: "agents", status: "online", about: "Runs the team", restarts: 0 },
      { name: "webchat", status: "online", about: "Carries messages between you and the team", restarts: 1 },
      { name: "settings", status: "online", about: "Applies settings", restarts: 0 },
      { name: "access", status: kind === "empty" ? "stopped" : "online", about: "Discord access", restarts: 0 },
    ],
    noStop: ["webchat", "settings"],
    host: { memUsed: 5.6e9, memLimit: 8.6e9, diskUsed: 41e9, diskTotal: 160e9, load: [1.2, 1.6, 1.4], cpus: 8, uptime: 6 * 86400 + 4 * 3600 },
    versions: { claude: "2.1.84 (Claude Code)", bun: "1.3.5", gh: "gh version 2.83.1" },
    github: { ok: kind !== "empty", account: kind === "empty" ? null : "kitelabs-bot", scopes: kind === "empty" ? null : "repo, read:org, workflow" },
    models: kind === "v2" ? ["opus", "sonnet", "haiku", "openrouter/z-ai/glm-5.4", "openrouter/moonshotai/kimi-k3.1-pro", "deepseek/deepseek-flash"] : ["opus", "sonnet", "haiku"],
    runtime: { defaults: { maxParallel: 3, runTimeoutMin: 60, maxLoad: 12, minFreeMb: 1200, taskWakes: 20, projectWakes: 150, defaultModel: "opus", lightModel: "sonnet" }, set: kind === "empty" ? {} : { maxParallel: 4 } },
    paused: false,
    jobs: [],
  };
  if (kind === "v1")
    return {
      v: 1, ...base,
      models: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-4-5-20251001"],
      runtime: { defaults: { ...base.runtime.defaults, defaultModel: "claude-opus-5-5", lightModel: "claude-sonnet-5-5" }, set: {} },
      versions: { ...base.versions, codex: "codex-cli 0.80.0", node: "v24.24.0" },
      contentPaused: false,
      servers: [{ id: "MAIN", name: "Main", host: "deploy.kitelabs.example", ok: true, code: 200, ms: 84, mcp: "agents" }],
      accounts: { keys: ["A", "B"], order: ["A", "B"], labels: { A: "Main", B: "Second" }, ready: { A: true, B: true }, tokens: { B: "CLAUDE_OAUTH_B" } },
      tools: { mcp: [{ name: "github", from: "Workspace", type: "http", where: "api.githubcopilot.com", off: false }, { name: "playwright", from: "All agents", type: "stdio", where: "npx", off: true }], skills: [{ name: "seo-audit", from: "All agents", about: "Audits a page for search." }, { name: "release-notes", from: "Workspace", about: "Writes release notes." }] },
      secretsAt: now,
    };
  if (kind === "empty")
    return { v: 2, can: CAN, ops: OPS, ...base, claude: { login: null }, providers: [], tools: { mcp: [], skills: [] }, discord: { state: "off", server: null, bot: null, error: null }, company: { name: "My Company", owner: "Owner", language: "English", lead: "ceo" } };
  const ago = (ms) => new Date(Date.now() - ms).toISOString();
  return {
    v: 2, can: CAN, ops: OPS, ...base,
    claude: { login: "account" },
    providers: [
      { id: "openrouter", catalog: "openrouter", name: "OpenRouter", base: "https://openrouter.ai/api", env: { ANTHROPIC_BASE_URL: "https://openrouter.ai/api", ANTHROPIC_AUTH_TOKEN: "${OPENROUTER_API_KEY}" }, models: [{ id: "z-ai/glm-5.4", label: "GLM-5.4" }, { id: "moonshotai/kimi-k3.1-pro", label: "Kimi K3.1 Pro" }], missing: [], test: { ok: true, at: ago(2 * HOUR), ms: 412, error: null } },
      { id: "deepseek", catalog: "deepseek", name: "DeepSeek", base: "https://api.deepseek.com/anthropic", env: { ANTHROPIC_BASE_URL: "https://api.deepseek.com/anthropic", ANTHROPIC_AUTH_TOKEN: "${DEEPSEEK_API_KEY}" }, models: [{ id: "deepseek-flash", label: "DeepSeek V4.1 Flash" }], missing: ["DEEPSEEK_API_KEY"], test: null },
    ],
    tools: {
      mcp: [
        { id: "github", catalog: "github", name: "GitHub", type: "http", target: "https://api.githubcopilot.com/mcp/", fields: {}, access: "all", off: false, missing: [], test: { ok: true, at: ago(3 * HOUR), ms: 380, error: null } },
        { id: "figma", catalog: "figma", name: "Figma", type: "stdio", target: "bunx figma-developer-mcp@0.13.3 --stdio --no-telemetry", fields: {}, access: ["designer", "frontend"], off: false, missing: [], test: null },
        { id: "sentry", catalog: "sentry", name: "Sentry", type: "stdio", target: "bunx @sentry/mcp-server@4.9.0", fields: {}, access: ["backend", "devops", "qa"], off: false, missing: ["SENTRY_AUTH_TOKEN"], test: { ok: false, at: ago(40 * MIN), ms: null, error: "Sentry refused the key." } },
        { id: "stock-room", catalog: null, name: "Stock Room", type: "http", target: "https://mcp.kitelabs.example/stock", fields: { name: "Stock Room", type: "http", url: "https://mcp.kitelabs.example/stock" }, access: ["backend"], off: true, missing: [], test: null },
      ],
      skills: [
        { id: "release-notes", name: "release-notes", off: false, own: true }, { id: "seo-audit", name: "seo-audit", off: false, own: true },
        { id: "frontend-design", name: "frontend-design", off: false, own: false }, { id: "pdf", name: "pdf", off: true, own: false }, { id: "webapp-testing", name: "webapp-testing", off: false, own: false },
      ],
    },
    discord: { state: "on", server: "Kite Labs", bot: "Kite Bot", error: null },
    company: { name: "Kite Labs", owner: "Rae", language: "English", lead: "ceo" },
  };
}

export function make(home, kind = "v2") {
  const now = Date.now();
  const at = (min) => new Date(now - min * MIN).toISOString();
  const put = (path, data) => {
    const f = join(home, path);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, typeof data === "string" ? data : `${JSON.stringify(data, null, 2)}\n`);
  };
  const lines = (list) => list.map((x) => JSON.stringify(x)).join("\n") + (list.length ? "\n" : "");
  for (const d of ["workspace", "agents", "projects", ".config", ".claude"]) rmSync(join(home, d), { recursive: true, force: true });
  mkdirSync(home, { recursive: true });
  if (kind === "new") return;

  const empty = kind === "empty";
  const team = empty ? Object.fromEntries(Object.entries(TEAM).filter(([k]) => k !== "writer")) : { ...TEAM, support: { ...FORMER.support, agent: false, firedAt: at(12 * 24 * 60) } };
  put("workspace/team.json", team);
  put("workspace/config.json", { company: empty ? "My Company" : "Kite Labs", owner: { title: empty ? "Owner" : "Rae" }, language: "English", lead: "ceo" });
  put("agents/_settings.json", snapshot(kind));
  // Made-up values: the web app only ever shows the names.
  put(kind === "v1" ? ".config/zlabs/secrets.env" : ".config/chatforce/secrets.env", empty ? "" : ["OPENROUTER_API_KEY=demo-openrouter", "GITHUB_PERSONAL_ACCESS_TOKEN=demo-github", "FIGMA_API_KEY=demo-figma", "ELEVENLABS_API_KEY=demo-elevenlabs", "STRIPE_TEST_KEY=demo-stripe", ...(kind === "v1" ? ["CLAUDE_OAUTH_B=demo-oauth", "COHERE_API_KEY=demo-cohere", "VERCEL_TOKEN=demo-vercel"] : [])].join("\n") + "\n");
  put("agents/_running.json", {});
  put("agents/_asks.json", []);
  put("agents/_commands.json", { at: at(0), sync: { ok: true }, manager: { state: "idle", since: null }, messages: [] });
  put("agents/_edges.jsonl", "");
  put("agents/_channel.jsonl", "");
  for (const k of Object.keys(team)) mkdirSync(join(home, "agents", k), { recursive: true });
  mkdirSync(join(home, "projects"), { recursive: true });
  if (empty) return;

  for (const [id, about, body] of [["release-notes", "Use when writing release notes for a finished project.", "# Release notes\n\n1. Read the merged tasks.\n2. Group them: new, better, fixed.\n3. One plain sentence each.\n"], ["seo-audit", "Use when asked to check a page for search engines.", "# SEO audit\n\nCheck the title, the headings, the description and the links. Report what to change, most useful first.\n"]])
    put(`.claude/skills/${id}/.chatforce.json`, { at: at(9000), from: null }), put(`.claude/skills/${id}/SKILL.md`, `---\nname: ${id}\ndescription: ${about}\n---\n\n${body}`);
  if (kind === "v1") put("workspace/layouts/voice.json", { provider: "elevenlabs", ttsModel: "eleven_v4", tempo: 1.1, silenceMs: 900, sttLanguage: "en", sttKeyterms: ["Kite Labs", "Field App"], sttOrder: ["elevenlabs", "openai"], voices: { ceo: "21m00Tcm4TlvDq8ikWAM", designer: "AZnzlk1XvdvUeBnXmlld" }, _voiceNames: { ceo: "Rachel (calm)", designer: "Domi" } });

  for (const p of PROJECTS)
    put(`projects/${p.slug}/project.json`, { name: p.name, slug: p.slug, status: p.status ?? "active", created: new Date(now - p.created * DAY).toISOString(), tasks: p.tasks.map(({ h, ...t }) => ({ ...t, title: t.title, updated: new Date(now - h * HOUR).toISOString() })) });
  put("agents/_edges.jsonl", lines(EDGES.map(([m, from, to, kind, project, text]) => ({ at: at(m), from, to, kind, project, text }))));
  put("agents/_channel.jsonl", lines(POSTS.map(([m, from, project, text, to]) => ({ at: at(m), from, project, text, ...(to ? { to } : {}) }))));
  put("agents/_commands.json", {
    at: at(0), sync: { ok: true }, manager: { state: "idle", since: null },
    messages: COMMANDS.map(([m, from, via, text], i) => ({ id: String(1300000000000000000n + BigInt(i)), at: at(m), from, ...(via ? { via } : {}), text })),
  });
  for (const [k, list] of Object.entries(DMS)) put(`agents/${k}/chat/hq-owner-${k}.jsonl`, lines(list.map(([m, from, text]) => ({ from, text, at: at(m) }))));

  put("agents/_asks.json", [
    { id: "ask-1", agent: "backend", project: "kite-store", at: at(1), kind: "approval", text: "bun run db:migrate --env staging", reason: "Adds the cart_total column on staging" },
    { id: "ask-2", agent: "designer", project: "brand-refresh", at: at(2), kind: "question", questions: [{ id: "q1", header: "Direction", question: "Which direction should I take further?", options: [{ label: "A, the folded kite" }, { label: "B, the loose line" }, { label: "Both" }] }] },
  ]);

  // Work logs: what finished today, and five people at work right now, four of them on the store.
  const file = (min, project) => `${at(min).replace(/[:.]/g, "-")}__${project}.jsonl`;
  const call = (id, name, input) => ({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
  const result = (id, content, is_error = false) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] } });
  const say = (text) => ({ type: "assistant", message: { content: [{ type: "text", text }] } });
  let calls = 0;
  const use = (name, input, out, bad) => {
    const id = `c${++calls}`;
    return [call(id, name, input), ...(out == null ? [] : [result(id, out, bad)])];
  };
  const run = (agent, project, min, tasks, steps, over) => {
    const f = file(min, project);
    put(`agents/${agent}/live/${f}`, lines([{ type: "cf_start", agent, project, at: at(min), tasks }, ...steps, ...(over ? [{ type: "result", subtype: "success", duration_ms: over * MIN, num_turns: steps.length, total_cost_usd: 0.42 }, { type: "cf_end", code: 0, at: at(min - over) }] : [])]));
    return { since: now - min * MIN, live: `${agent}/live/${f}` };
  };
  run("backend", "field-app", 62, [{ id: 3, title: "Forecast service with caching" }], [say("The cache key leaves out the date, so the first request after midnight reads yesterday's file."), call("b1", "Edit", { file_path: "src/forecast/cache.ts" }), result("b1", "Updated"), call("b2", "Bash", { command: "bun test forecast", description: "Run the forecast tests" }), result("b2", "14 pass, 0 fail")], 14);
  run("writer", "help-center", 130, [{ id: 1, title: "Twelve articles from the support inbox" }], [say("Seven articles drafted. The returns article needs a decision on the 30-day window.")], 33);
  run("ceo", "kite-store", 309, [], [...use("Read", { file_path: "projects/kite-store/project.json" }, "8 tasks"), ...use("Bash", { command: "bun tools/board.mjs add", description: "Add two tasks to the board" }, "#4 and #5 added")], 2);
  run("designer", "kite-store", 298, [{ id: 1, title: "Product page, phone and desktop" }], [...use("Read", { file_path: "docs/brief.md" }, "# Kite Store"), ...use("Write", { file_path: "docs/design/cart.html" }, "File created"), ...use("Write", { file_path: "docs/design/cart-empty.html" }, "File created"), say("Cart screens are in docs/design.")], 35);
  run("backend", "kite-store", 238, [{ id: 3, title: "Cart endpoints with stock checks" }], [...use("Read", { file_path: "docs/api/cart.md" }, "PATCH /cart/items/:id"), ...use("Edit", { file_path: "src/cart/routes.ts" }, "Updated"), ...use("Bash", { command: "bun test cart", description: "Run the cart tests" }, "1 fail: stock is not checked on update", true), ...use("Edit", { file_path: "src/cart/stock.ts" }, "Updated"), ...use("Bash", { command: "bun test cart", description: "Run the cart tests again" }, "22 pass, 0 fail")], 47);
  run("ceo", "kite-store", 180, [], [...use("Read", { file_path: "projects/kite-store/project.json" }, "8 tasks"), say("Reporting to the owner.")], 4);
  put("agents/_running.json", {
    "backend@kite-store": run("backend", "kite-store", 11, [{ id: 3, title: "Cart endpoints with stock checks" }], [...use("Edit", { file_path: "src/cart/routes.ts" }, "Updated"), ...use("Bash", { command: "bun test cart", description: "Running the cart tests" })]),
    "qa@kite-store": run("qa", "kite-store", 7, [{ id: 7, title: "Full purchase on a phone" }], [...use("mcp__playwright__browser_navigate", { url: "https://preview.kitelabs.example/cart" })]),
    "writer@kite-store": run("writer", "kite-store", 3, [{ id: 8, title: "Product descriptions for 24 kites" }], [...use("Read", { file_path: "docs/products.csv" }, "24 rows"), say("Shortening the cart's messages.")]),
    "frontend@kite-store": run("frontend", "kite-store", 9, [{ id: 4, title: "Cart page with quantity editing" }], [say("Quantity editing updates the row in place and asks the API for the new total."), call("f1", "Read", { file_path: "docs/api/cart.md" }), result("f1", "PATCH /cart/items/:id { quantity }"), call("f2", "Edit", { file_path: "src/cart/CartRow.tsx" })]),
    "designer@brand-refresh": run("designer", "brand-refresh", 4, [{ id: 1, title: "Three logo directions" }], [call("d1", "Write", { file_path: "docs/brand/direction-b.svg" }), result("d1", "File created"), say("Direction B turns the tail into a loose line that can carry the name.")]),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const home = process.argv[2];
  const kind = (process.argv[3] || "--v2").replace(/^--/, "");
  if (!home || home.startsWith("--") || !["v1", "v2", "empty", "new"].includes(kind)) {
    console.error("Usage: node make.mjs <folder> [--v2 | --v1 | --empty | --new]");
    process.exit(1);
  }
  if (existsSync(join(home, ".git"))) throw new Error("That folder is a repository, not a demo home.");
  make(home, kind);
  console.log(`Kite Labs (${kind}) in ${home}`);
}
