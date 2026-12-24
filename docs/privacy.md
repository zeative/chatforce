<!--
  Fill in every [BRACKET] before you publish this, and delete this note.
  It describes the Chatforce app and server as they are in this repository. If you change what they send or store, change this too.
  As it stands, it is about an app built without a report address (`extra.reportUrl` in hq/mobile/app.json is empty): reports go to
  the server the phone is signed in to, never to you. If you set an address, they come to you instead: then use the texts in the
  comments that start with WITH A REPORT ADDRESS, and delete the ones they replace.
-->

# Chatforce privacy policy

Effective [DATE]. This policy covers the Chatforce app for Android and iPhone, published by [PUBLISHER NAME] ("we").

## In short

Chatforce is software you run yourself. The app connects to the servers whose addresses you enter, and to none until you add one. There are two exceptions, described
below: it looks for new versions of itself, and Android has its own code scanner. We don't run those servers, we can't see what is on them, and we have no account for you. The app has no ads, no analytics and no tracking.

## Who is responsible for what

- **The person who runs the server** you connect to decides what is stored there, for how long, who can see it and which AI
  services it uses. If that is you, it is up to you. If it is someone else, such as your employer, ask them.
- **We** publish the app. It sends us nothing about you or your work. We see how many phones run each version, and what your app
  store tells every publisher.
<!-- WITH A REPORT ADDRESS, instead of the line above:
- **We** publish the app. It sends us nothing about you or your work, except a report you choose to send. We also see how many phones
  run each version, and what your app store tells us.
-->

## What the app handles

| What | What happens with it |
| --- | --- |
| The addresses of your servers, and the names you give them | Kept on your phone, so you don't have to type them again |
| Your password or pairing code | Sent to that server once, to sign in. Not kept on the phone |
| The sign-in sessions, one for each server | Kept in your phone's secure storage (Android Keystore or iOS Keychain). Deleted when you sign out |
| Your device's name | Sent to your server when you connect with a code, so signed-in phones can be told apart |
| Messages, reactions, settings | Sent to and loaded from your server |
| Photos | Only those you pick. Sent to your server |
| Camera | Used only while you scan a pairing code. The picture stays on the phone and isn't kept. On Android the scanner is Google's ML Kit, which sends Google technical data about itself: phone model, app version, an installation ID, speed and errors, never the picture or the code ([details](https://developers.google.com/ml-kit/android-data-disclosure)). Type the code instead and the scanner is never started |
| What you have read, what you typed and haven't sent, and your choices in the app | Kept on your phone |
| Updates | The app asks Expo, which delivers new versions for us, whether there is one. It sends the version you have, a random ID of this installation and, if an update failed to start, which one and why. Like any request, it shows your IP address. Expo uses this to deliver and count updates, not for advertising ([details](https://expo.dev/privacy-explained)). An app you installed from an APK also asks GitHub which APK is the newest, and sends nothing else |

The app never reads your location, contacts, calendar, call history or advertising ID.

The demo runs entirely on your phone.

## Your server and AI providers

A Chatforce server sends messages, files and instructions to the AI providers that its owner connected, so that the agents can
answer. It may also send text or sound to a voice service, and messages to Discord or other tools, if its owner set those up. Each
of them handles that data under its own terms and privacy policy. We have no part in it and don't receive any of it.

## Reports

If you report an answer from an agent, the report goes to the server you are signed in to: the reason you chose, what you wrote, and
the reported message. It is kept there, and whoever runs that server can read and delete it. We don't receive it.

<!-- WITH A REPORT ADDRESS, instead of the paragraph above:
If you report an answer from an agent, we receive the reason you chose, what you wrote, and the reported message if you left it
included. The app shows where a report goes before you send it. We use reports only to look into the problem and improve the app. We
delete them after [NUMBER] months, or sooner if you ask.
-->

## Sharing

We don't sell data, and we don't share it with anyone, unless the law requires us to.

## Security

Over the internet the app connects only with https. To an address on your own network it also accepts http, which isn't encrypted;
use https there too if others share that network. Sign out on a phone you give away, and end its session in your server's settings
if you lose it.

## Keeping and deleting data

- **On your phone:** sign out to delete the session. Remove a server under Environments to delete everything the phone kept about it.
  Uninstall the app to delete the rest.
- **On your server:** delete it there, or ask the person who runs it. We can't do it for you, because we have no access.
- **With us:** there is nothing about you to delete. The ID that comes with a check for updates is random and goes when you uninstall
  the app.
<!-- WITH A REPORT ADDRESS, instead of the line above:
- **With us:** write to [PRIVACY EMAIL] to have a report deleted. We answer within 30 days.
-->

## Children

Chatforce is a work tool for adults. It isn't meant for anyone under 18.

## Your rights

Depending on where you live, you can ask for a copy of your personal data, or have it corrected or deleted. For data on a Chatforce
server, a report included, ask the person who runs it. You can also complain to your data protection authority.
<!-- WITH A REPORT ADDRESS, add: For a report you sent us, write to us. -->

## Changes

We post changes here and update the date at the top.

## Contact

[PUBLISHER NAME]
[POSTAL ADDRESS, if your country requires one]
[PRIVACY EMAIL]
