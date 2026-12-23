// Settings on the phone: the same sections the web draws, sent by the server as data (hq/settings.mjs, GET
// /api/settings). One loop serves every open settings screen. A change to the server itself is saved at once; a change
// to the agents comes back as a job, and the loop asks faster until the agent server has answered it. The demo answers
// from hq/demo.ts instead.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { AppState, Platform } from 'react-native';
import { useEffect, useSyncExternalStore } from 'react';

import * as hq from '@/hq/client';
import { demoServer } from '@/hq/demo';
import { android } from '@/platform';
import { failed, modeNow } from '@/store';

export type Opt = { value: string; label: string; hint?: string; off?: boolean; logo?: string; icon?: string; avatar?: string; group?: string };
export type InputType = 'text' | 'secret' | 'multiline' | 'select' | 'toggle' | 'people' | 'pairs' | 'list' | 'emoji';
export type Pair = { name: string; value: string };
export type Input = {
  key: string;
  label: string;
  type?: InputType;
  // people: "all" or a list of keys; pairs: Pair[]; list: string[]; toggle: boolean; the rest: string.
  value?: unknown;
  placeholder?: string;
  optional?: boolean;
  max?: number;
  pattern?: string;
  // What to say when the pattern doesn't fit.
  error?: string;
  options?: Opt[];
  suggest?: string[];
  // A list that only takes what `options` names.
  only?: boolean;
  // A secret that already has a value: leaving it empty keeps it.
  set?: boolean;
  when?: { key: string; is: unknown };
  // How servers before the catalog said the same things.
  secret?: boolean;
  multiline?: boolean;
  hint?: string;
};
export type Action = {
  label?: string;
  button?: string;
  op?: string;
  args?: Record<string, unknown>;
  inputs?: Input[];
  confirm?: string;
  danger?: boolean;
  to?: string;
  client?: string;
  off?: boolean;
  title?: string;
  submit?: string;
  link?: { label: string; href: string };
  // Opens a list to pick from (Settings.catalogs) instead of doing something itself.
  catalog?: string;
  // A terminal command to copy; nothing is sent.
  command?: string;
};
export type CatalogItem = { id: string; label: string; logo?: string; icon?: string; emoji?: string; added?: boolean; action: Action };
export type Catalog = { title: string; groups: { title: string; items: CatalogItem[] }[] };
export type Meter = { label: string; value: number; resets?: string | null };
export type OrderItem = { value: string; label: string; on: boolean; hint?: string; logo?: string };
export type SRow = Action & {
  kind: 'info' | 'text' | 'select' | 'number' | 'toggle' | 'button' | 'link' | 'item' | 'order' | 'voice' | 'meter' | 'client' | 'keys' | 'swatches' | 'pair';
  id?: string;
  label: string;
  // A fact that belongs under the name ("No token", "Active 2 h ago"). The server never sends explanations.
  detail?: string | null;
  // Only for `voice`: the chosen voice's name, until the library has loaded.
  hint?: string;
  value?: unknown;
  valueLogo?: string;
  tone?: 'ok' | 'warn' | 'bad' | null;
  mono?: boolean;
  multiline?: boolean;
  list?: boolean;
  placeholder?: string;
  max?: number;
  min?: number;
  step?: number;
  unit?: string;
  def?: number;
  options?: Opt[] | null;
  valueKey?: string;
  empty?: null;
  icon?: string;
  // A brand (public/logos on the server); `icon` stands in when this app doesn't have it yet.
  logo?: string;
  avatar?: string;
  badge?: string | null;
  status?: 'ok' | 'warn' | 'bad' | 'off';
  meters?: Meter[] | null;
  actions?: Action[];
  items?: OrderItem[];
  engine?: string;
  text?: string;
  href?: string | null;
  sub?: string;
};
export type Card = { kind?: 'note'; tone?: string; text?: string; title?: string | null; rows?: SRow[]; button?: Action | null; search?: boolean; count?: number; empty?: string };
export type NavItem = { id: string; title: string; icon: string; local?: boolean; only?: 'web' | 'phone' };
export type Job = { id: string; op: string; target?: string; ok?: boolean; message?: string; error?: string; at?: string | number; slow?: boolean };
export type Settings = {
  nav: { heading: string; hidden: boolean; items: NavItem[] }[];
  sections: Record<string, Card[]>;
  agent: { connected: boolean; at: string | null };
  jobs: { pending: Job[]; done: Job[] };
  hq: { speak: string; dictation: string };
  catalogs?: Record<string, Catalog>;
};

