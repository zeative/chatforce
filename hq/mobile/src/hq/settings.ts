// HQ Settings on iPhone: the same sections the web draws, sent by the server as data (hq/settings.mjs, GET /api/settings).
// One loop serves every open settings screen. A change to HQ itself is saved at once; a change to the agents comes back
// as a job, and the loop asks faster until the agent server has answered it.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { AppState, Platform } from 'react-native';
import { useEffect, useSyncExternalStore } from 'react';

import * as hq from '@/hq/client';
import { failed } from '@/store';

export type Opt = { value: string; label: string; hint?: string; off?: boolean; logo?: string; icon?: string };
export type Input = { key: string; label: string; secret?: boolean; hint?: string; value?: string; max?: number; pattern?: string };
export type Action = { label?: string; button?: string; op?: string; args?: Record<string, unknown>; inputs?: Input[]; confirm?: string; danger?: boolean; to?: string; client?: string; off?: boolean };
export type Meter = { label: string; value: number; resets?: string | null };
export type OrderItem = { value: string; label: string; on: boolean; hint?: string; logo?: string };
export type SRow = Action & {
  kind: 'info' | 'text' | 'select' | 'number' | 'toggle' | 'button' | 'link' | 'item' | 'order' | 'voice' | 'meter' | 'client' | 'keys' | 'swatches';
  id?: string;
  label: string;
  // A fact that belongs under the name ("No token", "Active 2 h ago"). HQ never sends explanations.
  detail?: string | null;
  // Only for `voice`: the chosen voice's name, until the library has loaded.
  hint?: string;
  value?: unknown;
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
  // A brand (public/logos on HQ); `icon` stands in when this app doesn't have it yet.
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
export type Card = { kind?: 'note'; tone?: string; text?: string; title?: string | null; rows?: SRow[]; button?: Action | null; search?: boolean; count?: number };
export type NavItem = { id: string; title: string; icon: string; local: boolean };
export type Job = { id: string; op: string; target?: string; ok?: boolean; message?: string; error?: string; at?: string | number; slow?: boolean };
export type Settings = {
  nav: { heading: string; hidden: boolean; items: NavItem[] }[];
  sections: Record<string, Card[]>;
  agent: { connected: boolean; at: string | null };
  jobs: { pending: Job[]; done: Job[] };
  hq: { speak: string; dictation: string };
};

type Notice = { text: string; tone: 'ok' | 'bad'; id: number };
type Snap = { data: Settings | null; error: string | null; notice: Notice | null; busy: ReadonlySet<string>; voices: Opt[] | null };

const PATH = '/api/settings';
let snap: Snap = { data: null, error: null, notice: null, busy: new Set(), voices: null };
const listeners = new Set<() => void>();
const waiting = new Map<string, string>(); // job id → row id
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
  noticeTimer = setTimeout(() => set({ notice: null }), tone === 'bad' ? 5000 : 2800);
}
function busy(id: string, on: boolean) {
  const b = new Set(snap.busy);
  if (on) b.add(id);
  else b.delete(id);
  set({ busy: b });
}

async function pull() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!users) return;
  if (AppState.currentState === 'active' && hq.current()) {
    try {
      const { data, changed } = await hq.getV<Settings>(PATH);
      if (changed || !snap.data) {
        // A change the agent server has answered: say how it went, once.
        for (const j of data.jobs?.done ?? []) {
          const row = waiting.get(j.id);
          if (row == null) continue;
          waiting.delete(j.id);
          busy(row, false);
          say(j.ok ? j.message || 'Saved.' : j.error || 'The agent server refused it.', j.ok ? 'ok' : 'bad');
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
      hq.forget(PATH);
      pull();
    }
    return () => {
      users--;
      if (!users && timer) clearTimeout(timer);
    };
  }, []);
  return useSyncExternalStore(subscribe, read, read);
}

// Sends one change. HQ's own settings answer at once; the agents' come back as a job.
export async function apply(a: Action, extra: Record<string, unknown>, rowId: string) {
  if (!a.op) return false;
  busy(rowId, true);
  try {
    const j = await hq.post<{ ok: boolean; job?: string; message?: string }>(PATH, { op: a.op, args: { ...(a.args || {}), ...extra } });
    if (j.job) waiting.set(j.job, rowId);
    else {
      busy(rowId, false);
      say(j.message || 'Saved.');
    }
    hq.forget(PATH);
    pull();
    return true;
  } catch (e) {
    busy(rowId, false);
    failed(e);
    if (!(e instanceof hq.SignedOut)) say(e instanceof Error ? e.message : String(e), 'bad');
    return false;
  }
}

// The ElevenLabs voice library, for the voice pickers; asked once per app run.
export function loadVoices() {
  if (voicesAsked) return;
  voicesAsked = true;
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

// ---------- Speak Message in an agent's own voice (ElevenLabs or OpenAI, made by HQ's server) ----------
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
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || `HQ answered ${r.status}.`);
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
