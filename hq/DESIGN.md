# Design

How Chatforce HQ looks and why. `PRODUCT.md` holds who it is for and the owner's binding decisions; this file is
the visual system that follows from them. The source of truth for every value is `public/app.css`.

## Direction

The Discord desktop client, one to one in anatomy and density, measured from the owner's own client (which runs at
about 82% scale). Chatforce's character comes from three things only: the hi-vis orange accent, the Crescendo
mark, and agent-native mappings of Discord's furniture (live runs as voice rooms, tasks as a forum channel, tool
calls as slash-command rows). Never Discord's logo, name, blurple or proprietary font.

## Color

Dark only (`color-scheme: dark`). Surfaces step up in lightness, never in hue.

| Token | Value | Use |
| --- | --- | --- |
| `--base` | `#27282c` | Title bar, server rail, channel sidebar |
| `--surface` | `#2c2d32` | Channel and member list |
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

Two quiet materials give HQ its own feel without moving away from Discord's greys:

- **Grain**: one 180px fractal-noise tile (`--grain`) on every surface (window, sidebar, channel, member list, user
  panel, popouts, menus, modals, login), blended with `overlay` in sRGB so each surface keeps its measured colour
  on average (checked: `#27282c` stays 39/40/44). It reads as material at 1:1 and disappears at a glance.
- **Dot grid** (`--dots`, `--dots-dark`): 1px dots on a 16px (12px on banners) grid, only where a surface needs
  structure: behind the login card (fading out radially), the top of a channel's intro (fading down), and over
  the colour of profile, popout and editor banners. Nowhere else.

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

A title says what the place is; nothing restates it underneath. No topic line under channel names (a run keeps
its facts: project and start time), no paragraph under a channel's welcome title, no subtitle on the login card
or in the avatar editor, no explanation under empty states (an error keeps its cause). Labels name the thing, not
the category of the thing (no "Tags" in front of tag chips).

## Layout

Title bar, then a frame of server rail (64px), channel sidebar (267px), main channel, member list (222px), and the
user panel floating over the bottom of rail and sidebar. Under 1180px the member list becomes an overlay; under
760px the rail and sidebar slide in from the left and the title bar is dropped.

## Components

- **Messages**: Discord's cozy layout, a head row (32px avatar, name, time) and follow-ups that show the time on
  hover. Text runs at most 860px wide. A short conversation sits at the bottom, next to the composer. A red "new"
  divider marks where the owner last read.
- **AGENT tag**: only where a member is introduced (popout, profile panel, avatar editor). Every member but the
  owner is an agent, so the tag on every message and list row told nothing; the owner keeps the crown in lists.
- **Member list**: grouped Owner, Working, Online, Standby with uppercase labels. Standby rows are dimmed to 40%
  and come back on hover.
- **Live**: running agents sit under the LIVE category like users in a voice room, with a green speaking ring.
- **Board**: a forum channel; tags (Blocked, Doing, Queued, Done) filter it. Cards sit under their status group,
  so a card shows only its number (`#98`) before the title, never its status again.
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
- **Motion**: faces hold still. Nothing grows or lifts on hover anywhere in HQ; hover is a background or ring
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
- **Overlays**: popouts grow from the side they open on (0.18s, from 96%), menus drop 4px (0.16s), rail tooltips
  slide in (0.14s), the modal rises 10px over a fading backdrop (0.3s), the member overlay on narrow screens slides
  in from the right (0.24s). They close instantly.
- **Continuity**: a channel fades in when opened (0.18s), a tool row's detail drops open (0.22s), the search box
  widens from 168 to 232px while focused or holding a query, the editor's tab underline grows in.
- **Feedback**: buttons and rail tiles press down 1px; the send arrow nudges right.
- **Live**: the speaking ring around a working agent breathes slowly (2.4s) and the typing dots hop; both exist
  only while an agent is really running.
- **Reduced motion**: every movement becomes a plain fade, loops stop, the glow on arrivals stays.

## Logo

The Crescendo mark: a chat bubble whose three typing dots grow from left to right, a conversation turning into
work. The source files and usage rules live in `assets/brand/` at the repository root.

- In HQ it is a single `currentColor` path in the `cf-mark` sprite symbol: orange on the login card, on the rail's
  direct-messages button and in the title bar of those pages, and ink when that button is selected.
- The favicon is the orange tile with the mark drawn larger (72% of the tile) so it still reads at 16px;
  `apple-touch-icon.png` is the full-bleed square version, which the OS rounds itself.

## Icons

Lucide shapes, 1.75 stroke, 16 or 20px, inline from one table in `app.js`.

## Accessibility

- Every interactive element is a real button or link with a label; avatars are decorative (`aria-hidden`) next to
  the name they belong to.
- Focus is a 2px accent outline. Tabs in the editor use the tablist pattern with arrow keys.
- Dimmed standby rows return to full opacity on hover and keyboard focus.
