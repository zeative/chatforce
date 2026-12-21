# Chatforce for iPhone

The native app for Chatforce HQ, built with Expo (React Native, SDK 58). It follows the iOS board in `hq/design/ios`: Discord's iPhone layout, Chatforce's own look, iOS parts (tab bar, sheets, switches, menus) as the supporting cast.

It runs on demo data for now (a made-up company, Kite Labs). Nothing talks to a real HQ server yet.

## Try it on your iPhone

1. Install Expo Go from the App Store and sign in.
2. Start the dev server signed in to the **same** Expo account (Expo Go on a physical iPhone refuses a server signed in as someone else):

   ```sh
   npm install
   npx expo login        # or set EXPO_TOKEN
   npx expo start --tunnel
   ```

3. Scan the QR code with the iPhone camera.

Lock Screen, Live Activity, widgets and the Dynamic Island need a development build; Expo Go can't show them.

## Layout

- `src/app` – routes (Expo Router). `(tabs)` holds Home, Notifications and You; chats, work logs and sheets are pushed on the root stack.
- `src/components` – the message row, the chat and composer, small UI parts.
- `src/data.ts` – the demo data. `src/store.tsx` – sending, replies, pins, reactions, read state.
- `src/theme.ts` – the web's colour tokens and DM Sans.

Before calling something done: `npx tsc --noEmit` and `npx expo lint`.
