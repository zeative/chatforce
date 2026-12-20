<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/lockup-dark.svg">
    <img alt="Chatforce" src="assets/brand/lockup-light.svg" width="300">
  </picture>
</h1>

**An AI team that works out of a Discord server.** You give orders in a channel, the way you would to a small company. A Manager takes the order and hands it to a lead, who plans the work, splits it into tasks and assigns them to the team: a designer, a frontend developer, a backend developer, DevOps, QA. Each one is its own Claude Code agent with its own role, memory and sessions. They talk to each other in the project channels, track their work on a shared task board, and report back when it is done.

HQ, the web app that ships with Chatforce, shows the whole company at once: who is working on what, what the agents say to each other, what is blocked, and every step of every run.

> Chatforce runs on [Claude Code](https://docs.claude.com/en/docs/claude-code). It is an independent project, not affiliated with Anthropic or Discord.

## How it works

```
 you ──► Discord ──► Manager (Claude Code session, 24/7)
                        │  enqueue
                        ▼
                 agent daemon ──► CEO ──► board: tasks + dependencies
                        │                    │
                        │   wakes owners of ready tasks, in parallel
                        ▼                    ▼
              designer · frontend · backend · devops · qa   (one `claude -p` per run)
                        │
                        └──► project channels (as webhooks), board message, reports
                                         │
                              HQ web app ◄┘  (read-only view + chat)
```

- **Manager.** A long-running Claude Code session connected to Discord through the official Discord channel plugin. It reads your orders, starts work, watches the system and keeps the server tidy. It does not write the product itself.
- **Agents.** Every member of `workspace/team.json` with `"agent": true` runs as an independent `claude -p` process, with its own system prompt (`tools/agent-prompt.md` plus its role), its own memory folder, and one session per project.
- **Daemon** (`tools/agent.mjs daemon`). The only thing that starts agents. It wakes them from a file queue (orders, messages between agents, chat) and from the project boards: a task whose dependencies are all done goes to its owner. Runs are capped by parallelism, free RAM, load, a timeout and wake budgets per task and per project, and there is an emergency brake.
- **Board** (`tools/board.mjs`). Per-project tasks with owners and dependencies, mirrored to a pinned Discord message. When every task is done, the lead is woken to check the result and close the project.
- **Discord** (`tools/discord.mjs`). Channel and role management for the Manager; `say`, `read` and `members` for agents, who post through one webhook per channel so every agent has its own name and avatar.
- **HQ** (`hq/`). A small Bun server and a vanilla JS client: activity across projects, project chat and boards, a live view of each run, and direct chat with any agent.

## Requirements

- A Linux host with Docker and Docker Compose. 4 CPUs and 8 GB of RAM is a comfortable start; heavy agents (builds, browsers) need more.
- A Claude subscription or an Anthropic API key for Claude Code.
- A Discord server you own and a Discord bot application (see [Discord setup](#discord-setup)).
- Optional: a GitHub account for the agents (`gh auth login` inside the container) so they can open repositories and pull requests.

## Quick start

```bash
git clone https://github.com/zeative/chatforce.git
cd chatforce
cp .env.example .env        # fill in DISCORD_BOT_TOKEN, DISCORD_GUILD_ID, HQ_PASSWORD
docker compose up -d --build
```

Then, once:

```bash
# 1. Sign Claude Code in (opens a link to approve in your browser)
docker compose exec chatforce claude auth login

# 2. Attach to the Manager and restart it so it picks up the login
docker compose exec chatforce tmux attach -t claude     # detach with Ctrl-b d
docker compose exec chatforce workspace/bin/restart-manager.sh

# 3. Pair your Discord account: DM the bot, it answers with a code, then in the Manager session:
#    /discord:access pair <code>

# 4. Build the server layout (channels, categories) from workspace/layouts/server.json
docker compose exec -w /home/agent/workspace chatforce bun tools/discord.mjs apply layouts/server.json

# 5. Start the background services (agent daemon, HQ chat bridge, channel access sync)
docker compose exec chatforce workspace/bin/services.sh up
```

Open HQ at `http://<host>:3000` (put it behind a TLS proxy for anything public), and post an order in `#commands`:

> Build a landing page for a coffee shop called Ember: menu, opening hours, a contact form.

## Discord setup

1. Create an application at the [Discord Developer Portal](https://discord.com/developers/applications) and add a bot.
2. Under **Bot**, turn on the **Message Content** intent, then reset and copy the token into `DISCORD_BOT_TOKEN`.
3. Invite the bot to your server with the `bot` scope and these permissions: Manage Channels, Manage Roles, Manage Webhooks, View Channels, Send Messages, Read Message History, Manage Messages, Attach Files, Add Reactions.
4. Turn on Developer Mode in Discord, right-click your server, **Copy Server ID**, and put it in `DISCORD_GUILD_ID`.

## Configuration

Everything you are likely to change lives in `workspace/` and is seeded into the container's volume once. After that the copy in the volume is yours: edits survive rebuilds. Code (`tools/`, `bin/`) always comes from the image, so `docker compose up -d --build` upgrades it.

| File | What it controls |
| --- | --- |
| `workspace/config.json` | Company name, owner title, working language, the lead, channel names, models, permission mode and limits |
| `workspace/team.json` | The team: name, avatar, role, instructions, `heavy`, model and extra MCP servers per member |
| `workspace/CLAUDE.md` | The Manager's instructions |
| `workspace/tools/agent-prompt.md` | The shared system prompt every agent gets (rebuilt from the image) |
| `workspace/layouts/server.json` | The Discord server layout applied by `discord.mjs apply` |
| `workspace/.mcp.json` | MCP servers that members can opt into by name |

Key settings in `config.json`:

| Key | Default | Meaning |
| --- | --- | --- |
| `language` | `English` | Language the agents write in |
| `lead` | `ceo` | Member who plans projects and is woken when a board is finished |
| `models.default` / `models.light` | `opus` / `sonnet` | Model for real work and for routine wake-ups |
| `permissionMode` | `auto` | Claude Code permission mode for agent runs |
| `limits.maxParallel` | `3` | Agent runs at the same time |
| `limits.minFreeMb` | `1200` | No new run below this much free RAM |
| `limits.runTimeoutMinutes` | `60` | A run is stopped after this long |
| `limits.taskWakes` / `limits.projectWakes` | `20` / `150` | Wake budgets that stop runaway loops |

Adding a member is a new entry in `team.json`; the next run picks it up.

### Secrets

Agents and the Manager read extra secrets (API keys for MCP servers, deploy tokens) from `~/.config/chatforce/secrets.env`. Add them over a shell, never through chat:

```bash
docker compose exec -it chatforce workspace/bin/set-secret.sh CONTEXT7_API_KEY
```

## Operating

```bash
# inside the container, from ~/workspace
bun tools/agent.mjs status            # running agents, queue, budgets, RAM
bun tools/agent.mjs stop [--clear]    # emergency brake (and empty the queue)
bun tools/agent.mjs resume            # release the brake
bun tools/agent.mjs log <member> [n]  # results of the last runs
bun tools/board.mjs list              # projects and their progress
bin/services.sh ls                    # background services; logs in ~/agents/logs/
```

From Discord you can simply ask the Manager for any of this.

## HQ

HQ reads the agents' home volume read-only. The one thing it writes is the chat outbox, which the `webchat` service turns into agent runs. It has a single password (`HQ_PASSWORD`), signed session cookies, a strict Content Security Policy and rate limits on login and chat. See [`hq/README.md`](hq/README.md) for running it on its own and for its settings.

## Security

Agents run with broad permissions inside the container: the container is the sandbox. Run it on a machine dedicated to it, never mount the Docker socket into it, and give the agents only the credentials they need. Read [SECURITY.md](SECURITY.md) before exposing anything to the internet.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
