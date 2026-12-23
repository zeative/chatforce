# The web app

Where you talk to your Chatforce team and set it up. It looks and feels like a chat app: one sidebar with the company, its projects and your conversations; the channel in the middle; the team on the right.

- **The sidebar**: Overview, Team, `#commands` and `#team-activity` at the top, then one channel per active project, then your direct messages. Whoever is working shows up under the project they work in, like someone in a voice channel; click them to watch.
- **`#commands`**: your line to the Manager, for any order about any project. With Discord connected it is the same conversation as the Manager's channel there, so what you write on either side shows on both, voice messages and files included. You can reply to a message to quote it. While the Manager works, the line under the composer says so. The channel shows up once the bridge writes `agents/_commands.json` (see below).
- **`#team-activity`**: every message and order between agents, across all projects. What you write here goes to the team lead.
- **Project channels**: each has three tabs: **Chat** (the project's conversation), **Tasks** (owners and dependencies, blocked tasks first) and **Work logs** (every run in the project, newest first). What you write in Chat goes to the agents you @mention (type `@` to pick), or to the team lead if you mention no one. A quick reply comes back in seconds; real work is handed to the agents, who answer in the channel.
- **Work log**: every step of an agent's run (its text, tool calls and results), live while it runs.
- **Overview**: each project's progress, what is blocked and who is working right now.
- **Team**: everyone, as a graph of who leads whom or as a list grouped by who is working.
- **Direct messages**: chat with an agent. A quick answer comes back in seconds; real work is handed to the agent and shows up as a run.
- **Jump to**: press `Ctrl K` (`⌘K` on a Mac) or click the search field in the title bar to go to any project, channel or person by typing. Start with `#` for channels or `@` for people.
- **Files**: every composer takes up to 10 files of any kind with a message (25 MB each, 50 MB together): from the + button, pasted (a screenshot, a copied file, or text too long for one message, which comes along as `message.txt`) or dropped anywhere on the window. They wait in a tray above the composer, stay with their conversation's draft, and upload with a progress bar you can cancel. In messages, images show inline (several as a mosaic) and open in a viewer (arrow keys for the channel's other images, zoom, open the original, download); video and sound play in place; anything else is a card that downloads under its own name.
- **Avatars**: every member has an illustrated face, and you can restyle anyone's from their profile (see below).
- **Settings**: add a model provider, a tool, a skill or a team member, connect Discord, GitHub or a phone, without editing a file (see below).

It is a Bun server (`server.mjs`, `settings.mjs`, `files.mjs`, `catalog.mjs`) and a vanilla JS client in `public/`. There is no build step and no dependency to install: the avatar renderer and the QR code encoder are vendored as one file each.

## The first visit

Without `CHATFORCE_PASSWORD`, it starts with no password and prints a setup code in its log:

```
$ docker compose logs web
  Chatforce has no password yet. Open it in your browser and enter this setup code:

      K7QF93XM
```

The first page asks for that code, a password (12 characters or more), and the names of your company and yourself. The code is new at every start and gone once a password is set. Chatforce then opens on Overview with **Get started**: sign in to Claude or add a provider, meet your team, connect your phone, give your first order, and (optionally) connect Discord. Each step ticks itself off; the × hides the card.

## How it reads data

The web app mounts the agents' home volume **read-only** at `/data`. Agents write these files, so anything can turn up in them: `files.mjs` reads ordinary files only, skips what isn't in the expected form and takes control characters out of text, and the page shows the rest. It reads:

- `workspace/team.json` and `workspace/config.json`
- `agents/_running.json`, `agents/_state.json`, `agents/_edges.jsonl` and `agents/<member>/live/*.jsonl`
- `agents/<member>/chat/*.jsonl` (direct messages) and `agents/_channel.jsonl` (channel messages), with attached files in `agents/_hq-files/`
- `projects/<slug>/project.json`

It writes to two places only:

