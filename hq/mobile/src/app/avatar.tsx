import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Segmented } from '@/components/segmented';
import { Done, Header } from '@/components/settings';
import { Face, Icon, Press, T, tap } from '@/components/ui';
import { hairStyles, people } from '@/data';
import { heads, HUES, hueOf, peep, type Look } from '@/hq/peeps';
import { android } from '@/platform';
import { useStore, useWorld } from '@/store';
import { C } from '@/theme';

const TABS = ['Hair', 'Face', 'Extras', 'Colours'] as const;
const CARD = android ? C.raised : C.base;
const label = (t: string) => (android ? t : t.toUpperCase());
const head = android ? { size: 14, lh: 20, color: '#b3b5bc' } : { size: 12, lh: 16, color: C.muted };

export default function AvatarScreen() {
  const { live } = useWorld();
  // Android's demo edits the real face too; it stays on the phone.
  return live || android ? <LiveEditor /> : <AvatarEditor />;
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
      <Header
        title="Edit avatar"
        right={
          <Done
            label="Save"
            color={C.accent}
            on={changed}
            onPress={() => {
              setHair(pick);
              router.back();
            }}
          />
        }
      />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        <View style={st.card}>
          <View style={[st.banner, { backgroundColor: me.color }]} />
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 14, paddingHorizontal: 16, marginTop: -36 }}>
            {[72, 40, 32, 20].map((s, i) => (
              <View key={s} style={[{ width: s, height: s, borderRadius: s / 2, backgroundColor: me.color, overflow: 'hidden' }, i === 0 && { borderWidth: 4, borderColor: CARD, width: s + 8, height: s + 8, borderRadius: (s + 8) / 2 }]}>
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
          <Press style={st.btn} onPress={() => { tap(); setPick(Math.floor(Math.random() * hairStyles.length)); }}>
            <Icon name="shuffle" size={android ? 20 : 15} color={C.text} />
            <T w="semibold" size={15} color={C.text}>Shuffle</T>
          </Press>
          <Press style={st.btn} onPress={() => { tap(); setPick(-1); }}>
            <Icon name="undo" size={android ? 20 : 15} color={C.text} />
            <T w="semibold" size={15} color={C.text}>Back to default</T>
          </Press>
        </View>
        <Segmented options={TABS} value={tab} onChange={setTab} style={{ height: 32, marginTop: 18 }} />
        {tab === 'Hair' ? (
          <>
            <T w={android ? 'semibold' : 'bold'} {...head} style={{ marginTop: 18, marginBottom: 10, letterSpacing: android ? 0 : 0.3 }}>{label('Hair and headwear')}</T>
            <View style={st.grid}>
              {hairStyles.map((h, i) => (
                <Press key={i} onPress={() => { tap(); setPick(i); }} style={[st.cell, pick === i && st.on]}>
                  <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: me.color, overflow: 'hidden' }}>
                    <Image source={h} style={{ width: 64, height: 64 }} contentFit="cover" />
                  </View>
                </Press>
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
  card: { borderRadius: 16, backgroundColor: CARD, overflow: 'hidden' },
  banner: { height: 64 },
  btn: { flex: 1, minHeight: android ? 48 : 42, borderRadius: android ? 24 : 12, backgroundColor: android ? '#45464c' : C.raised, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  cell: { padding: 4, borderRadius: 40, borderWidth: 2, borderColor: 'transparent' },
  on: { borderColor: C.accent },
});

// On a real server the face is the one the web draws, and saving changes it there too. Hair and background here;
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
      <Header
        title="Edit avatar"
        right={
          <Done
            label={busy && !android ? 'Saving…' : 'Save'}
            color={C.accent}
            on={changed && (android || !busy)}
            busy={busy && android}
            onPress={async () => {
              setBusy(true);
              await saveLook(Object.keys(look).length ? look : null);
              setBusy(false);
              router.back();
            }}
          />
        }
      />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        <View style={st.card}>
          <View style={[st.banner, { backgroundColor: bg }]} />
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 14, paddingHorizontal: 16, marginTop: -36 }}>
            {[72, 40, 32, 20].map((s, i) => (
              <View key={s} style={[{ width: s, height: s, borderRadius: s / 2, backgroundColor: bg, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, i === 0 && { borderWidth: 4, borderColor: CARD, width: s + 8, height: s + 8, borderRadius: (s + 8) / 2 }]}>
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
          <Press style={st.btn} onPress={() => { tap(); setLook((l) => ({ ...l, head: heads[Math.floor(Math.random() * heads.length)], bg: HUES[Math.floor(Math.random() * HUES.length)] })); }}>
            <Icon name="shuffle" size={android ? 20 : 15} color={C.text} />
            <T w="semibold" size={15} color={C.text}>Shuffle</T>
          </Press>
          <Press style={st.btn} onPress={() => { tap(); setLook({}); }}>
            <Icon name="undo" size={android ? 20 : 15} color={C.text} />
            <T w="semibold" size={15} color={C.text}>Back to default</T>
          </Press>
        </View>
        <T w={android ? 'semibold' : 'bold'} {...head} style={{ marginTop: 20, marginBottom: 10, letterSpacing: android ? 0 : 0.3 }}>{label('Background')}</T>
        <View style={st.grid}>
          {HUES.map((h) => (
            <Press key={h} onPress={() => { tap(); setLook((l) => ({ ...l, bg: h })); }} style={[st.cell, bg === h && st.on]}>
              <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: h }} />
            </Press>
          ))}
        </View>
        <T w={android ? 'semibold' : 'bold'} {...head} style={{ marginTop: 20, marginBottom: 10, letterSpacing: android ? 0 : 0.3 }}>{label('Hair and headwear')}</T>
        <View style={st.grid}>
          {list.map((h) => (
            <Press key={h} onPress={() => { tap(); setLook((l) => ({ ...l, head: h })); }} style={[st.cell, look.head === h && st.on]}>
              <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: bg, overflow: 'hidden' }}>
                <Face src={peep('owner', { ...look, head: h })} size={64} name={me.name} />
              </View>
            </Press>
          ))}
        </View>
        {all ? null : (
          <Press onPress={() => { tap(); setAll(true); }} style={[st.btn, { marginTop: 12 }]}>
            <T w="semibold" size={15} color={C.text}>{`Show all ${heads.length}`}</T>
          </Press>
        )}
      </ScrollView>
    </View>
  );
}
