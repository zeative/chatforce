// Packs what the app runs on your own computer: Bun and Chatforce's code, in one archive that src-tauri/src/runtime.rs
// unpacks to ~/.chatforce/runtime/<build>/. Runs before every build (tauri.conf.json).
//
//   node scripts/bundle.mjs [target]     such as aarch64-apple-darwin; the default is this computer's
//
// Only an exact copy of the Bun that is named in bun.json goes in. The build is the hash of everything in the archive, so
// an update that changes nothing here unpacks nothing.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { constants, inflateRawSync, zstdCompressSync } from "node:zlib";

const desktop = join(dirname(fileURLToPath(import.meta.url)), "..");
const repo = join(desktop, "../..");
const cache = join(desktop, "node_modules/.cache/bun");
const out = join(desktop, "src-tauri/runtime");
const bun = JSON.parse(readFileSync(join(desktop, "bun.json"), "utf8"));

const HERE = `${{ x64: "x86_64", arm64: "aarch64" }[process.arch]}-${{ darwin: "apple-darwin", win32: "pc-windows-msvc", linux: "unknown-linux-gnu" }[process.platform]}`;
const target = process.argv[2] || process.env.TAURI_ENV_TARGET_TRIPLE || HERE;
const download = bun.targets[target];
if (!download) throw new Error(`There is no Bun for ${target} in bun.json.`);

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/** A file from the internet, kept between builds, and only ever the one bun.json names. */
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
  if (sha256(data) !== sum) throw new Error(`${url} isn't the file bun.json names: its checksum is ${sha256(data)}`);
  mkdirSync(cache, { recursive: true });
  writeFileSync(`${kept}.new`, data);
  renameSync(`${kept}.new`, kept);
  return data;
}

/** One file out of a zip. */
function unzip(zip, name) {
  let at = zip.readUInt32LE(zip.lastIndexOf("PK\x05\x06", undefined, "latin1") + 16); // the list of files, at the end
  while (zip.readUInt32LE(at) === 0x02014b50) {
    const [size, length, extra, comment, local] = [zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)];
    if (basename(zip.toString("utf8", at + 46, at + 46 + length)) === name) {
      const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      return inflateRawSync(zip.subarray(from, from + size));
    }
    at += 46 + length + extra + comment;
  }
  throw new Error(`There is no ${name} in the download.`);
}

/** Every file of a folder, but nothing that is only for working on Chatforce, and never somebody's .env. */
const SKIP = /^(test|node_modules|\.env.*|\.DS_Store|.*\.test\.mjs|.*\.log)$/;
const files = (folder) =>
  readdirSync(folder, { withFileTypes: true })
    .filter((f) => !SKIP.test(f.name))
    .flatMap((f) => (f.isDirectory() ? files(join(folder, f.name)) : f.isFile() ? [join(folder, f.name)] : []));
const code = [
  join(repo, "LICENSE"),
  ...readdirSync(join(repo, "hq")).filter((f) => f.endsWith(".mjs") && !SKIP.test(f)).map((f) => join(repo, "hq", f)),
  ...files(join(repo, "hq/public")),
  ...files(join(repo, "workspace")),
];

/** A tar without times or owners, so the same files always make the same archive. */
function tar(entries) {
  const parts = [];
  for (const { name, data, mode } of entries) {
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

const program = target.includes("windows") ? "bun.exe" : "bun";
const from = `https://github.com/oven-sh/bun/releases/download/bun-v${bun.version}/${download.file}`;
const entries = [
  { name: program, data: unzip(await get(from, download.sha256), program), mode: 0o755 },
  { name: "BUN-LICENSE.md", data: await get(`https://raw.githubusercontent.com/oven-sh/bun/bun-v${bun.version}/LICENSE.md`, bun.license), mode: 0o644 },
  ...code
    .map((file) => ({ name: relative(repo, file).replaceAll("\\", "/"), data: readFileSync(file), mode: file.endsWith(".sh") ? 0o755 : 0o644 }))
    .sort((a, b) => (a.name < b.name ? -1 : 1)),
];
const archive = tar(entries);
const build = sha256(archive).slice(0, 12);

mkdirSync(out, { recursive: true });
const info = join(out, "runtime.json");
const before = existsSync(info) ? JSON.parse(readFileSync(info, "utf8")).build : null;
if (before === build && existsSync(join(out, "runtime.tar.zst"))) {
  console.log(`The runtime is still ${build}`);
} else {
  const packed = zstdCompressSync(archive, { params: { [constants.ZSTD_c_compressionLevel]: Number(process.env.CHATFORCE_ZSTD) || 19, [constants.ZSTD_c_checksumFlag]: 1 } });
  writeFileSync(join(out, "runtime.tar.zst"), packed);
  writeFileSync(info, `${JSON.stringify({ build, bun: bun.version, target })}\n`);
  console.log(`The runtime is ${build}: ${entries.length} files with Bun ${bun.version} for ${target}, ${(archive.length / 1e6).toFixed(0)} MB, packed ${(packed.length / 1e6).toFixed(0)} MB`);
}
