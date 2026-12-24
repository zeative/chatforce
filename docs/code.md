# A project's files, changes and Git

The panel next to a project shows its files, what changed and its repository. The web server can't do any of that by itself: on a server it sees the projects read-only, and it never runs Git, because a repository can hold commands that run when Git reads it. So it asks the agents' side.

```
browser ── /api/code/<slug>/… ──► hq/code.mjs ── outbox/code/<id>.json ──► workspace/tools/code.mjs ──► the engine, Git
        ◄──────────────────────              ◄── agents/_code/<id>.json ──
```

It is the same in the container and on your own computer. The engine (T3 Code's server, see [local.md](local.md)) lists, searches, compares, commits, pushes and opens pull requests; it also keeps the files as they were before and after every turn, which is how one run's changes can be shown.

## Reading

All answers are JSON. An error is `{ "error": "A sentence." }`; when the agents are of an older version without this, everything answers 404 and the page leaves the tabs out; while the engine starts it is 503 with `"starting": true`. `repo` is a folder inside the project, empty for the project's own.

| `GET /api/code/<slug>/…` | |
| --- | --- |
| `git?repo=&fresh=1` | `{ repos, repo, is, branch, main, sha, remote, upstream, ahead, behind, files, count, add, del, pr, busy }`. `files` are at most 2,000; `count`, `add` and `del` are about all of them. With `fresh=1` the remote is asked as well |
| `diff?repo=&of=&space=1` | `of` is `changes`, `branch`, a commit, or `run:<agent>/<log file>`. `{ of, title, base, head, files: [{ path, from, kind, add, del }], count, add, del, patch, cut }`. `space=1` leaves changes of whitespace out |
| `diff?…&path=&from=` | One file (`from`: its name before): `{ of, path, patch, cut }`. The engine stops a patch after 120,000 characters. Then `cut` is true, `patch` has the files that fit in whole, and the others are asked for like this, up to a megabyte each |
| `commits?repo=` | The newest 100: `{ commits: [{ sha, subject, at, by }], more }` |
| `branches?repo=&q=` | `{ branches: [{ name, current, main, remote }], more }` |
| `files?path=` | One folder: `{ path, entries: [{ path, kind, ignored }], more }` |
| `find?q=&in=names\|text` | `{ entries, more }` or `{ matches: [{ path, line, text, ranges }], more }` |
| `file?path=` | `{ path, text, size, hash, cut, readOnly }`, or `{ path, size, binary: true, type }` |
| `raw?path=&download=1` | The bytes. Pictures and PDFs are shown, everything else is a download |

## Changing

`POST /api/code/<slug>` with `{ op, repo, … }`:

| `op` | |
| --- | --- |
| `save` | `path`, `text`, `was` (the hash it was opened with), `force`. 409 with `"changed": true` when the file is another one by now |
| `commit` | `message` (empty: the engine writes it with the model for light work), `files` (`null`: all), `push`, `pr`, `branch` (make a new one first). When the commit is made and only the pull request fails, the answer has a `note` that says why |
| `push`, `pr`, `pull` | `pr`: the model for light work writes it, and without one the commits do (GitHub only). `pull` merges when both sides have something new, and leaves everything as it was when that takes a person |
| `branch`, `switch` | `name` |
| `init`, `publish` | `publish` makes a GitHub repository: `name`, `private` |
| `discard`, `undo` | `files` (`null`: all) → `{ undo }`. What is discarded goes to Git's stash, and `undo` with `id` brings it back |

Work that takes longer than a moment answers `202 { "waiting": "<id>", "step": "commit" }`; ask `GET /api/code/<slug>/wait?id=<id>` until there is no `waiting` in the answer.

## What is refused

- A path that leaves the project, by its name or through a link, and everything in `.git`.
- Discarding and switching branches while an agent works in the project.
- `project.json`, the team's board, is kept out of the repository (`.git/info/exclude`) unless it was committed before.
- A repository inside another one's folder, as a tool leaves it that starts a project in a project, has its own place in the panel. The outer one doesn't show, commit or discard it.

The account that was connected under Settings, GitHub is what Git signs in with (`workspace/tools/github-key.mjs`). It never leaves the agents' side.
