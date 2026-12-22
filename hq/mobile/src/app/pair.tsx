import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BigButton } from '@/components/bigbutton';
import { failure, openSetup, type Failure } from '@/components/signin';
import { T, thud } from '@/components/ui';
import { hostOf, pairOf } from '@/hq/address';
import { land } from '@/land';
import { useActions, useMode, useWorld } from '@/store';
import { C } from '@/theme';

// chatforce://pair?u=…&c=… opened from outside the app: a camera app, a message, the browser. It says where it leads and
// waits for a yes, since a link can come from anyone.
export default function Pair() {
  const { u, c } = useLocalSearchParams<{ u?: string; c?: string }>();
  const insets = useSafeAreaInsets();
  const mode = useMode();
  const { server } = useWorld();
  const { pair } = useActions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const link = pairOf(u, c);
  const leave = () => (router.canGoBack() ? router.back() : land(mode === 'out' ? '/signin' : '/'));
  const go = async () => {
    if (!link) return;
    setBusy(true);
    setError(null);
    try {
      await pair(link.base, link.code);
      land('/');
    } catch (e) {
      thud();
      setError(failure(e));
      setBusy(false);
    }
  };
  const host = link ? hostOf(link.base) : null;
  // Signed in there already: a new code only renews that.
  const other = mode === 'live' && host && server !== host ? server : null;
  return (
    <View style={{ flex: 1, backgroundColor: C.base, paddingTop: insets.top }}>
      <View style={st.middle}>
        <Image source={require('@/assets/images/splash-icon.png')} style={{ width: 72, height: 72, marginBottom: 12 }} />
        <T w="heavy" size={24} lh={30} color="#fff" style={{ textAlign: 'center' }} accessibilityRole="header">{host ? 'Connect to' : 'This link is not complete'}</T>
        {host ? <T w="semibold" size={18} lh={26} color={C.sub} style={{ textAlign: 'center' }}>{host}</T> : null}
        {other ? <T size={15} lh={21} color={C.muted} style={{ textAlign: 'center', marginTop: 8 }}>{`Signs out of ${other}`}</T> : null}
        {error ? <T size={15} lh={21} color={C.redText} style={{ textAlign: 'center', marginTop: 12 }} accessibilityLiveRegion="polite">{error.text}</T> : null}
      </View>
      <View style={[st.ways, { paddingBottom: insets.bottom + 24 }]}>
        {error?.setup ? <BigButton label="Set it up in the browser" icon="outside" kind="tonal" role="link" onPress={() => openSetup(error.setup!)} /> : null}
        {link ? <BigButton label="Connect" busy={busy} onPress={go} /> : null}
        <BigButton label={link ? 'Not now' : 'Close'} kind={link ? 'text' : 'tonal'} onPress={leave} />
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 2 },
  ways: { gap: 12, paddingHorizontal: 24, width: '100%', maxWidth: 560, alignSelf: 'center' },
});