type Notice = { text: string; tone: 'ok' | 'bad'; id: number };
type Snap = { data: Settings | null; error: string | null; notice: Notice | null; busy: ReadonlySet<string>; voices: Opt[] | null };

const PATH = '/api/settings';
let snap: Snap = { data: null, error: null, notice: null, busy: new Set(), voices: null };
const listeners = new Set<() => void>();
const waiting = new Map<string, string>(); // job id → row id
const forms = new Map<string, (o: Outcome) => void>(); // job id → the form that is waiting for it
let users = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;
let voicesAsked = false;

function set(p: Partial<Snap>) {
  snap = { ...snap, ...p };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l));
const read = () => snap;

export function say(text: string, tone: 'ok' | 'bad' = 'ok') {
  if (noticeTimer) clearTimeout(noticeTimer);
  set({ notice: { text, tone, id: Date.now() } });
  noticeTimer = setTimeout(() => set({ notice: null }), tone === 'bad' ? (android ? 10_000 : 5000) : android ? 4000 : 2800);
}
function busy(id: string, on: boolean) {
  const b = new Set(snap.busy);
  if (on) b.add(id);
  else b.delete(id);
  set({ busy: b });
}

// Where settings come from and go to: the server you signed in to, or the demo's make-believe one.
type Answer = { ok: boolean; job?: string; message?: string };
const live = {
  read: () => hq.getV<Settings>(PATH),
  send: (op: string, args: Record<string, unknown>) => hq.post<Answer>(PATH, { op, args }),
  forget: () => void hq.forget(PATH),
};
const server = () => (modeNow() === 'demo' ? demoServer : live);
// Settings of one server never show under another.
let from = '';
function sameServer() {
  const now = modeNow() === 'demo' ? 'demo' : (hq.current()?.base ?? '');
  if (now === from) return;
  from = now;
  waiting.clear();
  forms.clear();
  voicesAsked = false;
  server().forget();
  set({ data: null, error: null, notice: null, busy: new Set(), voices: null });
}

