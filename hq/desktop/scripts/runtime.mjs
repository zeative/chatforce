// Packs what runs on people's own computers: Chatforce's code, "the program". It is the same for every system, and what
// it runs on, Bun, comes next to it. src-tauri/src/program.rs is the other side.
//
//   node scripts/runtime.mjs app [target]     for the app that is being built (tauri.conf.json runs it): the program and
//                                             the Bun for that kind of computer, such as aarch64-apple-darwin
//   node scripts/runtime.mjs release <to>     for installed apps (.github/workflows/runtime.yml): the program, signed with
//                                             TAURI_SIGNING_PRIVATE_KEY, and the runtime.json that points to it
//   node scripts/runtime.mjs test <to>        for update-test.mjs: a newer program, and a still newer one that never starts
//
// A build is a number that only ever rises: how many commits there are. CHATFORCE_BUILD sets another one. program.json
// names the Bun, and the oldest app that can run the program: raise that when the program needs something new of the app.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const desktop = join(dirname(fileURLToPath(import.meta.url)), "..");
const repo = join(desktop, "../..");
const cache = join(desktop, "src-tauri/target/bun");
const { app, bun } = JSON.parse(readFileSync(join(desktop, "program.json"), "utf8"));
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const address = (file) => `https://github.com/oven-sh/bun/releases/download/bun-v${bun.version}/${file}`;

export function buildNumber() {
  if (process.env.CHATFORCE_BUILD) return Number(process.env.CHATFORCE_BUILD);
  const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
  if (git("rev-parse", "--is-shallow-repository") === "true") throw new Error("The build number is how many commits there are, and this checkout doesn't have them all (fetch-depth: 0).");
  return Number(git("rev-list", "--count", "HEAD"));
}

// Every file of a folder, so new ones come along by themselves; but nothing that is only for working on Chatforce, and
// never somebody's .env.
const SKIP = /^(test|node_modules|\.env.*|\.DS_Store|.*\.test\.mjs|.*\.log)$/;
const files = (folder) =>
  readdirSync(folder, { withFileTypes: true })
    .filter((f) => !SKIP.test(f.name))
    .flatMap((f) => (f.isDirectory() ? files(join(folder, f.name)) : f.isFile() ? [join(folder, f.name)] : []));
const code = () => [
  join(repo, "LICENSE"),
  ...readdirSync(join(repo, "hq")).filter((f) => f.endsWith(".mjs") && !SKIP.test(f)).map((f) => join(repo, "hq", f)),
  ...files(join(repo, "hq/public")),
  ...files(join(repo, "workspace")),
];

