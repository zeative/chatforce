// local.mjs — Chatforce on someone's own computer (docs/local.md). There is no password: the desktop app started this
// server, handed it a secret, and opens the page with a ticket made from that secret. Other people on the computer, and
// pages from the internet in a browser on it, have neither.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { readJson, replaceFile, obj } from "./files.mjs";

const TICKET_MS = 60_000;
const DAYS = 400;
const mac = (key, text) => createHmac("sha256", key).update(text).digest("hex");
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// The first line of the input: { secret }. The end of the input means the app or its supervisor is gone.
export function fromSupervisor() {
  for (const e of ["end", "error", "close"]) process.stdin.on(e, () => process.exit(0));
  return new Promise((ok, no) => {
    let text = "";
    process.stdin.on("data", (chunk) => {
      text += chunk;
      if (!text.includes("\n")) return;
      const secret = text.match(/^\{"secret":"([0-9a-f]{64})"\}\n/)?.[1];
      if (secret) ok(secret);
      else no(new Error("local.mjs sent no secret"));
    });
  });
}

// Takes the place of authModule in settings.mjs. The one way in is a ticket; everything about passwords, devices and
// pairing says no.
export function localAuth({ STATE, secret, port }) {
  const file = join(STATE, "local.json");
  const kept = obj(readJson(file));
  if (!/^[0-9a-f]{64}$/.test(kept.key ?? "")) {
    kept.key = randomBytes(32).toString("hex");
    writeFileSync(`${file}.tmp`, JSON.stringify(kept), { mode: 0o600 });
    replaceFile(`${file}.tmp`, file);
  }
  const NAME = `chatforce_${port}`; // cookies are shared by every port of a host
  const used = new Map(); // nonce → when its ticket runs out
  const cookie = () => {
    const exp = Date.now() + DAYS * 86_400_000;
    return `${NAME}=${exp}.${mac(kept.key, `local.${exp}`)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${DAYS * 86400}`;
  };
  const no = () => false;
  return {
    local: true,
    enabled: () => true,
    valid(req) {
      const m = (req.headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${NAME}=(\\d{13})\\.([0-9a-f]{64})(?:;|$)`));
      return m && Number(m[1]) > Date.now() && same(m[2], mac(kept.key, `local.${m[1]}`)) ? "local" : null;
    },
    // <time>.<nonce>.<mac of both>: good once, for a minute. Returns the cookie, or null.
    enter(ticket) {
      const m = String(ticket ?? "").match(/^(\d{13})\.([0-9a-f]{32})\.([0-9a-f]{64})$/);
      if (!m || !same(m[3], mac(secret, `enter.${m[1]}.${m[2]}`))) return null;
      for (const [n, end] of used) if (end < Date.now()) used.delete(n);
      if (Math.abs(Date.now() - Number(m[1])) > TICKET_MS || used.has(m[2])) return null;
      used.set(m[2], Number(m[1]) + TICKET_MS * 2);
      return cookie();
    },
    proof: (nonce) => (/^[0-9a-f]{32,64}$/.test(String(nonce ?? "")) ? mac(secret, `proof.${nonce}`) : null),
    isApp: no, isSetupCode: no, claim: no, custom: no, revoke: no,
    check: async () => false,
    setupCode: () => null, remembered: () => null, current: () => "local",
    sessions: () => [], revokeOthers: () => 0,
    changePassword: async () => ({ error: "There is no password on this computer." }),
  };
}
