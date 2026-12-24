import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KIND, Shot } from '@/components/message';
import { sharePhoto } from '@/components/sharephoto';
import { Avatar, Icon, Press, T, tap } from '@/components/ui';
import { Zoom } from '@/components/zoom';
import type { Src } from '@/data';
import { dayOf } from '@/hq/map';
import { android } from '@/platform';
import { personOf, useStore } from '@/store';

// Same as the web's viewer: who and when top left, share and close top right. Swipe across, pinch to zoom.
export default function Viewer() {
  const { thread, id, i } = useLocalSearchParams<{ thread: string; id: string; i: string }>();
  const { messages } = useStore();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const m = (messages[thread] ?? []).find((x) => x.id === id);
  const [at, setAt] = useState(Number(i) || 0);
  const [zoomed, setZoomed] = useState(false);
  if (!m) return null;
  const pages: ({ kind: 'shot'; v: 'dark-a' | 'dark-b' | 'light' } | { kind: 'photo'; src: Src })[] = [
    ...(m.images ?? []).map((v) => ({ kind: 'shot' as const, v })),
    ...(m.photos ?? []).map((src) => ({ kind: 'photo' as const, src })),
    ...(m.piece?.src ? [{ kind: 'photo' as const, src: m.piece.src }] : []),
  ];
  // The demo's drawn pictures: as wide as the screen, or as high as there is room for.
  const fit = (tall: number) => {
    const w = Math.min(width - 24, (height * 0.8) / tall);
    return { w, h: w * tall };
  };
  const share = () => {
    tap();
    const p = pages[at];
    sharePhoto(p.kind === 'photo' ? p.src : null, m.text);
  };
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <ScrollView
        horizontal
        pagingEnabled
        scrollEnabled={!zoomed}
        showsHorizontalScrollIndicator={false}
        contentOffset={{ x: at * width, y: 0 }}
        onMomentumScrollEnd={(e) => setAt(Math.round(e.nativeEvent.contentOffset.x / width))}>
        {pages.map((p, k) => (
          <Zoom key={k} width={width} height={height} onZoom={setZoomed}>
            {p.kind === 'shot' ? <Shot kind={p.v} {...fit(p.v === 'light' ? 1.4 : 0.84)} /> : <Image source={typeof p.src === 'string' ? { uri: p.src } : p.src} style={{ width, height: height * 0.8 }} contentFit="contain" />}
          </Zoom>
        ))}
      </ScrollView>
      <View style={[st.top, { paddingTop: insets.top + 6 }]}>
        <Avatar id={m.author} size={28} />
        <View style={{ flex: 1 }}>
          <T w="semibold" size={15} lh={20} color="#fff" numberOfLines={1}>{m.piece?.title ?? m.name ?? personOf(m.author).name}</T>
          <T size={12.5} lh={16} color="rgba(255,255,255,0.65)">{m.piece ? `${KIND[m.piece.kind]} · v${m.piece.version}` : `${m.at ? dayOf(m.at) : 'Today'} at ${m.time}`}</T>
        </View>
        <Press style={st.btn} onPress={share} accessibilityRole="button" accessibilityLabel="Share">
          <Icon name="share" size={android ? 24 : 18} color="#fff" />
        </Press>
        <Press style={st.btn} onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Close">
          <Icon name="close" size={android ? 24 : 16} color="#fff" weight={android ? 'medium' : 'semibold'} />
        </Press>
      </View>
      {pages.length > 1 ? (
        <View style={[st.count, { bottom: insets.bottom + 18 }]}>
          <T w="semibold" size={13} lh={17} color="#fff">{`${at + 1} of ${pages.length}`}</T>
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  top: { position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingBottom: 10, backgroundColor: 'rgba(0,0,0,0.35)' },
  btn: { width: android ? 48 : 38, height: android ? 48 : 38, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  count: { position: 'absolute', alignSelf: 'center', paddingHorizontal: 12, minHeight: 28, justifyContent: 'center', borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.14)' },
});
