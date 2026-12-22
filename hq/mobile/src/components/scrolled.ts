import { useCallback, useRef, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

// Is something scrolled under the bar, and is the reader on their way down? Android's bar lights up for the first and its
// floating button shrinks for the second.
export function useScrolled() {
  const [over, setOver] = useState(false);
  const [down, setDown] = useState(false);
  const last = useRef(0);
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = Math.max(0, e.nativeEvent.contentOffset.y);
      setOver(y > 2);
      if (Math.abs(y - last.current) < 6) return;
      setDown(y > last.current && y > 24);
      last.current = y;
    },
    [],
  );
  return { over, down, onScroll, scrollEventThrottle: 32 } as const;
}
