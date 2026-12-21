import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';

import { Avatar, Icon, Live, Row, Section, T, tap } from '@/components/ui';
import { workLogs, type WorkLog } from '@/data';
import { usePoll } from '@/hq/hooks';
import { runLogs, type RunRef } from '@/hq/map';
import { personOf, useWorld } from '@/store';
import { C } from '@/theme';

// Every work log in a project, newest first, grouped by day like Discord's thread list.
export default function Logs() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const world = useWorld();
  const ch = world.channels[id] ?? Object.values(world.channels).find((c) => c.kind === 'project')!;
  const runs = usePoll<RunRef[]>(world.live ? `/api/runs?project=${encodeURIComponent(ch.id)}` : null, 6000);
  const logs = useMemo(() => (world.live ? (runs.data ? runLogs(runs.data) : null) : workLogs.filter((l) => l.channel === ch.id)), [world.live, runs.data, ch.id]);
  const days = [...new Set((logs ?? []).map((l) => l.day))];
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <Stack.Screen
        options={{
          headerTitle: () => (
            <View style={{ alignItems: 'center' }}>
              <T w="bold" size={17} lh={21} color="#fff">Work logs</T>
              <T size={12.5} lh={16} color={C.muted}>{`#${ch.name}`}</T>
            </View>
          ),
        }}
      />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 40 }}>
        {!logs ? runs.error ? <T size={15} color={C.muted} style={{ padding: 20 }}>{runs.error}</T> : <ActivityIndicator color={C.muted} style={{ marginTop: 30 }} /> : null}
        {logs && !logs.length ? <T size={15} lh={21} color={C.muted} style={{ padding: 20 }}>No work logs yet. One starts each time an agent is woken here.</T> : null}
        {days.map((day) => (
          <View key={day}>
            <Section>{day}</Section>
            <View style={st.group}>
              {logs!
                .filter((l) => l.day === day)
                .map((l, i) => (
                  <Line key={l.id} l={l} first={i === 0} />
                ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function Line({ l, first }: { l: WorkLog; first: boolean }) {
  const p = personOf(l.who);
  const sub = l.task ? `#${l.task.id} ${l.task.title}` : l.wokeBy ? `Woken by ${personOf(l.wokeBy).name}` : l.live ? (p.live?.step ?? 'Working…') : `Started at ${l.started}`;
  return (
    <Row
      style={[st.row, !first && st.rule]}
      onPress={() => {
        tap();
        router.push(`/worklog/${l.id}`);
      }}>
      <Avatar id={l.who} size={36} ring={l.live} ringColor={C.surface} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <T w="semibold" size={16} lh={20} color={C.text}>{p.name}</T>
          {l.live ? <Live /> : null}
        </View>
        <T size={13.5} lh={18} color={C.muted} numberOfLines={1}>{sub}</T>
      </View>
      <T size={13} lh={17} color={C.muted}>{l.started}</T>
      <Icon name="chevron.right" size={12} color={C.dim} weight="semibold" />
    </Row>
  );
}

const st = StyleSheet.create({
  group: { marginHorizontal: 16, borderRadius: 14, backgroundColor: C.surface, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 14 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
});
