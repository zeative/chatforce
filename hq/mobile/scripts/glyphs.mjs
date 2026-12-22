// Draws src/glyphs.ts: the Material Symbols (Rounded, 400) named in src/icons.ts, as paths. Run it after adding an icon:
//   node scripts/glyphs.mjs
// Paths come from the Android design board (hq/design/android/symbols.json) and, for the ones it doesn't have, from
// Google's own repository. Material Symbols are Apache 2.0.
import { readFileSync, writeFileSync } from 'node:fs';

const at = (p) => new URL(p, import.meta.url);
const names = [...new Set([...readFileSync(at('../src/icons.ts'), 'utf8').matchAll(/android: '([a-z0-9_]+(?:-f)?)'/g)].map((m) => m[1]))].sort();
let board = {};
try {
  board = JSON.parse(readFileSync(at('../../design/android/symbols.json'), 'utf8'));
} catch {}

const out = [];
for (const n of names) {
  const [name, fill] = n.split('-');
  let d = board[name]?.[fill ? 'fill' : 'line'];
  if (!d) {
    const r = await fetch(`https://raw.githubusercontent.com/google/material-design-icons/master/symbols/web/${name}/materialsymbolsrounded/${name}_${fill ? 'fill1_' : ''}24px.svg`);
    if (!r.ok) throw new Error(`${name}: no such Material Symbol (${r.status})`);
    d = / d="([^"]+)"/.exec(await r.text())[1];
    console.log(`${n}: from Google`);
  }
  out.push(`  ${/^\w+$/.test(n) ? n : `'${n}'`}: '${d}',`);
}
writeFileSync(at('../src/glyphs.ts'), `// Made by scripts/glyphs.mjs from the names in icons.ts. Don't edit by hand.\n// Material Symbols Rounded by Google, Apache 2.0. Drawn in a 0 -960 960 960 box.\nexport const GLYPHS = {\n${out.join('\n')}\n} as const;\n`);
console.log(`${out.length} symbols`);
