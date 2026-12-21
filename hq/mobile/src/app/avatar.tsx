import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Segmented } from '@/components/segmented';
import { Face, Icon, T, tap } from '@/components/ui';
import { hairStyles, people } from '@/data';
import { heads, HUES, hueOf, peep, type Look } from '@/hq/peeps';
import { useStore, useWorld } from '@/store';
import { C } from '@/theme';

const TABS = ['Hair', 'Face', 'Extras', 'Colours'] as const;

export default function AvatarScreen() {
  const { live } = useWorld();
  return live ? <LiveEditor /> : <AvatarEditor />;
}

// The web's avatar editor: a preview card at four sizes, Shuffle, Back to default, then the parts.
function AvatarEditor() {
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

// On a real HQ the face is the one the web draws, and saving changes it there too. Hair and background here;
// the web's editor has every part.
const SHOWN = 24;
function LiveEditor() {
  const { world, st: hqState, saveLook } = useStore();
  const me = world.people.owner;
  const saved: Look = hqState?.avatars.owner ?? {};
  const [look, setLook] = useState<Look>(saved);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const changed = JSON.stringify(look) !== JSON.stringify(saved);
  const face = peep('owner', look);
  const bg = hueOf('owner', look);
  const list = all ? heads : heads.slice(0, SHOWN);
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
              disabled={!changed || busy}
              onPress={async () => {
                tap();
                setBusy(true);
                await saveLook(Object.keys(look).length ? look : null);
                setBusy(false);
                router.back();
              }}>
              <T w="bold" size={17} color={changed && !busy ? C.accent : C.dim}>{busy ? 'Saving…' : 'Save'}</T>
            </Pressable>
          ),
        }}
      />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        <View style={st.card}>
          <View style={[st.banner, { backgroundColor: bg }]} />
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 14, paddingHorizontal: 16, marginTop: -36 }}>
            {[72, 40, 32, 20].map((s, i) => (
              <View key={s} style={[{ width: s, height: s, borderRadius: s / 2, backgroundColor: bg, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, i === 0 && { borderWidth: 4, borderColor: C.base, width: s + 8, height: s + 8, borderRadius: (s + 8) / 2 }]}>
                <Face src={face} size={s} name={me.name} />
              </View>
            ))}
          </View>
          <View style={{ padding: 16, paddingTop: 10 }}>
            <T w="heavy" size={20} lh={26} color="#fff">{me.name}</T>
            <T size={14} lh={19} color={C.muted}>owner</T>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          <Pressable style={st.btn} onPress={() => { tap(); setLook((l) => ({ ...l, head: heads[Math.floor(Math.random() * heads.length)], bg: HUES[Math.floor(Math.random() * HUES.length)] })); }}>
            <Icon name="shuffle" size={15} color={C.text} />
            <T w="semibold" size={15} color={C.text}>Shuffle</T>
          </Pressable>
          <Pressable style={st.btn} onPress={() => { tap(); setLook({}); }}>
            <Icon name="arrow.uturn.backward" size={15} color={C.text} />
            <T w="semibold" size={15} color={C.text}>Back to default</T>
          </Pressable>
        </View>
        <T w="bold" size={12} lh={16} color={C.muted} style={{ marginTop: 20, marginBottom: 10, letterSpacing: 0.3 }}>BACKGROUND</T>
        <View style={st.grid}>
          {HUES.map((h) => (
            <Pressable key={h} onPress={() => { tap(); setLook((l) => ({ ...l, bg: h })); }} style={[st.cell, bg === h && st.on]}>
              <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: h }} />
            </Pressable>
          ))}
        </View>
        <T w="bold" size={12} lh={16} color={C.muted} style={{ marginTop: 20, marginBottom: 10, letterSpacing: 0.3 }}>HAIR AND HEADWEAR</T>
        <View style={st.grid}>
          {list.map((h) => (
            <Pressable key={h} onPress={() => { tap(); setLook((l) => ({ ...l, head: h })); }} style={[st.cell, look.head === h && st.on]}>
              <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: bg, overflow: 'hidden' }}>
                <Face src={peep('owner', { ...look, head: h })} size={64} name={me.name} />
              </View>
            </Pressable>
          ))}
        </View>
        {all ? null : (
          <Pressable onPress={() => { tap(); setAll(true); }} style={[st.btn, { marginTop: 12 }]}>
            <T w="semibold" size={15} color={C.text}>{`Show all ${heads.length}`}</T>
          </Pressable>
        )}
        <T size={13} lh={18} color={C.muted} style={{ marginTop: 16, textAlign: 'center' }}>Face, extras and colours are in the editor on the web.</T>
      </ScrollView>
    </View>
  );
}
