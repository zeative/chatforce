# Chatforce for Android and iPhone

The phone app for Chatforce: your projects and direct messages, the work as it happens, what an agent waits for, notifications, and all the settings. It opens straight on its main page. From there you add an **environment**, a computer or server Chatforce runs on, or look around in a made-up company with **Try the demo**. Besides that it asks Expo and GitHub for new versions of itself.

Built with Expo (React Native, SDK 58). One code base in the web app's look (`hq/DESIGN.md`): its colors, its type and its words. What the system draws itself, such as tabs, switches, alerts and menus, stays the system's.

## Run it

```sh
npm ci
npm start
```

Install Expo Go on your phone and scan the code in the terminal. If the phone can't reach your computer, use `npm start -- --tunnel`. Expo Go on a real iPhone only opens servers started by the account it is signed in to, so run `npx expo login` first.

**Add environment** is on Home while there is none, and under You, Environments. Three ways in:

| Way | What happens |
| --- | --- |
| Scan the code on your computer (Settings, Connect a phone) | The code is traded for a session of its own. The camera is asked for only here |
| Type the address you open Chatforce at in a browser, then the password or the code | A bare host, a whole page address and a trailing slash all work |
| Open a `chatforce://pair?u=…&c=…` link | Asks first |

Plain `http` works for addresses on your own network (`192.168.…`, `10.…`, `nas.local`, Tailscale) and is refused for everything else (`src/hq/address.ts`). Android can't limit it to address ranges in its own settings, so `usesCleartextTraffic` is on and the app does the limiting.

No server at hand? `hq/test/demo.sh up 4030` starts a server with made-up data in Docker.

## Environments

You can add several; one is open at a time. Each keeps its session, what you've read, the workspace you were in and what you were still writing. With two or more, the name at the top of Home switches between them too.

| Where | What |
| --- | --- |
| The phone's keystore, one entry each | The session. When it ends, the environment stays in the list as "Signed out" and keeps the rest |
| `chatforce.prefs.v1` | The list (`src/hq/environments.ts`) with what the others keep. What the open one keeps lies at the top level, where the app had it when it knew one server only |
| Memory | What was loaded of the others, so going back is instant |

The same environment at another address, or signed in again, is the same row: a server says who it is in `/api/meta`.

Without an open session there is no demo data in sight anywhere: `src/app/_layout.tsx` takes every page but the tabs and the ways in away (`Stack.Protected`), and a link to one ends on Home.

## See the Android look in a browser

```sh
npm run web:android
```

This draws every `.android` file on the web build, with stand-ins from `dev/` for what only a phone can draw (`metro.config.js`). It is for looking at layouts: native parts, gestures and speed need a phone. `npm run web` shows the iPhone's layout the same way. Neither ends up in an app.

## Where things live

