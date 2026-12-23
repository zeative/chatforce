<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/lockup-dark.svg">
    <img alt="Chatforce" src="assets/brand/lockup-light.svg" width="300">
  </picture>
</h1>

**Your own AI team, on your own computer.** You write what you want in a chat, the way you would to a small company. A Manager takes the order to a lead, who plans the work, splits it into tasks and gives them to the team: a designer, frontend and backend developers, DevOps, QA. Each one is a separate Claude Code agent with its own role, memory and sessions. They work in parallel, talk to each other in project channels, keep a shared task board, and report back when it is done.

You follow it in an app that looks like the chat apps you know: in the browser, on your [desktop](#desktop-app) and on your phone. Everything is set up there too: the model provider, tools, skills and people. Discord is optional.

<img alt="Chatforce: a project channel where the CEO, a designer and developers, all AI agents, plan and build an online shop" src="assets/screenshots/chatforce.webp">

> Chatforce runs on [Claude Code](https://code.claude.com/docs). It is an independent project, not affiliated with Anthropic or Discord.

## Quick start

You need [Docker](https://docs.docker.com/get-started/get-docker/) Engine 26 or newer (with Compose), 8 GB of RAM and about 5 GB of disk space.

```bash
git clone https://github.com/zeative/chatforce.git
cd chatforce
docker compose up -d --build
docker compose logs web
```

The first build takes a few minutes. The last command prints a setup code. Open <http://localhost:3000>, enter the code and choose a password.

Chatforce then shows what is left to do. Only the first step is required: [connect a model provider](#connect-a-model-provider). After that, write an order in `#commands`:

> Build a landing page for a coffee shop called Ember: menu, opening hours, a contact form.

The Manager answers in a few seconds. The lead creates a project, which gets its own channel in the sidebar with a chat, a task board and work logs.

Running it on another machine? See [Opening Chatforce from elsewhere](#opening-chatforce-from-elsewhere).

## Connect a model provider

Use any one of these, or several. Each member can run on a different one.

**A Claude subscription or Console account.** Sign in to Claude Code inside the container; it prints a link to open in your browser:

```bash
docker compose exec chatforce claude auth login
```

Chatforce notices within a minute. It never sees or stores the account itself; the sign-in belongs to Claude Code.

**An API key.** Settings → Providers → Add provider. Anthropic, OpenRouter, Z.ai, Moonshot, DeepSeek and others are on the list, as well as Amazon Bedrock, Google Cloud and Microsoft Foundry. "Custom" takes any address that speaks the Anthropic Messages API.

**A model on your own computer.** Ollama, LM Studio, llama.cpp, vLLM and LiteLLM are on the same list. From inside the container your computer is `host.docker.internal`, so the model server has to accept connections from other addresses than `127.0.0.1`. For Ollama, start it with `OLLAMA_HOST=0.0.0.0`. Keep that port closed to the internet.

If there is no Claude sign-in, members set to a Claude model run on the first provider you connected. Agents do long jobs with many tools, so pick a model that is good at that.

## Make it yours

All of this is in Settings and applies to the next run. No file to edit, no restart.

| | |
| --- | --- |
| **Team** | Hire someone from a ready-made role or from nothing, change what they do, give them another model, remove them and bring them back. Also here: the company's name, the lead and the language everyone writes in. |
| **Tools** | Give the team MCP servers: GitHub, Linear, Notion, Figma, a browser, a database and more, or a custom web address or command. Each one is for everyone or for the people you choose. |
| **Skills** | Write instructions the team follows when they fit, or import them from a GitHub repository with a `SKILL.md`. |
| **Models** | The default model, a light one for routine work, and one per project. |
| **Runs** | How many agents work at the same time, how long a run may take, and a pause button. |
| **Secrets** | Keys the agents may use in their work, a deploy token for instance. |
| **Discord & GitHub** | GitHub, so the team can push code and open pull requests, and Discord. |

### Discord

With Discord connected, `#commands` is the same conversation in Chatforce and on your server, and every project gets a channel there.

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications). Under **Bot**, turn on **Message Content Intent** and reset the token to copy it.
2. In Discord, turn on Developer Mode (Settings → Advanced), right-click your server and choose **Copy Server ID**.
3. In Chatforce, open Settings → Discord & GitHub and paste both. If the bot isn't in your server yet, the message has the link to invite it.

Chatforce checks the token, adds the channels it uses and never touches the ones you have. Orders are taken from the server's owner. If you connect another server later, its owner takes over. To add another account, send the bot a direct message, then approve its code in the Manager's session: `docker compose exec chatforce tmux attach -t claude`, then `/discord:access pair <code>` (leave with `Ctrl-b d`).

The Manager on Discord is a Claude Code session and needs a Claude sign-in or an Anthropic API key. With only another provider, a simpler Manager answers there and passes orders on.

## How it works

```
 you ──► the app or Discord ──► the Manager, in #commands
                                              │ orders
                                              ▼
                      agent daemon ──► the lead ──► board: tasks and what they wait for
                           │                                │
                           │      wakes the owner of every task that is ready, in parallel
                           ▼                                ▼
             designer · frontend · backend · devops · qa    (one `claude -p` per run)
                           │
                           └──► project channels, the board, a report when it is done
```

Two containers share a volume. **chatforce** holds the agents and four small services: `agents` queues and starts runs, `webchat` carries messages between you and the team, `settings` applies what you change in Settings, and with Discord `access` opens new channels to you. **web** is the app you open. It reads the agents' files read-only and can only write messages and changes to one folder, which the services check before they act on them.

Runs are limited by how many go at once, free memory, load, time, and a budget of wake-ups per task and project, so a loop can't run away with your money.

## Opening Chatforce from elsewhere

Chatforce listens on this computer only, because [whoever is signed in to it can run code in the agent container](SECURITY.md). To use it from another computer or a phone, give it an address with https in front. Chatforce itself stays on `127.0.0.1` in all of these; run one of them on the machine that runs Chatforce.

**Tailscale**, a private network between your own devices. Nothing is open to the internet. Install [Tailscale](https://tailscale.com/download) here and on your phone, sign in on both, then:

```bash
tailscale serve --bg 3000
```

It prints the address, `https://<this-computer>.<your-network>.ts.net`. The first time it may ask you to turn on HTTPS certificates.

**A domain and Caddy**, for a server with a public address. Point the domain at the server, open ports 80 and 443, then:

```bash
docker run -d --name caddy --restart unless-stopped --network host -v caddy_data:/data \
  caddy:2 caddy reverse-proxy --from chatforce.example.com --to 127.0.0.1:3000
```

Caddy gets the certificate by itself. Choose your password before you do this, and make it a long one: the sign-in page is on the internet from then on. Another reverse proxy works too, as long as it passes the original `Host` header on.

**A Cloudflare Tunnel**, for a domain on Cloudflare without opening a port. Install [cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/), then:

```bash
cloudflared tunnel login
cloudflared tunnel create chatforce
cloudflared tunnel route dns chatforce chatforce.example.com
cloudflared tunnel run --url http://127.0.0.1:3000 chatforce
```

If that is the only way to reach Chatforce, also put `CHATFORCE_TRUST_CLOUDFLARE=1` in `.env` and run `docker compose up -d` again. It then sees who is asking instead of Cloudflare's own address, which all visitors share, so a stranger's wrong passwords don't use up your tries. Leave it out if Chatforce can be reached in any other way: whoever does that could claim any address.

**An SSH tunnel**, when you only need the browser on your own computer: `ssh -L 3000:127.0.0.1:3000 you@server`, then open <http://localhost:3000>.

**Plain http on your home network** works in a browser, not in the phone app. Anyone on that network can read the password as you type it. If that is fine at home, put this in `.env` and run `docker compose up -d` again:

```bash
CHATFORCE_BIND=0.0.0.0
```

Never do this on a machine with a public address: Docker opens the port past most firewalls.

### Desktop app

Chatforce in a window of its own on macOS, Windows and Linux, with notifications. It asks for your server's address the first time, the one you open in the browser, and keeps itself up to date.

| | One line in a terminal | Or download |
| --- | --- | --- |
| **macOS, Linux** | `curl -fsSL https://github.com/zeative/chatforce/releases/latest/download/install.sh \| sh` | [Mac](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-mac.dmg), [AppImage](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-linux.AppImage), [deb](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-linux.deb), [rpm](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-linux.rpm) |
| **Windows** | `irm https://github.com/zeative/chatforce/releases/latest/download/install.ps1 \| iex` | [Windows](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-windows.exe) |

A downloaded app needs [one extra step the first time](hq/desktop/README.md#the-first-start), because it isn't signed with Apple or Microsoft yet.

### Connect a phone

On Android, install [the app](https://github.com/zeative/chatforce/releases/download/android/Chatforce-android.apk); after that it keeps itself up to date. Open Chatforce in your browser **at its https address**, go to Settings → Connect a phone, and scan the code with the app. The code carries the address you are on, works once, and expires after five minutes.

## Settings outside the app

None of these are needed. Copy [`.env.example`](.env.example) to `.env` to set a password up front, another port or address, the memory limit (8 GB) or the Discord bot. Leave the browser out of the image, about 700 MB, with `docker compose build --build-arg BROWSER=no chatforce`.

The agents' home is the `agent_home` volume. `workspace/` in it is filled once from this repository and is yours after that:

| File | What it holds |
| --- | --- |
| `workspace/config.json` | Company, language, lead, models and limits. What you change in Settings is kept apart, in `agents/runtime.json` |
| `workspace/team.json` | The team: names, roles and instructions |
| `workspace/providers.json`, `.mcp.json`, `tools.json` | Providers and tools, with names of keys, never the keys |
| `workspace/CLAUDE.md` | The Manager's instructions, with Discord |
| `workspace/layouts/server.json` | The channels made on Discord |
| `.config/chatforce/secrets.env` | The keys, readable by the agents' user only |
| `projects/<name>/` | One Git repository per project |

Look around with `docker compose exec chatforce bash`. To take a project out: `docker compose cp chatforce:/home/agent/projects/<name> .`

## Upgrading

```bash
git pull
docker compose up -d --build --remove-orphans
```

Code comes from the new image; your team, settings, projects and chats stay in the volume. Work in progress goes back in the queue and continues. To get a newer Claude Code as well, build with `docker compose build --no-cache chatforce` first.

Coming from a version where Discord was required: your Discord connection and the GitHub and Context7 tools carry over, and the password from `.env` still works. One thing changed: Chatforce now listens on this computer only. If you open it from another machine, or your reverse proxy runs on one, see [Opening Chatforce from elsewhere](#opening-chatforce-from-elsewhere).

The web app used to be called HQ. Its container is now `web` instead of `hq`, and `--remove-orphans` takes the old one away so the port is free. Names in `.env` that begin with `HQ_` still work.

## Backup

Everything is in two volumes. Stop the stack for a clean copy:

```bash
docker compose stop
docker run --rm -v chatforce_agent_home:/agents:ro -v chatforce_hq_state:/hq:ro -v "$PWD":/backup debian:trixie-slim \
  sh -c "umask 077; cd /backup && tar czf chatforce-backup.tgz /agents /hq && chmod 600 chatforce-backup.tgz && chown $(id -u):$(id -g) chatforce-backup.tgz"
docker compose start
```

To restore it into empty volumes, on this machine or a new one:

```bash
docker compose up -d --build && docker compose stop
docker run --rm -v chatforce_agent_home:/agents -v chatforce_hq_state:/hq -v "$PWD":/backup debian:trixie-slim \
  tar xzf /backup/chatforce-backup.tgz -C /
docker compose start
```

The file contains your keys and sign-ins, so only you can read it. Keep it as safe as they are. The volume names start with the name of the folder you cloned into.

## When something doesn't work

| You see | Try |
| --- | --- |
| "No model provider is connected" | [Connect one](#connect-a-model-provider). Orders you already wrote wait and start by themselves. |
| A provider's test fails | The message says what the provider answered. For a server on your computer, see `host.docker.internal` above. |
| Settings says the agent server isn't connected | `docker compose ps`, then `docker compose exec chatforce workspace/bin/services.sh ls` and `… tail -n 50 agents/logs/settings.log` |
| Nothing starts, and there is no message | Settings → Runs: is it paused, or is less memory free than a run needs (1.2 GB must stay free)? `docker compose exec -w /home/agent/workspace chatforce bun tools/agent.mjs status` shows the queue. |
| The setup code doesn't work | It changes when Chatforce restarts: `docker compose logs web` again and take the last one. |
| Forgot the password | `docker compose exec web rm /state/auth.json && docker compose restart web`. Without `CHATFORCE_PASSWORD` in `.env`, it asks for a new setup code. |
| Port 3000 is taken | `CHATFORCE_PORT=3100` in `.env`, then `docker compose up -d` |
| `invalid mount config` or an error about `subpath` | Docker Engine is older than 26. Update Docker. |

Removing Chatforce with everything it made: `docker compose down -v`.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md), and [hq/README.md](hq/README.md) for the web app. Report security problems [privately](SECURITY.md).

## License

[MIT](LICENSE)
