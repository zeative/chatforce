# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One owner: the person who runs a company whose employees are all Claude Code agents (lead, PM, designer, frontend,
backend, devops, QA and so on) on one server. The owner gives the orders; the agents do the work and talk to each other.

Use scene (assumed, not confirmed): a laptop as the main screen with the HQ tab left open during the day, a phone for
quick checks away from the desk. Usually a dim room or an office in the evening. HQ is replacing Discord, so it is the
only place the owner talks to the team.

Whoever runs Chatforce may or may not be a programmer. Everything must read without knowing what a run file, a slug or a
webhook is; keyboard paths (jump to, arrow keys) are there for those who want them, never required.

## Product Purpose

HQ is where the owner watches the agent team work without reading raw logs. Four jobs, all equally important:

1. See who is working on what right now (which agent is running, in which project, since when).
2. Read the conversation between agents (orders, reports, blockers).
3. See each project's task board, blocked tasks first.
4. Talk to the team: write in a project's channel or `#team-activity` (to the lead, or to whoever is @mentioned), or
   message one agent directly.

Success: within a few seconds the owner knows the team's state and what needs a decision.

## Positioning

Not a generic chat app and not a project dashboard: the content is agent work as it happens (live run logs with the
model's text, the tools it called and their results) next to the team's conversation and task boards.

## Operating Context

- Real data from the agent system, read-only: `workspace/team.json`, `agents/_running.json`, `agents/_edges.jsonl`,
  `agents/<key>/live/*.jsonl`, `projects/<slug>/project.json`, direct messages `agents/<key>/chat/*.jsonl`, channel
  messages `agents/_channel.jsonl` with their files in `agents/_hq-files/`.
- The owner's messages, direct and in channels, go out through the chat bridge outbox (`tools/webchat.mjs`).
- Moving off Discord, step by step (owner, 2026-12-21: "kalau kita switch ke website langsung, gue udah enggak pernah
  buka Discord juga oke... pelan-pelan dulu aja"). Discord keeps working meanwhile: what agents say in a project's
  Discord channel is copied into that project's channel in HQ, and what the owner writes in HQ is answered in HQ.
- The only other thing HQ writes is its own state: custom avatar looks in `STATE_DIR/avatars.json`.
- Interface language: English only, written as native English (owner, 2026-12-21: "English first... semuanya English native aja dulu"). The Indonesian strings were removed; `HQ_LANG` no longer exists.

## Capabilities and Constraints

- Real volume: about 25 members (some with `agent:false`, who can't be messaged), about 7 active projects out of 50,
  thousands of messages between agents, run logs of hundreds of steps.
- Message text in `_edges.jsonl` is cut at about 140 characters at the source.
- Message kinds between agents: `msg` (a normal message) and `wake` (the manager wakes an agent up to work).
- Task statuses: `todo`, `doing`, `blocked`, `done` (other values can appear).
- Stack: a dependency-free Bun server plus vanilla HTML, CSS and JS in one container, password login. The one
  third-party piece, DiceBear with the Open Peeps style, is vendored as a single prebuilt file, so there is still no
  build step.

## Brand Commitments

Name: Chatforce. The home server carries the company name from `workspace/config.json`.

Binding (owner, 2026-12-20): "buat sama persis seperti discord, tp tetep punya karakter" (make it exactly like
Discord, but keep its own character), with a screenshot of the owner's own Discord desktop client as the reference.
HQ follows the Discord desktop client's look and density: title bar, channel sidebar with categories, cozy messages,
member list, user panel, composer.

Layout (owner, 2026-12-21): "pikirkan lagi user experience-nya dari segi layout, di bagian kiri juga itu enaknya
dijadiin apa... sebagai product owner harus paham POV para pemakainya" (rethink the layout, especially the left side,
from the users' point of view, programmers or not). Decision: Discord's server rail is gone. With one company it only
held two-letter project codes and a second copy of the logo. Projects are channels in one sidebar, the company's own
places sit above them, direct messages below, and a channel's views (chat, tasks, work logs) are tabs in its header,
like Discord's Friends page. Navigation is two levels deep instead of three.

No redundancy (owner, 2026-12-21, pointing at the logo shown twice in the title bar and the rail): "ada redundansi...
orang lihatnya agak enggak nyaman... jangan bikin orang enggak nyaman ketika menggunakan ataupun melihat website ini"
(don't make people uncomfortable using or looking at the site). One thing appears in one place: one logo, no name
repeated next to itself, no count shown twice, no "nobody is working" said in several places at once. Character comes from Chatforce's own mark and accent,
and from agent-native mappings (live runs as voice rooms and streams, tasks as a forum channel, tool calls as
slash-command rows), never from Discord's logo, name or proprietary font.

Earlier binding (owner, 2026-12-20): small, compact text ("teksnya kecil-kecil, semuanya compact"); the owner's
Discord runs at roughly 82% scale, and HQ matches that scale.

Rejected: a first Discord clone with robot avatars, emoji in names, rainbow name colors and badges everywhere was
called "AI slop". Don't go back to that visual language.

Clean and calm (owner, 2026-12-21): "buat semua clean, nyaman dipakai berhari-hari, semuanya rapi, konsisten";
"udah ada title enggak usah ada deskripsi lagi... teks-teks yang tidak informatif dan tidak jelas" (no description
under a title, no uninformative text); "sedikit bertekstur, berstruktur" (a little texture and structure so it has
its own character); "pas di-hover avatarnya membesar, itu aneh" (nothing grows on hover); transitions and motion
matter. Discord stays the reference, copied as closely as possible. HQ is heading toward replacing Discord for the
team ("next step-nya ini kita bakal enggak pakai Discord, bakal full di web").

Avatars (owner, 2026-12-20): every member gets an Open Peeps face (DiceBear, CC0) on a bright background, chosen
over Facehash, Critters, Notionists and Boring Avatars ("gw pilih open peeps"). Bright backgrounds were picked over
muted ones ("pakai warna cerah"). Each member's look can be edited in HQ ("Buat supaya bisa nge-custom avatarnya
lagi... ngedit personalize masing-masing karyawan"). Avatars carry identity; names stay in the neutral text colors.

## Evidence on Hand

All content is real agent-system data. The `avatar` URLs in `team.json` are DiceBear robots for the Discord webhooks,
rejected as HQ's visual language, so HQ ignores them and draws its own Open Peeps faces. Member names can carry an
emoji suffix, which the server strips. No photos or other assets.

## Product Principles

1. The team's state reads at a glance: who is working, what is stuck, what needs the owner.
2. Show agent work as it is (real data), never summarized into decorative numbers.
3. Calm when the team is idle, clear when something happens.
4. Member and project names are the primary identifiers.
