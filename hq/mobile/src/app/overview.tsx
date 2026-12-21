import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon, Row, Stack3, T, tap } from '@/components/ui';
import type { Channel } from '@/data';
import { useWorld } from '@/store';
import { C } from '@/theme';

// The web's project table, one card per project. The date column is gone, as on a narrow web window.
export default function Overview() {
  const { channels, projects } = useWorld();
  const [showClosed, setShowClosed] = useState(false);
  const all = Object.values(channels).filter((c) => c.kind === 'project');
  const paused = all.filter((c) => c.status === 'paused');
  const closed = all.filter((c) => c.status === 'closed');
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <Stack.Screen options={{ title: 'Overview', headerLargeTitleEnabled: true, headerLargeStyle: { backgroundColor: C.base }, headerLargeTitleShadowVisible: false, headerLargeTitleStyle: { fontFamily: 'DMSans_800ExtraBold', color: '#fff' } }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 40 }}>
        <Head label="Active projects" n={projects.length} />
        {projects.map((id) => (
          <Card key={id} ch={channels[id]} />
        ))}
        {projects.length ? null : <T size={15} lh={20} color={C.muted} style={{ paddingHorizontal: 20 }}>Nothing is active right now.</T>}
        {paused.length ? (
          <>
            <Head label="Paused" n={paused.length} />
            {paused.map((c) => (
              <Card key={c.id} ch={c} />
            ))}
          </>
        ) : null}
        {closed.length ? (
          <>
            <Pressable onPress={() => { tap(); setShowClosed((v) => !v); }} style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Head label="Closed" n={closed.length} />
              <Icon name={showClosed ? 'chevron.up' : 'chevron.down'} size={12} color={C.muted} weight="semibold" style={{ marginTop: 10 }} />
            </Pressable>
            {showClosed ? (
              <View style={st.list}>
                {closed.map((c, i) => (
                  <Row key={c.id} style={[st.line, i > 0 && st.rule]} onPress={() => { tap(); router.push(`/channel/${c.id}`); }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T w="semibold" size={15} lh={20} color={C.text} numberOfLines={1}>{c.title ?? c.name}</T>
                      <T size={12.5} lh={16} color={C.muted}>{`#${c.name} · ${c.stats?.done ?? 0}/${c.stats?.total ?? 0} done`}</T>
                    </View>
                    <Icon name="chevron.right" size={12} color={C.dim} weight="semibold" />
                  </Row>
                ))}
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Head({ label, n }: { label: string; n: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 10 }}>
      <T w="bold" size={15} lh={20} color={C.text}>{label}</T>
      <T size={15} lh={20} color={C.muted}>{`· ${n}`}</T>
    </View>
  );
}

function Card({ ch }: { ch: Channel }) {
  const { agents, people } = useWorld();
  const s = ch.stats ?? { done: 0, total: 0, blocked: 0, queued: 0 };
  const here = agents.filter((a) => people[a]?.live?.channel === ch.id);
  return (
    <Row
      style={st.card}
      onPress={() => {
        tap();
        router.push(`/channel/${ch.id}`);
      }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T w="bold" size={17} lh={22} color="#fff" numberOfLines={2}>{ch.title ?? ch.name}</T>
          <T size={13} lh={17} color={C.muted}>{`#${ch.name}`}</T>
        </View>
        {here.length ? <Stack3 ids={here} size={24} /> : <T size={15} color={C.dim}>—</T>}
      </View>
      <View style={st.bar}>
        <View style={{ width: `${s.total ? (s.done / s.total) * 100 : 0}%`, height: 4, borderRadius: 2, backgroundColor: C.green }} />
      </View>
      <View style={{ flexDirection: 'row' }}>
        <Stat label="Done" value={`${s.done}`} total={`/${s.total}`} />
        <Stat label="Blocked" value={`${s.blocked}`} red={s.blocked > 0} />
        <Stat label="Queued" value={`${s.queued}`} />
      </View>
    </Row>
  );
}

function Stat({ label, value, total, red }: { label: string; value: string; total?: string; red?: boolean }) {
  return (
    <View style={{ flex: 1 }}>
      <T size={12} lh={16} color={C.muted}>{label}</T>
      <T w="bold" size={20} lh={26} color={red ? C.redText : C.text}>
        {value}
        {total ? <T size={14} lh={26} color={C.muted}>{total}</T> : null}
      </T>
    </View>
  );
}

const st = StyleSheet.create({
  card: { marginHorizontal: 16, marginBottom: 10, padding: 16, borderRadius: 16, backgroundColor: C.surface, gap: 12 },
  bar: { height: 4, borderRadius: 2, backgroundColor: C.raised, overflow: 'hidden' },
  list: { marginHorizontal: 16, borderRadius: 14, backgroundColor: C.surface, overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 14 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
});
