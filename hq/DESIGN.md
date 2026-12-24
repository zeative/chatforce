# Design

How Chatforce looks and why. `PRODUCT.md` holds who it is for and the owner's binding decisions; this file is the visual
system that follows from them. The source of truth for every value is `public/app.css`.

## Direction

One conversation in the middle of a quiet page. Everything else is a list on the left or a panel on the right that you
ask for. The structure follows the calm agent apps of today, T3 Code first of all; the character is Chatforce's own:
charcoal instead of black, DM Sans, people with faces, and one hi-vis orange. Nothing of T3 Code's name, logo, header
artwork or icons is used, and its look is not to be copied as a whole (it claims its trade dress).

What makes it calm, in order of weight:

1. **One place says it.** Who is at work shows as a line in the chat and in the project's row, nowhere else.
2. **Work is one line until you open it.** A run, a finished round, a list of finished tasks.
3. **Color only says something.** Amber needs you, red failed, green done, orange is yours (send, unread, focus). Work
   going on is a moving light, not a color.
4. **What you rarely need waits.** Times show on hover, pins and find are in the menu under the title, the panel is closed.

## Color

Dark only (`color-scheme: dark`). Three steps of charcoal, white lines at two strengths, and washes of white for hover and
selection. No other greys: a new shade is a mistake.

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#0f0f11` | The page, the sidebar, the panel, Settings |
| `--raised` | `#18181b` | The composer, cards, code |
| `--bubble` | `#212125` | What the owner says, fields on a card |
| `--pop` | `#1b1b1f` | Menus, popouts, dialogs |
| `--line` / `--line-2` | white 8% / 15% | Between things / the edge of something to type in or press |
| `--hover` / `--sel` | white 5% / 8.5% | Under the pointer / where you are |
| `--strong` / `--text` / `--muted` | `#ededef` / `#d4d5d9` / `#9a9ba2` | Names and titles / what is read / everything beside it (5.8:1 or better) |
| `--accent` | `#ff7a2b` | Send, primary buttons, unread, focus, the mark. The owner can pick another one |
| `--ink` | `#1b1b1f` | Text on the accent |
| `--amber` / `--red` / `--green` | `#f2b84b` / `#fa777c` / `#4cc38a` | Needs you or blocked / failed / done, connected |

Code has colors of its own, in `public/code.css` only: green and red at 11% behind added and removed lines and at 30% behind
the words that changed, and five quiet ones for the words of a language. A line that is picked is orange at 14%.

Names stay in neutral text colors; faces carry identity.

## Type

DM Sans (variable, self-hosted, latin and latin-ext). Compact, as the owner asked. Chat 13.5/21, everything else 13/18,
small print 12, times 11. Titles 14 and 600; the question on the home page 24 and 600. Weights are 400, 500 and 600.
Nothing is in capitals. Monospace only for code, commands and what tools take and give. Counts and times use tabular
figures. Settings can make all of it smaller or larger.

## Shape

Rows and tabs 6px, controls 8, cards, menus and panels of facts 12, the composer, bubbles and dialogs 16, faces round.
Shadows only under what floats.

## Copy

English only, written as native English, sentence case.

A title says what the place is; nothing restates it underneath. No description under a title, a label, a switch or an empty
state. A second line is a fact about that row ("3 of 8 done", "Not signed in"). Nothing says the same thing twice on one
screen: one mark, one count, one name per run of messages. An error keeps its cause and says what to do.

## Layout

Three columns; each starts with a line of 52px, so titles, tabs and the workspace's name sit on one line.

- **Sidebar, 256px.** The mark and the workspace's name (its menu: workspaces, environments, mark all as read). Search and
  New order. The projects. Direct messages, the Manager first. Closed projects behind one line. Settings and the team at the
  foot, and Update when there is one.
- **The conversation.** A lane of at most 736px in the middle. No banner, no welcome.
- **The panel, 400px.** Closed until asked for, and remembered. A project's Tasks, Work, Changes and Files, and whatever
  other scripts add (see the top of `public/panel.js`); beside a direct message, the profile. A tab exists only when there is
  something in it. What needs room (a diff, a file, something the team made) opens it wider: the window less 726px, at most
  1240. Dragging its edge changes the one or the other, and both are kept; a double click on the edge puts it back. A button
  gives it the whole width beside the sidebar.

Under 1180px the panel lies over the conversation; under 760px so does the sidebar, menus are sheets from the bottom, and
Settings and dialogs take the whole screen.

The page opens on **New order**: a question and one composer in the middle, also when nothing is set up yet.

## Components

- **Project row** (52px): name and the time of the last message, or an orange dot for something new; below, who is at work
  (at most three faces and the step, or "4 working") or "3 of 8 done". On the right of the second line, amber: "Needs you",
  else "1 blocked". It never changes height, and projects never change places.
- **Person row** (32px): a 20px face, the name, and "Needs you", "Working" or the dot.
- **Message.** A teammate: a 24px face, the name, "→ Designer" when it is meant for someone, and plain text on the page. What
  they say next within 7 minutes goes without the face; a new target is a line of its own. The owner: a bubble on the right,
  no name. Reply, react and more float over the hovered message.
- **Run** (28px): face, name, the step as a moving light, how long. Finished: "Ran 3 commands, edited 2 files · 4m 12s", where
  it ended. It opens in place to its steps (at most 320px, then it scrolls), and a step to what went in and came out. More
  than four together show three and "2 more". In a direct message the face and name are left out. A run that changed files says
  so at the end, "4 files +120 −3", and a click there opens them.
