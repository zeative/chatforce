import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tell } from '@/ask';
import { Search } from '@/components/settings';
import { TopBar } from '@/components/topbar';
import { Avatar, Chip, Icon, Row, Shimmer, T, tap } from '@/components/ui';
import { tasks as demoTasks, type Task } from '@/data';
import { usePoll } from '@/hq/hooks';
import { boardTasks, type BoardData } from '@/hq/map';
import { useScrolled } from '@/components/scrolled';
import { Loading } from '@/components/loading';
import { android } from '@/platform';
import { personOf, useWorld } from '@/store';
import { C } from '@/theme';

const GROUPS: { key: Task['state']; label: string }[] = [
  { key: 'blocked', label: 'Blocked' },
  { key: 'doing', label: 'Doing' },
  { key: 'queued', label: 'Queued' },
  { key: 'done', label: 'Done' },
];
// Done work piles up; the newest few show, the rest are a tap away.
const DONE_SHOWN = 12;

// A Discord forum channel. Blocked always comes first; the chips filter, the counts live in the group titles.
export default function Tasks() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const world = useWorld();
  // Opened from a link before the server has answered, the project is only a name yet.
  const ch = world.channels[id] ?? { id, name: id };
  const board = usePoll<BoardData>(world.live ? `/api/board/${encodeURIComponent(ch.id)}` : null, 5000);
  const tasks = useMemo(() => (world.live ? (board.data ? boardTasks(board.data).reverse() : null) : demoTasks), [world.live, board.data]);
  const [only, setOnly] = useState<Task['state'] | null>(null);
  const [q, setQ] = useState('');
  const [allDone, setAllDone] = useState(false);
  const insets = useSafeAreaInsets();
  const { over, down: _, ...onScroll } = useScrolled();
  const hits = (tasks ?? []).filter((t) => !q || `#${t.id} ${t.title} ${personOf(t.owner).name}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <TopBar title="Tasks" sub={`#${ch.name}`} over={over} />
      <ScrollView {...onScroll} contentInsetAdjustmentBehavior="automatic" keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: android ? 4 : 10, paddingBottom: android ? insets.bottom + 16 : 40 }}>
        <Search value={q} onChange={setQ} placeholder="Search tasks" style={{ marginBottom: 6 }} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 8 }}>
          {GROUPS.map((g) => (
            <Chip key={g.key} label={g.label} on={only === g.key} onPress={() => setOnly(only === g.key ? null : g.key)} />
          ))}
        </ScrollView>
        {!tasks ? (
          board.error ? (
            <T size={15} color={C.muted} style={{ padding: 20 }}>{board.error}</T>
          ) : (
            <Loading top={30} />
          )
        ) : null}
        {tasks
          ? GROUPS.filter((g) => !only || only === g.key).map((g) => {
              const list = hits.filter((t) => t.state === g.key);
              if (!list.length && (world.live || q)) return null;
              const cut = g.key === 'done' && !allDone && !q && list.length > DONE_SHOWN;
              return (
                <Animated.View key={g.key} layout={LinearTransition.duration(200)} entering={FadeIn.duration(180)}>
                  <T w={android ? 'semibold' : 'bold'} size={android ? 14 : 12} lh={android ? 20 : 16} color={g.key === 'blocked' ? C.redText : android ? '#b3b5bc' : C.muted} style={st.group}>{`${android ? g.label : g.label.toUpperCase()} · ${list.length}`}</T>
                  {(cut ? list.slice(0, DONE_SHOWN) : list).map((t) => (
                    <Card key={t.id} t={t} />
                  ))}
                  {cut ? (
                    <Row style={[st.card, { alignItems: 'center' }]} onPress={() => { tap(); setAllDone(true); }}>
                      <T w="semibold" size={15} lh={20} color={C.link}>{`Show ${list.length - DONE_SHOWN} more`}</T>
                    </Row>
                  ) : null}
                </Animated.View>
              );
            })
          : null}
        {tasks && !hits.length ? <T size={15} color={C.muted} style={{ padding: 20 }}>{q ? 'No task matches.' : 'No tasks yet.'}</T> : null}
      </ScrollView>
    </View>
  );
}

function Card({ t }: { t: Task }) {
  const world = useWorld();
  const p = personOf(t.owner, world);
  const done = t.state === 'done';
  return (
    <Row
      style={[st.card, done && { opacity: 0.6 }]}
      onPress={() => {
        tap();
        // Being worked on: watch it. Blocked on you: answer in #commands. Otherwise: what the task says.
        const log = t.state === 'doing' ? p.live?.log : undefined;
        if (log) return router.push(`/worklog/${log}`);
        if (t.state === 'blocked' && world.channels.commands) return router.push('/channel/commands');
        if (t.detail) return tell(`#${t.id} ${t.title}`, t.detail);
        router.push(`/profile/${t.owner}`);
      }}>
      <T w="bold" size={16} lh={21} color="#fff">
        <T w="bold" size={16} lh={21} color={C.muted}>{`#${t.id} `}</T>
        {t.title}
      </T>
      {t.why ? <T size={14} lh={19} color={C.redText} style={{ marginTop: 2 }} numberOfLines={3}>{t.why}</T> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
        <Avatar id={t.owner} size={18} />
        <T w="medium" size={13} lh={17} color={C.sub}>{p.name}</T>
        {t.state === 'doing' && (!world.live || p.live) ? (
          <>
            <Icon name="agent" size={11} color={C.green} />
            <Shimmer size={13}>Working on it</Shimmer>
          </>
        ) : t.note ? (
          <T size={13} lh={17} color={C.muted} style={{ flexShrink: 1 }} numberOfLines={1}>{`· ${t.note}`}</T>
        ) : null}
      </View>
    </Row>
  );
}

const st = StyleSheet.create({
  group: android ? { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 8 } : { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8, letterSpacing: 0.3 },
  card: { marginHorizontal: 16, marginBottom: 8, padding: android ? 16 : 14, borderRadius: android ? 16 : 14, backgroundColor: android ? C.raised : C.surface },
});
