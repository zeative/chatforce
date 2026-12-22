// The iPhone app draws the same brand logos as the web: this packs public/logos/*.svg into mobile/src/logos.ts.
// Run `node hq/scripts/logos.mjs` after adding or changing one. Sources: @lobehub/icons (MIT), simple-icons (CC0),
// devicon (MIT), browser-logos (MIT), and Dokploy's and Context7's own files. Each logo belongs to its brand.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const from = new URL("../public/logos/", import.meta.url);
const rows = readdirSync(from)
  .filter((f) => f.endsWith(".svg"))
  .sort()
  .map((f) => `  ${f.slice(0, -4)}: ${JSON.stringify(readFileSync(new URL(f, from), "utf8").trim())},`);
writeFileSync(new URL("../mobile/src/logos.ts", import.meta.url), `// Made by hq/scripts/logos.mjs from hq/public/logos. Don't edit by hand.\nexport const LOGOS: Record<string, string> = {\n${rows.join("\n")}\n};\n`);
console.log(`${rows.length} logos`);
