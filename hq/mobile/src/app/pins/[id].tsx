import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Handle } from '@/components/handle';
import { Rich } from '@/components/message';
import { Avatar, Icon, Press, T, tap } from '@/components/ui';
import { android } from '@/platform';
import { personOf, useStore } from '@/store';
import { C } from '@/theme';

// What you pinned with the long-press menu. Tap to jump to it, swipe left to unpin.
export default function Pins() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { pins, unpin } = useStore();
  const list = pins[id] ?? [];
  const insets = useSafeAreaInsets();
  return (
    <ScrollView nestedScrollEnabled style={{ flex: 1 }} contentContainerStyle={{ paddingTop: android ? 0 : 24, paddingBottom: android ? insets.bottom + 16 : 40 }}>
      <Handle />
      <T w="semibold" size={17} lh={24} color={C.text} style={{ paddingHorizontal: 16, marginBottom: 12 }} accessibilityRole="header">Pinned messages</T>
      {list.length === 0 ? (
        <T size={14} lh={20} color={C.muted} style={{ textAlign: 'center', paddingTop: 24 }}>Nothing pinned yet</T>
      ) : null}
      {list.map((p) => (
        <Animated.View key={p.id} exiting={FadeOut.duration(160)} layout={LinearTransition.duration(200)} style={{ marginHorizontal: 16, marginBottom: 8 }}>
          <ReanimatedSwipeable
            friction={1.4}
            rightThreshold={70}
            overshootRight={false}
            renderRightActions={() => (
              <View style={st.unpin}>
                <Icon name="unpinned" size={19} color={C.ink} />
                <T w="semibold" size={12} lh={15} color={C.ink}>Unpin</T>
              </View>
            )}
            onSwipeableOpen={() => { tap(); unpin(id, p.id); }}>
            <Press style={st.card} onPress={() => { tap(); router.back(); }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <Avatar id={p.author} size={24} />
                <T w="semibold" size={15} lh={20} color={C.text}>{personOf(p.author).name}</T>
                <T size={12} lh={16} color={C.muted}>{p.when}</T>
              </View>
              <Rich text={p.text} size={15} />
            </Press>
          </ReanimatedSwipeable>
        </Animated.View>
      ))}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  card: { padding: 14, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.base },
  unpin: { width: 86, marginLeft: 8, borderRadius: 12, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center', gap: 2 },
});
