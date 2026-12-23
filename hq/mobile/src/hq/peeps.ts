// Open Peeps faces, drawn on the phone exactly as the web draws them: the same DiceBear version, the member's key as the
// seed, and the look picked in the server's avatar editor on top. Same input, byte-for-byte the same SVG.
import { Avatar, Style } from '@dicebear/core/lite';
import def from '@dicebear/styles/open-peeps.json';

export type Look = { head?: string; expression?: string; facialHair?: string; accessories?: string; mask?: string; skin?: string; hair?: string; clothing?: string; bg?: string };

const g = globalThis as { structuredClone?: (v: unknown) => unknown };
if (typeof g.structuredClone !== 'function') g.structuredClone = (v) => JSON.parse(JSON.stringify(v));

type Def = { components: Record<string, { variants: Record<string, unknown> }> };
const style = new Style(def as never);
const variants = (c: string) => (def as unknown as Def).components[c]?.variants ?? {};
const has = (c: string, v?: string) => !!v && v in variants(c);
export const heads = Object.keys(variants('head'));

// The web's eight avatar backgrounds, picked from the seed unless the look names one.
export const HUES = ['#5b7cf0', '#e0a526', '#2f9e62', '#d9534f', '#9b6ae0', '#2aa6b8', '#e07a3f', '#d1609c'];
export function hueOf(seed: string, look?: Look | null) {
  if (look?.bg) return look.bg;
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length];
}

function options(seed: string, a: Look) {
  const o: Record<string, unknown> = { seed };
  if (has('head', a.head)) o.headVariant = a.head;
  if (has('expression', a.expression)) o.expressionVariant = a.expression;
  for (const c of ['facialHair', 'accessories', 'mask'] as const) {
    if (a[c] === 'none') o[`${c}Probability`] = 0;
    else if (has(c, a[c])) {
      o[`${c}Variant`] = a[c];
      o[`${c}Probability`] = 100;
    }
  }
  if (a.skin) o.skinColor = a.skin;
  if (a.hair) o.headContrastColor = a.hair;
  if (a.clothing) o.clothingColor = a.clothing;
  return o;
}

// The same face returns the same string, so a component that only compares props never redraws it.
const cache = new Map<string, string>();
export function peep(seed: string, look?: Look | null) {
  const id = `${seed}|${JSON.stringify(look ?? {})}`;
  let svg = cache.get(id);
  if (!svg) {
    try {
      svg = new Avatar(style, options(seed, look ?? {}) as never).toString();
    } catch {
      svg = '';
    }
    if (cache.size > 400) cache.clear();
    cache.set(id, svg);
  }
  return svg;
}