| Path | What |
| --- | --- |
| `src/app` | The routes (Expo Router). `(tabs)` has Home, Notifications and You; everything else is pushed on the root stack. A page that shows a team's content belongs inside `Stack.Protected` in `_layout.tsx` |
| `src/components` | The parts: messages, composer, rows, forms, sheets, bars |
| `src/hq` | Talking to an environment: `client.ts` (requests, sessions), `environments.ts` (the list), `map.ts` (its data to the app's), `lines.ts` (a conversation as lines: messages, work, rounds that fold), `settings.ts` (Settings as data), `demo.ts` (a make-believe server for the demo) |
| `src/store.tsx` | What is on screen: the open environment, its projects, messages, drafts and read state |
| `src/data.ts` | The demo company |
| `src/theme.ts` | The web's colors and type, and the measures that differ per platform |

**Platform parts.** `name.android.tsx` and `name.ios.tsx` replace `name.tsx` on that platform; the plain file is for the rest. That is how the top bar, tabs, switches, text fields, touch feedback and haptics differ. Questions go through `src/ask.ts` (`tell`, `confirm`, `choose`, `toast`): alerts and action sheets on iOS, Material dialogs, menus and snackbars on Android. For something small inside a shared file, use `android` from `src/platform.ts`.

**Back.** React Native hooks into Android's Back from Android 16 on. On 13 to 15 `src/components/back.android.tsx` does it, for as long as there is a page to go back to.

**Icons.** `src/icons.ts` gives every icon one name, an SF Symbol and a Material Symbol. After adding one, run `npm run glyphs`. Logos come from the web app: `node hq/scripts/logos.mjs` writes `src/logos.ts`.

**Settings.** The server sends its settings as data and the app draws them, so a new section or form on the server needs nothing here. The format is described in `hq/README.md` and typed in `src/hq/settings.ts`.

**Words.** Names only: no explanations under them. A second line is for a fact about that row. Projects go by their name, never `#slug`, and `#commands` is the Manager. No capitals, three weights (400, 500, 600), no new greys.

**What older servers don't send.** What agents wait for (`asks`), pictures of what they made (`piece`) and how a run went (`end`, `did`, `ms` in `/api/runs`) came later than the app. Without them those things are simply absent; keep it that way.

**Updates.** `src/update.ts` finds and installs new versions of the app; You, Check for updates is the button for it.

## Before you open a pull request

```sh
npm run typecheck && npm run lint && npm run check
npx expo-doctor
```

Look at the screens you changed on both platforms. Read `AGENTS.md` before using an Expo API: SDK 58 differs from older versions.

## Build it

With [EAS](https://docs.expo.dev/build/introduction/), no Android Studio or Xcode needed:

```sh
npx eas-cli build --platform android --profile preview       # an APK to install on a phone
npx eas-cli build --platform android --profile production    # an app bundle for Google Play
npx eas-cli build --platform android --profile development   # a development build, for npm run start:dev
```

EAS keeps the version code (`appVersionSource: remote`) and raises it for each production build. The version people see is `version` in `app.json`; for a release the script below fills it in.

## Releases

`npm run release` sends what is committed to every phone that has the app. With the secret `EXPO_TOKEN` in the repository, [`mobile.yml`](../../.github/workflows/mobile.yml) does it for each change on `main`. The version is `1.0.<commits to the app>`: nothing to raise by hand.

| What changed | What happens |
| --- | --- |
| JavaScript, images, settings in `extra` | An update over the air, with [EAS Update](https://docs.expo.dev/eas-update/introduction/). The app fetches it when it starts and when you come back to it, and runs it from the next start, or at once with **Update** or You, Restart to update |
| Native parts: a library, a permission, the icon, the Expo version | A new APK in the [`android` release](https://github.com/zeative/chatforce/releases/tag/android). The app offers the download, and Android asks before it installs it |

`fingerprint.config.js` decides which of the two it is, so an update never reaches an app it doesn't fit. An update that can't start is dropped by itself, and the app goes on with the one before it.

An app from Google Play takes the same updates once its channel points at them (`npx eas-cli channel:edit production --branch preview`), and never offers an APK: Play brings the native parts.

Whoever has the Expo token can change the app on everyone's phone. Use one of a [robot user](https://docs.expo.dev/accounts/programmatic-access/#robot-users-and-access-tokens) that can reach this project only, and never put it in a file here.

To publish your own copy, change these in `app.json` first:

| Key | To |
| --- | --- |
| `android.package`, `ios.bundleIdentifier` | An identifier of yours. It can't change after the first release |
| `owner`, `extra.eas` | Remove them, then run `npx eas-cli init` |
| `updates.url` | Run `npx eas-cli update:configure`. Otherwise your app asks this project for updates and never gets any |
| `extra.apkUrl` | `latest.json` in your own repository's `android` release, or remove it |
| `extra.privacyUrl` | Your privacy policy. You, Privacy policy opens it |
| `extra.reportUrl` | An address of yours that takes `POST { reason, note, text, from, at, app }` when someone reports an answer. Left empty, reports go to the server the phone is signed in to |

What Google asks for, step by step: `store/checklist.md`.

**Permissions.** The Android app asks for the camera, and nothing else a person has to allow. `blockedPermissions` in `app.json` keeps out what libraries add but the app doesn't use. `plugins/with-android.js` makes the camera optional and lets the app rotate. After adding a library, check the built app with `aapt2 dump permissions app.apk`.
