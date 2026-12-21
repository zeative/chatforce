// Settings, laid out like T3 Code's: a sidebar of groups (Preferences, Agents, Code, Connections, System) and a page
// per section made of cards and rows. The server describes every section as data, and the web page and the iPhone app
// draw that data with one renderer each, so both always show the same settings.
//
// Two kinds of change:
//   HQ's own settings (company name, voice engines, password, signed-in devices) are saved right here in STATE_DIR.
//   The agents' settings (secrets, Claude accounts, models, run limits, voice config, background services) are
//   written as a request into OUTBOX_DIR/settings/, where the agent server's tools/hq-settings.mjs picks them up,
//   checks them against its own allowlist and applies them. It answers in DATA_DIR/agents/_settings.json, a summary
//   without any secret value, which is also where the status pages (services, servers, tools) come from.
// Secret values are never read into a page: HQ lists secret names only. The one exception is server-side: Speak and
// voice typing use the agents' ElevenLabs or OpenAI key to call those services, and the key never leaves this process.
import { readFileSync, existsSync, mkdirSync, writeFileSync, renameSync, unlinkSync, statSync } from "node:fs";
import { join } from "node:path";
import { randomUUID, scryptSync, randomBytes, timingSafeEqual, createHash } from "node:crypto";

export function settingsModule(ctx) {
  const { DATA, OUTBOX, STATE, json, members, projects, auth, bridgeStatus } = ctx;
  const SNAP = join(DATA, "agents", "_settings.json");
  const ACCOUNT = join(DATA, "agents", "claude-account.json");
  const SECRETS = join(DATA, ".config", "zlabs", "secrets.env");
  const VOICE = join(DATA, "workspace", "layouts", "voice.json");
  const PROJECT_MODELS = join(DATA, "agents", "project-models.json");
  const HQSET = join(STATE, "settings.json");
  const INBOX = join(OUTBOX, "settings");
  const STARTED = new Date().toISOString();

  const read = (f, d = null) => {
    try {
      return JSON.parse(readFileSync(f, "utf8"));
    } catch {
      return d;
    }
  };
  const snap = () => read(SNAP, null);
  const snapFresh = (s) => !!s && Date.now() - Date.parse(s.at) < 90_000;
  const hq = () => ({ speak: {}, dictation: {}, ...read(HQSET, {}) });
  function saveHq(v) {
    const tmp = join(STATE, `.${randomUUID()}.tmp`);
    writeFileSync(tmp, `${JSON.stringify(v, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, HQSET);
  }

  // ---------- secrets: names only ----------
  const lineName = (l) => l.match(/^\s*(?:export\s+)?([A-Za-z0-9_]+)=/)?.[1];
  function secretNames() {
    try {
      return [...new Set(readFileSync(SECRETS, "utf8").split("\n").map(lineName).filter(Boolean))];
    } catch {
      return [];
    }
  }
  // Only for Speak and voice typing, inside this process.
  function secretValue(name) {
    try {
      for (const l of readFileSync(SECRETS, "utf8").split("\n"))
        if (lineName(l) === name) return l.slice(l.indexOf("=") + 1).trim().replace(/^'(.*)'$/, "$1").replace(/^"(.*)"$/, "$1").replaceAll(`'\\''`, "'");
    } catch {}
    return process.env[name] || "";
  }

  // ---------- requests to the agent server ----------
  const pending = new Map(); // id → { op, target, at, label }
  function sendToAgents(op, args, label) {
    mkdirSync(INBOX, { recursive: true, mode: 0o2770 });
    const id = randomUUID();
    const tmp = join(INBOX, `.${id}.tmp`);
    writeFileSync(tmp, JSON.stringify({ id, op, args, at: new Date().toISOString() }), { mode: 0o600 });
    renameSync(tmp, join(INBOX, `${id}.json`));
    pending.set(id, { id, op, target: String(args?.name ?? args?.key ?? args?.slug ?? args?.field ?? ""), at: Date.now(), label });
    return id;
  }
  function jobsView(s) {
    const done = s?.jobs ?? [];
    for (const j of done) pending.delete(j.id);
    for (const [id, p] of pending) if (Date.now() - p.at > 10 * 60_000) pending.delete(id);
    return { pending: [...pending.values()].map((p) => ({ ...p, slow: Date.now() - p.at > 20_000 })), done: done.slice(-12) };
  }

  // ---------- shared bits ----------
  const pct = (n) => (typeof n === "number" ? Math.max(0, Math.min(100, Math.round(n))) : null);
  const bytes = (n) => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)} GB` : n >= 1 << 20 ? `${Math.round(n / (1 << 20))} MB` : `${Math.round(n / 1024)} KB`);
  const dur = (s) => (s >= 86400 ? `${Math.floor(s / 86400)} d ${Math.floor((s % 86400) / 3600)} h` : s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.max(1, Math.floor(s / 60))} min`);
  const since = (iso) => (iso ? dur(Math.max(0, (Date.now() - Date.parse(iso)) / 1000)) : "");
  const MODEL_NAMES = { "claude-opus-5-5": "Opus 5.5", "claude-opus-4-8": "Opus 4.8", "claude-sonnet-5-5": "Sonnet 5.5", "claude-haiku-4-5-20251001": "Haiku 4.5", "claude-fable-5-2": "Fable 5.2" };
  const modelName = (m) => MODEL_NAMES[m] ?? String(m || "").replace(/^claude-/, "").replace(/-(\d)-(\d)$/, " $1.$2");
  const notConnected = (what) => ({ kind: "note", tone: "warn", text: `${what} come from the agent server, and it hasn't reported in yet. Once tools/hq-settings.mjs runs there (pm2 "settings"), this fills in.` });

  // ---------- the sidebar ----------
  // `local` sections live on each device and are drawn by the client itself.
  const NAV = [
    { heading: "Preferences", hidden: true, items: [["general", "General", "gear"], ["appearance", "Appearance", "paint", "local"], ["chat", "Chat", "chat", "local"], ["notifications", "Notifications", "bell", "local"], ["keybindings", "Keybindings", "keyboard", "local"], ["voice", "Voice", "mic"]] },
    { heading: "Agents", items: [["providers", "Providers", "cpu"], ["models", "Models", "sparkle"], ["runs", "Runs", "play"], ["tools", "Tools", "wrench"], ["schedules", "Scheduled tasks", "clock"]] },
    { heading: "Code", items: [["projects", "Projects", "folder"], ["source-control", "Source control", "branch"]] },
    { heading: "Connections", items: [["environments", "Environments", "server"], ["access", "Sharing & access", "lock"], ["secrets", "Secrets", "key"]] },
    { heading: "System", items: [["maintenance", "Maintenance", "tool"], ["about", "About", "info"], ["archive", "Archive", "archive"]] },
  ].map((g) => ({ heading: g.heading, hidden: !!g.hidden, items: g.items.map(([id, title, icon, local]) => ({ id, title, icon, local: local === "local" })) }));

  // ---------- sections ----------
  function general(s) {
    const h = hq();
    const m = ctx.meta();
    return [
      {
        title: "Your HQ",
        rows: [
          { kind: "text", id: "company", label: "Company name", hint: "The name at the top of the sidebar and in the app.", value: h.company ?? "", placeholder: m.company, op: "hq.set", args: { field: "company" }, max: 40 },
          { kind: "text", id: "owner", label: "Your name", hint: "How HQ labels your messages. The agents keep calling you what their prompts say.", value: h.owner ?? "", placeholder: m.owner, op: "hq.set", args: { field: "owner" }, max: 40 },
        ],
      },
      {
        title: "At a glance",
        rows: [
          { kind: "info", label: "Team", value: `${members().filter((x) => x.agent && !x.merged && !x.gone).length} agents` },
          { kind: "info", label: "Active projects", value: String(projects().filter((p) => p.status === "active").length) },
          { kind: "info", label: "Agent server", value: snapFresh(s) ? "Connected" : s ? `Last heard ${since(s.at)} ago` : "Not connected", tone: snapFresh(s) ? "ok" : "warn" },
        ],
      },
    ];
  }

  const ELEVEN_MODELS = ["eleven_flash_v2_5", "eleven_turbo_v2_5", "eleven_multilingual_v2", "eleven_v3", "eleven_v4_turbo", "eleven_v4"];
  const OPENAI_TTS = ["gpt-4o-mini-tts", "tts-1", "tts-1-hd"];
  function voice(s) {
    const h = hq();
    const v = read(VOICE, null);
    const names = new Set(secretNames());
    const hasEleven = names.has("ELEVENLABS_API_KEY"), hasOpenai = names.has("OPENAI_API_KEY");
    const keyNote = (has, name) => (has ? `Uses the agents' ${name} key.` : `Needs ${name} in Secrets.`);
    const speakEngine = h.speak.engine || "device";
    const cards = [
      {
        title: "Speak Message",
        note: "Reads a message aloud from its menu. With ElevenLabs or OpenAI each agent speaks in their own meeting-room voice.",
        rows: [
          {
            kind: "select",
            id: "speak.engine",
            label: "Engine",
            value: speakEngine,
            options: [
              { value: "device", label: "This device", hint: "Free, works offline, one voice for everyone." },
              { value: "elevenlabs", label: "ElevenLabs", hint: keyNote(hasEleven, "ELEVENLABS_API_KEY"), off: !hasEleven },
              { value: "openai", label: "OpenAI", hint: keyNote(hasOpenai, "OPENAI_API_KEY"), off: !hasOpenai },
            ],
            op: "hq.set",
            args: { field: "speak.engine" },
          },
          speakEngine === "elevenlabs" ? { kind: "select", id: "speak.model", label: "ElevenLabs model", hint: "Flash is fastest and cheapest; v3 and v4 sound most human.", value: h.speak.model || "eleven_flash_v2_5", options: ELEVEN_MODELS.map((x) => ({ value: x, label: x.replace(/^eleven_/, "").replaceAll("_", " ") })), op: "hq.set", args: { field: "speak.model" } } : null,
          speakEngine === "openai" ? { kind: "select", id: "speak.openaiModel", label: "OpenAI model", value: h.speak.openaiModel || "gpt-4o-mini-tts", options: OPENAI_TTS.map((x) => ({ value: x, label: x })), op: "hq.set", args: { field: "speak.openaiModel" } } : null,
          { kind: "number", id: "speak.rate", label: "Speed", value: h.speak.rate ?? 1, min: 0.7, max: 1.5, step: 0.05, unit: "×", def: 1, op: "hq.set", args: { field: "speak.rate" } },
          { kind: "button", label: "Hear a sample", hint: "Plays a line in the CEO's voice with the engine above.", button: "Play", client: "speak-sample" },
        ].filter(Boolean),
      },
      {
        title: "Voice typing",
        note: "The microphone in the message box. Your words are turned into text you can edit before sending.",
        rows: [
          {
            kind: "select",
            id: "dictation.engine",
            label: "Engine",
            value: h.dictation.engine || "device",
            options: [
              { value: "device", label: "This device", hint: "The browser's or the keyboard's own dictation." },
              { value: "elevenlabs", label: "ElevenLabs Scribe", hint: keyNote(hasEleven, "ELEVENLABS_API_KEY"), off: !hasEleven },
              { value: "openai", label: "OpenAI", hint: keyNote(hasOpenai, "OPENAI_API_KEY"), off: !hasOpenai },
            ],
            op: "hq.set",
            args: { field: "dictation.engine" },
          },
          { kind: "select", id: "dictation.lang", label: "Language", value: h.dictation.lang || "auto", options: [{ value: "auto", label: "Detect" }, { value: "id", label: "Indonesian" }, { value: "en", label: "English" }], op: "hq.set", args: { field: "dictation.lang" } },
        ],
      },
    ];
    if (!v) return [...cards, { kind: "note", text: "The meeting room and voice notes are set in the agent server's layouts/voice.json, which isn't there." }];
    const order = Array.isArray(v.sttOrder) && v.sttOrder.length ? v.sttOrder : ["elevenlabs", "qwen", "openai"];
    const STT = { elevenlabs: "ElevenLabs Scribe", qwen: "Qwen ASR", openai: "OpenAI" };
    const STT_KEY = { elevenlabs: "ELEVENLABS_API_KEY", qwen: "QWEN_API_KEY", openai: "OPENAI_API_KEY" };
    cards.push({
      title: "Voice notes",
      note: "When you send the agents a voice note, they try these in order until one gives text.",
      rows: [
        {
          kind: "order",
          id: "sttOrder",
          label: "Transcribe with",
          items: [...order, ...Object.keys(STT).filter((k) => !order.includes(k))].map((k) => ({ value: k, label: STT[k], on: order.includes(k), hint: names.has(STT_KEY[k]) ? "" : `No ${STT_KEY[k]}` })),
          op: "voice.set",
          args: { field: "sttOrder" },
          agents: true,
        },
      ],
    });
    const team = members().filter((m) => (v.voices && m.key in v.voices) || (v.openai?.voices && m.key in v.openai.voices));
    const provider = v.provider || v.ttsProvider || "elevenlabs";
    cards.push({
      title: "Meeting room",
      note: "The voice channel where you talk to the team in Discord. Saving restarts it, so an ongoing meeting drops.",
      rows: [
        { kind: "select", id: "provider", label: "Voice engine", value: provider, options: [{ value: "elevenlabs", label: "ElevenLabs", hint: keyNote(hasEleven, "ELEVENLABS_API_KEY") }, { value: "openai", label: "OpenAI Realtime", hint: keyNote(hasOpenai, "OPENAI_API_KEY") }], op: "voice.set", args: { field: "provider" }, agents: true },
        provider === "elevenlabs" ? { kind: "select", id: "ttsModel", label: "Voice model", value: v.ttsModel || "eleven_v4", options: [...new Set([v.ttsModel, ...ELEVEN_MODELS].filter(Boolean))].map((x) => ({ value: x, label: x.replace(/^eleven_/, "").replaceAll("_", " ") })), op: "voice.set", args: { field: "ttsModel" }, agents: true } : null,
        provider === "elevenlabs" ? { kind: "number", id: "tempo", label: "Tempo", hint: "Speeds speech up without raising the pitch.", value: v.tempo ?? 1, min: 0.8, max: 1.6, step: 0.05, unit: "×", def: 1, op: "voice.set", args: { field: "tempo" }, agents: true } : null,
        provider === "openai" ? { kind: "select", id: "openai.ttsModel", label: "Voice model", value: v.openai?.ttsModel || "gpt-4o-mini-tts", options: [...new Set([v.openai?.ttsModel, ...OPENAI_TTS].filter(Boolean))].map((x) => ({ value: x, label: x })), op: "voice.set", args: { field: "openai.ttsModel" }, agents: true } : null,
        provider === "openai" ? { kind: "number", id: "openai.speed", label: "Speed", value: v.openai?.speed ?? 1, min: 0.5, max: 2, step: 0.05, unit: "×", def: 1, op: "voice.set", args: { field: "openai.speed" }, agents: true } : null,
        provider === "openai" ? { kind: "text", id: "openai.instructions", label: "How they speak", value: v.openai?.instructions ?? "", multiline: true, max: 2000, op: "voice.set", args: { field: "openai.instructions" }, agents: true } : null,
        { kind: "number", id: "silenceMs", label: "Pause before they answer", hint: "How long you're quiet before your turn ends.", value: v.silenceMs ?? 1000, min: 300, max: 3000, step: 100, unit: "ms", def: 1000, op: "voice.set", args: { field: "silenceMs" }, agents: true },
        { kind: "select", id: "sttLanguage", label: "Your language", value: v.sttLanguage || "id", options: [{ value: "id", label: "Indonesian" }, { value: "en", label: "English" }], op: "voice.set", args: { field: "sttLanguage" }, agents: true },
        { kind: "text", id: "sttKeyterms", label: "Words to hear right", hint: "Names and terms the transcriber should expect, separated by commas.", value: (v.sttKeyterms || []).join(", "), multiline: true, max: 4000, list: true, op: "voice.set", args: { field: "sttKeyterms" }, agents: true },
      ].filter(Boolean),
    });
    const voices = provider === "openai" ? v.openai?.voices || {} : v.voices || {};
    cards.push({
      title: "Voices",
      note: provider === "openai" ? "OpenAI voice per member, also used by Speak Message with OpenAI." : "ElevenLabs voice per member, also used by Speak Message with ElevenLabs. Pick from your ElevenLabs library.",
      rows: team.map((m) => ({
        kind: "voice",
        id: `voice.${m.key}`,
        avatar: m.key,
        label: m.name,
        hint: provider === "openai" ? "" : v._voiceNames?.[m.key]?.replace(/\s*\(.*\)$/, "") || "",
        value: voices[m.key] || "",
        engine: provider,
        options: provider === "openai" ? ["alloy", "ash", "ballad", "cedar", "coral", "echo", "fable", "marin", "nova", "onyx", "sage", "shimmer", "verse"].map((x) => ({ value: x, label: x[0].toUpperCase() + x.slice(1) })) : null,
        op: "voice.set",
        args: { field: `${provider === "openai" ? "openai.voices" : "voices"}.${m.key}` },
        agents: true,
      })),
    });
    return cards;
  }

  function providers(s) {
    const acc = read(ACCOUNT, {}) || {};
    const a = s?.accounts;
    const names = new Set(secretNames());
    const cards = [];
    if (a) {
      const resets = (w) => (w?.resets_at ? new Date(w.resets_at * 1000).toISOString() : null);
      cards.push({
        title: "Claude Code",
        note: "Every agent and the Manager run on Claude Code. When the account in use nears its limit, the next one in this order takes over.",
        rows: [
          { kind: "order", id: "accounts", label: "Switch order", hint: "Accounts that are off are never picked on their own.", items: a.order.concat(a.keys.filter((k) => !a.order.includes(k))).map((k) => ({ value: k, label: a.labels[k] || `Account ${k}`, on: a.order.includes(k), hint: a.ready[k] ? "" : "No login" })), op: "account.order", args: {}, agents: true },
          ...a.keys.map((k) => {
            const u = acc[k] || {};
            const five = pct(u.five?.used_percentage), week = pct(u.week?.used_percentage);
            const hot = Math.max(five ?? 0, week ?? 0);
            const active = acc.active === k;
            return {
              kind: "item",
              id: `account.${k}`,
              icon: "user",
              label: a.labels[k] || `Account ${k}`,
              badge: active ? "In use" : null,
              status: !a.ready[k] ? "off" : hot >= 98 ? "bad" : hot >= 80 ? "warn" : "ok",
              hint: !a.ready[k] ? (k === "A" ? "Not logged in on the agent server." : `No token yet. Add one with \`claude setup-token\`.`) : u.at ? `Checked ${since(u.at)} ago` : "Not checked yet",
              meters: a.ready[k] && (five != null || week != null) ? [{ label: "5 hours", value: five ?? 0, resets: resets(u.five) }, { label: "Week", value: week ?? 0, resets: resets(u.week) }] : null,
              actions: [
                a.ready[k] && !active ? { label: "Use now", op: "account.use", args: { key: k }, confirm: `Switch every agent to ${a.labels[k] || k}? The Manager restarts.` } : null,
                { label: "Rename", op: "account.label", args: { key: k }, inputs: [{ key: "label", label: "Name", value: a.labels[k] || "", max: 40 }] },
                a.tokens[k] ? { label: a.ready[k] ? "Replace token" : "Add token", op: "secret.set", args: { name: a.tokens[k] }, inputs: [{ key: "value", label: `Token (${a.tokens[k]})`, secret: true, hint: "From `claude setup-token` on any computer signed in to that account." }] } : null,
              ].filter(Boolean),
              agents: true,
            };
          }),
        ],
      });
    } else cards.push(notConnected("Claude accounts"));
    const KEYS = [
      ["OpenAI", "OPENAI_API_KEY", "Voice notes, the meeting room, embeddings for the learning loop"],
      ["ElevenLabs", "ELEVENLABS_API_KEY", "Meeting-room voices, voice notes, Speak Message"],
      ["Qwen", "QWEN_API_KEY", "Voice notes (Qwen ASR)"],
      ["Cohere", "COHERE_API_KEY", "Reranking"],
      ["Context7", "CONTEXT7_API_KEY", "Up-to-date library docs for agents"],
      ["Kimi", "KIMI_FORGE_TOKEN", ""],
      ["Alibaba Model Studio", "ALIBABA_WS_API_KEY", ""],
      ["Anthropic API", "CLAUDE_CODE_API_KEY", "Pay-as-you-go fallback for Claude Code"],
    ].filter(([, k, use]) => use || names.has(k));
    cards.push({
      title: "Other AI services",
      note: "Keys the agents' tools use. They're stored in Secrets on the agent server.",
      rows: KEYS.map(([name, key, use]) => ({
        kind: "item",
        id: `key.${key}`,
        icon: "key",
        label: name,
        hint: [use, key].filter(Boolean).join(" · "),
        status: names.has(key) ? "ok" : "off",
        badge: names.has(key) ? null : "Not set",
        actions: [
          { label: names.has(key) ? "Replace key" : "Add key", op: "secret.set", args: { name: key }, inputs: [{ key: "value", label: key, secret: true }] },
          names.has(key) ? { label: "Remove", op: "secret.delete", args: { name: key }, danger: true, confirm: `Remove ${key}? Tools that use it stop working.` } : null,
        ].filter(Boolean),
        agents: true,
      })),
    });
    if (s?.versions)
      cards.push({
        title: "Command-line tools",
        rows: [
          { kind: "info", label: "Claude Code", value: s.versions.claude || "Not found", tone: s.versions.claude ? null : "bad", mono: true },
          { kind: "info", label: "Codex", value: s.versions.codex || "Not installed", mono: !!s.versions.codex, hint: "Installed for you; the agents don't run on it." },
        ],
      });
    return cards;
  }

  function models(s) {
    if (!s) return [notConnected("Models")];
    const allowed = s.models || [];
    const rt = { ...s.runtime.defaults, ...s.runtime.set };
    const opts = (def) => [{ value: "", label: `Default (${modelName(def)})` }, ...allowed.map((m) => ({ value: m, label: modelName(m) }))];
    const team = members().filter((m) => m.agent && !m.merged && !m.gone);
    return [
      {
        title: "Defaults",
        note: "Changing these restarts the agent daemon. Runs at work keep going.",
        rows: [
          { kind: "select", id: "defaultModel", label: "Default model", hint: "Board tasks and your messages.", value: s.runtime.set.defaultModel || "", options: opts(s.runtime.defaults.defaultModel), op: "runtime.set", args: { field: "defaultModel" }, empty: null, agents: true },
          { kind: "select", id: "lightModel", label: "Light runs", hint: "Routine messages between agents, with no task behind them.", value: s.runtime.set.lightModel || "", options: opts(s.runtime.defaults.lightModel), op: "runtime.set", args: { field: "lightModel" }, empty: null, agents: true },
        ],
      },
      {
        title: "Per member",
        note: `Who runs on what for their own work. Default means ${modelName(rt.defaultModel)}.`,
        rows: team.map((m) => ({ kind: "select", id: `member.${m.key}`, avatar: m.key, label: m.name, value: m.model || "", options: opts(rt.defaultModel), op: "model.member", args: { key: m.key }, valueKey: "model", empty: null, agents: true })),
      },
      {
        title: "Per project",
        note: "A project's model wins over the member's. The rest are in Projects.",
        rows: [{ kind: "link", label: "Set models per project", to: "projects" }],
      },
    ];
  }

  function runs(s) {
    if (!s) return [notConnected("Run settings")];
    const d = s.runtime.defaults, set = s.runtime.set;
    const num = (field, label, hint, min, max, unit) => ({ kind: "number", id: field, label, hint, value: set[field] ?? d[field], def: d[field], min, max, step: 1, unit, op: "runtime.set", args: { field }, agents: true });
    return [
      {
        title: "Brakes",
        rows: [
          { kind: "toggle", id: "paused", label: "Pause new runs", hint: "Emergency brake. Runs at work finish; nothing new starts until you turn this off.", value: !!s.paused, op: s.paused ? "runs.resume" : "runs.pause", args: {}, danger: true, agents: true },
          { kind: "toggle", id: "contentPaused", label: "Pause automatic content", hint: "Holds daily content runs. Your own messages still get answered.", value: !!s.contentPaused, op: s.contentPaused ? "content.resume" : "content.pause", args: {}, agents: true },
        ],
      },
      {
        title: "Limits",
        note: "Saving restarts the agent daemon. Runs at work keep going.",
        rows: [
          num("maxParallel", "Runs at once", "The most agents working at the same time. Memory decides below this.", 1, 10, ""),
          num("runTimeoutMin", "Longest run", "A run is stopped after this.", 10, 240, "min"),
          num("maxLoad", "Busy server", "New runs wait while the 1-minute load average is above this.", 2, 64, ""),
          num("minFreeMb", "Memory to keep free", "New runs wait while less than this is left.", 256, 8192, "MB"),
          num("taskWakes", "Wake-ups per loose task", "Stops a task that keeps going in circles.", 1, 200, ""),
          num("projectWakes", "Wake-ups per project", "", 10, 1000, ""),
        ],
      },
    ];
  }

  function tools(s) {
    if (!s?.tools) return [notConnected("Tools")];
    const svc = new Map((s.services || []).map((x) => [x.name, x]));
    return [
      {
        title: "MCP servers",
        note: "Tools the agents can call. Set on the agent server in ~/.claude.json and the workspace's .mcp.json.",
        rows: s.tools.mcp.length ? s.tools.mcp.map((m) => ({ kind: "item", icon: "plug", label: m.name, hint: [m.type.toUpperCase(), m.where, m.from].filter(Boolean).join(" · "), status: m.off ? "off" : "ok", badge: m.off ? "Off" : null })) : [{ kind: "info", label: "None", value: "" }],
      },
      {
        title: "Skills",
        note: "Know-how the agents load when a task calls for it. Agents also write their own after hard tasks.",
        search: true,
        rows: s.tools.skills.map((k) => ({ kind: "item", icon: "book", label: k.name, hint: k.about, sub: k.from })),
      },
      {
        title: "Browser",
        note: "Agents test web pages in a remote browser.",
        rows: ["BROWSERLESS_WS", "BROWSERLESS_TOKEN", "WEBKIT_WS"].filter((k) => secretNames().includes(k)).map((k) => ({ kind: "info", label: k, value: "Set", tone: "ok", mono: true })),
      },
      svc.size ? null : null,
    ].filter((c) => c && c.rows.length);
  }

  function schedules(s) {
    if (!s?.services) return [notConnected("Background services")];
    const noStop = new Set(s.noStop || []);
    const TONE = { online: "ok", launching: "warn", stopping: "warn", stopped: "off", errored: "bad" };
    return [
      {
        title: "Background services",
        note: "Always-on jobs on the agent server. A crashed one comes back by itself within seconds.",
        rows: s.services.map((x) => ({
          kind: "item",
          id: `svc.${x.name}`,
          icon: "clock",
          label: x.name,
          mono: true,
          hint: [x.about, x.status === "online" && x.since ? `up ${since(x.since)}` : x.status, x.restarts ? `${x.restarts} restart${x.restarts === 1 ? "" : "s"}` : null, x.mem ? bytes(x.mem) : null].filter(Boolean).join(" · "),
          status: TONE[x.status] ?? "warn",
          actions: [
            x.status === "online" ? { label: "Restart", op: "service.restart", args: { name: x.name } } : { label: "Start", op: "service.start", args: { name: x.name } },
            x.status === "online" && !noStop.has(x.name) ? { label: "Stop", op: "service.stop", args: { name: x.name }, danger: true, confirm: `Stop ${x.name}? It stays off until you start it again.` } : null,
          ].filter(Boolean),
          agents: true,
        })),
      },
      {
        title: "Manager",
        rows: [{ kind: "button", label: "Restart the Manager", hint: "Reloads secrets and tools. It catches up on messages that came in meanwhile.", button: "Restart", op: "manager.restart", args: {}, confirm: "Restart the Manager now?", agents: true }],
      },
    ];
  }

  function projectsSection(s) {
    const pm = read(PROJECT_MODELS, {}) || {};
    const allowed = s?.models || [];
    const list = projects().filter((p) => p.status === "active");
    const done = (p) => `${p.counts.done || 0}/${Object.values(p.counts).reduce((a, b) => a + b, 0)} done`;
    return [
      {
        title: "Active projects",
        note: allowed.length ? "Pick a model for everyone working in a project. Default follows each member." : "Models need the agent server.",
        rows: list.map((p) =>
          allowed.length
            ? { kind: "select", id: `project.${p.slug}`, icon: "hash", label: p.slug, hint: `${p.name} · ${done(p)}${p.counts.blocked ? ` · ${p.counts.blocked} blocked` : ""}`, value: pm[p.slug] || "", options: [{ value: "", label: "Default" }, ...allowed.map((m) => ({ value: m, label: modelName(m) }))], op: "model.project", args: { slug: p.slug }, valueKey: "model", empty: null, agents: true, to: `p/${p.slug}` }
            : { kind: "item", icon: "hash", label: p.slug, hint: `${p.name} · ${done(p)}`, to: `p/${p.slug}` },
        ),
      },
      { title: "Paused and closed", rows: [{ kind: "link", label: `${projects().filter((p) => p.status !== "active").length} more in Archive`, to: "archive" }] },
    ];
  }

  function sourceControl(s) {
    const names = new Set(secretNames());
    if (!s?.github) return [notConnected("GitHub")];
    return [
      {
        title: "GitHub",
        note: "Agents open repositories, push branches and merge pull requests with this account.",
        rows: [
          { kind: "info", label: "Account", value: s.github.account ? `@${s.github.account}` : "Not signed in", tone: s.github.ok ? "ok" : "bad" },
          s.github.scopes ? { kind: "info", label: "Access", value: s.github.scopes, mono: true } : null,
          { kind: "info", label: "Command-line tool", value: s.versions?.gh || "Not found", mono: true },
        ].filter(Boolean),
      },
      {
        title: "Deploy and package tokens",
        rows: [
          ["Vercel", "VERCEL_TOKEN"],
          ["npm", "NPM_TOKEN"],
          ["Expo", "EXPO_TOKEN"],
          ["Cloudflare", "CLOUDFLARE_API_TOKEN"],
          ["Figma", "FIGMA_TOKEN"],
        ].map(([name, key]) => ({
          kind: "item",
          icon: "key",
          label: name,
          hint: key,
          status: names.has(key) ? "ok" : "off",
          badge: names.has(key) ? null : "Not set",
          actions: [{ label: names.has(key) ? "Replace" : "Add", op: "secret.set", args: { name: key }, inputs: [{ key: "value", label: key, secret: true }] }],
          agents: true,
        })),
      },
    ];
  }

  function environments(s) {
    const b = bridgeStatus();
    const cards = [];
    if (s?.host) {
      const h = s.host;
      const svc = new Map((s.services || []).map((x) => [x.name, x]));
      cards.push({
        title: "Agent server",
        note: "Where the agents, the Manager and their tools run.",
        rows: [
          { kind: "meter", label: "Memory", value: pct((h.memUsed / h.memLimit) * 100), text: `${bytes(h.memUsed)} of ${bytes(h.memLimit)}` },
          { kind: "meter", label: "Disk", value: pct((h.diskUsed / h.diskTotal) * 100), text: `${bytes(h.diskUsed)} of ${bytes(h.diskTotal)}` },
          { kind: "meter", label: "Load", value: pct((h.load[0] / h.cpus) * 100), text: `${h.load[0]} on ${h.cpus} cores` },
          { kind: "info", label: "Up for", value: dur(h.uptime) },
          { kind: "info", label: "Last report", value: snapFresh(s) ? "Just now" : `${since(s.at)} ago`, tone: snapFresh(s) ? "ok" : "warn" },
        ],
      });
      cards.push({
        title: "Servers",
        note: "Dokploy servers the agents deploy to, and the bridge that gives them its tools.",
        button: { label: "Check now", op: "servers.check", args: {}, agents: true },
        rows: (s.servers || []).map((x) => {
          const m = svc.get(x.mcp);
          return {
            kind: "item",
            icon: "server",
            label: x.name,
            hint: [x.host, x.ok ? `${x.ms} ms` : x.error || `HTTP ${x.code}`, m ? `tools ${m.status === "online" ? "on" : m.status}` : null].filter(Boolean).join(" · "),
            status: x.ok ? (m && m.status !== "online" ? "warn" : "ok") : "bad",
            href: x.host ? `https://${x.host}` : null,
          };
        }),
      });
    } else cards.push(notConnected("The agent server's numbers"));
    cards.push({
      title: "HQ",
      note: "This web app and the iPhone app's server.",
      rows: [
        { kind: "info", label: "Chat bridge", value: b.ok ? "Connected" : b.reason === "outbox" ? "Can't write to the outbox" : "Not answering", tone: b.ok ? "ok" : "bad", hint: b.ok ? "Your messages reach the agents." : "Messages you send wait until it's back." },
        { kind: "info", label: "Running since", value: `${since(STARTED)}` },
      ],
    });
    return cards;
  }

  function access(req) {
    const me = auth.current(req);
    const list = auth.sessions();
    return [
      {
        title: "Password",
        rows: [
          { kind: "button", label: "Change password", hint: auth.custom() ? "Set in HQ. Other devices are signed out when it changes." : "Set by HQ_PASSWORD on the server until you change it here.", button: "Change", op: "hq.password", inputs: [{ key: "current", label: "Current password", secret: true }, { key: "next", label: "New password", secret: true, hint: "At least 12 characters." }] },
        ],
      },
      {
        title: "Signed-in devices",
        note: "Each sign-in lasts 7 days.",
        button: list.length > 1 ? { label: "Sign out all others", op: "hq.signout-others", args: {}, confirm: "Sign out every other device?" } : null,
        rows: list.map((x) => ({
          kind: "item",
          icon: /iPhone|iPad|app/i.test(x.device) ? "phone" : "monitor",
          label: x.device,
          badge: x.id === me ? "This device" : null,
          hint: `Signed in ${since(x.at)} ago · active ${x.seen && Date.now() - Date.parse(x.seen) < 120_000 ? "now" : `${since(x.seen)} ago`}${x.ip ? ` · ${x.ip}` : ""}`,
          status: "ok",
          actions: x.id === me ? [] : [{ label: "Sign out", op: "hq.session.revoke", args: { id: x.id }, danger: true }],
        })),
      },
    ];
  }

  function secrets(s) {
    const names = secretNames().sort();
    const groups = new Map();
    const head = (n) => n.split("_")[0];
    const count = new Map();
    for (const n of names) count.set(head(n), (count.get(head(n)) || 0) + 1);
    for (const n of names) {
      const g = count.get(head(n)) > 1 ? head(n) : "Other";
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(n);
    }
    const sorted = [...groups].sort(([a], [b]) => (a === "Other") - (b === "Other") || a.localeCompare(b));
    return [
      {
        title: null,
        note: `Environment variables every agent and tool gets. Values stay on the agent server: HQ only ever sees names, and nobody can read a value back here.${s?.secretsAt ? ` Last changed ${since(s.secretsAt)} ago.` : ""}`,
        button: { label: "Add secret", op: "secret.set", args: {}, inputs: [{ key: "name", label: "Name", hint: "Capital letters, digits and _, like STRIPE_API_KEY.", pattern: "^[A-Z][A-Z0-9_]{1,63}$" }, { key: "value", label: "Value", secret: true }], agents: true },
        search: true,
        rows: [],
      },
      ...sorted.map(([g, list]) => ({
        title: g === "Other" ? "Other" : g,
        count: list.length,
        rows: list.map((n) => ({
          kind: "item",
          icon: "key",
          label: n,
          mono: true,
          actions: [
            { label: "Replace", op: "secret.set", args: { name: n }, inputs: [{ key: "value", label: n, secret: true }] },
            { label: "Delete", op: "secret.delete", args: { name: n }, danger: true, confirm: `Delete ${n}? Tools that use it stop working. A backup is kept on the server.` },
          ],
          agents: true,
        })),
      })),
    ];
  }

  function maintenance(s) {
    const jobs = jobsView(s);
    const OPS = {
      "secret.set": "Saved secret",
      "secret.delete": "Deleted secret",
      "account.use": "Switched account",
      "account.order": "Account order",
      "account.label": "Renamed account",
      "model.member": "Member model",
      "model.project": "Project model",
      "runtime.set": "Run limit",
      "runs.pause": "Paused runs",
      "runs.resume": "Resumed runs",
      "content.pause": "Paused content",
      "content.resume": "Resumed content",
      "voice.set": "Voice",
      "service.restart": "Restarted",
      "service.stop": "Stopped",
      "service.start": "Started",
      "manager.restart": "Restarted the Manager",
      "servers.check": "Checked servers",
    };
    return [
      {
        title: "Quick fixes",
        rows: [
          { kind: "button", label: "Restart the Manager", hint: "When the Manager stops answering in #commands.", button: "Restart", op: "manager.restart", args: {}, confirm: "Restart the Manager now?", agents: true, off: !s },
          { kind: "button", label: "Restart the agent daemon", hint: "When nothing starts though work is queued. Runs at work keep going.", button: "Restart", op: "service.restart", args: { name: "agents" }, agents: true, off: !s },
          { kind: "button", label: "Restart the chat bridge", hint: "When your messages stay at Sending….", button: "Restart", op: "service.restart", args: { name: "webchat" }, agents: true, off: !s },
          { kind: "link", label: "Pause all runs", to: "runs" },
        ],
      },
      {
        title: "Recent changes",
        note: "What you changed from Settings and how the agent server answered.",
        rows: [
          ...jobs.pending.map((j) => ({ kind: "item", icon: "clock", label: OPS[j.op] || j.op, hint: `${j.target ? `${j.target} · ` : ""}${j.slow ? "Waiting for the agent server…" : "Applying…"}`, status: "warn" })),
          ...jobs.done
            .slice()
            .reverse()
            .map((j) => ({ kind: "item", icon: j.ok ? "check" : "x", label: OPS[j.op] || j.op, hint: `${j.target ? `${j.target} · ` : ""}${j.ok ? j.message : j.error} · ${since(j.at)} ago`, status: j.ok ? "ok" : "bad" })),
        ],
      },
    ].filter((c) => c.rows.length);
  }

  function about(s) {
    const m = ctx.meta();
    return [
      {
        title: m.brand,
        rows: [
          { kind: "info", label: "HQ server", value: `Bun ${Bun.version}`, mono: true },
          { kind: "info", label: "Deployed", value: `${since(STARTED)} ago` },
          { kind: "client", label: "This app" },
        ],
      },
      s?.versions
        ? {
            title: "Agent server",
            rows: [
              ["Claude Code", s.versions.claude],
              ["Codex", s.versions.codex],
              ["Bun", s.versions.bun],
              ["Node.js", s.versions.node],
              ["GitHub CLI", s.versions.gh],
            ]
              .filter(([, v]) => v)
              .map(([label, value]) => ({ kind: "info", label, value, mono: true })),
          }
        : null,
      {
        title: "Open source",
        rows: [
          { kind: "info", label: "Open Peeps avatars", value: "Pablo Stanley, CC0, drawn with DiceBear (MIT)" },
          { kind: "info", label: "Icons", value: "Lucide (ISC) on the web, SF Symbols on iPhone" },
          { kind: "info", label: "Typeface", value: "DM Sans (OFL)" },
        ],
      },
    ].filter(Boolean);
  }

  function archive() {
    const list = projects().filter((p) => p.status !== "active");
    const by = (st) => list.filter((p) => (st === "paused" ? p.status === "paused" : p.status !== "paused"));
    const row = (p) => ({ kind: "item", icon: "hash", label: p.slug, hint: `${p.name} · ${p.counts.done || 0}/${Object.values(p.counts).reduce((a, b) => a + b, 0)} done`, status: "off", badge: p.status === "paused" ? "Paused" : "Closed", to: `p/${p.slug}` });
    return [
      { title: "Paused", rows: by("paused").map(row) },
      { title: "Closed", note: "Read-only. Their chat, tasks and work logs stay here.", rows: by("closed").map(row) },
    ].filter((c) => c.rows.length);
  }

  function build(req) {
    const s = snap();
    const sections = {
      general: general(s),
      voice: voice(s),
      providers: providers(s),
      models: models(s),
      runs: runs(s),
      tools: tools(s),
      schedules: schedules(s),
      projects: projectsSection(s),
      "source-control": sourceControl(s),
      environments: environments(s),
      access: access(req),
      secrets: secrets(s),
      maintenance: maintenance(s),
      about: about(s),
      archive: archive(),
    };
    return { nav: NAV, sections, agent: { connected: snapFresh(s), at: s?.at ?? null }, jobs: jobsView(s), hq: { speak: hq().speak.engine || "device", dictation: hq().dictation.engine || "device" } };
  }

  // ---------- HQ's own settings ----------
  const HQ_FIELDS = {
    company: (v) => typeof v === "string" && v.length <= 40,
    owner: (v) => typeof v === "string" && v.length <= 40,
    "speak.engine": (v) => ["device", "elevenlabs", "openai"].includes(v),
    "speak.model": (v) => /^eleven_[a-z0-9_]{1,40}$/.test(v),
    "speak.openaiModel": (v) => /^(gpt-[a-z0-9.-]{1,40}|tts-1(-hd)?)$/.test(v),
    "speak.rate": (v) => typeof v === "number" && v >= 0.7 && v <= 1.5,
    "dictation.engine": (v) => ["device", "elevenlabs", "openai"].includes(v),
    "dictation.lang": (v) => ["auto", "id", "en"].includes(v),
  };
  function setHq(field, value) {
    if (!HQ_FIELDS[field] || (value !== null && !HQ_FIELDS[field](value))) throw new Error("That value doesn't fit.");
    const h = hq();
    const [a, b] = field.split(".");
    if (b) {
      h[a] = { ...(h[a] || {}) };
      if (value === null) delete h[a][b];
      else h[a][b] = value;
    } else if (value === null || value === "") delete h[a];
    else h[a] = value.trim();
    saveHq(h);
  }
  const overrides = () => {
    const h = hq();
    return { company: h.company || null, owner: h.owner || null };
  };

  // ---------- agent ops HQ accepts (the agent server checks them again) ----------
  const AGENT_OPS = new Set(["secret.set", "secret.delete", "account.use", "account.order", "account.label", "model.member", "model.project", "runtime.set", "runs.pause", "runs.resume", "content.pause", "content.resume", "voice.set", "service.restart", "service.stop", "service.start", "manager.restart", "servers.check"]);
  const SECRET_NAME = /^[A-Z][A-Z0-9_]{1,63}$/;
  function checkAgentArgs(op, a) {
    if (typeof a !== "object" || !a || Array.isArray(a)) return "Bad request.";
    if (JSON.stringify(a).length > 20_000) return "That's too long.";
    if (op === "secret.set" || op === "secret.delete") {
      if (!SECRET_NAME.test(a.name || "")) return "Names use capital letters, digits and _, like STRIPE_API_KEY.";
      if (op === "secret.set" && (typeof a.value !== "string" || !a.value.trim() || /[\n\r\0]/.test(a.value) || a.value.length > 16384)) return "The value must be one line, up to 16 KB.";
    }
    return null;
  }

  // ---------- Speak and voice typing ----------
  const voiceCfg = () => read(VOICE, {}) || {};
  const speakCache = new Map(); // hash → { buf, type }
  let speakCount = { hour: 0, n: 0 };
  const plain = (t) =>
    String(t || "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/[*_~>#|]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 2500);
  async function speak(body) {
    const h = hq();
    const engine = h.speak.engine || "device";
    if (engine === "device") return json({ error: "Speak uses this device's voice." }, 409);
    const text = plain(body?.text);
    if (!text) return json({ error: "Nothing to read." }, 400);
    const who = /^[a-z0-9-]{1,40}$/.test(body?.who || "") ? body.who : "ceo";
    const hour = Math.floor(Date.now() / 3_600_000);
    if (speakCount.hour !== hour) speakCount = { hour, n: 0 };
    if (speakCount.n >= 120) return json({ error: "Speak is limited to 120 messages an hour." }, 429);
    const v = voiceCfg();
    const rate = h.speak.rate ?? 1;
    let req;
    if (engine === "elevenlabs") {
      const key = secretValue("ELEVENLABS_API_KEY");
      if (!key) return json({ error: "ELEVENLABS_API_KEY isn't in Secrets." }, 409);
      const voiceId = v.voices?.[who] || v.voices?.ceo || Object.values(v.voices || {})[0] || "21m00Tcm4TlvDq8ikWAM";
      const model = h.speak.model || "eleven_flash_v2_5";
      req = [`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_64`, { method: "POST", headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" }, body: JSON.stringify({ text, model_id: model, voice_settings: { speed: Math.max(0.7, Math.min(1.2, rate)) } }) }];
    } else {
      const key = secretValue("OPENAI_API_KEY");
      if (!key) return json({ error: "OPENAI_API_KEY isn't in Secrets." }, 409);
      const model = h.speak.openaiModel || "gpt-4o-mini-tts";
      req = ["https://api.openai.com/v1/audio/speech", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ model, voice: v.openai?.voices?.[who] || "alloy", input: text, speed: rate, response_format: "mp3", ...(model.startsWith("gpt-") && v.openai?.instructions ? { instructions: v.openai.instructions } : {}) }) }];
    }
    const id = createHash("sha256").update(JSON.stringify([engine, who, text, rate, h.speak.model, h.speak.openaiModel])).digest("hex");
    let hit = speakCache.get(id);
    if (!hit) {
      const r = await fetch(req[0], { ...req[1], signal: AbortSignal.timeout(45_000) }).catch(() => null);
      if (!r || !r.ok) {
        const why = r ? await r.text().catch(() => "") : "";
        const quota = /quota|credit|exceed/i.test(why);
        return json({ error: !r ? `${engine === "elevenlabs" ? "ElevenLabs" : "OpenAI"} didn't answer.` : quota ? "The voice service is out of credit." : r.status === 401 ? "The voice service refused the key." : `The voice service answered ${r.status}.` }, 502);
      }
      hit = { buf: new Uint8Array(await r.arrayBuffer()), type: "audio/mpeg" };
      speakCache.set(id, hit);
      while (speakCache.size > 40) speakCache.delete(speakCache.keys().next().value);
      speakCount.n++;
    }
    return new Response(hit.buf, { headers: { "Content-Type": hit.type, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
  }

  let dictCount = { hour: 0, n: 0 };
  async function transcribe(req) {
    const h = hq();
    const engine = h.dictation.engine || "device";
    if (engine === "device") return json({ error: "Voice typing uses this device." }, 409);
    const hour = Math.floor(Date.now() / 3_600_000);
    if (dictCount.hour !== hour) dictCount = { hour, n: 0 };
    if (dictCount.n >= 200) return json({ error: "Voice typing is limited to 200 clips an hour." }, 429);
    const form = await req.formData().catch(() => null);
    const file = form?.get("audio");
    if (!file || typeof file === "string" || !file.size) return json({ error: "No sound came through." }, 400);
    if (file.size > 20 * 1024 * 1024) return json({ error: "Keep a clip under 20 MB." }, 413);
    const lang = h.dictation.lang && h.dictation.lang !== "auto" ? h.dictation.lang : null;
    const v = voiceCfg();
    const out = new FormData();
    let url, headers;
    if (engine === "elevenlabs") {
      const key = secretValue("ELEVENLABS_API_KEY");
      if (!key) return json({ error: "ELEVENLABS_API_KEY isn't in Secrets." }, 409);
      url = "https://api.elevenlabs.io/v1/speech-to-text";
      headers = { "xi-api-key": key };
      out.append("model_id", /^scribe_/.test(v.sttModel || "") ? v.sttModel : "scribe_v1");
      out.append("file", file, file.name || "clip.webm");
      out.append("tag_audio_events", "false");
      if (lang) out.append("language_code", lang);
    } else {
      const key = secretValue("OPENAI_API_KEY");
      if (!key) return json({ error: "OPENAI_API_KEY isn't in Secrets." }, 409);
      url = "https://api.openai.com/v1/audio/transcriptions";
      headers = { Authorization: `Bearer ${key}` };
      out.append("model", v.openai?.sttBatchModel || "gpt-4o-transcribe");
      out.append("file", file, file.name || "clip.webm");
      if (lang) out.append("language", lang);
    }
    const r = await fetch(url, { method: "POST", headers, body: out, signal: AbortSignal.timeout(90_000) }).catch(() => null);
    if (!r || !r.ok) return json({ error: !r ? "The transcriber didn't answer." : r.status === 401 ? "The transcriber refused the key." : `The transcriber answered ${r.status}.` }, 502);
    const j = await r.json().catch(() => ({}));
    dictCount.n++;
    return json({ text: String(j.text || "").trim() });
  }

  // ElevenLabs voice library for the voice pickers, cached for ten minutes.
  let voiceList = { at: 0, list: null };
  async function voices() {
    const key = secretValue("ELEVENLABS_API_KEY");
    if (!key) return json({ voices: [], error: "ELEVENLABS_API_KEY isn't in Secrets." });
    if (Date.now() - voiceList.at > 600_000 || !voiceList.list) {
      const r = await fetch("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": key }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
      if (!r?.ok) return json({ voices: voiceList.list || [], error: "ElevenLabs didn't send its voices." });
      const j = await r.json().catch(() => ({}));
      voiceList = { at: Date.now(), list: (j.voices || []).map((x) => ({ id: x.voice_id, name: x.name, about: [x.labels?.gender, x.labels?.accent, x.labels?.age].filter(Boolean).join(", "), preview: x.preview_url || null })).sort((a, b) => a.name.localeCompare(b.name)) };
    }
    return json({ voices: voiceList.list });
  }

  // ---------- http ----------
  async function handle(req, url, sameOrigin) {
    const path = url.pathname;
    if (path === "/api/settings" && req.method === "GET") {
      const data = build(req);
      const v = createHash("sha1").update(JSON.stringify(data)).digest("hex").slice(0, 16);
      if (url.searchParams.get("v") === v) return json({ v, same: true });
      return json({ v, data });
    }
    if (path === "/api/settings/voices" && req.method === "GET") return voices();
    if (!sameOrigin(req, url) && req.method !== "GET") return json({ error: "Invalid origin." }, 403);
    if (path === "/api/speak" && req.method === "POST") return speak(await req.json().catch(() => ({})));
    if (path === "/api/transcribe" && req.method === "POST") return transcribe(req);
    if (path !== "/api/settings" || req.method !== "POST") return null;

    const body = await req.json().catch(() => null);
    const op = String(body?.op || "");
    const args = body?.args && typeof body.args === "object" ? body.args : {};
    try {
      if (op === "hq.set") {
        setHq(String(args.field), args.value === "" && args.field !== "company" && args.field !== "owner" ? null : args.value ?? null);
        return json({ ok: true, message: "Saved." });
      }
      if (op === "hq.password") {
        const r = auth.changePassword(req, String(args.current ?? ""), String(args.next ?? ""));
        if (r.error) return json({ error: r.error }, 400);
        return json({ ok: true, message: "Password changed. Other devices are signed out." }, 200, { "Set-Cookie": r.cookie });
      }
      if (op === "hq.signout-others") {
        const n = auth.revokeOthers(req);
        return json({ ok: true, message: n ? `Signed out ${n} other device${n === 1 ? "" : "s"}.` : "No other devices." });
      }
      if (op === "hq.session.revoke") {
        if (auth.current(req) === args.id) return json({ error: "Use Sign out to leave this device." }, 400);
        return json(auth.revoke(String(args.id)) ? { ok: true, message: "Signed out." } : { error: "That device isn't signed in." }, 200);
      }
      if (AGENT_OPS.has(op)) {
        const bad = checkAgentArgs(op, args);
        if (bad) return json({ error: bad }, 400);
        try {
          const id = sendToAgents(op, args);
          return json({ ok: true, job: id, message: snapFresh(snap()) ? "Applying…" : "Sent. The agent server applies it when it's back." });
        } catch {
          return json({ error: "The settings outbox can't be written to." }, 503);
        }
      }
      return json({ error: "Unknown setting." }, 400);
    } catch (e) {
      return json({ error: e.message || "Couldn't save." }, 400);
    }
  }

  const engines = () => {
    const h = hq();
    return { speak: h.speak.engine || "device", dictation: h.dictation.engine || "device" };
  };
  return { handle, overrides, engines };
}

// ---------- password and sessions, kept in STATE_DIR/auth.json ----------
// The first password comes from HQ_PASSWORD. Once it's changed in Settings, a scrypt hash in auth.json takes over.
// Each sign-in is a session with an id, so a device can be listed and signed out on its own.
export function authModule({ STATE, PASSWORD, SESSION_DAYS, SECURE, createHmac }) {
  const FILE = join(STATE, "auth.json");
  let cache = null;
  const load = () => {
    if (cache) return cache;
    try {
      cache = JSON.parse(readFileSync(FILE, "utf8"));
    } catch {
      cache = {};
    }
    cache.sessions ||= {};
    return cache;
  };
  const save = () => {
    const tmp = join(STATE, `.${randomUUID()}.tmp`);
    writeFileSync(tmp, `${JSON.stringify(cache, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, FILE);
  };
  const secret = () => load().hash || PASSWORD;
  const key = () => createHmac("sha256", secret()).update("chatforce-hq-session-v2").digest();
  const sign = (exp, sid) => createHmac("sha256", key()).update(`owner.${exp}.${sid}`).digest("hex");
  // Sessions from before devices were listed: valid until they expire, unless every device was signed out since.
  const legacyKey = () => createHmac("sha256", PASSWORD).update("chatforce-hq-session-v1").digest();
  const legacySign = (exp) => createHmac("sha256", legacyKey()).update(`owner.${exp}`).digest("hex");

  const enabled = () => !!(PASSWORD || load().hash);
  function check(pass) {
    const a = load();
    if (a.hash) {
      const got = scryptSync(String(pass), Buffer.from(a.salt, "hex"), 32);
      return timingSafeEqual(got, Buffer.from(a.hash, "hex"));
    }
    if (!PASSWORD) return false;
    return timingSafeEqual(createHmac("sha256", "cmp").update(String(pass)).digest(), createHmac("sha256", "cmp").update(PASSWORD).digest());
  }
  const eq = (a, b) => {
    const x = Buffer.from(a, "hex"), y = Buffer.from(b, "hex");
    return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
  };
  function parse(req) {
    const c = req.headers.get("cookie") || "";
    const m = c.match(/(?:^|;\s*)hq_session=(\d+)\.([a-f0-9]{16})\.([a-f0-9]{64})/);
    if (m) return { exp: Number(m[1]), sid: m[2], mac: m[3] };
    const o = c.match(/(?:^|;\s*)hq_session=(\d+)\.([a-f0-9]{64})/);
    return o ? { exp: Number(o[1]), sid: null, mac: o[2] } : null;
  }
  // Returns the session id ("legacy" for an old cookie) or null.
  function valid(req) {
    if (!enabled()) return null;
    const p = parse(req);
    if (!p || p.exp < Date.now()) return null;
    const a = load();
    if (p.sid) {
      const s = a.sessions[p.sid];
      if (!s || !eq(p.mac, sign(p.exp, p.sid))) return null;
      if (!s.seen || Date.now() - Date.parse(s.seen) > 60_000) {
        s.seen = new Date().toISOString();
        try {
          save();
        } catch {}
      }
      return p.sid;
    }
    if (a.hash || (a.epoch && p.exp - SESSION_DAYS * 86_400_000 < a.epoch)) return null;
    return eq(p.mac, legacySign(p.exp)) ? "legacy" : null;
  }
  function device(ua) {
    ua = String(ua || "");
    if (/Expo|CFNetwork|Darwin/.test(ua) && !/Safari|Mozilla/.test(ua)) return "Chatforce for iPhone";
    const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
    const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
    return os ? `${browser} on ${os}` : browser;
  }
  const maskIp = (ip) => (/^\d+\.\d+\.\d+\.\d+$/.test(ip) ? ip.replace(/\.\d+$/, ".x") : ip && ip !== "local" ? ip.replace(/:[0-9a-f]*:[0-9a-f]*$/i, ":…") : "");
  function start(req, ip) {
    const a = load();
    const sid = randomBytes(8).toString("hex");
    const exp = Date.now() + SESSION_DAYS * 86_400_000;
    a.sessions[sid] = { at: new Date().toISOString(), seen: new Date().toISOString(), exp, device: device(req.headers.get("user-agent")), ip: maskIp(ip) };
    for (const [k, s] of Object.entries(a.sessions)) if (s.exp < Date.now()) delete a.sessions[k];
    const keep = Object.entries(a.sessions).sort((x, y) => y[1].at.localeCompare(x[1].at)).slice(0, 40);
    a.sessions = Object.fromEntries(keep);
    save();
    return `hq_session=${exp}.${sid}.${sign(exp, sid)}; HttpOnly;${SECURE} SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`;
  }
  function end(req) {
    const p = parse(req);
    if (p?.sid && load().sessions[p.sid]) {
      delete cache.sessions[p.sid];
      save();
    }
  }
  return {
    enabled,
    check,
    valid,
    start,
    end,
    current: (req) => parse(req)?.sid ?? null,
    custom: () => !!load().hash,
    sessions: () =>
      Object.entries(load().sessions)
        .filter(([, s]) => s.exp > Date.now())
        .map(([id, s]) => ({ id, ...s }))
        .sort((a, b) => (b.seen || b.at).localeCompare(a.seen || a.at)),
    revoke(id) {
      if (!load().sessions[id]) return false;
      delete cache.sessions[id];
      save();
      return true;
    },
    revokeOthers(req) {
      const me = parse(req)?.sid;
      const a = load();
      let n = 0;
      for (const k of Object.keys(a.sessions)) if (k !== me) (delete a.sessions[k], n++);
      a.epoch = Date.now(); // old-style cookies too
      save();
      return n;
    },
    changePassword(req, current, next) {
      if (!check(current)) return { error: "The current password is wrong." };
      if (next.length < 12) return { error: "Use at least 12 characters." };
      if (next.length > 200) return { error: "That's too long." };
      const a = load();
      const salt = randomBytes(16);
      a.salt = salt.toString("hex");
      a.hash = scryptSync(next, salt, 32).toString("hex");
      a.epoch = Date.now();
      a.sessions = {};
      save();
      return { cookie: start(req, "") };
    },
  };
}
