import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TopBar } from '@/components/topbar';
import { Avatar, Icon, Row, Section, Shimmer, T, tap } from '@/components/ui';
import { workLogs, type WorkLog } from '@/data';
import { usePoll } from '@/hq/hooks';
import { runLogs, type RunRef } from '@/hq/map';
import { useScrolled } from '@/components/scrolled';
import { Loading } from '@/components/loading';
import { android } from '@/platform';
import { personOf, usePerson, useWorld } from '@/store';
import { C, TILES } from '@/theme';

// All work in a project, newest first, by day.
export default function Logs() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const world = useWorld();
  // Opened from a link before the server has answered, the project is only a name yet.
  const ch = world.channels[id] ?? { id, name: id };
  const runs = usePoll<RunRef[]>(world.live ? `/api/runs?project=${encodeURIComponent(ch.id)}` : null, 6000);
  const logs = useMemo(() => (world.live ? (runs.data ? runLogs(runs.data) : null) : workLogs.filter((l) => l.channel === ch.id)), [world.live, runs.data, ch.id]);
  const insets = useSafeAreaInsets();
  const { over, down: _, ...onScroll } = useScrolled();
  const days = [...new Set((logs ?? []).map((l) => l.day))];
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <TopBar title="Work" sub={ch.name} over={over} />
      <ScrollView {...onScroll} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: android ? insets.bottom + 16 : 40 }}>
        {!logs ? runs.error ? <T size={15} color={C.muted} style={{ padding: 20 }}>{runs.error}</T> : <Loading top={30} /> : null}
        {logs && !logs.length ? <T size={15} lh={21} color={C.muted} style={{ padding: 20 }}>No work yet</T> : null}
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
  const p = usePerson(l.who);
  const sub = l.live && p.live ? p.live.step : l.did ? l.did : l.task ? `#${l.task.id} ${l.task.title}` : l.wokeBy ? `Woken by ${personOf(l.wokeBy).name}` : l.live ? (p.live?.step ?? 'Working…') : null;
  return (
    <Row
      style={[st.row, !first && st.rule]}
      onPress={() => {
        tap();
        router.push(`/worklog/${l.id}`);
      }}>
      <Avatar id={l.who} size={28} />
      <View style={{ flex: 1, minWidth: 0 }}>
          <T w={android ? 'medium' : 'semibold'} size={16} lh={android ? 24 : 20} color={C.text}>{p.name}</T>

        {l.live && sub ? <Shimmer size={14}>{sub}</Shimmer> : sub ? <T size={14} lh={20} color={l.bad ? C.red : C.muted} numberOfLines={1}>{sub}</T> : null}
      </View>
      <T size={android ? 14 : 13} lh={17} color={C.muted}>{l.started}</T>
      {android ? null : <Icon name="next" size={12} color={C.muted} weight="semibold" />}
    </Row>
  );
}

const st = StyleSheet.create({
  group: { marginHorizontal: 16, ...TILES.group },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: android ? 64 : 60, paddingHorizontal: 14, ...TILES.row },
  rule: android ? {} : { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
});
