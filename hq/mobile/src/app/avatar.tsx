import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Segmented } from '@/components/segmented';
import { Icon, T, tap } from '@/components/ui';
import { hairStyles, people } from '@/data';
import { useStore } from '@/store';
import { C } from '@/theme';

const TABS = ['Hair', 'Face', 'Extras', 'Colours'] as const;

// The web's avatar editor: a preview card at four sizes, Shuffle, Back to default, then the parts.
export default function AvatarEditor() {
  const { hair, setHair } = useStore();
  const [pick, setPick] = useState(hair);
  const [tab, setTab] = useState<(typeof TABS)[number]>('Hair');
  const me = people.owner;
  const src = pick >= 0 ? hairStyles[pick] : me.avatar;
  const changed = pick !== hair;
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          headerLeft: () => (
            <Pressable hitSlop={10} onPress={() => router.back()}>
              <T size={17} color={C.text}>Cancel</T>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable
              hitSlop={10}
              disabled={!changed}
              onPress={() => {
                tap();
                setHair(pick);
                router.back();
              }}>
              <T w="bold" size={17} color={changed ? C.accent : C.dim}>Save</T>
            </Pressable>
          ),
        }}
      />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        <View style={st.card}>
          <View style={[st.banner, { backgroundColor: me.color }]} />
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 14, paddingHorizontal: 16, marginTop: -36 }}>
            {[72, 40, 32, 20].map((s, i) => (
              <View key={s} style={[{ width: s, height: s, borderRadius: s / 2, backgroundColor: me.color, overflow: 'hidden' }, i === 0 && { borderWidth: 4, borderColor: C.base, width: s + 8, height: s + 8, borderRadius: (s + 8) / 2 }]}>
                <Image source={src} style={{ width: s, height: s }} contentFit="cover" />
              </View>
            ))}
          </View>
          <View style={{ padding: 16, paddingTop: 10 }}>
            <T w="heavy" size={20} lh={26} color="#fff">{me.name}</T>
            <T size={14} lh={19} color={C.muted}>owner</T>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          <Pressable style={st.btn} onPress={() => { tap(); setPick(Math.floor(Math.random() * hairStyles.length)); }}>
            <Icon name="shuffle" size={15} color={C.text} />
            <T w="semibold" size={15} color={C.text}>Shuffle</T>
          </Pressable>
          <Pressable style={st.btn} onPress={() => { tap(); setPick(-1); }}>
            <Icon name="arrow.uturn.backward" size={15} color={C.text} />
            <T w="semibold" size={15} color={C.text}>Back to default</T>
          </Pressable>
        </View>
        <Segmented options={TABS} value={tab} onChange={setTab} style={{ height: 32, marginTop: 18 }} />
        {tab === 'Hair' ? (
          <>
            <T w="bold" size={12} lh={16} color={C.muted} style={{ marginTop: 18, marginBottom: 10, letterSpacing: 0.3 }}>HAIR AND HEADWEAR</T>
            <View style={st.grid}>
              {hairStyles.map((h, i) => (
                <Pressable key={i} onPress={() => { tap(); setPick(i); }} style={[st.cell, pick === i && st.on]}>
                  <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: me.color, overflow: 'hidden' }}>
                    <Image source={h} style={{ width: 64, height: 64 }} contentFit="cover" />
                  </View>
                </Pressable>
              ))}
            </View>
          </>
        ) : (
          <T size={15} lh={21} color={C.muted} style={{ marginTop: 22, textAlign: 'center' }}>{`${tab} works like Hair in the full app. This preview has hair only.`}</T>
        )}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  card: { borderRadius: 16, backgroundColor: C.base, overflow: 'hidden' },
  banner: { height: 64 },
  btn: { flex: 1, height: 42, borderRadius: 12, backgroundColor: C.raised, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  cell: { padding: 4, borderRadius: 40, borderWidth: 2, borderColor: 'transparent' },
  on: { borderColor: C.accent },
});
