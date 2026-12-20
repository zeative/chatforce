# Chatforce HQ

The web app for a Chatforce team. It looks and feels like a chat app: projects down the side, their channels next to them, and the team on the right.

- **Activity**: every message and order between agents, across all projects.
- **Overview**: each project's progress, what is blocked, who is working right now.
- **Project chat and board**: the project channel, and its tasks with owners and dependencies, blocked tasks first.
- **Run view**: every step of an agent's run (thinking, tool calls, results), live while it runs.
- **Direct messages**: chat with any member. A quick answer comes back in seconds; real work is handed to the agent and shows up as a run.
- **Avatars**: every member has an illustrated face, and you can restyle anyone's from their profile (see below).

HQ is a single Bun file (`server.mjs`) and a vanilla JS client in `public/`. There is no build step and no dependency to install: the avatar renderer is vendored as one prebuilt file.

## How it reads data

HQ mounts the agents' home volume **read-only** at `/data` and reads:

- `workspace/team.json` and `workspace/config.json`
- `agents/_running.json`, `agents/_state.json`, `agents/_edges.jsonl` and `agents/<member>/live/*.jsonl`
- `projects/<slug>/project.json`

It writes to two places only:

- `/outbox`: the owner's chat messages. The `webchat` service in the agent container reads that folder and replies.
- `/state`: HQ's own small state, today only `avatars.json`. Compose gives it its own `hq_state` volume.

## Avatars

Every member, the owner included, gets an [Open Peeps](https://www.openpeeps.com/) face drawn in the browser with [DiceBear](https://www.dicebear.com/). The member's key is the seed, so a new member gets a face of their own without any setup, and it stays the same everywhere.

To restyle someone, open their profile (click their name or avatar) and click the avatar or the pencil on the banner. The editor has hair and headwear, expression, facial hair, glasses, a mask, and skin, hair, shirt and background colors, with a live preview at chat size. **Shuffle** rolls a random look; **Back to default** returns to the face from their key. Looks are saved in `STATE_DIR/avatars.json`:

```json
{
  "designer": { "head": "bun", "expression": "smileBig", "facialHair": "none", "accessories": "glasses3", "mask": "none", "skin": "#edb98a", "clothing": "#e279c7", "bg": "#9b6ae0" }
}
```

`avatar` in `team.json` is a different setting: the image URL of the member's Discord webhook. HQ doesn't use it.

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

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `HQ_PASSWORD` | (required) | The login password. While it is empty, every API call is refused. |
| `HQ_LANG` | `en` | Interface language: `en` or `id` |
| `HQ_BRAND` | `Chatforce` | Name on the login screen and the tab |
| `HQ_COMPANY` | `config.json` company | Name at the top of the sidebar |
| `HQ_OWNER` | `config.json` owner title | What the owner is called in the interface |
| `HQ_INSECURE_COOKIE` | empty | Set to `1` only when HQ is served over plain http |
| `DATA_DIR` | `/data` | The agents' home folder |
| `OUTBOX_DIR` | `/outbox` | Where chat messages are written |
| `STATE_DIR` | `/state` | HQ's own state (custom avatars). Must be writable by uid 1000 |
| `PORT` | `3000` | Port to listen on |
| `AGENT_VOLUME` | (compose only) | Name of the agent container's home volume |
| `OUTBOX_SUBPATH` | `hq-outbox` | (compose only) Outbox folder inside that volume |

## Security

- One password, compared in constant time. Five failed logins from an address lock it out for 15 minutes.
- Sessions are HMAC-signed cookies (`HttpOnly`, `SameSite=Lax`, `Secure` unless `HQ_INSECURE_COOKIE` is set). Changing the password signs everyone out.
- A strict Content Security Policy, no inline scripts, and no third-party requests from the client.
- Chat is limited per member per hour, and the agent side applies its own daily limit.
- Sending a chat message or saving an avatar requires a same-origin request. Avatars are accepted only for known members, and every value is checked against a strict pattern before it is stored.

## Adding a language

Strings live in `public/i18n.js` (client) and the `MSG` table in `server.mjs` (server). Copy the `en` block, translate it, and add the code to the `HQ_LANG` check.

## Credits

- Avatars: [Open Peeps](https://www.openpeeps.com/) by Pablo Stanley, CC0 1.0, through the [DiceBear](https://github.com/dicebear/dicebear) Open Peeps style (DiceBear is MIT).
- Icons: shapes from [Lucide](https://lucide.dev/), ISC.
- Font: [DM Sans](https://github.com/googlefonts/dm-fonts), SIL Open Font License 1.1.
