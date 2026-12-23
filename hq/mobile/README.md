# Chatforce for Android and iPhone

The phone app for Chatforce: your team's channels and direct messages, live work logs, tasks, notifications, and all the settings. It talks only to your own server, or to a made-up company inside the app when you tap **Try the demo**.

Built with Expo (React Native, SDK 58). One code base; Android looks like Android (`hq/design/android`), the iPhone like the iPhone (`hq/design/ios`).

## Run it

```sh
npm ci
npm start
```

Install Expo Go on your phone and scan the code in the terminal. If the phone can't reach your computer, use `npm start -- --tunnel`. Expo Go on a real iPhone only opens servers started by the account it is signed in to, so run `npx expo login` first.

The sign-in page takes the address you open Chatforce at in a browser. Three ways in:

| Way | What happens |
| --- | --- |
| Scan the code on your computer (Settings, Connect a phone) | The code is traded for a session of its own. The camera is asked for only here |
| Type the address, then the password or the code | A bare host, a whole page address and a trailing slash all work |
| Open a `chatforce://pair?u=…&c=…` link | Asks first, also when you are signed in somewhere else |

Plain `http` works for addresses on your own network (`192.168.…`, `10.…`, `nas.local`, Tailscale) and is refused for everything else (`src/hq/address.ts`). Android can't limit it to address ranges in its own settings, so `usesCleartextTraffic` is on and the app does the limiting.

No server at hand? `hq/test/demo.sh up 4030` starts a server with made-up data in Docker.

## See the Android look in a browser

```sh
npm run web:android
```

This draws every `.android` file on the web build, with stand-ins from `dev/` for what only a phone can draw (`metro.config.js`). It is for looking at layouts: native parts, gestures and speed need a phone. `npm run web` shows the iPhone's layout the same way. Neither ends up in an app.

## Where things live

| Path | What |
| --- | --- |
| `src/app` | The routes (Expo Router). `(tabs)` has Home, Notifications and You; everything else is pushed on the root stack |
| `src/components` | The parts: messages, composer, rows, forms, sheets, bars |
| `src/hq` | Talking to the server: `client.ts` (requests, signing in), `map.ts` (its data to the app's), `settings.ts` (Settings as data), `demo.ts` (a make-believe server for the demo) |
| `src/store.tsx` | What is on screen: channels, messages, read state, sign-in |
| `src/data.ts` | The demo company |
| `src/theme.ts` | Colours, type and the measures that differ per platform |

**Platform parts.** `name.android.tsx` and `name.ios.tsx` replace `name.tsx` on that platform; the plain file is for the rest. That is how the top bar, tabs, switches, text fields, touch feedback and haptics differ. Questions go through `src/ask.ts` (`tell`, `confirm`, `choose`, `toast`): alerts and action sheets on iOS, Material dialogs, menus and snackbars on Android. For something small inside a shared file, use `android` from `src/platform.ts`.

**Icons.** `src/icons.ts` gives every icon one name, an SF Symbol and a Material Symbol. After adding one, run `npm run glyphs`. Logos come from the web app: `node hq/scripts/logos.mjs` writes `src/logos.ts`.

**Settings.** The server sends its settings as data and the app draws them, so a new section or form on the server needs nothing here. The format is described in `hq/README.md` and typed in `src/hq/settings.ts`.

**Words.** Names only: no explanations under them. A second line is for a fact about that row.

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

EAS keeps the version code (`appVersionSource: remote`) and raises it for each production build. The version people see is `version` in `app.json`.

To publish your own copy, change these in `app.json` first:

| Key | To |
| --- | --- |
| `android.package`, `ios.bundleIdentifier` | An identifier of yours. It can't change after the first release |
| `owner`, `extra.eas` | Remove them, then run `npx eas-cli init` |
| `extra.privacyUrl` | Your privacy policy. You, Privacy policy opens it |
| `extra.reportUrl` | An address of yours that takes `POST { reason, note, text, from, at, app }` when someone reports an answer. Left empty, reports go to the server the phone is signed in to |

What Google asks for, step by step: `store/checklist.md`.

**Permissions.** The Android app asks for the camera, and nothing else a person has to allow. `blockedPermissions` in `app.json` keeps out what libraries add but the app doesn't use. `plugins/with-android.js` makes the camera optional and lets the app rotate. After adding a library, check the built app with `aapt2 dump permissions app.apk`.