async function pull() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!users) return;
  sameServer();
  if (AppState.currentState === 'active' && from) {
    try {
      const { data, changed } = await server().read();
      if (changed || !snap.data) {
        // A change the agent server has answered: say how it went, once.
        for (const j of data.jobs?.done ?? []) {
          const row = waiting.get(j.id);
          if (row == null) continue;
          waiting.delete(j.id);
          busy(row, false);
          const form = forms.get(j.id);
          forms.delete(j.id);
          if (form) form(j.ok ? { ok: true, message: j.message } : { ok: false, error: j.error || 'The agent server refused it.' });
          else say(j.ok ? j.message || 'Saved.' : j.error || 'The agent server refused it.', j.ok ? 'ok' : 'bad');
        }
        set({ data, error: null });
      } else if (snap.error) set({ error: null });
    } catch (e) {
      failed(e);
      if (!(e instanceof hq.SignedOut)) set({ error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (users) timer = setTimeout(pull, waiting.size || snap.data?.jobs?.pending?.length ? 1200 : 5000);
}

// Every settings screen calls this; the loop runs while at least one is open.
export function useSettings() {
  useEffect(() => {
    users++;
    if (users === 1) {
      server().forget();
      pull();
    }
    return () => {
      users--;
      if (!users && timer) clearTimeout(timer);
    };
  }, []);
  return useSyncExternalStore(subscribe, read, read);
}

// Sends one change. The server's own settings answer at once; the agents' come back as a job.
export async function apply(a: Action, extra: Record<string, unknown>, rowId: string) {
  if (!a.op) return false;
  busy(rowId, true);
  try {
    const j = await server().send(a.op, { ...(a.args || {}), ...extra });
    if (j.job) waiting.set(j.job, rowId);
    else {
      busy(rowId, false);
      say(j.message || 'Saved.');
    }
    server().forget();
    pull();
    return true;
  } catch (e) {
    busy(rowId, false);
    failed(e);
    if (!(e instanceof hq.SignedOut)) say(e instanceof Error ? e.message : String(e), 'bad');
    return false;
  }
}

export type Outcome = { ok: true; message?: string } | { ok: false; error: string };
// Sends a filled-in form and waits until the change has landed, so the form can stay open with what was typed when it
// fails. `left` says the form is gone; its answer then shows like any other change.
export async function submit(a: Action, values: Record<string, unknown>, rowId: string, left: { gone: boolean; drop?: () => void }): Promise<Outcome> {
  if (!a.op) return { ok: false, error: "This can't be saved from here." };
  try {
    const j = await server().send(a.op, { ...(a.args || {}), ...values });
    server().forget();
    pull();
    if (!j.job) return { ok: true, message: j.message };
    // With the agent server away, the change waits for it; so should nobody else.
    if (snap.data && !snap.data.agent.connected) return { ok: true, message: j.message };
    const id = j.job;
    waiting.set(id, rowId);
    if (left.gone) return { ok: true };
    return await new Promise<Outcome>((done) => {
      forms.set(id, done);
      left.drop = () => forms.delete(id);
    });
  } catch (e) {
    failed(e);
    return { ok: false, error: e instanceof hq.SignedOut ? 'Your session ended. Sign in again.' : e instanceof Error ? e.message : String(e) };
  }
}

// The ElevenLabs voice library, for the voice pickers; asked once per app run.
export function loadVoices() {
  if (voicesAsked) return;
  voicesAsked = true;
  if (modeNow() === 'demo') return set({ voices: [] });
  hq.get<{ voices: { id: string; name: string; about?: string }[]; error?: string }>('/api/settings/voices')
    .then((j) => {
      set({ voices: (j.voices || []).map((v) => ({ value: v.id, label: v.about ? `${v.name} (${v.about})` : v.name })) });
      if (j.error && !j.voices?.length) say(j.error, 'bad');
    })
    .catch(() => {
      voicesAsked = false;
      set({ voices: [] });
    });
}

// ---------- Speak Message in an agent's own voice (ElevenLabs or OpenAI, made by the server) ----------
let player: AudioPlayer | null = null;
let playing: string | null = null;
let clip: File | null = null;
export const speakingKey = () => playing;
export function stopCloud() {
  player?.pause();
  player?.remove();
  player = null;
  playing = null;
  try {
    if (clip?.exists) clip.delete();
  } catch {}
  clip = null;
}
export async function speakCloud(text: string, who: string, key: string) {
  const again = playing === key;
  stopCloud();
  if (again) return;
  playing = key;
  const s = hq.current();
  if (!s) return;
  const r = await fetch(`${s.base}/api/speak`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg', ...(Platform.OS !== 'web' ? { Origin: s.base, ...(s.cookie ? { Cookie: s.cookie } : {}) } : {}) },
    credentials: Platform.OS !== 'web' && s.cookie ? 'omit' : 'include',
    body: JSON.stringify({ text, who }),
  }).catch(() => null);
  if (!r) throw new Error(`Can't reach ${hq.hostOf(s.base)}.`);
  if (r.status === 401) throw new hq.SignedOut();
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || `The server replied ${r.status}.`);
  const buf = await r.arrayBuffer();
  if (playing !== key) return;
  let uri: string;
  if (Platform.OS === 'web') uri = URL.createObjectURL(new Blob([buf], { type: 'audio/mpeg' }));
  else {
    clip = new File(Paths.cache, `speak-${Date.now()}.mp3`);
    clip.writeSync(new Uint8Array(buf));
    uri = clip.uri;
  }
  await setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  const p = (player = createAudioPlayer(uri));
  p.addListener('playbackStatusUpdate', (st) => {
    if (st.didJustFinish && player === p) stopCloud();
  });
  p.play();
}
