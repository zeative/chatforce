# Contributing to Chatforce

Thanks for helping. Bug reports, fixes, docs and new ideas are all welcome.

## Before you start

- For anything bigger than a small fix, open an issue first so we can agree on the approach.
- Never include real tokens, server IDs, IP addresses or anyone's personal data in an issue, a log or a pull request. The made-up company in tests and screenshots is Kite Labs.
- Security problems go through [private reporting](SECURITY.md), not an issue.

## Project layout

```
docs/local.md              how it runs on someone's own computer; docs/pieces.md: designs, documents, 3D models
engine/                    the engine the agents run on: T3 Code's server and our patch (engine/README.md)
docker-compose.yml         the full stack for a server: agents + web app
Dockerfile, docker/        the agent container (Claude Code, Bun, Node.js, uv, git, gh, Chromium, tmux)
workspace/                 the agents' side; seeded into ~/.chatforce or the agent container's home
  tools/local.mjs          starts everything on someone's own computer
  tools/agent.mjs          the daemon: queue, scheduler, one conversation per member and project
  tools/engine.mjs         starts the engine and talks to it; engine.json names the version
  tools/os.mjs             what differs between Linux, macOS and Windows
  tools/piece.mjs          things the team makes to be looked at
  tools/manage.mjs         providers, tools, skills, members, secrets; which key goes where
  tools/settings.mjs       applies what Settings sends, writes the snapshot the web app shows
  tools/webchat.mjs        messages between the owner and the team; commands.mjs is #commands
  tools/board.mjs          projects and tasks; discord.mjs: the Discord server, `say`, `read`
  tools/agent-prompt.md    what every agent is told
  bin/                     services.sh and the scripts behind it
  config.json, team.json   the company and the team a new installation starts with
  CLAUDE.md, layouts/      the Manager's instructions and the channels, with Discord
  test/                    tests; test/e2e drives the whole stack
hq/                        the web app (server.mjs, settings.mjs, catalog.mjs, public/)
hq/mobile/                 the phone app (Expo)
hq/desktop/                the desktop app (Tauri)
```

The web app and the agents share nothing but files. The web app writes messages and changes into the outbox (`~/hq-outbox`), the services check and apply them, and it reads the result through its read-only mount. [hq/README.md](hq/README.md) describes the formats. The web app was once called HQ, which is where `hq` in folder, file and field names comes from; nobody who uses Chatforce should see that word.

## Development

The tools and the web app run on [Bun](https://bun.sh) with nothing to install.

```bash
cd workspace && bun test            # the agent side, with stand-ins for the engine and Claude Code
bun workspace/test/e2e/local.mjs    # all of it on this computer: the real engine and Claude Code, a stand-in model
cd hq && bun test test              # the web app
hq/test/demo.sh up                  # the web app with a made-up company, no agents needed
workspace/test/e2e/run.sh           # builds and drives the whole stack on port 4020, then removes it
cd hq/mobile && npm ci && npx tsc --noEmit && npm run lint
cd hq/desktop && npm ci && node scripts/ui.mjs && npm test    # needs Rust, see hq/desktop/README.md
```

The end-to-end run starts from nothing (no `.env`, no Discord, no sign-in), saves everything in the catalog with made-up keys, runs a member with the real Claude Code on a small fake provider, and checks which key and which model arrived. It never needs a real key; neither should a test you add.

To try a change by hand, `docker compose up -d --build`. `tools/` and `bin/` are replaced from the image on every start; the rest of the workspace in the volume is left alone.

### Adding a provider or a tool

Everything there is to add is one entry in [`hq/catalog.mjs`](hq/catalog.mjs) with its logo in `hq/public/logos/`. Link the vendor's page the facts come from. No other code should be needed; if it is, open an issue.

## Style

- Plain JavaScript modules, no build step, no framework, no dependencies in `hq/` and `workspace/`. Keep files readable top to bottom.
- Comments explain why, not what. Every tool starts with a usage block; keep it in step with the code.
- `workspace/tools/manage.mjs` stays self-contained: it takes every path it uses and imports nothing from the other tools but `os.mjs`.
- Everything in `hq/` and `workspace/tools/` also runs on macOS and Windows. No shell, no `/proc`, no fixed paths outside `os.mjs`.
- Anything that comes from the web app, a model or the internet is checked where it enters. A key never appears in a log, a snapshot, an error or a command line.
- Files are written whole and renamed into place (`writeAtomic`, `writeJson`): several processes read and write them at once.
- Text on the web, the desktop and the phone: titles only, in plain English, no helper lines under labels. Errors say what went wrong. Use the real logo of anything that has one.

## Pull requests

- One topic per pull request, with a description of what changed and how you tested it.
- Screenshots for any visible change.
- By contributing you agree that your work is released under the [MIT License](LICENSE).
