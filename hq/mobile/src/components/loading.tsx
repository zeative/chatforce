import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { android } from '@/platform';
import { C } from '@/theme';

// While a page has nothing to show yet: a spinner on iOS; on Android still tiles in the shape of what's coming, and only
// once it takes long enough to notice.
export function Loading({ color = C.muted, rows = 5, top = 40 }: { color?: string; rows?: number; top?: number }) {
  const [late, setLate] = useState(!android);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), 300);
    return () => clearTimeout(t);
  }, []);
  if (!android) return <ActivityIndicator style={{ marginTop: top }} color={color} />;
  if (!late) return null;
  return (
    <View style={{ marginHorizontal: 16, marginTop: 8, gap: 2, borderRadius: 16, overflow: 'hidden' }} accessibilityLabel="Loading" accessibilityRole="progressbar">
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ height: 56, borderRadius: 4, backgroundColor: C.raised, opacity: 0.6 }} />
      ))}
    </View>
  );
}
