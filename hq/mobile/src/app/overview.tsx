import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { TopBar } from '@/components/topbar';
import { Icon, Row, Stack3, T, tap } from '@/components/ui';
import type { Channel } from '@/data';
import { useWorld } from '@/store';
import { C } from '@/theme';

// Every project as one line: how far along it is (the ring), its name, who is on it now, and how many tasks are stuck.
export default function Overview() {
  const { channels, projects, workspace } = useWorld();
  const [showClosed, setShowClosed] = useState(false);
  const all = Object.values(channels).filter((c) => c.kind === 'project' && (c.ws ?? 'main') === workspace);
  const active = projects.map((id) => channels[id]).filter(Boolean);
  const paused = all.filter((c) => c.status === 'paused');
  const closed = all.filter((c) => c.status === 'closed');
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <TopBar title="Overview" />
      <ScrollView contentInsetAdjustmentBehavior="automatic" indicatorStyle="white" contentContainerStyle={{ paddingBottom: 40 }}>
        {active.length ? <Group label="Active" list={active} /> : <T size={15} lh={20} color={C.muted} style={{ textAlign: 'center', marginTop: 40 }}>No active projects</T>}
        {paused.length ? <Group label="Paused" list={paused} /> : null}
        {closed.length ? <Group label="Closed" list={closed} open={showClosed} onToggle={() => setShowClosed((v) => !v)} /> : null}
      </ScrollView>
    </View>
  );
}

function Group({ label, list, open = true, onToggle }: { label: string; list: Channel[]; open?: boolean; onToggle?: () => void }) {
  const stuck = open && list.some((c) => c.stats?.blocked);
  return (
    <View>
      <Pressable disabled={!onToggle} onPress={() => { tap(); onToggle?.(); }} accessibilityRole={onToggle ? 'button' : 'header'} accessibilityState={onToggle ? { expanded: open } : undefined} style={st.head}>
        <T w="medium" size={14} lh={19} color={C.muted}>{label}</T>
        <T size={14} lh={19} color={C.dim} style={{ flex: 1 }}>{String(list.length)}</T>
        {stuck ? <T w="medium" size={13} lh={19} color={C.muted}>Blocked</T> : null}
        {onToggle ? <Icon name={open ? 'chevron.up' : 'chevron.down'} size={12} color={C.muted} weight="semibold" /> : null}
      </Pressable>
      {open ? (
        <View style={st.group}>
          {list.map((c, i) => (
            <Project key={c.id} ch={c} first={i === 0} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Project({ ch, first }: { ch: Channel; first: boolean }) {
  const { agents, people } = useWorld();
  const { done, total, blocked } = ch.stats ?? { done: 0, total: 0, blocked: 0 };
  const here = agents.filter((a) => people[a]?.live?.channel === ch.id);
  const name = ch.title ?? ch.name;
  return (
    <Row
      style={st.row}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${done} of ${total} done${blocked ? `, ${blocked} blocked` : ''}`}
      onPress={() => {
        tap();
        router.push(`/channel/${ch.id}`);
      }}>
      {first ? null : <View style={st.rule} pointerEvents="none" />}
      <Ring part={total ? done / total : 0} />
      <T w="medium" size={15} lh={20} color="#fff" numberOfLines={1} style={{ flex: 1 }}>{name}</T>
      {here.length ? <Stack3 ids={here.slice(0, 3)} size={22} /> : null}
      {blocked ? (
        <View style={st.badge}>
          <T w="bold" size={12} lh={16} color="#fff" style={{ fontVariant: ['tabular-nums'] }}>{String(blocked)}</T>
        </View>
      ) : null}
    </Row>
  );
}

const R = 10;
const LEN = 2 * Math.PI * R;
function Ring({ part }: { part: number }) {
  if (part >= 1)
    return (
      <View style={st.ring}>
        <Icon name="checkmark.circle.fill" size={24} color={C.green} />
      </View>
    );
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={R} stroke="#44454c" strokeWidth={3} fill="none" />
      {part > 0 ? <Circle cx={12} cy={12} r={R} stroke={C.green} strokeWidth={3} strokeDasharray={`${LEN * part} ${LEN}`} transform="rotate(-90 12 12)" fill="none" /> : null}
    </Svg>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 10 },
  group: { marginHorizontal: 16, borderRadius: 14, borderCurve: 'continuous', backgroundColor: C.surface, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingHorizontal: 16 },
  rule: { position: 'absolute', top: 0, left: 54, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.1)' },
  ring: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  badge: { minWidth: 22, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: C.red, alignItems: 'center', justifyContent: 'center' },
});
