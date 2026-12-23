// What people type (or paste) where the app asks for their server, turned into addresses to try. No React Native in
// here, so it can be tested on its own (scripts/check.mjs).

export type PairLink = { base: string; code: string };

// "192.168.1.20", "10.0.0.4", "172.20.0.2", Tailscale's 100.64/10, "localhost", "nas", "nas.local", "chat.lan",
// "[fd00::1]": places without a public certificate, where plain http is the normal way in. Anywhere else http would
// send the password across the internet in the open, so there it isn't an option.
export function isLocal(host: string) {
  const h = host.toLowerCase().replace(/:\d+$/, '');
  const v6 = /^\[(.+)\]$/.exec(h)?.[1];
  if (v6) return v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
  const ip = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (ip) {
    const [a, b] = [Number(ip[1]), Number(ip[2])];
    return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b < 128);
  }
  return !h.includes('.') || /\.(local|lan|home|internal|localhost|home\.arpa)$/.test(h);
}

const BAD = "That doesn't look like a server address.";

// The addresses worth trying, best first. Spaces, a missing https://, capitals, a trailing slash and a whole page address
// ("https://chat.example.com/#/commands") are all fine.
export function candidates(input: string): string[] {
  const s = input.trim().replace(/\s+/g, '').replace(/^<|>$/g, '');
  if (!s) throw new Error('Type the address you open Chatforce at.');
  const m = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(?:[^/@]*@)?(\[[0-9a-f:]+\]|[^/?#:[\]]+)(:\d{1,5})?(?:[/?#].*)?$/i.exec(s);
  if (!m) throw new Error(BAD);
  const scheme = m[1]?.toLowerCase();
  const name = m[2].toLowerCase().replace(/\.$/, '');
  if (scheme && scheme !== 'http' && scheme !== 'https') throw new Error(BAD);
  if (!name.startsWith('[') && !/^[\p{L}\p{N}]([\p{L}\p{N}._-]*[\p{L}\p{N}])?$/u.test(name)) throw new Error(BAD);
  if (m[3] && Number(m[3].slice(1)) > 65535) throw new Error(BAD);
  const host = name + (m[3] ?? '');
  const local = isLocal(host);
  if (scheme === 'http' && !local) throw new Error(`${host} has to be opened with https.`);
  if (scheme) return [`${scheme}://${host}`];
  // One word is a machine on the network or a typo of a real address; either way http answers first there.
  return local ? [`http://${host}`, `https://${host}`] : [`https://${host}`];
}

export const hostOf = (base: string) => base.replace(/^https?:\/\//, '');

// chatforce://pair?u=https://chat.example.com&c=ABCD2345, from a QR code, a link or the clipboard.
export function parsePair(text: string): PairLink | null {
  const m = /^chatforce:(?:\/\/)?\/?pair\/?\?(.+)$/i.exec(text.trim());
  if (!m) return null;
  const q: Record<string, string> = {};
  for (const part of m[1].split('&')) {
    const i = part.indexOf('=');
    try {
      if (i > 0) q[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1).replace(/\+/g, ' '));
    } catch {}
  }
  return pairOf(q.u, q.c);
}
export function pairOf(u: string | undefined, c: string | undefined): PairLink | null {
  const code = tidyCode(c ?? '');
  if (!u || !code) return null;
  try {
    return { base: candidates(u)[0], code };
  } catch {
    return null;
  }
}
// Codes are read aloud and typed by hand: spaces, dashes and small letters don't matter.
export const tidyCode = (c: string) => {
  const s = c.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length >= 4 && s.length <= 32 ? s : '';
};
// Eight letters and digits, however they were grouped: the shape of the server's codes.
export const looksLikeCode = (s: string) => /^[A-Za-z0-9]{4}[ -]?[A-Za-z0-9]{4}$/.test(s.trim());
