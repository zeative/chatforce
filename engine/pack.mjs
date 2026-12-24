// node engine/pack.mjs <folder with t3-….tar.gz or .zip> <out folder>: the archive of T3 Code's build becomes ours.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = import.meta.dirname;
const { tag, commit, upstream, build } = JSON.parse(readFileSync(join(here, "version.json"), "utf8"));
export const VERSION = `${tag.slice(1)}-${build}`;
const [from, out] = process.argv.slice(2);
const windows = process.platform === "win32";
const tar = windows ? join(process.env.SystemRoot, "System32", "tar.exe") : "tar"; // Git's own tar can't read a zip
// Not used by Chatforce: the web client, reading aloud and dictation, the built-in browser, and the Cursor SDK, whose
// license isn't an open one.
const LEFT_OUT = ["client", ...["@transcribe-cpp", "transcribe-cpp", "onnxruntime-node", "onnxruntime-common", "playwright-core", "speech-rule-engine", "@breezystack", "@cursor"].map((m) => `node_modules/${m}`)];

const archive = readdirSync(from).find((f) => /^t3-.*\.(tar\.gz|zip)$/.test(f));
const work = mkdtempSync(join(tmpdir(), "engine-"));
execFileSync(tar, ["-xf", join(from, archive), "-C", work]);
const [top] = readdirSync(work);
const key = top.match(/-((?:darwin|linux|win32)-(?:x64|arm64))$/)[1];
const name = `chatforce-engine-${VERSION}-${key}`;
const dir = join(work, name);
renameSync(join(work, top), dir);
for (const p of LEFT_OUT) rmSync(join(dir, p), { recursive: true, force: true });
renameSync(join(dir, windows ? "t3.exe" : "t3"), join(dir, windows ? "chatforce-engine.exe" : "chatforce-engine"));

// Whose work this is, next to the program.
cpSync(join(process.env.T3_SOURCE, "LICENSE"), join(dir, "LICENSE"));
cpSync(join(process.env.T3_SOURCE, "third-party-licenses"), join(dir, "third-party-licenses"), { recursive: true });
for (const m of licensed(join(dir, "node_modules"))) if (!existsSync(join(m, "LICENSE"))) console.log(`no LICENSE file in ${m.slice(dir.length + 1)}`);
writeFileSync(join(dir, "NOTICE"), `The engine of Chatforce, built from T3 Code ${tag} (${upstream}, commit ${commit}),\nCopyright T3 Tools, Inc., MIT license (see LICENSE), with the changes in\nhttps://github.com/zeative/chatforce/blob/main/engine/t3code.patch\n\nChatforce is not affiliated with T3 Tools, Inc. and not endorsed by them.\n`);
function licensed(modules) {
  return readdirSync(modules, { withFileTypes: true }).flatMap((d) => (!d.isDirectory() ? [] : d.name.startsWith("@") ? readdirSync(join(modules, d.name)).map((n) => join(modules, d.name, n)) : [join(modules, d.name)]));
}

mkdirSync(out, { recursive: true });
const file = `${name}.${windows ? "zip" : "tar.gz"}`;
execFileSync(tar, [...(windows ? ["-a", "-c", "-f"] : ["-czf"]), join(out, file), "-C", work, name]);
const bytes = readFileSync(join(out, file));
const entry = { [key]: { name: file, size: statSync(join(out, file)).size, sha256: createHash("sha256").update(bytes).digest("hex") } };
writeFileSync(join(out, `${key}.json`), JSON.stringify(entry));
rmSync(work, { recursive: true, force: true });
console.log(entry);
