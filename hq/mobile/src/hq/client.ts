// Talking to an environment: the same JSON API the web uses, nothing added to the server.
//
// The web signs in with a password and keeps an HttpOnly session cookie. The app does the same, or trades a one-time code
// for that cookie, and keeps it in the phone's keystore (never the password), one entry per environment. One of them is
// open at a time; what is asked without saying where goes there. Writes need an Origin header that names the server, which
// the web's browser adds by itself; here it is added by hand. On the web build (used only to check layouts) the browser
// does both.
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { File } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { candidates, hostOf, looksLikeCode, tidyCode } from '@/hq/address';

export { hostOf } from '@/hq/address';
export type Session = { base: string; cookie: string | null };
// The open environment's session. Answers are kept with it, so nothing of one ever shows under another.
type Open = Session & { id: string; versions: Map<string, { v: string; data: unknown }> };

// Before there could be several, the one session was under this name.
const FIRST = 'hq.session.v1';
const keyOf = (id: string) => `chatforce.env.${id}`;
const native = Platform.OS !== 'web';
const sessions = new Map<string, Open>();
let session: Open | null = null;

export class SignedOut extends Error {
  // Which environment said so; it may not be the open one any more.
  id?: string;
  constructor(id?: string) {
    super('Signed out');
    this.id = id;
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
export const sessionOf = (id: string): Session | undefined => sessions.get(id);

// What the server lists this phone as. iOS names the app in its own User-Agent; Android's network library only names
// itself, so the app and the phone are added to that.
const plain = (s: string | null | undefined) => (s ?? '').replace(/[^\x20-\x7e]/g, '').replace(/[();]/g, ' ').trim();
const AGENT: Record<string, string> = Platform.OS === 'android' ? { 'User-Agent': `okhttp/4 Chatforce/${Constants.expoConfig?.version ?? '1'} (Android ${plain(Device.osVersion)}; ${plain(Device.modelName) || 'phone'})` } : {};
export const deviceName = () => Device.deviceName || Device.modelName || (Platform.OS === 'android' ? 'Android phone' : 'iPhone');

const read = async (key: string): Promise<Session | null> => {
  try {
    const raw = native ? await SecureStore.getItemAsync(key) : globalThis.localStorage?.getItem(key);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
};
async function write(key: string, s: Session | null) {
  const raw = s ? JSON.stringify({ base: s.base, cookie: s.cookie }) : null;
  if (!native) return raw ? globalThis.localStorage?.setItem(key, raw) : globalThis.localStorage?.removeItem(key);
  return raw ? SecureStore.setItemAsync(key, raw) : SecureStore.deleteItemAsync(key);
}

// The session of an app that knew one server only.
export const firstSession = () => read(FIRST);
export async function restore(ids: string[]) {
  for (const id of ids) {
    const s = await read(keyOf(id));
    if (s) sessions.set(id, { ...s, id, versions: new Map() });
  }
}
export async function keep(id: string, s: Session) {
  sessions.set(id, { ...s, id, versions: new Map() });
  if (session?.id === id) session = sessions.get(id)!;
  await write(keyOf(id), s);
}
// From here on, everything asked goes to this environment.
export const use = (id: string | null) => void (session = (id && sessions.get(id)) || null);

// Lets go of a session. `tell` lets the server know; there's no need when the server was the one that ended it.
export async function drop(id: string, tell: boolean) {
  const s = sessions.get(id);
  sessions.delete(id);
  if (session?.id === id) session = null;
  if (s && tell) leave(s, true);
  await write(keyOf(id), null).catch(() => {});
  if ((await firstSession())?.base === s?.base) await write(FIRST, null).catch(() => {});
}
// Tells a server that this phone is done with a session, and with `jar` the system's own cookies too.
export function leave(s: Session, jar?: boolean) {
  fetch(`${s.base}/api/logout`, { method: 'POST', headers: headers(s), credentials: jar ? 'include' : creds(s) }).catch(() => {});
}

function headers(s: Session, extra?: Record<string, string>) {
  const h: Record<string, string> = { Accept: 'application/json', ...AGENT, ...extra };
  if (native) {
    h.Origin = s.base;
    if (s.cookie) h.Cookie = s.cookie;
  }
  return h;
}
// With the cookie in hand the request carries it itself; otherwise the system cookie jar does (and the web always).
const creds = (s: Session): RequestCredentials => (native && s.cookie ? 'omit' : 'include');

async function call<T>(path: string, init?: RequestInit & { headers?: Record<string, string> }, s: Open | null = session): Promise<T> {
  if (!s) throw new SignedOut();
  // Android's network library would wait forever for an answer. Something being sent may take as long as it needs.
  const stop = init?.method ? null : new AbortController();
  const t = stop && setTimeout(() => stop.abort(), 15_000);
  let r: Response;
  try {
    r = await fetch(`${s.base}${path}`, { ...init, headers: headers(s, init?.headers), credentials: creds(s), signal: stop?.signal });
  } catch {
    throw new Error(`Can't reach ${hostOf(s.base)}.`);
  } finally {
    if (t) clearTimeout(t);
  }
  if (r.status === 401) throw new SignedOut(s.id);
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error || `${hostOf(s.base)} answered ${r.status}.`);
  return j;
}

// Whether an environment answers, and still knows this phone. Asked with the lightest thing that needs a session.
export async function look(id: string): Promise<'online' | 'offline' | 'out'> {
  const s = sessions.get(id);
  if (!s) return 'out';
  try {
    const r = await ask(`${s.base}/api/runs?project=none`, { headers: headers(s), credentials: creds(s) });
    return r.status === 401 ? 'out' : r.status < 500 ? 'online' : 'offline';
  } catch {
    return 'offline';
  }
}

// ---------- signing in ----------
const WAIT = 12_000;
async function ask(url: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
  const stop = new AbortController();
  const t = setTimeout(() => stop.abort(), WAIT);
  try {
    return await fetch(url, { credentials: 'include', ...init, headers: { Accept: 'application/json', ...AGENT, ...init.headers }, signal: stop.signal });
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
async function probe(base: string): Promise<Found | null> {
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
      probe(base).then(
        (f) => {
          if (!f) return `There's no Chatforce at ${hostOf(base)}.`;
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

async function enter(base: string, path: string, body: unknown): Promise<Session> {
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
  return { base, cookie: m ? `hq_session=${m[1]}` : null };
}
// What was typed next to the address: the password, or the code from the server's Connect a phone page. Something that
// looks like a code is tried as one first; when it isn't, it's the password.
export async function signIn(server: string, secret: string): Promise<Session> {
  const f = await find(server);
  if (f.setup) throw new NeedsSetup(f.base);
  if (looksLikeCode(secret)) {
    try {
      return await enter(f.base, '/api/pair/claim', { code: tidyCode(secret), name: deviceName() });
    } catch (e) {
      if (e instanceof BadAddress) throw e;
    }
  }
  return enter(f.base, '/api/login', { password: secret });
}
// A code from the server's Connect a phone page, once, within five minutes.
export async function claim(server: string, code: string): Promise<Session> {
  const f = await find(server);
  if (f.setup) throw new NeedsSetup(f.base);
  return enter(f.base, '/api/pair/claim', { code, name: deviceName() });
}

// Which one it is and what its company is called. Both only make the list nicer, so an answer isn't needed.
export async function who(s: Session): Promise<{ id?: string; company?: string }> {
  try {
    const j = (await (await ask(`${s.base}/api/meta`, { headers: headers(s), credentials: creds(s) })).json()) as Record<string, unknown>;
    return { ...(typeof j.id === 'string' ? { id: j.id } : {}), ...(typeof j.company === 'string' ? { company: j.company } : {}) };
  } catch {
    return {};
  }
}

// Most answers are versioned: the client sends back the last version and gets {same:true} when nothing changed.
export async function getV<T>(path: string): Promise<{ data: T; changed: boolean }> {
  const s = session;
  const c = s?.versions.get(path);
  const sep = path.includes('?') ? '&' : '?';
  const j = await call<{ v: string; data?: T; same?: boolean }>(c ? `${path}${sep}v=${encodeURIComponent(c.v)}` : path, undefined, s);
  if (j.same && c) return { data: c.data as T, changed: false };
  s!.versions.set(path, { v: j.v, data: j.data });
  return { data: j.data as T, changed: true };
}
export const forget = (path: string) => session?.versions.delete(path);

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
  const s = session;
  const fd = new FormData();
  fd.append('json', JSON.stringify(body));
  for (const f of files) fd.append('file', await part(f), f.name);
  return call<T>(path, { method: 'POST', body: fd }, s);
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

// A picture on the server, with the session so the image loader can fetch it.
const source = (path: string) => {
  if (!session) return { uri: '' };
  const uri = `${session.base}${path}`;
  return native && session.cookie ? { uri, headers: { Cookie: session.cookie } } : { uri };
};
export const fileSource = (file: string) => source(`/api/file/${encodeURIComponent(file)}`);
export const thumbSource = (project: string, id: string, version: number) => source(`/api/pieces/${encodeURIComponent(project)}/${encodeURIComponent(id)}/thumb/${version}`);
