import { android } from '@/platform';

// The web's tokens (hq/public/app.css), unchanged, so the app and the web read as one product.
export const C = {
  base: '#27282c',
  surface: '#2c2d32',
  raised: '#323338',
  deep: '#222327',
  sel: '#3b3c41',
  line: 'rgba(255,255,255,0.065)',
  strong: '#ffffff',
  text: '#f1f1f2',
  sub: '#dbdee1',
  muted: '#8e9096',
  icon: '#a1a2a8',
  dim: '#7c7e84',
  accent: '#ff7a2b',
  ink: '#1b1b1f',
  accentText: '#ffb58c',
  mention: 'rgba(255,122,43,0.16)',
  green: '#23a55a',
  red: '#e5393d',
  redText: '#fa777c',
  link: '#74a7f1',
  glass: 'rgba(255,255,255,0.11)',
  amber: '#f0b232',
} as const;

// Settings. On iOS a sheet a step lighter than the app behind it; on Android a page like any other, with Material's
// segmented rows (hq/design/android). `lift` is Android's tonal grey, `head` and `muted` its quiet text.
export const S = android
  ? ({ sheet: C.base, card: C.raised, field: C.base, edge: C.dim, lift: '#45464c', press: 'rgba(255,255,255,0.1)', head: '#b3b5bc', muted: '#b3b5bc', dim: '#8e9096', accent: C.accent } as const)
  : ({ sheet: '#393a41', card: '#404148', field: '#34353c', edge: '#494a51', lift: '#51525b', press: 'rgba(255,255,255,0.05)', head: '#c6c8ce', muted: '#b3b5bc', dim: '#92949c', accent: '#ff9455' } as const);

export const TONE = { ok: '#5fd08d', warn: '#f0c25e', bad: C.redText, off: '#7d7f87' } as const;

// Text in rows: a name, the fact under it, the value beside it.
export const Z = android ? ({ name: { size: 16, lh: 24 }, sub: { size: 14, lh: 20 }, value: { size: 14, lh: 20 } } as const) : ({ name: { size: 15, lh: 20 }, sub: { size: 13, lh: 18 }, value: { size: 15, lh: 20 } } as const);

// Android's lists: every row is its own tile, 2 dp apart, round where the list ends. On iOS a list is one card.
export const TILES = android ? ({ group: { borderRadius: 16, gap: 2, backgroundColor: 'transparent', overflow: 'hidden' }, row: { backgroundColor: C.raised, borderRadius: 4, borderTopWidth: 0, paddingHorizontal: 16, gap: 16 } } as const) : { group: null, row: null };

// DM Sans is the web's face. What iOS draws itself (keyboard, switches, sheets) stays in SF, what Android draws in Roboto.
export const F = {
  regular: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  semibold: 'DMSans_600SemiBold',
  bold: 'DMSans_700Bold',
  heavy: 'DMSans_800ExtraBold',
  mono: android ? 'monospace' : 'Menlo',
} as const;

export const ease = [0.16, 1, 0.3, 1] as const;
// Material's own curves, for what Android moves.
export const EM = { move: [0.2, 0, 0, 1], in: [0.05, 0.7, 0.1, 1], out: [0.3, 0, 0.8, 0.15] } as const;
