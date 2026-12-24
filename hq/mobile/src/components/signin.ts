import { useState } from 'react';
import { Linking } from 'react-native';

import { thud } from '@/components/ui';
import { hostOf, parsePair } from '@/hq/address';
import { BadAddress, NeedsSetup } from '@/hq/client';
import { land } from '@/land';
import { useActions, useSel } from '@/store';

// Where the address field starts: the last environment you were in, unless you still have it, or one set for this build in
// .env.local (never committed).
const PRESET = process.env.EXPO_PUBLIC_SERVER_URL ?? '';

export type Failure = { at: 'address' | 'secret'; text: string; setup?: string };
export const failure = (e: unknown): Failure => ({ at: e instanceof BadAddress || e instanceof NeedsSetup ? 'address' : 'secret', text: e instanceof Error ? e.message : String(e), setup: e instanceof NeedsSetup ? e.base : undefined });

// The state of the page that signs in: to a new environment, or to `at`, one that ended your session.
export function useSignIn(at?: string) {
  const { signIn, pair, lastServer } = useActions();
  const envs = useSel((s) => s.envs);
  const [server, setServer] = useState(() => {
    const last = lastServer();
    return at ?? (last && !envs.some((e) => e.host === hostOf(last)) ? last : PRESET).replace(/^https:\/\//, '');
  });
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      setSecret('');
      land();
      return true;
    } catch (e) {
      thud();
      setError(failure(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return {
    server,
    secret,
    busy,
    error,
    setServer: (v: string) => {
      setServer(v);
      setError(null);
    },
    setSecret: (v: string) => {
      setSecret(v);
      setError(null);
    },
    // Answers which field still needs something.
    go: (): 'address' | 'secret' | null => {
      if (busy) return null;
      // The link behind the QR code, pasted into the address.
      const link = parsePair(server);
      if (link) {
        run(() => pair(link.base, link.code));
        return null;
      }
      if (!server.trim()) {
        setError({ at: 'address', text: 'Type the address you open Chatforce at.' });
        return 'address';
      }
      if (!secret) {
        setError({ at: 'secret', text: 'Type the password or the code.' });
        return 'secret';
      }
      run(() => signIn(server, secret));
      return null;
    },
  };
}

export const openSetup = (base: string) => Linking.openURL(base);
