# Chatforce on your own computer

The desktop app runs a whole Chatforce itself: the agents, the engine they run on and the page. Nothing has to be set up, and there is no sign-in on the computer it runs on. This page is for people who work on it.

## The pieces

```
desktop app (Tauri)
  └─ bun workspace/tools/local.mjs          the supervisor: one per computer and user
       ├─ hq/server.mjs                     the page and its API, on 127.0.0.1
       ├─ workspace/tools/agent.mjs daemon  the queue, the boards, and the engine
       │    └─ chatforce-engine             runs Claude Code, Codex, OpenCode and the others (engine/README.md)
       ├─ workspace/tools/webchat.mjs loop  messages between you and the team
       └─ workspace/tools/settings.mjs loop applies what is changed in Settings
```

In Docker the same four programs are started by `bin/services.sh`, and the web app is a container of its own.

## Folders

Everything Chatforce writes is under one folder, `~/.chatforce` (`CF_HOME` moves it). Your real home folder stays `HOME` for everything that is started, so Claude Code, Codex and Git find your sign-ins.

| | |
| --- | --- |
| `workspace/` | Your team and its settings. Filled once from the app, yours after that |
| `agents/`, `projects/`, `hq-outbox/` | As in Docker |
| `state/` | What the web app keeps: preferences, avatars |
| `engine/` | The engine, its data and its log |
| `runtime/<build>/`, `runtime/bun-<version>/` | The program and the Bun it runs on. Never edited, replaced by an update |
| `logs/`, `local.json` | One log per program; the port, and which process holds the folder |

## The supervisor and the app

The app starts `bun <runtime>/workspace/tools/local.mjs` and talks to it over its standard input and output, one JSON object per line.

**In**, the first line:

```json
{ "secret": "<64 hex characters, new at every start>", "path": "<PATH of the login shell>", "version": "1.0.42" }
```

End of input means stop: runs are put back in the queue and everything it started ends, within 10 seconds. It is also what happens when the app crashes.

**Out:**

```json
{ "state": "starting" }
{ "state": "ready", "url": "http://127.0.0.1:43117" }
{ "state": "failed", "error": "A sentence for a person." }
```

It exits with 0 after a stop, with 75 when another one already holds the folder and doesn't let go within 15 seconds, and with 1 when it can't run.

The port is picked once and kept in `local.json`, because what the page remembers belongs to its address. When it is taken, another one is picked.

## Opening the page

The app opens `<url>/api/local/enter?t=<ticket>`. The server answers with a cookie and sends the window to `/`.

A ticket is `<time>.<nonce>.<mac>`: milliseconds since 1970, 32 random hex characters, and the hex HMAC-SHA256 of `enter.<time>.<nonce>` with the secret as its key (the 64 characters, as text). It works once, for 60 seconds. When a page of this computer is refused (401), it asks the app to open it again with a new one.

`GET /api/local/proof?c=<nonce>` answers with the HMAC of `proof.<nonce>`, so the app can tell that the program on the port is the one it started.

The local server listens on 127.0.0.1 only, answers only to the exact host name `127.0.0.1:<port>`, has no password page, no setup page and no pairing, and names its cookie after the port.

`GET /api/local/busy` answers `{ "busy": true }` while an agent works. It needs no cookie, because the app asks it before it puts a new version in place.

`GET /api/meta` says which environment this is: `{ "app": "chatforce", "id": "<random, stays>", "local": true }`.

## Updates

The app is a shell that rarely changes. What does change, the web app and `workspace/`, is one signed bundle of about a megabyte, the same for every system. A push to `main` that touches it runs the tests on macOS, Windows and Linux and publishes it (`.github/workflows/runtime.yml`); installed apps put it in place by themselves, at the start or while no agent works, and go back to the one before when it doesn't start. So a new feature needs no new build of the app. The engine and Bun are named in the bundle by version and checksum, and are downloaded when they change.

## What agents may do here

There is no container around them. See [SECURITY.md](../SECURITY.md).
