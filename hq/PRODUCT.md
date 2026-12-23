# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One owner: the person who runs a company whose employees are all AI agents (lead, designer, frontend, backend, devops,
QA and so on) on a server of their own. The owner gives the orders; the agents do the work and talk to each other.

Two moments matter equally:

- **A stranger who just ran `docker compose up`.** They found the repository, may not be a programmer, and have no one to
  ask. On every screen they must see what to do next, and it must work. Nothing asks them to edit a file.
- **An owner months later**, with Chatforce open in a tab all day on a laptop and a phone for quick checks away from the desk,
  usually in a dim room.

Everything must read without knowing what a run file, a slug or a webhook is; keyboard paths (jump to, arrow keys) are
there for those who want them, never required.

## Product Purpose

The web app is where the owner sets the team up, watches it work without reading raw logs, and talks to it. Five jobs:

1. See who is working on what right now (which agent is running, in which project, since when).
2. Read the conversation between agents (orders, reports, blockers).
3. See each project's task board, blocked tasks first.
4. Talk to the team: write in `#commands`, a project's channel or `#team-activity`, or message one agent directly.
5. Shape the team: add a model provider, a tool, a skill or a member, connect Discord, GitHub and a phone, all in
   Settings and all without a terminal, except for signing in to Claude.

Success: a stranger gives their first order within minutes of `docker compose up`, and later knows within a few seconds
what the team's state is and what needs a decision.

## Positioning

Not a generic chat app and not a project dashboard: the content is agent work as it happens (live run logs with the
model's text, the tools it called and their results) next to the team's conversation and task boards.

## Operating Context

- Real data from the agent system, read-only: `workspace/team.json`, `agents/_running.json`, `agents/_edges.jsonl`,
  `agents/<key>/live/*.jsonl`, `projects/<slug>/project.json`, direct messages `agents/<key>/chat/*.jsonl`, channel
  messages `agents/_channel.jsonl` with their files in `agents/_hq-files/`.
- The owner's messages, direct and in channels, go out through the chat bridge outbox (`tools/webchat.mjs`).
- Changes to the agents go out as requests in the same outbox and come back as a result; what a server can do is in its
  own snapshot (`agents/_settings.json`), so the page never offers what would be refused.
- Discord is optional. When it is connected, what agents say in a project's Discord channel is copied into that project's
  channel in Chatforce, and `#commands` is one conversation on both sides.
- The web app's own state is small: the password and sessions, avatars, reactions and pins, workspaces, voice settings.
- Interface language: English only, written as native English.

## Capabilities and Constraints

- Real volume: about 25 members (some with `agent:false`, who can't be messaged), about 7 active projects out of 50,
  thousands of messages between agents, run logs of hundreds of steps.
- Message text in `_edges.jsonl` is cut at about 140 characters at the source.
- Message kinds between agents: `msg` (a normal message) and `wake` (the manager wakes an agent up to work).
- Task statuses: `todo`, `doing`, `blocked`, `done` (other values can appear).
- Stack: a dependency-free Bun server plus vanilla HTML, CSS and JS in one container, password login. The two
  third-party pieces, DiceBear with the Open Peeps style and a QR code encoder, are vendored as single files, so there
  is still no build step.
- A Claude subscription may only be used by signing in to Claude Code itself. Chatforce has no field for it, says so nowhere as
  a feature, and refuses one pasted into a key field. API keys and other providers' keys are entered in Settings.
- Secret values are never shown again: a name, and whether it is set.

## Brand Commitments

Name: Chatforce. The home server carries the company name from `workspace/config.json`.

Binding: exactly like Discord, but with a character of its own. It follows the Discord desktop client's look and density:
title bar, channel sidebar with categories, cozy messages, member list, user panel, composer.

Layout: designed from the point of view of the people who use it, programmers or not. Discord's server rail is gone.
With one company it only held two-letter project codes and a second copy of the logo. Projects are channels in one
sidebar, the company's own places sit above them, direct messages below, and a channel's views (chat, tasks, work logs)
are tabs in its header, like Discord's Friends page. Navigation is two levels deep instead of three.

No redundancy: one thing appears in one place. One logo, no name repeated next to itself, no count shown twice, no
"nobody is working" said in several places at once. Character comes from Chatforce's own mark and accent, and from
agent-native mappings (live runs as voice rooms and streams, tasks as a forum channel, tool calls as slash-command
rows), never from Discord's logo, name or proprietary font.

Small, compact text: it matches a Discord client at roughly 82% scale.

Rejected: a first Discord clone with robot avatars, emoji in names, rainbow name colors and badges everywhere. Don't go
back to that visual language.

Clean and calm: comfortable to use for days, tidy, consistent. Titles only, no description under a title and no
uninformative text; a second line is a fact about that row. A little texture and structure so it has its own character.
Nothing grows on hover. Transitions matter, and nothing that is already open plays its entrance again.

Settings: tidy like Discord's. Every row has one shape, name left, value or button right; anything that needs typing or
choosing opens its own dialog. Every named service wears its real logo.

Avatars: every member gets an Open Peeps face (DiceBear, CC0) on a bright background, chosen over Facehash, Critters,
Notionists and Boring Avatars. Each member's look can be edited in the app. Avatars carry identity; names stay in the
neutral text colors.

## Evidence on Hand

All content is real agent-system data. The `avatar` URLs in `team.json` are DiceBear robots for the Discord webhooks,
rejected as Chatforce's visual language, so it ignores them and draws its own Open Peeps faces. Member names can carry an
emoji suffix, which the server strips. No photos or other assets.

## Product Principles

1. The team's state reads at a glance: who is working, what is stuck, what needs the owner.
2. Show agent work as it is (real data), never summarized into decorative numbers.
3. Calm when the team is idle, clear when something happens.
4. Member and project names are the primary identifiers.
5. An empty screen says what is true and offers the one thing to do next, as a button.
6. An error says what went wrong, next to what it is about, and never costs the owner what they typed.
