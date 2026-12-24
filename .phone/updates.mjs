// Stands in for Expo's update server: the same protocol, the update that .phone/current names (none, old or new).
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
const log = (s) => (console.log(s), appendFileSync("out/updates.txt", `${new Date().toISOString()} ${s}\n`));
const hash = (f, algo, enc) => createHash(algo).update(readFileSync(f)).digest(enc);
const MIME = { png: "image/png", jpg: "image/jpeg", ttf: "font/ttf", svg: "image/svg+xml", wav: "audio/wav", mp3: "audio/mpeg", json: "application/json" };
const made = {};
function manifest(which) {
  if (made[which]) return made[which];
  const dir = `js/js-${which}/dist`;
  const meta = JSON.parse(readFileSync(`${dir}/metadata.json`)).fileMetadata.android;
  const asset = (path, ext) => ({ hash: hash(`${dir}/${path}`, "sha256", "base64url"), key: hash(`${dir}/${path}`, "md5", "hex"), contentType: ext ? (MIME[ext] ?? "application/octet-stream") : "application/javascript", ...(ext ? { fileExtension: `.${ext}` } : {}), url: `http://10.0.2.2:4050/asset/${which}/${path}` });
  const id = createHash("sha256").update(readFileSync(`${dir}/metadata.json`)).update(which).digest("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*/, "$1-$2-$3-$4-$5");
  return (made[which] = { id, createdAt: new Date().toISOString(), runtimeVersion: JSON.parse(readFileSync(`js/js-${which}/runtime.json`)).runtimeVersion, launchAsset: asset(meta.bundle), assets: meta.assets.map((a) => asset(a.path, a.ext)), metadata: {}, extra: { expoClient: JSON.parse(readFileSync(`js/js-${which}/config.json`)) } });
}
Bun.serve({
  port: 4050,
  fetch(req) {
    const { pathname } = new URL(req.url);
    if (pathname.startsWith("/asset/")) {
      const f = pathname.replace("/asset/", "").replace(/^(\w+)\//, "js/js-$1/dist/");
      if (f.includes("..") || !existsSync(f)) return log(`404 ${pathname}`), new Response("", { status: 404 });
      log(`asset ${pathname}`);
      return new Response(Bun.file(f), { headers: { "content-type": "application/octet-stream" } });
    }
    const which = existsSync(".phone/current") ? readFileSync(".phone/current", "utf8").trim() : "none";
    const h = (k) => req.headers.get(k);
    const about = `asks: runtime ${h("expo-runtime-version")} channel ${h("expo-channel-name")} has ${h("expo-current-update-id")}`;
    const head = { "expo-protocol-version": "1", "expo-sfv-version": "0", "cache-control": "private, max-age=0" };
    if (which === "none") return log(`${about} -> nothing`), new Response(null, { status: 204, headers: head });
    const m = manifest(which);
    if (m.runtimeVersion !== h("expo-runtime-version")) return log(`${about} -> REFUSED, ${which} is for ${m.runtimeVersion}`), new Response(null, { status: 204, headers: head });
    log(`${about} -> ${which} ${m.id}`);
    const b = "chatforce-part";
    const body = `--${b}\r\ncontent-disposition: form-data; name="manifest"\r\ncontent-type: application/json; charset=utf-8\r\n\r\n${JSON.stringify(m)}\r\n--${b}--\r\n`;
    return new Response(body, { headers: { ...head, "content-type": `multipart/mixed; boundary=${b}` } });
  },
});
log("update server on 4050");
