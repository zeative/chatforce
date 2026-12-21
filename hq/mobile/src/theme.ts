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

// DM Sans is the web's face. What iOS draws itself (keyboard, switches, sheets) stays in SF.
export const F = {
  regular: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  semibold: 'DMSans_600SemiBold',
  bold: 'DMSans_700Bold',
  heavy: 'DMSans_800ExtraBold',
  mono: 'Menlo',
} as const;

export const ease = [0.16, 1, 0.3, 1] as const;