- **Round.** An order and everything it set off folds into "Worked 42m · 14 messages" with the faces of who took part; the
  order stays above it and the last word below. It folds when the chat is opened (or seen again after ten minutes away),
  never while it is being read. Three things or fewer never fold.
- **What an agent waits for**: a card with an amber edge right above the composer, one at a time, with its answers as
  buttons.
- **Composer.** One card, 16px radius: the text, and below it what goes with it. Left: a file, and who gets it. Right: the model
  with its real logo, voice, send. Send turns orange once there is something to send. On the home page the project, and the
  environment when there are two or more, hang below the card.
- **Task row** (32px): number, title, face; the note under a blocked one. A click opens the rest in place. Blocked, in
  progress, queued; done is folded.
- **Changes** (`public/code.js`): two lines of 40 and 36px, then the files. First where the repository is: the branch (its
  list also makes a new one), how much there is to push and to pull, and one grey button that is always the next sensible
  step: Commit, Push, Pull, Open pull request, View pull request, Publish. Everything else is in the menu next to it. Then
  what is compared (uncommitted, the branch, a run, a commit), how many files and lines, and how it is shown.
- **Commit** opens a small card in the same place: the message, a tick for every file, one orange button. An empty message is
  written by the engine. While something works, its button says what it is doing.
- **Changed file** (34px, stays on top while its lines scroll by): folder in grey, name, "New", "Deleted" or "Renamed" where
  it is so, `+12 −3`. Up to six small files are open, more are closed. Lines have one column of numbers and a sign besides the
  color; side by side from 860px on. Unchanged lines fold into "42 unchanged lines", which opens them.
- **Comment**: over the numbers with the pointer, by selecting text, or with the arrow keys and Enter, lines are picked and an
  orange "Comment" stands at their end. They become chips on the composer (`cart.ts 12-18`), several for one message, and are
  the same chips under the message once it is sent. Where the panel covers the composer, its foot says how many wait.
- **Files**: the folders (28px rows, one request per folder), a field that finds names or, with "Text", what is in them, and
  below, what was sent in the chat. A file opens in the same place, from 760px on next to the folders. Editing keeps the
  colors; an orange dot is what isn't saved. When an agent was faster, a note offers Reload and Overwrite.
- **Menus**: one kind everywhere (right-click, a title, "more"): 32px rows, icon first, a check for one of a set.
- **Settings**: a popup of 1160 by 840. Every row has one shape: name left, value or control right. Anything that needs
  typing or choosing opens its own dialog. Named services wear their real logo in its own colors; an icon only stands in
  where there is no brand.
- **Team**: the graph (who leads whom; the way to someone at work is lit), the list, everything the team says, and its work.

## Avatars

Open Peeps faces (Pablo Stanley, CC0) rendered by DiceBear in the browser. Nothing is fetched from outside.

- **Seed**: the member's key (`owner` for the owner), so every face is stable and different without setup.
- **Shape**: a circle, with the whole peep (head and shoulders) unzoomed; it stays readable down to 16px.
- **Background**: one of eight bright colors picked by a hash of the key:
  `#5b7cf0 #e0a526 #2f9e62 #d9534f #9b6ae0 #2aa6b8 #e07a3f #d1609c`. A custom look may use any color.
- **Editing**: click the face on a profile. The editor has four tabs: Hair, Face, Extras and Colours. Hovering a tile
  previews it; the chosen one has a 2px accent ring.
- **Fallback**: if the renderer can't load, initials on the same background stand in.

A workspace is a name, never a letter tile or an icon.

## Motion

Motion explains a change; it never decorates. One easing everywhere, `--ease` = `cubic-bezier(0.16, 1, 0.3, 1)`.

- A message that lands while its conversation is open rises 8px (0.3s). What was there on the first paint never animates.
- Menus and dialogs drop 4px (0.12 to 0.16s). The panel beside the conversation simply is there; over it, it slides in (0.2s).
- **Live**: phrases about work going on shimmer (2.2s), and text an agent is writing fades in a word at a time. In the graph,
  light flows toward whoever is at work and a new message travels between the two as an orange dot.
- **Nothing grows on hover.** Hover is a wash or a lighter text.
- **One entrance**: something animates when it first appears, never because the screen repainted. A repaint keeps every row
  that didn't change (the same element, so focus, hover and scrolling survive) and fills an open dialog in place.
- **One clock**: every looping animation takes its phase from the page clock, so a row that is rebuilt continues the loop.
- **Reduced motion**, and Animations off in Settings: everything holds still.

## Logo

The Crescendo mark: a chat bubble whose three typing dots grow from left to right, a conversation turning into
work. The source files and usage rules live in `assets/brand/` at the repository root.

- On the web it is a single `currentColor` path in the `cf-mark` sprite symbol, in orange: on the login card, and once in
  the app, next to the workspace's name. Never a second copy on the same screen.
- The favicon is the orange tile with the mark drawn larger (72% of the tile) so it still reads at 16px;
  `apple-touch-icon.png` is the full-bleed square version, which the OS rounds itself.

## Icons

Lucide shapes, 1.75 stroke, 16 or 18px, inline from one table in `app.js` (more in `settings.js`).

## Accessibility

- Every interactive element is a real button or link with a label; avatars are decorative (`aria-hidden`) next to the name
  they belong to.
- Focus is a 2px accent outline. Lists and menus move with the arrow keys, Escape closes what is on top. In the editor Tab
  indents; after Escape it moves on again. Ctrl or Cmd with S saves.
- What hover shows is also there for the keyboard, and on a phone behind a long press.
