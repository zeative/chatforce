# Chatforce HQ

The web app for a Chatforce team. It looks and feels like a chat app: one sidebar with the company, its projects and your conversations; the channel in the middle; the team on the right.

- **The sidebar**: Overview, Team, `#commands` and `#team-activity` at the top, then one channel per active project, then your direct messages. Whoever is working shows up under the project they work in, like someone in a voice channel; click them to watch.
- **`#commands`**: your line to the Manager, for any order about any project. It is the same conversation as the Manager's channel on Discord (`#commands` there too), so what you write on either side shows on both, voice messages and files included. You can reply to a message to quote it. While the Manager works, the line under the composer says so. The channel shows up once the bridge writes `agents/_commands.json` (see below).
- **`#team-activity`**: every message and order between agents, across all projects. What you write here goes to the team lead.
- **Project channels**: each has three tabs: **Chat** (the project's conversation), **Tasks** (owners and dependencies, blocked tasks first) and **Work logs** (every run in the project, newest first). What you write in Chat goes to the agents you @mention (type `@` to pick), or to the team lead if you mention no one. A quick reply comes back in seconds; real work is handed to the agents, who answer in the channel.
- **Work log**: every step of an agent's run (its text, tool calls and results), live while it runs.
- **Overview**: each project's progress, what is blocked and who is working right now.
- **Team**: everyone, grouped by whether they are working, with what each one does.
- **Direct messages**: chat with an agent. A quick answer comes back in seconds; real work is handed to the agent and shows up as a run.
- **Jump to**: press `Ctrl K` (`⌘K` on a Mac) or click the search field in the title bar to go to any project, channel or person by typing. Start with `#` for channels or `@` for people.
- **Files**: every composer takes up to 10 files of any kind with a message (25 MB each, 50 MB together): from the + button, pasted (a screenshot, a copied file, or text too long for one message, which comes along as `message.txt`) or dropped anywhere on the window. They wait in a tray above the composer, stay with their conversation's draft, and upload with a progress bar you can cancel. In messages, images show inline (several as a mosaic) and open in a viewer (arrow keys for the channel's other images, zoom, open the original, download); video and sound play in place; anything else is a card that downloads under its own name.
- **Avatars**: every member has an illustrated face, and you can restyle anyone's from their profile (see below).

HQ is a single Bun file (`server.mjs`) and a vanilla JS client in `public/`. There is no build step and no dependency to install: the avatar renderer is vendored as one prebuilt file.

## How it reads data

HQ mounts the agents' home volume **read-only** at `/data` and reads:

- `workspace/team.json` and `workspace/config.json`
- `agents/_running.json`, `agents/_state.json`, `agents/_edges.jsonl` and `agents/<member>/live/*.jsonl`
- `agents/<member>/chat/*.jsonl` (direct messages) and `agents/_channel.jsonl` (channel messages), with attached files in `agents/_hq-files/`
- `projects/<slug>/project.json`

It writes to two places only:

- `/outbox`: the owner's messages, one JSON file each. The `webchat` service in the agent container reads that folder, records each message, answers it and wakes the agents it is for:
  - a direct message: `{ "chatId": "hq-owner-<key>", "to": "<key>", "text": "…", "files"? }`
  - a channel message: `{ "type": "channel", "project": "<slug>" or null for #team-activity, "to": ["<key>", …], "text": "…", "files"? }`
  - a message in `#commands` (see below)

  `files` is `[{ "file": "<uuid>.<ext>", "name": "Report.pdf" }, …]`; the files themselves are already in `outbox/att/` when the message is written, and `text` may be empty when there are files. An image's extension comes from its bytes, anything else keeps its own; HQ serves an attachment inline only if it is an image, sound or video, and otherwise as a download under the name it was sent with. The bridge moves the files where HQ serves them and gives the agent their paths.
  - a change made in Settings (see below): `outbox/settings/<id>.json`, `{ "id", "op", "args", "at" }`, mode 600
- `/state`: HQ's own small state: `avatars.json`, `settings.json`, `workspaces.json` (HQ's own settings) and `auth.json` (the password once it is changed in Settings, and one session per signed-in device). Compose gives it its own `hq_state` volume.

### Channel messages