/** A tar without times or owners, so the same files always make the same archive. */
function tar(entries) {
  const parts = [];
  for (const { name, data, mode = 0o644 } of entries) {
    if (Buffer.byteLength(name) > 100) throw new Error(`${name}: the name is too long.`);
    const head = Buffer.alloc(512);
    head.write(name, 0);
    head.write(`${mode.toString(8).padStart(7, "0")}\0${"0".repeat(7)}\0${"0".repeat(7)}\0`, 100);
    head.write(`${data.length.toString(8).padStart(11, "0")}\0${"0".repeat(11)}\0        0`, 124);
    head.write("ustar\x0000", 257);
    head.write(`${head.reduce((a, b) => a + b, 0).toString(8).padStart(6, "0")}\0 `, 148);
    parts.push(head, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  return Buffer.concat([...parts, Buffer.alloc(1024)]);
}

/** The archive, and what it says about itself. `change` may replace files of it, for tests. */
export function pack({ build = buildNumber(), oldest = app, change = {} } = {}) {
  const buns = Object.fromEntries(Object.entries(bun.targets).map(([target, { file, sha256 }]) => [target, { url: address(file), sha256 }]));
  const info = { build, app: oldest, bun: bun.version, buns };
  const entries = code().map((file) => {
    const name = relative(repo, file).replaceAll("\\", "/");
    return { name, data: name in change ? Buffer.from(change[name]) : readFileSync(file), mode: file.endsWith(".sh") ? 0o755 : 0o644 };
  });
  entries.sort((a, b) => (a.name < b.name ? -1 : 1));
  return { info, archive: gzipSync(tar([{ name: "runtime.json", data: Buffer.from(`${JSON.stringify(info, null, 2)}\n`) }, ...entries]), { level: 9 }) };
}

/** A file from the internet, kept between builds, and only ever the one program.json names. */
async function get(url, sum) {
  const kept = join(cache, `${sum.slice(0, 12)}-${basename(url)}`);
  if (existsSync(kept)) {
    const data = readFileSync(kept);
    if (sha256(data) === sum) return data;
  }
  console.log(`Downloading ${url}`);
  const reply = await fetch(url);
  if (!reply.ok) throw new Error(`${url}: ${reply.status}`);
  const data = Buffer.from(await reply.arrayBuffer());
  if (sha256(data) !== sum) throw new Error(`${url} isn't the file program.json names: its checksum is ${sha256(data)}`);
  mkdirSync(cache, { recursive: true });
  writeFileSync(`${kept}.new`, data);
  renameSync(`${kept}.new`, kept);
  return data;
}

const megabytes = (data) => `${(data.length / 1e6).toFixed(1)} MB`;

async function forApp(target) {
  const wanted = bun.targets[target];
  if (!wanted) throw new Error(`There is no Bun for ${target} in program.json.`);
  const { info, archive } = pack();
  const zip = await get(address(wanted.file), wanted.sha256);
  const license = await get(`https://raw.githubusercontent.com/oven-sh/bun/bun-v${bun.version}/LICENSE.md`, bun.license);
  const to = join(desktop, "src-tauri/runtime");
  mkdirSync(to, { recursive: true });
  for (const [name, data] of [["runtime.tar.gz", archive], ["runtime.json", `${JSON.stringify(info)}\n`], ["bun.zip", zip], ["BUN-LICENSE.md", license]]) writeFileSync(join(to, name), data);
  console.log(`Build ${info.build} (${megabytes(archive)}) with Bun ${bun.version} for ${target} (${megabytes(zip)})`);
}

/** Writes the program and the runtime.json that points to it. */
export function release(to, options) {
  const { info, archive } = pack(options);
  const file = `chatforce-runtime-${info.build}.tar.gz`;
  mkdirSync(to, { recursive: true });
  writeFileSync(join(to, file), archive);
  execFileSync(process.execPath, [join(desktop, "node_modules/@tauri-apps/cli/tauri.js"), "signer", "sign", join(to, file)], { stdio: ["ignore", "ignore", "inherit"] });
  const signature = readFileSync(join(to, `${file}.sig`), "utf8").trim();
  // Only a pointer: the app believes what is in the archive, because that is what was signed.
  writeFileSync(join(to, "runtime.json"), `${JSON.stringify({ build: info.build, file, sha256: sha256(archive), size: archive.length, signature, bun: info.bun, app: info.app }, null, 2)}\n`);
  console.log(`Build ${info.build}: ${file}, ${megabytes(archive)}`);
}

if (import.meta.main) {
  const [what, where] = process.argv.slice(2);
  const here = `${{ x64: "x86_64", arm64: "aarch64" }[process.arch]}-${{ darwin: "apple-darwin", win32: "pc-windows-msvc", linux: "unknown-linux-gnu" }[process.platform]}`;
  if (what === "app") await forApp(where || process.env.TAURI_ENV_TARGET_TRIPLE || here);
  else if (what === "release" && where) release(where);
  else if (what === "test" && where) {
    const next = buildNumber() + 1;
    release(join(where, "newer"), { build: next, oldest: "0.1.0" });
    release(join(where, "broken"), { build: next + 1, oldest: "0.1.0", change: { "workspace/tools/local.mjs": "process.exit(3);\n" } });
  } else throw new Error("node scripts/runtime.mjs app [target] | release <to> | test <to>");
}
