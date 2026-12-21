// Live answers a single screen needs while it is open: a project's board, its work logs, one work log.
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import * as hq from '@/hq/client';
import { failed } from '@/store';

// Asks every `every` ms while mounted and the app is in front; undefined until the first answer.
export function usePoll<T>(path: string | null, every: number | ((d: T | undefined) => number)) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last: T | undefined;
    const loop = async () => {
      if (!alive) return;
      if (AppState.currentState === 'active') {
        try {
          const { data: d, changed } = await hq.getV<T>(path);
          if (!alive) return;
          if (changed || last === undefined) {
            last = d;
            setData(d);
          }
          setError(null);
        } catch (e) {
          if (!alive) return;
          failed(e);
          setError(e instanceof Error ? e.message : String(e));
        }
      }
      if (alive) timer = setTimeout(loop, typeof every === 'function' ? every(last) : every);
    };
    hq.forget(path);
    loop();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
    // The interval is read on each turn; only a new path restarts the loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  return { data, error };
}
