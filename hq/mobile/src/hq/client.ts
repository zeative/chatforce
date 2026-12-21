// Talking to a Chatforce HQ server: the same JSON API the web uses, nothing added to the server.
//
// The web signs in with a password and keeps an HttpOnly session cookie. The app does the same, and keeps that cookie
// in the iOS Keychain (never the password). Writes need an Origin header that names the server, which the web's
// browser adds by itself; here it is added by hand. On the web build (used only to check layouts) the browser does both.
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export type Session = { base: string; cookie: string | null };

const KEY = 'hq.session.v1';
const native = Platform.OS !== 'web';
let session: Session | null = null;

export class SignedOut extends Error {
  constructor() {
    super('Signed out');
  }
}

export const current = () => session;
export const hostOf = (base: string) => base.replace(/^https?:\/\//, '');

// "chatforce.example.com", "https://chatforce.example.com/" and the like all mean https://chatforce.example.com.
// Plain http is kept only when it is typed out.
export function normalize(input: string) {
  let s = input.trim().replace(/\s+/g, '');
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  const m = /^(https?):\/\/([^/?#]+)/i.exec(s);
  if (!m) throw new Error('That does not look like a server address.');
  return `${m[1].toLowerCase()}://${m[2].toLowerCase()}`;
}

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
  const h: Record<string, string> = { Accept: 'application/json', ...extra };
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

export async function signIn(server: string, password: string) {
  const base = normalize(server);
  let r: Response;
  try {
    r = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(native ? { Origin: base } : {}) },
      body: JSON.stringify({ password }),
      credentials: 'include',
    });
  } catch {
    throw new Error(`Can't reach ${hostOf(base)}. Check the address.`);
  }
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(j.error || `${hostOf(base)} answered ${r.status}.`);
  // iOS hands the app the Set-Cookie header; when it doesn't, the system cookie jar has it.
  const m = /hq_session=([^;,\s]+)/.exec(r.headers.get('set-cookie') ?? '');
  await keep({ base, cookie: m ? `hq_session=${m[1]}` : null });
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
// Without photos a message is one small JSON request; with them it is a form, as on the web.
export function post<T = { ok: boolean }>(path: string, body: unknown, files: Upload[] = []) {
  if (!files.length) return call<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const fd = new FormData();
  fd.append('json', JSON.stringify(body));
  for (const f of files) fd.append('file', f as unknown as Blob, f.name);
  return call<T>(path, { method: 'POST', body: fd });
}
export const put = <T>(path: string, body: unknown) => call<T>(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const del = <T>(path: string) => call<T>(path, { method: 'DELETE' });

// An attachment, with the session so the image loader can fetch it.
export function fileSource(file: string, name?: string) {
  if (!session) return { uri: '' };
  const uri = `${session.base}/api/file/${encodeURIComponent(file)}${name ? `?name=${encodeURIComponent(name)}` : ''}`;
  return native && session.cookie ? { uri, headers: { Cookie: session.cookie } } : { uri };
}
