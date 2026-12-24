import { android } from '@/platform';

// The web's tokens (hq/public/app.css, hq/DESIGN.md), so the app and the web read as one product. Three steps of charcoal,
// white lines at two strengths, and washes of white. No other greys: a new shade is a mistake.
export const C = {
  base: '#0f0f11', // the page
  surface: '#18181b', // cards, the composer, code
  raised: '#212125', // what you say, and what sits on a card
  pop: '#1b1b1f', // menus, sheets, dialogs
  line: 'rgba(255,255,255,0.08)', // between things
  edge: 'rgba(255,255,255,0.15)', // around something to type in or press
  sel: 'rgba(255,255,255,0.085)', // where you are, and quiet buttons
  text: '#ededef', // names and titles
  sub: '#d4d5d9', // what is read
  muted: '#9a9ba2', // everything beside it
  icon: '#9a9ba2',
  // Orange is yours: send, unread, focus, the main button. Amber needs you, red failed, green is done or connected.
  accent: '#ff7a2b',
  ink: '#1b1b1f',
  accentText: '#ffb58c',
  mention: 'rgba(255,122,43,0.16)',
  green: '#4cc38a',
  red: '#fa777c',
  amber: '#f2b84b',
  amberWash: 'rgba(242,184,75,0.1)',
  amberLine: 'rgba(242,184,75,0.35)',
  redWash: 'rgba(250,119,124,0.1)',
  link: '#74a7f1',
} as const;

// Settings: a page like any other, its rows in cards.
export const S = { sheet: C.base, card: C.surface, field: C.base, edge: C.line, lift: C.sel, press: 'rgba(255,255,255,0.05)', head: C.text, muted: C.muted, accent: C.accent } as const;

export const TONE = { ok: C.green, warn: C.amber, bad: C.red, off: '#5c5d64' } as const;

// Text in rows: a name, the fact under it, the value beside it.
export const Z = android ? ({ name: { size: 16, lh: 24 }, sub: { size: 14, lh: 20 }, value: { size: 14, lh: 20 } } as const) : ({ name: { size: 15, lh: 20 }, sub: { size: 13, lh: 18 }, value: { size: 15, lh: 20 } } as const);

// A list is one card with a hairline between its rows. Android's rows lie on the line's colour with a gap; on iOS the rows
// draw the line themselves, so it can start where the text does.
const CARD = { borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: C.line, overflow: 'hidden' } as const;
export const TILES = android ? ({ group: { ...CARD, gap: 1, backgroundColor: C.line }, row: { backgroundColor: C.surface, borderTopWidth: 0, paddingHorizontal: 16, gap: 16 } } as const) : ({ group: { ...CARD, backgroundColor: C.surface }, row: null } as const);

// DM Sans is the web's face, in three weights: 400, 500 and 600. What iOS draws itself (keyboard, switches, sheets) stays in
// SF, what Android draws in Roboto.
export const F = {
  regular: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  semibold: 'DMSans_600SemiBold',
  mono: android ? 'monospace' : 'Menlo',
} as const;

export const ease = [0.16, 1, 0.3, 1] as const;
// Material's own curves, for what Android moves.
export const EM = { move: [0.2, 0, 0, 1], in: [0.05, 0.7, 0.1, 1], out: [0.3, 0, 0.8, 0.15] } as const;
