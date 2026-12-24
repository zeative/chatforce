# Pieces: what the team makes to be looked at

A design, a page, a document, slides or a 3D model. In the code each is a *piece*; people only read what it is: Design, Page, Document, Slides, 3D model. They are in a project's panel under **Made**, and every new version is a card in the project's channel.

You click a spot, write what should change, and whoever made it gets that as a message. The new version takes the place of the old one while you look.

## A folder in the project

```
projects/<slug>/pieces/landing/
  piece.json        { "kind": "design", "title": "Landing page", "boards": [...] }
  index.html …      whatever it is made of
  comments.jsonl    which of the owner's comments are done
```

| Kind | What the team writes | Downloads |
| --- | --- | --- |
| `design` | Boards: `{ file, title, w, h?, x?, y? }`. One page that adapts to its width can be on several | HTML in one file, ZIP |
| `page` | `index.html` and what it needs | HTML in one file, ZIP |
| `document` | `document.md` | PDF, HTML, Markdown |
| `slides` | `01.html`, `02.html` …, one `<section>` of 1280 × 720 each, and `deck.css` | PDF, HTML, ZIP |
| `model` | `model.js` ([JSCAD](https://openjscad.xyz), millimetres), or a `.glb` | STL, GLB |

Plain files, so any agent can change them, whatever it runs on, and Git keeps them.

## The command

`bun <tools>/piece.mjs` in the project's folder. Its first lines list everything; the round is `new`, write, `look`, `show`.

- **`look`** opens the piece in the browser of this computer (Chrome, Edge, Chromium, Brave, or what `PLAYWRIGHT_MCP_EXECUTABLE_PATH` names), under the same rules as in the web app, and gives pictures. It also says in words what is wrong: a file that isn't there, something too wide or cut off, an error in the console. An agent that can't see pictures still learns that much. One browser at a time for the whole team, and it is always closed again.
- **`show`** keeps a version, commits this folder alone, and posts the card. It refuses a piece that changed since the last `look`. Without a browser on the computer it shows it anyway; the card then has the page itself in small instead of a picture.
- **`comments`** lists what is still open. `show … --fixes <id>` closes them.
- **`font`** puts a Google font into the folder, because nothing loads from elsewhere.

Versions are kept in `agents/_pieces/<slug>/<id>/`: the files by their SHA-256, and one line per version in `versions.jsonl`. The web app shows only those. So a page is never seen half written, the web app needs no Git, and its container can keep the agents' folder read-only. The last 60 versions stay.

## The pages are not trusted

A model wrote them, perhaps after reading something on the internet, and they are served from the address the owner is signed in to. On someone's own computer that address has no password. [hq/pieces.mjs](../hq/pieces.mjs) therefore treats them as pages of a stranger:

- **No origin.** `Content-Security-Policy: sandbox allow-scripts`, and the same on the frame. No cookies, no storage, no way to the page around it, no windows, forms or dialogs.
- **No network.** `default-src 'none'`; scripts, styles, pictures, fonts and `fetch` get only `/p/<token>/`, the files of this one version. Not the web app's API, not other programs on the computer, not the internet. The web app's own policy keeps the frame from leaving.
- **An address that says one thing.** The token is signed, names one version of one piece, and runs out within an hour and a half. It opens nothing in the API.
- **Never a page of its own.** Opened in a tab it would be a page under Chatforce's address that can look like anything, a login for example. The server refuses that.
- **Content is what its name says.** A file is served when its SHA-256 is its name. A link planted in the folder, or a file changed later, isn't.
- **What a page says is data.** Clicks are read on a sheet of glass over the frame, by the web app. The page is only asked what is at that spot; numbers are checked, and words are cut to one short line before they go into the message. Nothing is sent without the owner's Enter.
- **The keyboard stays with the owner.** A page that takes the focus while they type in the chat loses it again.

`hq/test/pieces.test.mjs` opens a page that tries all of this in a real browser, on a server and on your own computer. Change nothing here without it.

What this doesn't stop: a page that keeps the processor busy, and a page that shows something untrue inside its own frame.

## For the web app

`hq/public/pieces.js` registers the tab by itself and has three things for the chat. The feed passes a message's `piece` through `pieceOf` in `hq/pieces.mjs` first, because an agent wrote it.

```js
Pieces.card(e.piece)              // under a message that carries { piece: { project, id, title, kind, version } }
Pieces.comment(e.text, project)   // { note, chip } when a message is a comment on a spot, otherwise null
Pieces.open(project, id, { version, pin })
```

A comment is an ordinary message in the project's channel, readable everywhere:

```
> Landing page v3 · pieces/landing/index.html · comment k3f9a2
> at 9.4%, 34.5% of Desktop, 1440 wide: a.buy "See 14 kites"

Bigger
```

In a frame, [bridge.js](../workspace/tools/piece/bridge.js) answers two questions: what is at this point, and where is that spot now. A pin therefore moves along when the page changes.

## Trying it

```bash
bun hq/test/demo-home/make.mjs /tmp/kite --v2
bun hq/test/demo-home/pieces.mjs /tmp/kite      # five sample pieces, in the project Brand Refresh
```
