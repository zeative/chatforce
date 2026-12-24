# The engine

Every member of the team works through the engine. It runs the coding agents that are on the computer (Claude Code, Codex, OpenCode, Antigravity, Kiro) behind one protocol: conversations that last, messages that reach an agent while it works, approvals, usage limits, and a checkpoint of the changed files after every turn. [`workspace/tools/engine.mjs`](../workspace/tools/engine.mjs) starts it and talks to it.

It is the server of [T3 Code](https://github.com/pingdotgg/t3code) by T3 Tools, Inc., under the [MIT license](https://github.com/pingdotgg/t3code/blob/main/LICENSE), with a small patch. Chatforce is a separate project, not affiliated with T3 Tools and not endorsed by them.

| | |
| --- | --- |
| `version.json` | The version of T3 Code it is built from, by tag and commit, and our build number |
| `t3code.patch` | What is changed: the instructions and tools T3 Code gives its own agents are left out, because the team has its board and channels instead, and Codex may write to those |
| `pack.mjs` | Turns the build into an archive: without the web client, speech, the built-in browser and the Cursor SDK, which Chatforce doesn't use |
| `smoke.mjs` | Starts the archive and talks to it the way Chatforce does |

[`engine.yml`](../.github/workflows/engine.yml) builds it for every system and publishes it as the release `engine-<version>`. Chatforce downloads the version named in [`workspace/tools/engine.json`](../workspace/tools/engine.json) the first time it is needed and checks its SHA-256. It runs on `127.0.0.1` only, with its own data folder, and with T3 Code's telemetry off.

## A new version of T3 Code

1. Set `tag` and `commit` in `version.json`, and `build` back to 1. Apply the patch to that tag; when it doesn't fit, fix it and write it again with `git diff`.
2. Push. The workflow builds, starts every archive on its own system, and publishes the release with an `engine.json`.
3. Put that `engine.json` in `workspace/tools/` and run the tests. Only then does anybody get it.
