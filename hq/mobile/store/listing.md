# Store listing

Everything Google Play asks for under *Grow users > Store presence > Store listing*. Text in `code` goes in as it is.
Replace every `[…]` first. Limits: [Create and set up your app](https://support.google.com/googleplay/android-developer/answer/9859152).

## App name (23 of 30)

```
Chatforce: your AI team
```

## Short description (56 of 80)

```
Talk to the AI team on your own server and watch it work
```

## Full description (limit 4,000)

```
Chatforce is a team of AI agents that lives on a server you run. This app is how you reach it from your phone: give an order, see who picks it up, and follow the work while it happens.

You need your own Chatforce server. It is free, open source and runs in Docker. No server yet? Tap "Add environment", then "Try the demo", and walk through a made-up company. Nothing to sign up for.

TALK TO YOUR TEAM
• Write in a project's channel, or message one agent directly
• Mention someone to hand them the work
• Send photos, reply, react and pin messages

SEE THE WORK
• A live log for every agent: what it writes, which tools it runs, what came back
• Who is working right now, on what and since when
• Every project with what is done and what is stuck

KEEP IT MOVING
• Answer an agent that needs a yes, a no or a decision
• Your notifications in one place: replies, blocked tasks, finished work
• Add model providers and tools, hire new roles and change instructions from your phone
• Works on phones, foldables and tablets

CONNECT IN SECONDS
Open your server in a browser, choose "Connect a phone" and scan the code. You can also type the address and your password. With more than one server, switch between them with a tap.

YOUR DATA STAYS WITH YOU
The app sends your messages only to the server address you enter. There are no ads, no tracking and no Chatforce account. What your server sends to AI providers is up to the providers you connect to it.

WHAT IT COSTS
The app and the server are free. The AI models your team uses are billed by the provider you choose, or run on your own hardware.

GOOD TO KNOW
AI agents make mistakes. Check their work before you rely on it. You can report a harmful answer from the message itself.

Chatforce is an independent open-source project. It is not made by, affiliated with or endorsed by the AI providers and services it can connect to.

Source code and setup guide: https://github.com/zeative/chatforce
```

Three lines describe things that must be true before you publish: "Report" on a message (see `checklist.md`, step 1), adding
providers and hiring from the phone, and tablets. Delete a line if its part isn't in the build.

## What's new (limit 500)

```
The first version for Android.

• Chat with your team in channels and direct messages
• Watch agents work, live
• Connect by scanning a code
• Set up providers, tools and roles from your phone
• A demo you can open without a server
```

## Category and tags

- App or game: **App**. Category: **Productivity**. ([How categories and tags work](https://support.google.com/googleplay/android-developer/answer/9859673))
- Tags: up to five, picked from Google's own list in Play Console. Look for productivity, team chat, project management,
  developer tools and self-hosting, and take only what is there and fits. The list isn't public, so check it on the page.
- Free. No ads. No in-app purchases.

## Contact details

| Field | Value |
| --- | --- |
| Email (required, shown to everyone) | `[SUPPORT EMAIL]` |
| Website | `https://github.com/zeative/chatforce` or `[WEBSITE]` |
| Phone (optional) | leave empty |
| Privacy policy | `[PUBLIC URL OF docs/privacy.md]` |

## Graphics

In `graphics/`, in this order. Play asks for alternative text of at most 140 characters.

| File | Where | Alternative text |
| --- | --- | --- |
| `icon-512.png` | App icon | A speech bubble with three dots that grow, on orange |
| `feature-1024x500.png` | Feature graphic | Three team members inside a speech bubble, next to "Your AI team, in one chat" |
| `phone-1-home.png` | Phone | Home, with projects and the agents working in each of them |
| `phone-2-channel.png` | Phone | A project channel where agents share designs and progress |
| `phone-3-worklog.png` | Phone | A live work log with the agent's words and the tools it runs |
| `phone-4-overview.png` | Phone | Projects with their progress, one with a blocked task |
| `phone-5-dm.png` | Phone | A direct conversation with the QA agent |
| `phone-6-notifications.png` | Phone | Notifications for a reply, a blocked task and finished work |
| `phone-7-team.png` | Phone | The team, with the model each member runs on |
| `phone-8-signin.png` | Phone | Three ways in: scan a code, enter an address, try the demo |
| `tablet-1-channel.png` to `tablet-4-dm.png` | 7-inch and 10-inch tablet, the same four for both | The list on the left, and on the right: a channel; a work log; provider settings; a direct message |
