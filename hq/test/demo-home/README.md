# A demo home

Kite Labs, a made-up company, so the web app and the phone app can run without an agent server: a team of nine, five projects, a live run, `#commands`, providers, tools and skills.

- `../demo.sh up 4010` starts the web app on it in Docker (password `demo-password-1`). `--v1`, `--empty` and `--new` start the older snapshot, a fresh install, and the web app before the agent server is up.
- `make.mjs <folder>` writes the home. Times count back from now, so run it again when "2 h ago" has gone stale.
- `agents.mjs <folder> <outbox>` plays the agent server: it keeps the snapshot fresh, applies every settings change and answers messages. A key that contains `bad` is refused, for testing errors.
