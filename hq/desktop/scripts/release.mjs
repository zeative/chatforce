// Turns what the builds made into one release: files with names that never change (so download links don't either), the
// latest.json installed apps look at, and checksums.
//
//   node release.mjs <folder with the builds> <version> <folder to write to>
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [from, version, to] = process.argv.slice(2);
const REPO = process.env.GITHUB_REPOSITORY || "zeative/chatforce";
const TAG = `desktop-v${version}`;

// The keys are the updater's: system-processor, and on Linux the package the app came from. A plain linux-x86_64 is for an
// app that doesn't know.
const FILES = [
  { end: ".dmg", name: "Chatforce-mac.dmg" },
  { end: ".app.tar.gz", name: "Chatforce-mac.app.tar.gz", keys: ["darwin-aarch64", "darwin-x86_64"] },
  { end: ".exe", name: "Chatforce-windows.exe", keys: ["windows-x86_64"] },
  { end: ".AppImage", name: "Chatforce-linux.AppImage", keys: ["linux-x86_64", "linux-x86_64-appimage"] },
  { end: ".deb", name: "Chatforce-linux.deb", keys: ["linux-x86_64-deb"] },
  { end: ".rpm", name: "Chatforce-linux.rpm", keys: ["linux-x86_64-rpm"] },
];

const all = readdirSync(from, { recursive: true }).map((f) => join(from, String(f)));
mkdirSync(to, { recursive: true });
const platforms = {}, sums = [];
for (const { end, name, keys = [] } of FILES) {
  const made = all.filter((f) => f.endsWith(end));
  if (made.length !== 1) throw new Error(`${name}: expected one file ending in ${end}, found ${made.map((f) => basename(f)).join(", ") || "none"}`);
  copyFileSync(made[0], join(to, name));
  sums.push(`${createHash("sha256").update(readFileSync(made[0])).digest("hex")}  ${name}`);
  if (!keys.length) continue;
  const signature = readFileSync(`${made[0]}.sig`, "utf8").trim();
  for (const key of keys) platforms[key] = { signature, url: `https://github.com/${REPO}/releases/download/${TAG}/${name}` };
}
// The one-line installs download these, so their address stays the same wherever they live in the repository.
const desktop = join(dirname(fileURLToPath(import.meta.url)), "..");
for (const script of ["install.sh", "install.ps1"]) copyFileSync(join(desktop, script), join(to, script));
writeFileSync(join(to, "latest.json"), JSON.stringify({ version, pub_date: new Date().toISOString(), platforms }, null, 2));
writeFileSync(join(to, "SHA256SUMS"), `${sums.join("\n")}\n`);
console.log(sums.join("\n"));
