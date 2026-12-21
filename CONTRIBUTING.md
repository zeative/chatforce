# Contributing to Chatforce

Thanks for helping. Bug reports, fixes, docs and new ideas are all welcome.

## Before you start

- For anything bigger than a small fix, open an issue first so we can agree on the approach.
- Never include real tokens, server IDs, IP addresses or anyone's personal data in an issue, a log or a pull request.

## Project layout

```
Dockerfile, docker/        the agent container (Claude Code, Bun, gh, tmux)
docker-compose.yml         the full stack: agents + HQ
workspace/                 seeded into the agent container's home
  CLAUDE.md                the Manager's instructions
  config.json, team.json   company settings and the team
  tools/                   agent.mjs (daemon), board.mjs, discord.mjs, webchat.mjs, lib.mjs
  bin/                     run-manager.sh, services.sh and helpers
  layouts/server.json      the Discord server layout
hq/                        the HQ web app (server.mjs + public/)
```

## Development

The tools and HQ run on [Bun](https://bun.sh) with no dependencies to install.

```bash
# syntax check everything
for f in workspace/tools/*.mjs hq/server.mjs hq/public/*.js; do bun build --no-bundle "$f" > /dev/null || echo "FAIL $f"; done
bash -n workspace/bin/*.sh docker/entrypoint.sh

# run HQ against a copy of an agent home
cd hq && DATA_DIR=/path/to/home OUTBOX_DIR=/tmp/outbox HQ_PASSWORD=dev HQ_INSECURE_COOKIE=1 bun server.mjs
```

To try a change end to end, rebuild the stack with `docker compose up -d --build`. `tools/` and `bin/` are replaced from the image on every start; the rest of the workspace in the volume is left alone.

## Style

- Plain JavaScript modules, no build step, no framework. Keep files self-contained and readable top to bottom.
- Comments explain why, not what. Every tool starts with a usage block; keep it in step with the code.
- User-facing text in HQ goes through `hq/public/i18n.js` and the `MSG` table in `hq/server.mjs`. HQ is English only for now: write native English, not translated phrasing.
- Anything an agent writes or reads must be safe for concurrent runs: write files atomically (`writeJson` in `lib.mjs`) and lock shared state.

## Pull requests

- One topic per pull request, with a description of what changed and how you tested it.
- Screenshots for any visible change to HQ.
- By contributing you agree that your work is released under the [MIT License](LICENSE).