`agents/_channel.jsonl` has one line per message: `{ "at", "from", "project", "text", "to"?, "files"? }` (`files` as in the outbox, with each file's `size`; older lines carry one `file` and `name`), where `project` is a slug or `null` for `#team-activity`. A reply that streams in is several lines with one `stream` id: `{ "stream", "delta" }` chunks, then `{ "stream", "text" }` with the whole text. Three things write to it:

- the bridge: the owner's message and the quick reply
- agents, answering in a channel: `bun tools/webchat.mjs post <slug|team> "text" [--file screenshot.png]…` (`--file` up to 10 times; `reply` in a direct message takes it too)
- `tools/discord.mjs say`: what an agent says in a project's Discord channel shows in that project's channel in HQ too, with its attachment (`--no-hq` skips that, as the pinned board message does)

An attached file is copied to `agents/_hq-files/<uuid>.<ext>` (25 MB at most; the newest 600, up to 3 GB, are kept), and HQ serves only names of that shape, to a logged-in owner. Direct messages carry `files` the same way.

### #commands

The bridge mirrors the Manager's Discord channel into `agents/_commands.json`, rewritten on every change and at least once a minute (HQ calls the mirror stale after three minutes without a write):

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

`from` is `owner`, a member key, or `system` with a `name` for anyone else. `via` says where the owner wrote it (`discord`, `hq`, or another source the bridge knows). `manager.state` is `busy`, `idle` or `down`. Files live in `agents/_commands-files/`, under the same `<uuid>.<ext>` names. A message written in HQ goes to the outbox as `{ "type": "commands", "text": "…", "reply": "<Discord message id>" or null, "files"? }`, with its files in `outbox/att/`; the bridge posts it to Discord (in more than one message when the files are over the server's upload limit; a file over the limit is named there and stays in HQ) and hands it to the Manager with the files' paths. In HQ it stays one message with every file.

## Avatars

Every member, the owner included, gets an [Open Peeps](https://www.openpeeps.com/) face drawn in the browser with [DiceBear](https://www.dicebear.com/). The member's key is the seed, so a new member gets a face of their own without any setup, and it stays the same everywhere.

To restyle someone, open their profile (click their name or avatar) and click the avatar or the pencil on the banner. The editor has hair and headwear, expression, facial hair, glasses, a mask, and skin, hair, shirt and background colors, with a live preview at chat size. **Shuffle** rolls a random look; **Back to default** returns to the face from their key. Looks are saved in `STATE_DIR/avatars.json`:

```json
{
  "designer": { "head": "bun", "expression": "smileBig", "facialHair": "none", "accessories": "glasses3", "mask": "none", "skin": "#edb98a", "clothing": "#e279c7", "bg": "#9b6ae0" }
}
```

`avatar` in `team.json` is a different setting: the image URL of the member's Discord webhook. HQ doesn't use it.

The Team graph places people from `team.json` and `config.json`: the owner, then `manager`, then the `lead`, then the
lead's agents. Three optional member fields change that: `workspace` (a member's key; that member leads them, and a
member whose `workspace` is their own key leads a workspace under the Manager), `mergedInto` and `firedAt` (either
one leaves the member out of the graph). Who works with whom comes from `agents/_edges.jsonl`.

`public/vendor/dicebear-open-peeps.js` is DiceBear's renderer with only the Open Peeps style. To update DiceBear, change the versions at the top of `scripts/vendor-peeps.sh` and run it with Bun.

## Running it

With the full stack, `docker compose up -d --build` at the repository root starts HQ on `HQ_PORT` (3000).

On its own, next to an agent container that is already running (so redeploying HQ never restarts the agents):

```bash
cd hq
AGENT_VOLUME=chatforce_agent_home HQ_PASSWORD='a long password' docker compose up -d --build
```

`hq/docker-compose.yml` only `expose`s port 3000, for a reverse proxy (Traefik, Caddy, nginx) that terminates TLS.

For development:

```bash
DATA_DIR=/path/to/agent/home OUTBOX_DIR=/tmp/outbox STATE_DIR=/tmp/hq-state HQ_PASSWORD=dev HQ_INSECURE_COOKIE=1 bun server.mjs
```

## Workspaces

The name at the top of the sidebar (and of Home on iPhone) switches between workspaces: named groups of projects. The first one is the company and holds every project that isn't filed elsewhere, so new projects land there. The team, `#commands` and direct messages are the same in all of them, and the agents don't know workspaces exist. They're kept in `STATE_DIR/workspaces.json`.

## Logos

`public/logos` holds the real logos of the services, tools and browsers HQ names; `settings.mjs` picks one by name (`BRANDS`). After adding a file, run `node scripts/logos.mjs` so the iPhone app gets it too. They come from @lobehub/icons (MIT), simple-icons (CC0), devicon (MIT), browser-logos (MIT) and the brands themselves, and stay the property of their owners.

## The Settings page

The gear next to your name (or `Ctrl/⌘ ,`) opens Settings as a popup over HQ, laid out like Discord's: sections on the left, the page on the right, `Esc` or a click outside to close. On iPhone it is the gear on the You tab. The server describes every section as data (`GET /api/settings`, see `settings.mjs`) and the web page (`public/settings.js`) and the iPhone app (`mobile/src/components/settings.tsx`) each draw it.

- **HQ's own settings** (company name, the Speak Message and voice typing engines, the password, signed-in devices) are saved in `STATE_DIR` and apply at once.
- **The agents' settings** (secrets, Claude accounts and their order, models, run limits, the emergency brake, the meeting-room voice, background services) are written to `outbox/settings/`. The agent server's `tools/hq-settings.mjs` (pm2 `settings`) checks each against its own allowlist, applies it, and answers in `agents/_settings.json`: a summary with no secret value, which also feeds the status pages. HQ lists secret names only and never sends a value to a page.
- **Speak Message and voice typing** can use ElevenLabs or OpenAI. HQ's server calls them with the agents' key (`ELEVENLABS_API_KEY`, `OPENAI_API_KEY`), so the key never reaches the browser or the phone. Each agent speaks in their meeting-room voice.
- Appearance, Chat, Notifications and Keybindings belong to each browser and are kept in its local storage.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `HQ_PASSWORD` | (required) | The login password, until it is changed in Settings. While it is empty and never changed, every API call is refused. |
| `HQ_BRAND` | `Chatforce` | Name on the login screen and the tab |
| `HQ_COMPANY` | `config.json` company | Name at the top of the sidebar |
| `HQ_OWNER` | `config.json` owner title | What the owner is called in the interface |
| `HQ_INSECURE_COOKIE` | empty | Set to `1` only when HQ is served over plain http |
| `DATA_DIR` | `/data` | The agents' home folder |
| `OUTBOX_DIR` | `/outbox` | Where chat messages are written |
| `STATE_DIR` | `/state` | HQ's own state (avatars, settings, sessions). Must be writable by uid 1000 |
| `PORT` | `3000` | Port to listen on |
| `AGENT_VOLUME` | (compose only) | Name of the agent container's home volume |
| `OUTBOX_SUBPATH` | `hq-outbox` | (compose only) Outbox folder inside that volume |

## Security

- One password, compared in constant time. Five failed logins from an address lock it out for 15 minutes.
- Sessions are HMAC-signed cookies (`HttpOnly`, `SameSite=Lax`, `Secure` unless `HQ_INSECURE_COOKIE` is set). Changing the password signs everyone out.
- A strict Content Security Policy, no inline scripts, and no third-party requests from the client.
- Messages are limited to 10 an hour to one member, 20 an hour in one channel and 80 a day in all; the agent side applies its own daily limit.
- Sending a message or saving an avatar requires a same-origin request. Avatars are accepted only for known members, and every value is checked against a strict pattern before it is stored.

## Language

The interface is in English only for now. Every interface string lives in `public/i18n.js` (client) and the `MSG` table in `server.mjs` (server), so a translation later is one more block of the same shape.

## Credits

- Avatars: [Open Peeps](https://www.openpeeps.com/) by Pablo Stanley, CC0 1.0, through the [DiceBear](https://github.com/dicebear/dicebear) Open Peeps style (DiceBear is MIT).
- Icons: shapes from [Lucide](https://lucide.dev/), ISC.
- Font: [DM Sans](https://github.com/googlefonts/dm-fonts), SIL Open Font License 1.1.
