// New versions of the app itself. Nearly every change is JavaScript: the app fetches it by itself when it starts and when
// you come back to it, and runs it from the next start, or at once when you press the button. Only a change to the native
// parts needs a new APK; then the button opens the download. An app from a store never offers one: the store does that.
import { reloadAppAsync } from 'expo';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Linking } from 'react-native';

import { tell, toast } from '@/ask';
import { newer } from '@/hq/version';
import { APK } from '@/links';
import { android } from '@/platform';
import { C } from '@/theme';

type Apk = { version: string; runtime: string; url: string };

const VERSION = Constants.expoConfig?.version ?? '';
const HOUR = 60 * 60 * 1000;
const on = Updates.isEnabled && !__DEV__;

let apk: Apk | null = null;
let busy = false;
let looked = Date.now();
const subs = new Set<() => void>();
const set = (change: () => void) => (change(), subs.forEach((f) => f()));
const sub = (f: () => void) => (subs.add(f), () => void subs.delete(f));

async function newestApk(): Promise<Apk | null> {
  if (!android || Updates.channel !== 'preview' || !APK) return null;
  const r = await fetch(APK, { cache: 'no-store' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${APK}: ${r.status}`);
  const a = (await r.json()) as Apk;
  return a.runtime !== Updates.runtimeVersion && newer(a.version, VERSION) ? a : null;
}

// `asked`: you pressed the button, so it says how it went.
async function look(asked: boolean) {
  if (busy) return;
  set(() => (busy = true));
  try {
    looked = Date.now();
    const found = await Updates.checkForUpdateAsync();
    if (found.isAvailable || found.isRollBackToEmbedded) await Updates.fetchUpdateAsync();
    else {
      const a = await newestApk();
      set(() => (apk = a));
      if (asked && !a) toast(`Version ${VERSION} is the latest`);
    }
  } catch {
    if (asked) tell("Couldn't check for updates");
  } finally {
    set(() => (busy = false));
  }
}

// Called once by the root layout. The first look at a start is expo-updates' own, before any of this runs, so that a
// version that can't start can still be replaced; only the APK is left to ask about.
export function useUpdates() {
  useEffect(() => {
    if (!on) return;
    newestApk().then((a) => set(() => (apk = a)), () => {});
    const s = AppState.addEventListener('change', (now) => {
      if (now === 'active' && Date.now() - looked > HOUR) look(false);
    });
    return () => s.remove();
  }, []);
}

export type Update = { ready: 'restart' | 'download' | null; version: string; busy: boolean; progress: number | null; act: (() => void) | null };

// Where the app stands, and what pressing the button does now.
export function useUpdate(): Update {
  const now = Updates.useUpdates();
  const newest = useSyncExternalStore(sub, () => apk, () => apk);
  const looking = useSyncExternalStore(sub, () => busy, () => busy);
  if (!on) return { ready: null, version: VERSION, busy: false, progress: null, act: __DEV__ ? () => void reloadAppAsync() : null };
  if (now.isUpdatePending) {
    const next = (now.downloadedUpdate?.manifest as { extra?: { expoClient?: { version?: string } } } | undefined)?.extra?.expoClient?.version;
    const restart = () => Updates.reloadAsync({ reloadScreenOptions: { backgroundColor: C.base, spinner: { enabled: true, color: C.accent, size: 'medium' } } }).catch(() => tell("Couldn't restart", 'Close the app and open it again.'));
    return { ready: 'restart', version: next ?? '', busy: now.isRestarting, progress: null, act: restart };
  }
  if (newest && !looking) return { ready: 'download', version: newest.version, busy: false, progress: null, act: () => void Linking.openURL(newest.url) };
  return { ready: null, version: VERSION, busy: looking || now.isChecking || now.isDownloading, progress: now.isDownloading ? (now.downloadProgress ?? null) : null, act: () => void look(true) };
}