- `/outbox`: the owner's messages, one JSON file each. The `webchat` service in the agent container reads that folder, records each message, answers it and wakes the agents it is for:
  - a direct message: `{ "chatId": "hq-owner-<key>", "to": "<key>", "text": "…", "files"? }`
  - a channel message: `{ "type": "channel", "project": "<slug>" or null for #team-activity, "to": ["<key>", …], "text": "…", "files"? }`
  - a message in `#commands` (see below)

  `files` is `[{ "file": "<uuid>.<ext>", "name": "Report.pdf" }, …]`; the files themselves are already in `outbox/att/` when the message is written, and `text` may be empty when there are files. An image's extension comes from its bytes, anything else keeps its own; the server sends an attachment inline only if it is an image, sound or video, and otherwise as a download under the name it was sent with. The bridge moves the files where the web app serves them and gives the agent their paths.
  - a change made in Settings (see below): `outbox/settings/<id>.json`, `{ "id", "op", "args", "at" }`, mode 600
- `/state`: its own small state: `avatars.json`, `marks.json` (reactions and pins), `settings.json`, `workspaces.json`, `auth.json` (the password as a scrypt hash, and one session per signed-in device), `voice-keys.json` (keys of your own voice servers) and `reports.jsonl` (reported answers). Compose gives it its own `hq_state` volume.

### Channel messages

