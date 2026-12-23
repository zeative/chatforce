# Chatforce for desktop

Chatforce in a window of its own, for macOS, Windows and Linux: notifications while it is closed, an icon in the Dock or the taskbar, and it can open when you log in. Built with [Tauri](https://tauri.app), so it uses the system's own web view and the download is a few megabytes.

It is a window onto your own server. The first time, it asks for the address you open Chatforce at. No server yet? [Set one up](../../README.md#quick-start) first.

## Install

| | One line | Or download |
| --- | --- | --- |
| **macOS** 12 or newer, Apple silicon and Intel | `curl -fsSL https://github.com/zeative/chatforce/releases/latest/download/install.sh \| sh` | [dmg](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-mac.dmg) |
| **Windows** 10 or 11 | `irm https://github.com/zeative/chatforce/releases/latest/download/install.ps1 \| iex` | [exe](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-windows.exe) |
| **Linux** (x86-64) | `curl -fsSL https://github.com/zeative/chatforce/releases/latest/download/install.sh \| sh` | [AppImage](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-linux.AppImage), [deb](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-linux.deb), [rpm](https://github.com/zeative/chatforce/releases/latest/download/Chatforce-linux.rpm) |

The line for Windows goes in PowerShell. The scripts ([sh](install.sh), [ps1](install.ps1)) download the newest release, compare it with the release's checksums and install it.

### The first start

The app isn't signed with an Apple or Microsoft certificate yet, so both warn about it when it was downloaded with a browser. With the one line above there is no warning.

- **macOS** says it can't check the app. Close the message, open System Settings → Privacy & Security, scroll down and choose **Open Anyway**. Drag the app to Applications before you open it, or it can't update itself.
- **Windows** says it protected your PC. Choose **More info**, then **Run anyway**.

## Updates

- **The page** comes from your server, so a new version is in the app as soon as you upgrade the server. An open window loads it by itself while you look elsewhere and nothing is half written; until then there is an Update button in the title bar.
- **The app** looks for a new version when it starts, a minute later and then once an hour. At the start it installs it before your server opens. While it runs, it downloads in the background and shows the same Update button. The deb and rpm ask for your password, so they only update when you press it.

An update is only installed when it is signed with the project's key. Check for updates, at the foot of the Settings sidebar, shows the version and looks at once.

## What it connects to

Your server, and GitHub to look for updates. Nothing else, and no usage data goes anywhere. Links to other sites open in your browser.

Plain `http` is accepted for addresses on your own network (`localhost`, `192.168.…`, `nas.local`, Tailscale) and refused for everything else, as in the phone app.

## How it works

| Path | What |
| --- | --- |
| `ui/index.html`, `start.js`, `start.css` | The start page: connect to a server, or say that it can't be reached |
| `ui/shell.js` | Runs on every page before the page's own scripts. Gives the web app `window.chatforceDesktop` and a `Notification` that is the system's own, and draws the window's buttons on Windows and Linux |
| `src-tauri/src/lib.rs` | The window, menus, tray, downloads, links, and the commands both pages can call |
| `src-tauri/src/hq.rs` | Which addresses are accepted, how a server is recognised, and what its page is allowed to ask of the app |
| `src-tauri/src/notify.rs` | Notifications, and which one was clicked |
| `src-tauri/src/appimage.rs` | Linux: keeps the AppImage's own libraries away from the programs it starts |
| `src-tauri/src/update.rs` | Finding, downloading and installing new versions |
| `../public/desktop.js` | The web app's side: the Update button, Check for updates in Settings, the number on the icon, Settings → Desktop app |

**The server's page is a guest.** Only the one address you connected to can call the app, only from the main window, and only a short list: show a notification, set the number on the icon, move and close the window, open at login, check for updates, change the server. It can't read files, run commands or open other addresses inside the app. A page from anywhere else can't call it at all.

**The web app's title bar is the window's title bar.** `data-tauri-drag-region` marks what moves the window; `data-desktop` on `<html>` leaves room for the buttons (`../public/app.css`).

## Work on it

You need [Rust, and on Linux a few libraries](https://tauri.app/start/prerequisites/), and Node.js.

```bash
hq/test/demo.sh up 4010            # a server with made-up data: 127.0.0.1:4010, password demo-password-1
cd hq/desktop
npm ci
node scripts/ui.mjs                # the web app's font, for the start page
npm run dev
npm test
```

`npm run icons` draws the icons again from `assets/brand/icon.svg`.

## Releases

[`desktop.yml`](../../.github/workflows/desktop.yml) builds the app on all three systems, installs each build, signs in to a demo server with it and keeps pictures of that. On `main` it then publishes `desktop-v1.0.<run>`, and installed apps update to it. There is no version to raise by hand.

Installed apps read `latest.json` of the repository's newest release. A release of anything else has to be published with `--latest=false`, or they find nothing.

For a fork that ships its own builds:

1. Make a key with `npx tauri signer generate -w <file>`. Put the public one in `src-tauri/tauri.conf.json` and the private one, with its password, in the repository's secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep a copy somewhere safe: without it, installed apps can never be updated again.
2. Change the address of the updates there too, and the identifier, so both apps can be installed side by side.
