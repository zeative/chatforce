# Design

How Chatforce looks and why. `PRODUCT.md` holds who it is for and the owner's binding decisions; this file is
the visual system that follows from them. The source of truth for every value is `public/app.css`.

## Direction

The Discord desktop client in look and density, measured from the owner's own client (which runs at about 82%
scale), folded into one company: Discord's server rail is gone and the company's projects are channels in one
sidebar (PRODUCT.md, "Layout"). Chatforce's character comes from three things only: the hi-vis orange accent, the
Crescendo mark, and agent-native mappings of Discord's furniture (agents at work as users in a voice channel, tasks
as a forum channel, work logs as threads, tool calls as slash-command rows). Never Discord's logo, name, blurple or
proprietary font.

## Color

Dark only (`color-scheme: dark`). Surfaces step up in lightness, never in hue.

| Token | Value | Use |
| --- | --- | --- |
| `--base` | `#27282c` | Title bar and sidebar (the window's chrome) |
| `--surface` | `#2c2d32` | The main sheet: channel and member list |
| `--raised` | `#323338` | Composer, inputs, secondary buttons |
| `--deep` | `#222327` | Popouts, cards, code |
| `--sel` / `--hover` | `#3b3c41` / `#313237` | Selected and hovered rows |
| `--strong` / `--text` / `--sub` / `--muted` | `#ffffff` / `#f1f1f2` / `#dbdee1` / `#8e9096` | Names and titles / headings / message text and body copy / labels, timestamps, secondary lines |
| `--accent` | `#ff7a2b` | The mark, AGENT tags, mentions, the owner's name, primary buttons, selection rings |
| `--ink` | `#1b1b1f` | Text on the accent |
| `--green` / `--red` | `#23a55a` / `#e5393d` | Working status and live rings / errors and unread badges |

The accent is rare on purpose: one primary action per view, plus identity markers. Names stay in neutral text
colors; avatars carry identity. Message text is `--sub`, one step calmer than the names above it, as in Discord, so
long reading sessions stay comfortable.

## Texture

Two quiet materials give Chatforce its own feel without moving away from Discord's greys:

- **Grain**: one 180px fractal-noise tile (`--grain`) on every surface (window, sidebar, channel, member list, user
  panel, popouts, menus, modals, login), blended with `overlay` in sRGB so each surface keeps its measured colour
  on average (checked: `#27282c` stays 39/40/44). It reads as material at 1:1 and disappears at a glance.
- **Dot grid** (`--dots`, `--dots-dark`): 1px dots on a 16px (12px on banners) grid, only where a surface needs
  structure: behind the login card (fading out radially), the top of a channel's intro (fading down), over
  the colour of profile, popout and editor banners, and under the Team graph (where it pans and scales with the
  canvas). Nowhere else.

## Type

DM Sans (variable, self-hosted, latin and latin-ext). Compact, as the owner asked:

- Body 13.5/18, small 12.5, extra small 11. Counts and times use tabular figures.
- Section labels: 11px, bold, uppercase, `--muted`, 0.02em tracking (Discord's category style). The same style
  for channel categories, member list groups, board groups, profile sections, editor sections and table heads.
  Never uppercase a label whose letters kern badly at that size (the run log's Input and Output stay in sentence
  case).
- Headings: profile names 18 to 19px bold; modal titles 20px extra bold with slight negative tracking.
- Monospace only for code and tool input or output.

## Copy

English only, written as native English.

A title says what the place is; nothing restates it underneath. No topic line under channel names (a work log keeps
its facts: project and start time), no paragraph under a channel's welcome title, no subtitle on the login card
or in the avatar editor, no explanation under empty states (an error keeps its cause). Labels name the thing, not
the category of the thing (no "Tags" in front of tag chips).

Nothing says the same thing twice on one screen. One logo (the title bar). A channel's header shows its short name
(`#website-redesign`); its welcome at the top of the history shows the full project name instead, and the company's
name for `#team-activity`. A count lives in one place (a board's group heading, not also on its filter chips). The
owner isn't listed among the people they manage (the user panel already shows them), and the user panel doesn't
say "Online" about the person looking at it. A direct message has no intro card, since the header and the profile
panel already say who it is with.

## Layout

Title bar (32px), then the sidebar (272px) as part of the window's chrome, and the main column as a sheet laid into
it: a 1px `--tile` border on its top and left and a 9px radius where the two meet. The sheet holds the channel
header (40px), the channel and the member list (222px). The user panel floats over the foot of the sidebar.

- **Title bar**: the mark and "Chatforce" on the left (the only logo on screen), the jump-to field in the middle,
  the connection state on the right only while reconnecting.
- **Sidebar**, top to bottom: the company menu (its name and a chevron), then the company's own places (Overview,
  Team, `#team-activity`), a hairline, the PROJECTS category with one channel per active project (its slug; the
  full name is the tooltip), and DIRECT MESSAGES. Navigation is two levels: a sidebar row, then a tab.
- Under 1180px the member list becomes an overlay. Under 760px the title bar is dropped, the sidebar slides in from
  the left over a scrim, and a search button in the channel header opens jump-to.

## Components

- **Messages**: Discord's cozy layout, a head row (32px avatar, name, time) and follow-ups that show the time on
  hover. Text runs at most 860px wide. A short conversation sits at the bottom, next to the composer. A red "new"
  divider marks what arrived while the owner was away; what lands while they watch, or after they write, gets none.
  In a channel, who a message went to leads it as a mention (`@CEO tambah dark mode`) unless the text already
  mentions them, so the owner sees where each order went without a separate "sent to" line.
- **Hover toolbar**: hovering a message (or focusing into it) floats a compact toolbar over its top right edge:
  Add Reaction, Reply, More (⋯), 28px buttons. It's one element moved between rows, so it never multiplies, and it
  stays put while its menu is open. Touch has no hover; a long press opens the menu instead.
- **Message menu**: Discord's, minus what Chatforce has no use for (threads, reminders, apps, reports): four quick
  reactions on top (the most used first), Add Reaction › (an 8-column emoji grid beside the menu), then Reply,
  Forward; Copy Text, Pin Message, Mark Unread, Copy Message Link, Speak Message; and Copy Message ID last.
- **Reactions**: the owner's, kept by the server (`STATE_DIR/marks.json`), not sent to agents. They sit under the message as
  24px pills, emoji and count, tinted orange; clicking one takes it back, the smiley after them (on hover) adds one.
- **Pins**: a pin in the header opens the conversation's pinned messages, newest first, each with Jump and ×.
  `#team-activity` lists the pins of every channel. Jump scrolls to the message and flashes it.
- **Message links and ids**: a message's id is a short hash of what names it, the same in its project's chat and in
  `#team-activity`; its link is the conversation's plus the id (`#/dm/backend/ofastdwbih`), and opening one scrolls
  to the message and flashes it.
- **Forward**: Forward opens jump-to as "Forward to…", listing channels and agents; choosing one opens it with the
  message quoted in the composer (`> Forwarded from Backend Dev in #project`), waiting for the owner's own words.
- **Replies**: Reply puts a "Replying to Name" bar above the composer (Escape or × cancels it). The message is sent
  as `> @key: snippet` plus the text, and shows as Discord's reply line above the message: a curved spine, a 16px
  avatar, the name and a one-line snippet that jumps to the quoted message and flashes it.
- **Jump to present**: scrolled more than 320px up, a 30px bar sits on the composer (tucked under its top edge, or
  floating 6px above a note): "You're viewing older messages" on the left, "Jump to present" on the right. Messages that
  land below while you read turn the left side into "2 new messages" in the accent text. A click glides back to the
  end (skipping to the last two screens first); sending a message jumps there at once.
- **Context menus**: right-click (or the menu key, Shift+F10, or a long press) on a message, person, channel, direct
  message, task card, work log or tool step opens a 188px menu at the pointer, Discord's current style: 30px rows of
  13px text with the icon first, a quiet white-tint hover (never the accent), a red item for anything destructive,
  separators between groups, a chevron on an item with a submenu. Arrow keys move (in the emoji grid, in both
  directions), → opens a submenu, ← and Escape leave it. Links, code and selected text keep the browser's own menu.
  Under 760px it's a bottom sheet, and a submenu takes the sheet's place.
- **Tooltips**: every icon button and truncated label explains itself in Discord's black tooltip with an arrow,
  after 300ms (instantly while another tooltip was just open), also on keyboard focus. A timestamp's tooltip is the
  full date. The `title` attribute is never used.
- **Updates**: when a new version is ready, a small orange Update pill sits at the right of the title bar, on the phone at the right
  of Home's heading; nothing shows before that. Looking for one by hand is a single row, at the foot of the Settings sidebar in the
  desktop app and under About on the phone's You tab: "Check for updates" with the version at the end, which turns while it looks,
  counts the download, and becomes "Restart to update" in orange.
- **Toasts**: one short line at the bottom center for 1.8s after copying something, or after a check that found nothing new.
- **Sidebar shortcuts**: a project row shows Tasks and Work logs icons on hover, `#team-activity` shows Work logs, a
  direct message row shows × to close it (it comes back when a new message arrives).
- **Live line**: while an agent runs, a line above the composer says who and what, in words, from the run's latest
  step: `Backend Dev · Editing limit.ts 2m 32s`. The phrase shimmers (a light band sweeping the text, 2.2s); the
  same phrase shows under the name in the member list, on the Team page and in the tooltip of the at-work row.
- **Thinking**: right after the owner writes to an agent that isn't running yet, a placeholder message with
  the agent's avatar and a shimmering "Thinking…" holds the place of the answer, for up to 90 seconds.
- **Streaming**: only text an agent is writing live streams (a reply marked live, or the text being written in a
  work log). Each piece that arrives is let out a word at a time over about a second, the way Claude's apps show
  it: each word fades in out of a 3px blur over 0.56s, so the text settles rather than ticks out letter by letter. A
  pulsing accent dot ends it until the reply is complete. A message that arrives whole (a Discord answer in
  #commands, a finished reply, a work log step) just appears with the message's own entrance, never typed out.
- **At work**: under a working agent's name (member list, Team page, task cards) a small green terminal icon leads
  the shimmering step phrase.
- **Activity**: in a direct message, the tool calls between two replies fold into one row, "Ran 2 commands, read 3
  files · 5 steps". While steps are still running it shows the current one, shimmering. Opening it lists each step
  (name, what it was for or its input, and a check, a cross or a spinner); the steps fade in 24ms apart.
- **Copy code**: a code block shows a copy button at its top right on hover.
- **Composer**: one in every channel and direct message, placeholder `Message #channel` / `Message @name`, Enter
  sends, Shift+Enter breaks the line. It is the same element across repaints, so the caret, the draft and an open
  mention list survive new messages arriving, and a draft stays with its conversation when you switch away and back.
  A message just sent shows at once at 55% opacity until the bridge has recorded it; if the bridge isn't picking
  messages up, a yellow note above the composer says so. 16px text under 760px so iOS doesn't zoom.
- **Mention list**: typing `@` in a channel opens Discord's autocomplete above the composer, the composer's width:
  an "Agents" heading, then rows (20px avatar, name, `@key` muted on the right). Arrow keys move, Enter or Tab
  inserts `@key `, Escape closes it and nothing else.
- **Attachments**: images first, then video, sound, and file cards, 4px apart. One image shows at its own shape, at
  most 420 × 320px with 8px corners; two to five-plus become Discord's mosaic (2 across, 1 tall + 2, 2 × 2, 3 across),
  cropped to fill, 420px wide. A file card is a `--deep` row 420px wide: a 28px icon, the name in link blue over its
  size in muted 11px, and a download icon on the right.
- **Image viewer**: the image over 90% black with a 4px blur of the app behind. Top left, the sender's 32px avatar,
  name and full date; top right, a pill of 36px tools (zoom, open original, download) and a separate 44px close.
  44px round arrows at the sides when the channel has more images, a name and "3 of 12" at the bottom. Click the
  image to zoom (full size, at least twice the fitted size, centred where clicked; drag to look around); Escape
  unzooms, then closes; a click beside the image closes; on touch, swipe sideways for the next one, down to close.
- **Uploading**: the + circle at the composer's left opens the file picker. Files wait in a tray on top of the
  composer: 128px cards (an 88px preview or icon, the name, the size), a round × on each, scrolling sideways.
  Dragging files over the window shows one accent card, "Upload to #channel". While a message uploads, its files are
  one card with the progress (a 4px accent bar, the percent in tabular figures) and a ×; cancelling puts the text
  and files back in the composer.
- **AGENT tag**: only where a member is introduced (popout, profile panel, avatar editor). Every member but the
  owner is an agent, so the tag on every message and list row told nothing; the owner keeps the crown in lists.
- **Sidebar rows**: 27px channel rows with an 18px icon; 32px direct-message rows with a 24px avatar and status
  dot. Unread rows turn white and bold with Discord's white pill at the left edge. Categories collapse and keep
  showing the open and unread rows.
- **At work**: an agent who is running sits under the project they work in (or under `#team-activity` for work
  outside the listed projects), like a user in a voice channel: 20px avatar with a green speaking ring, name, a red
  LIVE tag. Clicking opens the work log, and only that row is selected, not the project above it.
- **Direct messages**: conversations only, newest first, plus the one that is open. A plus in the category header
  starts a new one (jump-to, filtered to people); with no conversations yet, the category shows a single "New
  message" row instead of the plus.
- **Channel tabs**: Chat, Tasks and Work logs (no Tasks on `#team-activity`) sit in the header after the channel
  name, Discord's Friends-page tabs: 26px, the current one on `--sel`. Tabs are links, so every view has its own URL.
- **Work logs**: a channel's runs, newest first, grouped under day dividers like messages: 54px rows with a 32px
  avatar, the name (and LIVE while running), the project (on `#team-activity`) and the start time. A work log opens
  like a Discord thread: the header reads `# channel › agent`, the channel part links back to the list.
- **Jump to**: Discord's quick switcher, from `Ctrl K` / `⌘K`, the title bar field, the plus next to direct messages
  A 560px card 14vh from the top: a 46px input, then rows (icon or avatar, name, the full
  name or "Working in …" muted on the right). Empty, it lists recent places; `#` filters to channels, `@` to people.
  Arrow keys move, Enter goes, Escape closes and returns focus.
- **Member list**: grouped Working, Online, Standby with uppercase labels; the owner isn't listed. Standby rows are
  dimmed to 40% and come back on hover. Hidden on the Team page, which is the same list at full width.
- **Team**: two tabs, Graph (the default, `#/team`) and List (`#/team/list`).
  - **Graph**: the team as a tree read left to right on the dot grid: the owner, the Manager, the lead and any
    workspace leads (team.json `workspace`), then the people they lead. Members folded into another (`mergedInto`)
    or let go (`firedAt`) aren't drawn. Cards are 212 × 42px in `--deep`: a 28px avatar with its status dot, the
    name, and what they do (the first clause of the role) or, at work, a green terminal icon and the shimmering step.
    Standby cards sit at 78%. Lines are right angles with round corners in quiet grey; the way from the owner to
    anyone at work is green. Clicking a card selects it (an accent ring): everyone it doesn't work with fades, dashed
    accent curves join it to the six it works with most (agents/_edges.jsonl, wakes and messages), and a 288px card
    at the top left (the tree's empty corner) shows the role, where and since when they work, the model, "Works
    with" (five people, with when they last talked; a row selects that person) and Message and Watch work log.
    Escape or a click on the canvas lets go. Drag or scroll to move around, pinch or Ctrl+scroll to zoom, + and -
    keys too; zoom in, zoom out and fit sit at the bottom left. The view fits the tree when it opens and when the
    window changes, until you move it. Search fades whoever doesn't match. Under 640px the tree becomes an outline
    (one row each, indented 22px per level, the lines down the left) and the card a sheet at the bottom.
  - **List**: everyone but the owner in the member list's groups, each row with what the member does (or what they
    are working on), and buttons to message them or watch their work. Rows stop at 900px.
- **Board**: a forum channel; tags (Blocked, Doing, Queued, Done) filter it and carry no counts, because each group
  heading already does. A card shows only its number (`#98`) before the title, never its status again, and says
  "Working on it" only on an in-progress task whose owner is running in that project.
- **Overview**: a table of active projects (name over `#slug`, done, blocked in red text when there are any,
  queued, who is working, created). No tiles or badges.
- **Popouts**: `--deep` cards with a 60px banner in the member's avatar color, an 80px avatar, and a pencil on the
  banner that opens the avatar editor.
- **Modal**: centered card on a 72% black backdrop, header with title, description and close button, a `--base`
  footer with a plain Cancel and an accent primary button. Full screen under 760px. Escape closes it, Tab stays
  inside it, and focus returns to what opened it.
- **Buttons**: 32px high, 7px radius. Accent for the one primary action, grey (`#45464c`) for secondary, plain text
  for cancel. Disabled is grey on grey (`#3c3d42` / `#75777d`), never a faded accent.

## Avatars

Open Peeps faces (Pablo Stanley, CC0) rendered by DiceBear in the browser. Nothing is fetched from outside.

- **Seed**: the member's key (`owner` for the owner), so every face is stable and different without setup.
- **Shape**: a circle, with the whole peep (head and shoulders) unzoomed; it stays readable down to 16px.
- **Background**: one of eight bright colors picked by a hash of the key, so teammates are told apart at a glance:
  `#5b7cf0 #e0a526 #2f9e62 #d9534f #9b6ae0 #2aa6b8 #e07a3f #d1609c`. A custom look may use any color. The profile
  banner always matches the avatar background.
- **Sizes**: 16, 20, 24, 32, 40, 64, 80 and 96px. Status dots sit bottom right with a ring in the surface color.
- **Motion**: faces hold still. Nothing grows or lifts on hover anywhere; hover is a background or ring
  change. A shuffled or reset look cross-fades in (0.32s, a short blur).
- **Editing**: from any profile, click the avatar (a dark overlay with a pencil shows on hover) or the pencil on the
  banner. The editor has four tabs: Hair, Face (expression and facial hair), Extras (glasses and mask) and
  Colours (skin, hair, shirt, background, plus any color). Option tiles are 12px-radius squares that zoom in on the
  part being picked; hovering a tile previews it in the profile card; the selected tile has a 2px accent ring with
  a 2px gap. A strip shows the look at 40, 32, 24 and 16px.
- **Fallback**: if the renderer can't load, initials on the same background stand in.

## Motion

Motion explains a change; it never decorates. One easing everywhere, `--ease` = `cubic-bezier(0.16, 1, 0.3, 1)`.

- **Focal moment**: a message that lands while its channel is open slides up 8px and glows orange once
  (0.36s, glow fading over 1.8s). What was already there on the first paint never animates, and neither does a
  refresh or clearing a search.
- **Overlays**: popouts grow from the side they open on (0.18s, from 96%), menus drop 4px (0.16s), jump-to drops
  4px over a fading backdrop (0.2s), the modal rises 10px over a fading backdrop (0.3s), the member overlay on narrow
  screens slides in from the right (0.24s) and the sidebar from the left (0.22s). They close instantly.
- **Continuity**: a channel fades in when opened (0.18s), a tool row's detail drops open (0.22s), the search box
  widens from 168 to 232px while focused or holding a query, the editor's tab underline grows in when the tab changes.
- **Feedback**: buttons press down 1px; the send arrow nudges right.
- **Live**: the speaking ring around a working agent breathes slowly (2.4s), the typing dots hop and live phrases
  shimmer; all exist only while an agent is really running or thinking. In the Team graph, small light dots flow
  along the green lines toward whoever is at work (1.2s), and a wake or message that lands while the graph is open
  travels between the two as an orange dot over 0.9s, leaving a faint trail that fades.
- **One entrance**: something animates in when it first appears or really changes, never because the screen
  repainted. A repaint keeps every row that didn't change (the same element, so images, focus and hover survive)
  and only swaps the rows that did; a dialog that's already open is updated in place.
- **One clock**: every looping animation (shimmer, speaking ring, typing dots, spinners, the streaming dot) takes
  its phase from the page clock, so a row that is rebuilt continues the loop instead of starting it over.
- **Reduced motion**: every movement becomes a plain fade, loops stop (shimmer, streaming dot and skeletons hold
  still), streamed text appears as it arrives instead of typing out, the glow on arrivals stays. The Team graph keeps
  its green lines but nothing flows or travels along them.

## Logo

The Crescendo mark: a chat bubble whose three typing dots grow from left to right, a conversation turning into
work. The source files and usage rules live in `assets/brand/` at the repository root.

- On the web it is a single `currentColor` path in the `cf-mark` sprite symbol, in orange: on the login card, and once in
  the app, at the left of the title bar. Never a second copy on the same screen.
- The favicon is the orange tile with the mark drawn larger (72% of the tile) so it still reads at 16px;
  `apple-touch-icon.png` is the full-bleed square version, which the OS rounds itself.

## Icons

Lucide shapes, 1.75 stroke, 16 or 20px, inline from one table in `app.js`.

## Accessibility

- Every interactive element is a real button or link with a label; avatars are decorative (`aria-hidden`) next to
  the name they belong to.
- Focus is a 2px accent outline. Tabs in the editor use the tablist pattern with arrow keys.
- Dimmed standby rows return to full opacity on hover and keyboard focus.
