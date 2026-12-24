# Chatforce for desktop

Chatforce on your own computer, for macOS, Windows and Linux. Open it and give your first order: there is no server to set up, no address and no password. The agents run on this computer, as you, with the Claude Code, Codex and others you are signed in to.

It has a window of its own, notifications while that is closed, an icon in the Dock or the taskbar, and it can open when you log in. Built with [Tauri](https://tauri.app), so it uses the system's own web view.

Chatforce on a server, for a team that works while your computer is off, is an environment you add: Settings → Environments. [Set one up](../../README.md#quick-start).

## Install

| | One line | Or download |
| --- | --- | --- |
| **macOS** 13 or newer | `curl -fsSL https://github.com/zeative/chatforce/releases/latest/download/install.sh \| sh` | [Apple silicon](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-mac.dmg), [Intel](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-mac-intel.dmg) |
| **Windows** 10 or 11 | `irm https://github.com/zeative/chatforce/releases/latest/download/install.ps1 \| iex` | [exe](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-windows.exe) |
| **Linux** (x86-64) | `curl -fsSL https://github.com/zeative/chatforce/releases/latest/download/install.sh \| sh` | [AppImage](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-linux.AppImage), [deb](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-linux.deb), [rpm](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-linux.rpm) |

The line for Windows goes in PowerShell. The scripts ([sh](install.sh), [ps1](install.ps1)) download the newest release, compare it with the release's checksums and install it.

On macOS 12 the app opens other environments, but can't run Chatforce itself: Bun needs macOS 13.

### The first start

The app isn't signed with an Apple or Microsoft certificate yet, so both warn about it when it was downloaded with a browser. With the one line above there is no warning.

- **macOS** says it can't check the app. Close the message, open System Settings → Privacy & Security, scroll down and choose **Open Anyway**. Drag the app to Applications before you open it, or it can't update itself.
- **Windows** says it protected your PC. Choose **More info**, then **Run anyway**.

## Updates

Two parts, each on its own. Both are looked for when the app starts and then once an hour, and only installed when they are signed with the project's key.

- **The program** is what runs on this computer: the page and everything behind it, about a megabyte. A new one takes over by itself as soon as no agent is at work, or when you press Update. If it doesn't get ready within a minute, the one before it comes back.
- **The app** is the window around it, and changes seldom. A new version is downloaded in the background and starts with the Update button or the next time you open the app. The deb and rpm ask for your password, so they only update when you press it.

Another environment brings its own page, so a new version is in the app as soon as you upgrade that server.

Check for updates, at the foot of the Settings sidebar, looks at once. It shows the version of the app and the build of the program.

## Where things are

Everything Chatforce writes is in `~/.chatforce`, readable for you alone: [docs/local.md](../../docs/local.md) has the list. `logs/desktop.log` in there says what the app did and why something didn't start. The list of environments is in the app's own folder (`~/Library/Application Support`, `%APPDATA%` or `~/.config`, then `app.chatforce.desktop`), without passwords.

Closing the window keeps the agents working, on Linux when the desktop shows tray icons. Quit stops them; what they were doing goes on with the next start.

## What it connects to

GitHub, to look for updates; the environments you added; and whatever your agents use. No usage data goes anywhere. Links to other sites open in your browser.

The page of this computer only answers on `127.0.0.1`, and only to the app that started it. For other environments, plain `http` is accepted for addresses on your own network (`localhost`, `192.168.…`, `nas.local`, Tailscale) and refused for everything else, as in the phone app.

## How it works

| Path | What |
| --- | --- |
| `ui/index.html`, `start.js` | The start page: the mark while an environment opens, or why it doesn't |
| `ui/environments.html`, `dialog.html` | The app's own list of environments, and the small window where one is added, edited or removed |
| `ui/shell.js` | Runs on every page before the page's own scripts. Gives the web app `window.chatforceDesktop` and a `Notification` that is the system's own, and draws the window's buttons on Windows and Linux |
| `src-tauri/src/lib.rs` | The window, menus, tray, downloads, links, and the commands pages can call |
| `src-tauri/src/local.rs` | Chatforce on this computer: starting, signing in, stopping, and nothing left behind after a crash |
| `src-tauri/src/program.rs` | The program and its Bun: unpacking, newer ones, going back |
| `src-tauri/src/user_env.rs` | The PATH your terminal has, which an app doesn't get by itself |
| `src-tauri/src/environments.rs` | The list, and what the page of an environment is allowed to ask of the app |
| `src-tauri/src/address.rs` | Which addresses are accepted, and how Chatforce is recognised there |
| `src-tauri/src/notify.rs` | Notifications, and which one was clicked |
| `src-tauri/src/appimage.rs` | Linux: keeps the AppImage's own libraries away from the programs it starts |
| `src-tauri/src/update.rs` | Finding, downloading and installing what is new |
| `program.json`, `scripts/runtime.mjs` | Which Bun, and how the program is packed and signed |
| `../public/desktop.js`, `environments.js` | The web app's side: the Update button, the number on the icon, Settings → Desktop app and Environments |

**The app and the program** talk as [docs/local.md](../../docs/local.md) says: one JSON line in, a few out, and the end of the input means stop.

**The page is a guest.** Only the environment that is open can call the app, only from the main window, and only a short list: show a notification, set the number on the icon, move and close the window, open at login, check for updates, and see and switch environments by name. It never learns the address of another one: those are typed and shown in a window of the app. It can't read files, run commands or open other addresses inside the app.

**The web app's title bar is the window's title bar.** `data-tauri-drag-region` marks what moves the window; `data-desktop` on `<html>` leaves room for the buttons (`../public/app.css`).

## Work on it

You need [Rust, and on Linux a few libraries](https://tauri.app/start/prerequisites/), and Node.js.

```bash
cd hq/desktop
npm ci
node scripts/ui.mjs                # the web app's font, for the app's own pages
npm run dev                        # runs the code as it is in the repository, in ~/.chatforce-dev
npm test
```

`npm run dev` needs [Bun](https://bun.sh) on your PATH. For another environment to add, `hq/test/demo.sh up 4010` starts one with made-up data at `127.0.0.1:4010`, password `demo-password-1`.

`scripts/smoke.mjs` uses a built app the way people do, and `scripts/update-test.mjs` has an older one update itself. `chatforce --quit` and `chatforce --update` do what Quit and the Update button do.

`npm run icons` draws the icons again from `assets/brand/icon.svg`.

## Releases

**The program:** a push to `main` that changes `hq/` or `workspace/` goes out by [`runtime.yml`](../../.github/workflows/runtime.yml), once the tests pass on all three systems. It is in the release tagged `runtime`; its build number is how many commits `main` has, so never rewrite that branch's history. When it needs something new of the app, raise `app` in `program.json` to the first version that has it. Apps that are older wait for their own update first.

**The app:** [`desktop.yml`](../../.github/workflows/desktop.yml) builds it for all systems, uses each build, and has an earlier version update itself to it. On `main` it then publishes `desktop-v1.0.<run>`. There is no version to raise by hand.

Installed apps read `latest.json` of the repository's newest release. A release of anything else has to be published with `--latest=false`, or they find nothing.

For a fork that ships its own builds:

1. Make a key with `npx tauri signer generate -w <file>`. Put the public one in `src-tauri/tauri.conf.json` and the private one, with its password, in the repository's secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep a copy somewhere safe: without it, installed apps can never be updated again.
2. Change the two addresses of the updates there too (`runtime` and `updater`), and the identifier, so both apps can be installed side by side.