`agents/_channel.jsonl` has one line per message: `{ "at", "from", "project", "text", "to"?, "files"? }` (`files` as in the outbox, with each file's `size`; older lines carry one `file` and `name`), where `project` is a slug or `null` for `#team-activity`. A reply that streams in is several lines with one `stream` id: `{ "stream", "delta" }` chunks, then `{ "stream", "text" }` with the whole text. Three things write to it:

- the bridge: the owner's message and the quick reply
- agents, answering in a channel: `bun tools/webchat.mjs post <slug|team> "text" [--file screenshot.png]…` (`--file` up to 10 times; `reply` in a direct message takes it too)
- `tools/discord.mjs say`: what an agent says in a project's Discord channel shows in that project's channel here too, with its attachment (`--no-hq` skips that, as the pinned board message does)

An attached file is copied to `agents/_hq-files/<uuid>.<ext>` (25 MB at most; the newest 600, up to 3 GB, are kept), and the server sends only names of that shape, to a logged-in owner. Direct messages carry `files` the same way.

### #commands

The bridge keeps this conversation in `agents/_commands.json`, rewritten on every change and at least once a minute (the page calls it stale after three minutes without a write). With Discord connected it is a mirror of the Manager's channel there; without, it lives in this file alone:

```json
{
  "at": "2026-12-21T09:13:39Z",
  "sync": { "ok": true },
  "manager": { "state": "busy", "since": "2026-12-21T09:13:20Z" },
  "messages": [
    { "id": "<Discord message id>", "at": "…", "from": "owner", "via": "discord", "text": "…", "edited": "…",
      "files": [{ "file": "<uuid>.ogg", "name": "voice-message.ogg", "type": "audio", "dur": 7 }],
      "reply": { "id": "…", "from": "manager", "text": "the first words…" },
      "reacts": [{ "e": "👀", "n": 1, "me": true }] }
  ]
}
```

`from` is `owner`, a member key, or `system` with a `name` for anyone else. `via` says where the owner wrote it (`discord`, `hq`, or another source the bridge knows). `manager.state` is `busy`, `idle` or `down`. Files live in `agents/_commands-files/`, under the same `<uuid>.<ext>` names. A message written here goes to the outbox as `{ "type": "commands", "text": "…", "reply": "<Discord message id>" or null, "files"? }`, with its files in `outbox/att/`; with Discord connected, the bridge posts it there (in more than one message when the files are over the server's upload limit; a file over the limit is named there and stays here) and hands it to the Manager with the files' paths. Here it stays one message with every file.

## Avatars

Every member, the owner included, gets an [Open Peeps](https://www.openpeeps.com/) face drawn in the browser with [DiceBear](https://www.dicebear.com/). The member's key is the seed, so a new member gets a face of their own without any setup, and it stays the same everywhere.

To restyle someone, open their profile (click their name or avatar) and click the avatar or the pencil on the banner. The editor has hair and headwear, expression, facial hair, glasses, a mask, and skin, hair, shirt and background colors, with a live preview at chat size. **Shuffle** rolls a random look; **Back to default** returns to the face from their key. Looks are saved in `STATE_DIR/avatars.json`:

```json
{
  "designer": { "head": "bun", "expression": "smileBig", "facialHair": "none", "accessories": "glasses3", "mask": "none", "skin": "#edb98a", "clothing": "#e279c7", "bg": "#9b6ae0" }
}
```

`avatar` in `team.json` is a different setting: the image URL of the member's Discord webhook. The web app doesn't use it.

The Team graph places people from `team.json` and `config.json`: the owner, then `manager`, then the `lead`, then the
lead's agents. Three optional member fields change that: `workspace` (a member's key; that member leads them, and a
member whose `workspace` is their own key leads a workspace under the Manager), `mergedInto` and `firedAt` (either
one leaves the member out of the graph). Who works with whom comes from `agents/_edges.jsonl`.

`public/vendor/dicebear-open-peeps.js` is DiceBear's renderer with only the Open Peeps style. To update DiceBear, change the versions at the top of `scripts/vendor-peeps.sh` and run it with Bun.

## Running it

With the full stack, `docker compose up -d --build` at the repository root starts the web app on `CHATFORCE_PORT` (3000), and the setup code is in `docker compose logs web`.

On its own, next to an agent container that is already running (so redeploying the web app never restarts the agents):

```bash
cd hq
AGENT_VOLUME=chatforce_agent_home docker compose up -d --build
```

`hq/docker-compose.yml` only `expose`s port 3000, for a reverse proxy (Traefik, Caddy, nginx) that terminates TLS. The service in it is called `hq`, for proxies that were set up with that name.

For development:

```bash
DATA_DIR=/path/to/agent/home OUTBOX_DIR=/tmp/outbox STATE_DIR=/tmp/chatforce-state CHATFORCE_PASSWORD=dev CHATFORCE_INSECURE_COOKIE=1 bun server.mjs
```

## Workspaces

The name at the top of the sidebar (and of Home on iPhone) switches between workspaces: named groups of projects. The first one is the company and holds every project that isn't filed elsewhere, so new projects land there. The team, `#commands` and direct messages are the same in all of them, and the agents don't know workspaces exist. They're kept in `STATE_DIR/workspaces.json`.

## Logos

`public/logos` holds the real logos of the services, tools and browsers named here; `brand()` in `catalog.mjs` picks one by name. After adding a file, run `node scripts/logos.mjs` so the phone app gets it too. They come from @lobehub/icons (MIT), simple-icons (CC0), devicon (MIT), browser-logos (MIT) and the brands themselves, and stay the property of their owners.

## The Settings page

The gear next to your name (or `Ctrl/⌘ ,`) opens Settings as a popup: sections on the left, the page on the right, `Esc` or a click outside to close. In the phone app it is the gear on the You tab. The server describes every section as data (`GET /api/settings`, see `settings.mjs`) and the web page (`public/settings.js`, `public/forms.js`) and the phone app each draw it.

- **The web app's own settings** (company name, the voice engines, the password, signed-in devices) are saved in `STATE_DIR` and apply at once.
- **The agents' settings** are written to `outbox/settings/`. The agent server's `settings` service takes each one, checks it against its own allowlist, applies it, and answers in `agents/_settings.json` (the *snapshot*): a summary without any secret value. The dialog that sent a change stays open until that answer is there, and says why when it was refused. After two minutes without one it says so, with everything typed still in place.
- What a server supports is in the snapshot: `can` lists its features, `ops` the changes it takes. The web app forwards nothing else, and leaves out sections that would be empty. A server from before those lists existed (v1) keeps the pages it had.

| Section | What it does |
| --- | --- |
| Team | Hire from ready-made roles or from scratch, edit anyone's name, role, instructions, model and tools, remove them and bring them back, choose the lead and the language the team writes in |
| Providers | Claude Code itself, any provider in the catalog or one of your own, and keys for voice services |
| Models | The default model, the one for light runs, and one per member or project. Only models a provider really has are offered |
| Tools | MCP servers from the catalog, or your own web address or command: who may use each, on or off, a test. Skills: write one, or import from a GitHub link |
| Discord & GitHub | Connect and disconnect both |
| Connect a phone | A QR code for the app, and the phones that are signed in |
| Services, Runs, Environments, Secrets, Maintenance | The background services, run limits and the emergency brake, how busy the server is, secret names, recent changes |

**Claude.** A Claude subscription is used only by signing in to Claude Code inside the agent container: `docker compose exec chatforce claude auth login`. The web app shows that command and never asks for the sign-in itself; it refuses one that is pasted into a key field. An Anthropic API key, a cloud provider's credentials or any Anthropic-compatible provider's key can be entered in Settings.

**The catalog.** What the "Add" buttons offer is plain data in `catalog.mjs`: `PROVIDERS`, `TOOLS`, `ROLES` and `SERVICES`, described at the top of that file. An entry has a form (`inputs`) and a template of what is saved, with `{{input}}` for a typed value and `${NAME}` for a secret. The template is filled in on the server, so a client never builds a change, and `.mcp.json` and `providers.json` only ever hold a secret's name. "Custom" is always the last entry. A key belongs to the address it was typed for: change the address of a provider, a tool or a voice server (or a name that decides the address, like Foundry's resource) and it asks for the key again.

**Extra cards.** An agent server can add its own cards to a section with `cards: { "<section>": [ … ] }` in the snapshot, in the same format. The snapshot is a file the agents can write, so the web app passes on only what can't be turned against you: changes that are both on the server's list and in its own (`OPS` in `settings.mjs`), `http(s)` links and logo names. A command to run, and any form that asks for a key or a password, is left out.

**Speak Message and voice typing** can use this device, ElevenLabs, OpenAI, or any server with OpenAI's audio API (Groq, Kokoro, a Whisper on your own network): pick OpenAI-compatible and give its address, model and key. The server makes the calls, so a key never reaches the browser or the phone.

Appearance, Chat, Notifications and Keybindings belong to each browser and are kept in its local storage.

## Phones

Settings, Connect a phone shows a QR code (`chatforce://pair?u=<address>&c=<code>`), and the same address and code for typing. A code signs in one phone, once, within five minutes. The phone gets a session of its own, which lasts 180 days and can be signed out on the same page. Chatforce must be open at an address the phone can reach: a code for `localhost` isn't shown.

| Request | Who | Answer |
| --- | --- | --- |
| `GET /api/setup` | anyone | `{ needed, brand, company }` |
| `POST /api/setup { code, password, company?, owner? }` | anyone with the code from the log | a session cookie |
| `POST /api/pair` | signed in | `{ code, expires, seconds, link }`; `seconds` is what's left, for a clock that is off |
| `POST /api/pair/claim { code, name? }` | anyone with a code | a session cookie |

The three `POST`s need an `Origin` header with the server's own address, as every write does. A client that isn't a browser sets it itself.

## The desktop app

[`desktop/`](desktop) is the web app in a window of its own. It loads this same page, so there is nothing to keep in step: `public/desktop.js` notices `window.chatforceDesktop` and adds what only the app can do. Its sign-in lasts 180 days, like a phone's. In a browser, Settings → Desktop app offers the downloads.

## A new version of the page

`<html data-build>` is a hash of the page and everything it links to, and each `/api/state` carries the one the server has now. When they differ, an open page shows an Update button in the title bar, and loads itself again once you look elsewhere, provided nothing is typed, open, uploading or playing.

## Reporting an answer

Report Message in a message's menu, and in the phone app, keeps a copy of something an agent wrote, with a reason, on this server. `POST /api/report { reason, note?, text, from, at, app? }` (signed in, same origin; at most 30 an hour) adds a line to `STATE_DIR/reports.jsonl`, which holds the newest 500. While there are any, Settings, Maintenance lists who, why and when, and deletes them. They are sent nowhere else.

An app whose publisher set a report address (`extra.reportUrl` in the phone app's `app.json`, empty by default) sends its reports there instead of to your server, and shows that address before you send one.

## Configuration

These names began with `HQ_` once. An `.env` with the old ones still works.

| Variable | Default | Meaning |
| --- | --- | --- |
| `CHATFORCE_PASSWORD` | empty | The login password, until it is changed in Settings. Empty: the first visit sets one, with the setup code from the log |
| `CHATFORCE_BRAND` | `Chatforce` | Name on the login screen and the tab |
| `CHATFORCE_COMPANY` | `config.json` company | Name at the top of the sidebar |
| `CHATFORCE_OWNER` | `config.json` owner title | What the owner is called in the interface |
| `CHATFORCE_INSECURE_COOKIE` | empty | The sign-in cookie is marked `Secure` unless the browser says it came over plain http, so this is rarely needed. `1` = also leave the mark off for clients that send no `Origin` |
| `CHATFORCE_TRUST_CLOUDFLARE` | empty | `1` = Chatforce can only be reached through Cloudflare (a proxied domain or a tunnel), so the visitor's address is Cloudflare's `CF-Connecting-IP`. Leave it empty otherwise: anyone can send that header. See Security |
| `DATA_DIR` | `/data` | The agents' home folder |
| `OUTBOX_DIR` | `/outbox` | Where chat messages are written |
| `STATE_DIR` | `/state` | The web app's own state (avatars, settings, sessions). Must be writable by uid 1000 |
| `PORT` | `3000` | Port to listen on |
| `AGENT_VOLUME` | (compose only) | Name of the agent container's home volume |
| `OUTBOX_SUBPATH` | `hq-outbox` | (compose only) Outbox folder inside that volume |

## Security

- One password, compared in constant time and stored as a scrypt hash once it is set in the browser. Setup and pairing codes come from the system's random source, are compared in constant time, and work once.
- Five wrong passwords or codes from one address close that way in for that address for 15 minutes. Signing in, setting up and pairing count separately. There is no count over all addresses, because a stranger could fill it and lock you out; against someone with many addresses the length of the password counts, so make it 12 characters or more.
- The address is the peer's, or the last one in `X-Forwarded-For` when the request comes from a private address, where a proxy is. An IPv6 address counts as its whole /64.
- Behind Cloudflare and another proxy, that last address is Cloudflare's, shared by many visitors, and a stranger could use up the five tries for everyone behind it. `CHATFORCE_TRUST_CLOUDFLARE=1` tells them apart; the log suggests it. Without it you still aren't locked out of a browser you have signed in with before: it has a cookie of its own for that (`hq_browser`, which opens nothing) and its own five tries. Devices that are signed in are never affected.
- Passwords are checked off the main thread, two at a time, with ten waiting at most; more than that get "try again in a moment".
- Sessions are HMAC-signed cookies (`HttpOnly`, `SameSite=Lax`, and `Secure` over https). Changing the password signs everyone out and drops open pairing codes.
- Every write needs a same-origin request. Requests from someone who isn't signed in are read up to 8 KB.
- A strict Content Security Policy, no inline scripts, and no third-party requests from the client.
- Secret values never appear in a page, an answer or a log: Settings shows names. Forms are checked on the server against the same description the client draws, and JSON keys that reach an object's prototype are dropped.
- The address of your own voice server is checked before each call: link-local addresses, where cloud machines keep credentials, are refused, redirects aren't followed, and only sound comes back. Addresses on your own network are allowed on purpose.
- Whoever is signed in can add a tool that runs a command in the agent container. Treat the password like one for a shell on that container.
- Messages are limited to 10 an hour to one member, 20 an hour in one channel and 80 a day in all; the agent side applies its own daily limit.
- Sending a message or saving an avatar requires a same-origin request. Avatars are accepted only for known members, and every value is checked against a strict pattern before it is stored.

## Trying it out, and tests

`test/demo.sh up` starts the web app in Docker on a made-up company, Kite Labs, with a small stand-in for the agent server that applies every change and answers messages. `--empty` is a fresh install, `--new` the first visit, `--v1` an older server; see `test/demo-home/`.

```bash
hq/test/demo.sh up 4010            # http://127.0.0.1:4010, password demo-password-1
hq/test/demo.sh down 4010
docker run --rm -v "$PWD:/repo:ro" -w /repo/hq oven/bun:1-alpine bun test
```

The tests run the real server on demo homes: the first visit, signing in, pairing, both kinds of snapshot, what each form becomes, that no secret is ever in an answer, and that the server goes on answering whatever is in the agents' files (`ODD=all` tries every odd value in every place). With the whole repository mounted they also hand every catalog entry to the agent server's own code.

## Language

The interface is in English only for now. Every interface string lives in `public/i18n.js` (client) and the `MSG` table in `server.mjs` (server), so a translation later is one more block of the same shape.

## Credits

- Avatars: [Open Peeps](https://www.openpeeps.com/) by Pablo Stanley, CC0 1.0, through the [DiceBear](https://github.com/dicebear/dicebear) Open Peeps style (DiceBear is MIT).
- Icons: shapes from [Lucide](https://lucide.dev/), ISC.
- QR codes: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 1.4.4 by Kazuhiko Arase, MIT, in `public/vendor/qrcode.js`. "QR Code" is a registered trademark of DENSO WAVE.
- Font: [DM Sans](https://github.com/googlefonts/dm-fonts), SIL Open Font License 1.1.
