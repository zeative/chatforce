import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TopBar } from '@/components/topbar';
import { Avatar, Icon, Live, Row, Section, T, tap } from '@/components/ui';
import { workLogs, type WorkLog } from '@/data';
import { usePoll } from '@/hq/hooks';
import { runLogs, type RunRef } from '@/hq/map';
import { useScrolled } from '@/components/scrolled';
import { Loading } from '@/components/loading';
import { android } from '@/platform';
import { personOf, usePerson, useWorld } from '@/store';
import { C, TILES } from '@/theme';

// Every work log in a project, newest first, grouped by day like Discord's thread list.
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
      <TopBar title="Work logs" sub={`#${ch.name}`} over={over} />
      <ScrollView {...onScroll} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: android ? insets.bottom + 16 : 40 }}>
        {!logs ? runs.error ? <T size={15} color={C.muted} style={{ padding: 20 }}>{runs.error}</T> : <Loading top={30} /> : null}
        {logs && !logs.length ? <T size={15} lh={21} color={C.muted} style={{ padding: 20 }}>No work logs yet</T> : null}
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
  const sub = l.task ? `#${l.task.id} ${l.task.title}` : l.wokeBy ? `Woken by ${personOf(l.wokeBy).name}` : l.live ? (p.live?.step ?? 'Working…') : null;
  return (
    <Row
      style={[st.row, !first && st.rule]}
      onPress={() => {
        tap();
        router.push(`/worklog/${l.id}`);
      }}>
      <Avatar id={l.who} size={android ? 40 : 36} ring={l.live} ringColor={C.surface} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <T w={android ? 'medium' : 'semibold'} size={16} lh={android ? 24 : 20} color={android ? '#fff' : C.text}>{p.name}</T>
          {l.live ? <Live /> : null}
        </View>
        {sub ? <T size={android ? 14 : 13.5} lh={android ? 20 : 18} color={android ? '#b3b5bc' : C.muted} numberOfLines={1}>{sub}</T> : null}
      </View>
      <T size={android ? 14 : 13} lh={17} color={android ? '#b3b5bc' : C.muted}>{l.started}</T>
      {android ? null : <Icon name="next" size={12} color={C.dim} weight="semibold" />}
    </Row>
  );
}

const st = StyleSheet.create({
  group: { marginHorizontal: 16, borderRadius: 14, backgroundColor: C.surface, overflow: 'hidden', ...TILES.group },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: android ? 72 : 60, paddingHorizontal: 14, ...TILES.row },
  rule: android ? {} : { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
});
