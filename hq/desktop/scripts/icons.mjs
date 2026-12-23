// Draws the app's icons from the brand's (assets/brand/icon.svg). Only needed after the brand changes: npm run icons
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const brand = readFileSync(at("../../../assets/brand/icon.svg"), "utf8");
const out = at("../src-tauri/icons");
const work = mkdtempSync(join(tmpdir(), "icons-"));
const draw = (name, svg) => {
  writeFileSync(join(work, `${name}.svg`), svg);
  execFileSync(process.execPath, [at("../node_modules/@tauri-apps/cli/tauri.js"), "icon", join(work, `${name}.svg`), "-o", join(work, name)], { stdio: "inherit" });
};

draw("plain", brand);
// macOS icons keep a margin: the tile is 824 of 1024 pixels.
const tile = brand.replace("<svg ", '<svg x="100" y="100" width="824" height="824" ');
draw("mac", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${tile}</svg>`);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of ["32x32.png", "128x128.png", "128x128@2x.png", "icon.png", "icon.ico"]) cpSync(join(work, "plain", f), join(out, f));
cpSync(join(work, "mac", "icon.icns"), join(out, "icon.icns"));
rmSync(work, { recursive: true });
