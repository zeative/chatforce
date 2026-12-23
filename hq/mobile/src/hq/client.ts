// Talking to a Chatforce server: the same JSON API the web uses, nothing added to the server.
//
// The web signs in with a password and keeps an HttpOnly session cookie. The app does the same, or trades a one-time code
// for that cookie, and keeps it in the phone's keystore (never the password). Writes need an Origin header that names the
// server, which the web's browser adds by itself; here it is added by hand. On the web build (used only to check
// layouts) the browser does both.
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { File } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { candidates, hostOf, looksLikeCode, tidyCode } from '@/hq/address';

export { hostOf } from '@/hq/address';
export type Session = { base: string; cookie: string | null };

const KEY = 'hq.session.v1';
const native = Platform.OS !== 'web';
let session: Session | null = null;

export class SignedOut extends Error {
  constructor() {
    super('Signed out');
  }
}
// A server that answers but has no password yet. `base` is where to open it and finish setting it up.
export class NeedsSetup extends Error {
  base: string;
  constructor(base: string) {
    super(`${hostOf(base)} isn't set up yet.`);
    this.base = base;
  }
}

// The address is what's wrong: no such server, nothing of Chatforce there, a bad certificate.
export class BadAddress extends Error {}

export const current = () => session;

// What the server lists this phone as. iOS names the app in its own User-Agent; Android's network library only names
// itself, so the app and the phone are added to that.
const plain = (s: string | null | undefined) => (s ?? '').replace(/[^\x20-\x7e]/g, '').replace(/[();]/g, ' ').trim();
const AGENT: Record<string, string> = Platform.OS === 'android' ? { 'User-Agent': `okhttp/4 Chatforce/${Constants.expoConfig?.version ?? '1'} (Android ${plain(Device.osVersion)}; ${plain(Device.modelName) || 'phone'})` } : {};
export const deviceName = () => Device.deviceName || Device.modelName || (Platform.OS === 'android' ? 'Android phone' : 'iPhone');

export async function restore() {
  try {
    const raw = native ? await SecureStore.getItemAsync(KEY) : globalThis.localStorage?.getItem(KEY);
    session = raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    session = null;
  }
  return session;
}

async function keep(s: Session | null) {
  session = s;
  versions.clear();
  const raw = s ? JSON.stringify(s) : null;
  if (native) {
    if (raw) await SecureStore.setItemAsync(KEY, raw);
    else await SecureStore.deleteItemAsync(KEY);
  } else if (raw) globalThis.localStorage?.setItem(KEY, raw);
  else globalThis.localStorage?.removeItem(KEY);
}

function headers(extra?: Record<string, string>) {
  const h: Record<string, string> = { Accept: 'application/json', ...AGENT, ...extra };
  if (native && session) {
    h.Origin = session.base;
    if (session.cookie) h.Cookie = session.cookie;
  }
  return h;
}
// With the cookie in hand the request carries it itself; otherwise the system cookie jar does (and the web always).
const creds = (): RequestCredentials => (native && session?.cookie ? 'omit' : 'include');

async function call<T>(path: string, init?: RequestInit & { headers?: Record<string, string> }): Promise<T> {
  if (!session) throw new SignedOut();
  let r: Response;
  try {
    r = await fetch(`${session.base}${path}`, { ...init, headers: headers(init?.headers), credentials: creds() });
  } catch {
    throw new Error(`Can't reach ${hostOf(session.base)}.`);
  }
  if (r.status === 401) throw new SignedOut();
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error || `${hostOf(session.base)} answered ${r.status}.`);
  return j;
}

// ---------- signing in ----------
const WAIT = 12_000;
async function ask(url: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
  const stop = new AbortController();
  const t = setTimeout(() => stop.abort(), WAIT);
  try {
    return await fetch(url, { ...init, headers: { Accept: 'application/json', ...AGENT, ...init.headers }, credentials: 'include', signal: stop.signal });
  } finally {
    clearTimeout(t);
  }
}

// Why a server couldn't be reached, in words a person can act on. The text comes from iOS or Android's network library.
function reason(e: unknown, base: string) {
  const host = hostOf(base);
  // Without the address itself, so a server called tls.example.com doesn't read as a TLS error.
  const t = (e instanceof Error ? e.message : String(e)).split(host.replace(/:\d+$/, '')).join('');
  if (/certificate|trust anchor|certpath|hostname .* not verified|not trusted|-1202|-1201|-1203/i.test(t)) return `${host} has a certificate this phone doesn't trust.`;
  if (/ssl|tls|handshake|unable to parse|secure connection/i.test(t)) return `${host} doesn't answer over https.`;
  if (/internet connection appears|network is unreachable|not connected to the internet/i.test(t)) return "This phone isn't connected to the internet.";
  if (/resolve host|hostname could not be found|enotfound|no address/i.test(t)) return `Can't find ${host}. Check the address.`;
  if (/cleartext/i.test(t)) return `${host} has to be opened with https.`;
  return `${host} isn't answering. Check the address.`;
}

