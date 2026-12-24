# Data safety form

Answers for *App content > Data safety*, taken from what the code does. Google's own words:
[Provide information for the Data safety section](https://support.google.com/googleplay/android-developer/answer/10787469).
You sign this form, so read it before you send it, and go through it again whenever a library or a network call is added.

## What the app does

| What | Where it goes | In the code |
| --- | --- | --- |
| Every request about the user's work | Only to the server address the user entered. No analytics or ads | `src/hq/client.ts` |
| Looking for updates | To Expo, over https, at every start: version, channel, a random ID of the installation and, once after an update failed to start, which one and the error. Expo stores the ID and the IP address as this app's service provider ([what it sends](https://docs.expo.dev/eas-update/store-privacy-declarations/)). An app from Play asks nobody else; one installed from an APK also reads a file on GitHub | `expo-updates`, `src/update.ts` |
| The scanner's own diagnostics | To Google, over https: phone model, app version, an installation ID, timings and error codes. Google's ML Kit sends them by itself and passes them to nobody ([what it collects](https://developers.google.com/ml-kit/android-data-disclosure)) | `expo-camera` brings ML Kit |
| Password or pairing code | To that server, once, to sign in. Never stored | `src/hq/client.ts` |
| Session cookie, one for each server | Kept in the Android Keystore with `expo-secure-store`, sent only to the server it is from, deleted on sign out | `src/hq/client.ts` |
| Device name ("Sam's Pixel") | To that server when pairing by code, so its owner can tell signed-in phones apart | `src/hq/client.ts` |
| Messages, reactions, settings | To and from that server | `src/store.tsx`, `src/hq/settings.ts` |
| Photos | Only the ones the user picks in Android's photo picker, to that server | `src/components/chat.tsx` |
| Camera | Reads the pairing code on the phone. No picture is kept or sent | the scanner |
| Preferences (the servers' addresses and names, what was read, messages not sent yet, notification choices) | Stay on the phone | `src/store.tsx`, `src/hq/environments.ts` |
| Reports of AI answers | To `extra.reportUrl` in `app.json`, or to the user's own server while that is empty | `src/app/report.tsx` |

## The answers

**Does your app collect or share any of the required user data types?** Yes.

Google counts data as collected when it leaves the phone, "irrespective of whether data is transmitted to you or a third-party
server". Its help page has an exception for a user's own cloud drive, but says nothing about a self-hosted server, so this kit
declares what is sent. Declaring too much costs a line in the listing; declaring too little is a policy violation.

**Is all of the user data collected by your app encrypted in transit?** No.

Over the internet the app only accepts https. To an address on the user's own network (192.168.…, `nas.local`) it also accepts
http, because such servers rarely have a certificate. If you want to answer Yes, take http out of the Play build
(`isLocal` in `src/hq/address.ts`).

**Which account creation methods does your app support?** The app doesn't let users create an account.

It signs in to a server that already has a password. This stays true as long as the *first* password can only be set in the
browser. Letting the app do it would bring in Google's
[account deletion rule](https://support.google.com/googleplay/android-developer/answer/13327111).

**Do you provide a way for users to request that their data is deleted?** Yes: `[SUPPORT EMAIL]`, for reports they sent you.
Everything else is on the user's own server, and they delete it there.

### Data types

Tick these and nothing else. For each one: **collected, not shared**, **not processed ephemerally**.

| Section | Type | Required or optional | Purpose |
| --- | --- | --- | --- |
| Messages | Other in-app messages | Required | App functionality |
| Photos and videos | Photos | Optional | App functionality |
| App activity | Other user-generated content (settings, instructions, reports) | Optional | App functionality |
| Personal info | Other info (the device name) | Optional | App functionality, Security |
| Device or other IDs | Device or other IDs (the installation IDs of Expo's updates and of ML Kit) | Required | App functionality, Analytics |
| App info and performance | Crash logs (an update that failed to start) | Required | Analytics |
| App info and performance | Diagnostics (ML Kit's timings and error codes) | Optional | Analytics |

"Shared" stays empty: the app itself passes nothing to anyone else. What a user's server sends to the AI providers they
connected happens on their server, by their choice, and `docs/privacy.md` says so.

Not collected: location, contacts, calendar, files, audio, health, financial info, browsing, advertising ID.

## Permissions this rests on

The camera is the only permission a user is asked for. The rest is `INTERNET`, `ACCESS_NETWORK_STATE` and what libraries need
without asking. There is no microphone, storage, vibration or notification permission; anything of that kind should not be there.
Check with:

```sh
aapt2 dump permissions app-release.apk
```
