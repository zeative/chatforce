// The phone app draws the same brand logos as the web: this packs public/logos/*.svg into mobile/src/logos.ts.
// Run `node hq/scripts/logos.mjs` after adding or changing one. It stops when a file has something the web app's
// security policy blocks or the phone can't draw.
//
// Adding one: the brand's current mark, as it looks on a dark background (#2b2d31) at 18 px, run through SVGO, ids starting
// with the file's name. Sources so far: the brands' own sites and press kits (Apify, Context7, Dokploy, Exa, Fireworks,
// LiteLLM, llama.cpp, Neon, Netlify, PostHog, Render, Semrush, Stripe, Supabase, DeepWiki), @lobehub/icons (MIT),
// simple-icons (CC0), svgl (MIT), gilbarbara/logos (CC0), devicon (MIT), browser-logos (MIT). Each logo belongs to its brand.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const from = new URL("../public/logos/", import.meta.url);
const NOT_ALLOWED = [
  [/<script|\son\w+=|javascript:/i, "a script"],
  [/<style|\sstyle=|\sclass=|var\(--/i, "CSS"],
  [/<(?!\/|(svg|title|defs|g|path|rect|circle|ellipse|line|polygon|polyline|use|clipPath|linearGradient|radialGradient|stop)\b)/, "an element the phone can't draw"],
  [/\b\w+:href=/i, "xlink:href (use href)"],
  [/href="(?!#)|url\((?!#)|@import/i, "a link to somewhere else"],
];
export function check(svg) {
  if (!/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]* viewBox="[-\d.]+ [-\d.]+ [\d.]+ [\d.]+"/.test(svg)) return "no viewBox";
  return NOT_ALLOWED.find(([re]) => re.test(svg))?.[1] ?? null;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").at(-1))) {
  const files = readdirSync(from).filter((f) => f.endsWith(".svg")).sort();
  const rows = files.map((f) => {
    const svg = readFileSync(new URL(f, from), "utf8").trim();
    const bad = check(svg);
    if (bad) throw new Error(`${f}: ${bad}`);
    const name = f.slice(0, -4);
    return `  ${/^[a-z]\w*$/i.test(name) ? name : JSON.stringify(name)}: ${JSON.stringify(svg)},`;
  });
  writeFileSync(new URL("../mobile/src/logos.ts", import.meta.url), `// Made by hq/scripts/logos.mjs from hq/public/logos. Don't edit by hand.\nexport const LOGOS: Record<string, string> = {\n${rows.join("\n")}\n};\n`);
  console.log(`${rows.length} logos`);
}
