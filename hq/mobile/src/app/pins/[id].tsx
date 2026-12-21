import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated';

import { Rich } from '@/components/message';
import { Avatar, Icon, T, tap } from '@/components/ui';
import { people } from '@/data';
import { useStore } from '@/store';
import { C } from '@/theme';

// What you pinned with the long-press menu. Tap to jump to it, swipe left to unpin.
export default function Pins() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { pins, unpin } = useStore();
  const list = pins[id] ?? [];
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 24, paddingBottom: 40 }}>
      <T w="heavy" size={20} lh={26} color="#fff" style={{ paddingHorizontal: 20, marginBottom: 12 }}>Pinned Messages</T>
      {list.length === 0 ? (
        <View style={{ alignItems: 'center', paddingTop: 30, gap: 8 }}>
          <Icon name="pin" size={28} color={C.muted} />
          <T size={15} color={C.muted}>Nothing pinned here yet.</T>
        </View>
      ) : null}
      {list.map((p) => (
        <Animated.View key={p.id} exiting={FadeOut.duration(160)} layout={LinearTransition.duration(200)} style={{ marginHorizontal: 16, marginBottom: 8 }}>
          <ReanimatedSwipeable
            friction={1.4}
            rightThreshold={70}
            overshootRight={false}
            renderRightActions={() => (
              <View style={st.unpin}>
                <Icon name="pin.slash.fill" size={19} color="#fff" />
                <T w="semibold" size={12} lh={15} color="#fff">Unpin</T>
              </View>
            )}
            onSwipeableOpen={() => { tap(); unpin(id, p.id); }}>
            <Pressable style={st.card} onPress={() => { tap(); router.back(); }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <Avatar id={p.author} size={24} />
                <T w="semibold" size={15} lh={20} color={people[p.author].owner ? C.accent : C.text}>{people[p.author].name}</T>
                <T size={12} lh={16} color={C.muted}>{p.when}</T>
              </View>
              <Rich text={p.text} size={15} />
            </Pressable>
          </ReanimatedSwipeable>
        </Animated.View>
      ))}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  card: { padding: 14, borderRadius: 14, backgroundColor: C.base },
  unpin: { width: 86, marginLeft: 8, borderRadius: 14, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center', gap: 2 },
});