type Found = { base: string; setup: boolean; company?: string };
// Is there a server behind this address, and is it ready? Follows a redirect to where the server really lives.
async function look(base: string): Promise<Found | null> {
  const read = async (r: Response) => ((r.headers.get('content-type') ?? '').includes('json') ? ((await r.json().catch(() => null)) as Record<string, unknown> | null) : null);
  const at = (r: Response) => /^https?:\/\/[^/]+/.exec(r.url || '')?.[0] ?? base;
  const s = await ask(`${base}/api/setup`);
  const j = await read(s);
  if (s.ok && typeof j?.needed === 'boolean') return { base: at(s), setup: j.needed, company: j.company as string };
  // A server from before the setup page: it says who it is and nothing more.
  const m = await ask(`${base}/api/meta`);
  const k = await read(m);
  return m.ok && typeof k?.company === 'string' ? { base: at(m), setup: false, company: k.company } : null;
}
export async function find(input: string): Promise<Found> {
  let tries: string[];
  try {
    tries = candidates(input);
  } catch (e) {
    throw new BadAddress((e as Error).message);
  }
  const all = await Promise.all(
    tries.map((base) =>
      look(base).then(
        (f) => {
          if (!f) return `There's no Chatforce server at ${hostOf(base)}.`;
          // Never let a redirect turn a safe address into one that isn't.
          return base.startsWith('https:') && !f.base.startsWith('https:') ? `${hostOf(base)} has to be opened with https.` : f;
        },
        (e) => reason(e, base),
      ),
    ),
  );
  const hit = all.find((x) => typeof x !== 'string');
  if (hit) return hit as Found;
  throw new BadAddress(all[0] as string);
}

async function enter(base: string, path: string, body: unknown) {
  const old = session;
  let r: Response;
  try {
    r = await ask(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(native ? { Origin: base } : {}) }, body: JSON.stringify(body) });
  } catch (e) {
    throw new BadAddress(reason(e, base));
  }
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(j.error || (r.status === 404 ? `${hostOf(base)} needs an update before it can take a code.` : `${hostOf(base)} answered ${r.status}.`));
  // The app reads the session out of Set-Cookie; when the system keeps it to itself, its own cookie jar has it.
  const m = /hq_session=([^;,\s]+)/.exec(r.headers.get('set-cookie') ?? '');
  await keep({ base, cookie: m ? `hq_session=${m[1]}` : null });
  // One server at a time: the one this phone was signed in to hears that it left.
  if (old?.cookie) fetch(`${old.base}/api/logout`, { method: 'POST', headers: { Accept: 'application/json', ...AGENT, ...(native ? { Origin: old.base, Cookie: old.cookie } : {}) }, credentials: native ? 'omit' : 'include' }).catch(() => {});
}
// What was typed next to the address: the password, or the code from the server's Connect a phone page. Something that
// looks like a code is tried as one first; when it isn't, it's the password.
export async function signIn(server: string, secret: string) {
  const f = await find(server);
  if (f.setup) throw new NeedsSetup(f.base);
  if (looksLikeCode(secret)) {
    try {
      return await enter(f.base, '/api/pair/claim', { code: tidyCode(secret), name: deviceName() });
    } catch (e) {
      if (e instanceof BadAddress) throw e;
    }
  }
  await enter(f.base, '/api/login', { password: secret });
}
// A code from the server's Connect a phone page, once, within five minutes.
export async function claim(server: string, code: string) {
  const f = await find(server);
  if (f.setup) throw new NeedsSetup(f.base);
  await enter(f.base, '/api/pair/claim', { code, name: deviceName() });
}

export async function signOut() {
  if (session) {
    await fetch(`${session.base}/api/logout`, { method: 'POST', headers: headers(), credentials: 'include' }).catch(() => {});
  }
  await keep(null);
}

// Most answers are versioned: the client sends back the last version and gets {same:true} when nothing changed.
const versions = new Map<string, { v: string; data: unknown }>();
export async function getV<T>(path: string): Promise<{ data: T; changed: boolean }> {
  const c = versions.get(path);
  const sep = path.includes('?') ? '&' : '?';
  const j = await call<{ v: string; data?: T; same?: boolean }>(c ? `${path}${sep}v=${encodeURIComponent(c.v)}` : path);
  if (j.same && c) return { data: c.data as T, changed: false };
  versions.set(path, { v: j.v, data: j.data });
  return { data: j.data as T, changed: true };
}
export const forget = (path: string) => versions.delete(path);

export const get = <T>(path: string) => call<T>(path);

export type Upload = { uri: string; name: string; type: string };
// A file as a form part. The app's fetch (Expo's) reads the bytes itself and turns down React Native's old {uri} parts.
async function part(f: Upload): Promise<Blob> {
  if (!native) return (await fetch(f.uri)).blob();
  const file = new File(f.uri);
  return { name: f.name, type: f.type, bytes: () => file.bytes() } as unknown as Blob;
}
// Without photos a message is one small JSON request; with them it is a form, as on the web.
export async function post<T = { ok: boolean }>(path: string, body: unknown, files: Upload[] = []) {
  if (!files.length) return call<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const fd = new FormData();
  fd.append('json', JSON.stringify(body));
  for (const f of files) fd.append('file', await part(f), f.name);
  return call<T>(path, { method: 'POST', body: fd });
}
// To an address that isn't the server (reports, for whoever published the app): no session goes along.
export async function outside(url: string, body: unknown) {
  let r: Response;
  try {
    r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...AGENT }, credentials: 'omit', body: JSON.stringify(body) });
  } catch {
    throw new Error(`Can't reach ${hostOf(url).split('/')[0]}.`);
  }
  if (!r.ok) throw new Error(`${hostOf(url).split('/')[0]} answered ${r.status}.`);
}
export const put = <T>(path: string, body: unknown) => call<T>(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const del = <T>(path: string) => call<T>(path, { method: 'DELETE' });

// An attachment, with the session so the image loader can fetch it.
export function fileSource(file: string, name?: string) {
  if (!session) return { uri: '' };
  const uri = `${session.base}/api/file/${encodeURIComponent(file)}${name ? `?name=${encodeURIComponent(name)}` : ''}`;
  return native && session.cookie ? { uri, headers: { Cookie: session.cookie } } : { uri };
}
