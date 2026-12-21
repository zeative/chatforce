import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

import { Avatar, Chip, Icon, Row, Shimmer, T, tap } from '@/components/ui';
import { channels, isChannel, liveLogFor, people, tasks, type Task } from '@/data';
import { C } from '@/theme';

const GROUPS: { key: Task['state']; label: string }[] = [
  { key: 'blocked', label: 'Blocked' },
  { key: 'doing', label: 'Doing' },
  { key: 'queued', label: 'Queued' },
  { key: 'done', label: 'Done' },
];
const DONE_TOTAL = 14;

// A Discord forum channel. Blocked always comes first; the chips filter, the counts live in the group titles.
export default function Tasks() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const ch = isChannel(id) ? channels[id] : channels['website-redesign'];
  const [only, setOnly] = useState<Task['state'] | null>(null);
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <Stack.Screen
        options={{
          headerTitle: () => (
            <View style={{ alignItems: 'center' }}>
              <T w="bold" size={17} lh={21} color="#fff">Tasks</T>
              <T size={12.5} lh={16} color={C.muted}>{`#${ch.name}`}</T>
            </View>
          ),
          headerSearchBarOptions: { placeholder: 'Search tasks', tintColor: C.accent, hideWhenScrolling: true },
        }}
      />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 40 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 8 }}>
          {GROUPS.map((g) => (
            <Chip key={g.key} label={g.label} on={only === g.key} onPress={() => setOnly(only === g.key ? null : g.key)} />
          ))}
        </ScrollView>
        {GROUPS.filter((g) => !only || only === g.key).map((g) => {
          const list = tasks.filter((t) => t.state === g.key);
          const n = g.key === 'done' ? DONE_TOTAL : list.length;
          return (
            <Animated.View key={g.key} layout={LinearTransition.duration(200)} entering={FadeIn.duration(180)}>
              <T w="bold" size={12} lh={16} color={g.key === 'blocked' ? C.redText : C.muted} style={st.group}>{`${g.label.toUpperCase()} · ${n}`}</T>
              {list.map((t) => (
                <Card key={t.id} t={t} />
              ))}
            </Animated.View>
          );
        })}
      </ScrollView>
    </View>
  );
}

function Card({ t }: { t: Task }) {
  const p = people[t.owner];
  const done = t.state === 'done';
  return (
    <Row
      style={[st.card, done && { opacity: 0.6 }]}
      onPress={() => {
        tap();
        // Being worked on: watch it. Blocked on you: answer in #commands. Otherwise: whoever owns it.
        const log = t.state === 'doing' ? liveLogFor(t.owner) : undefined;
        router.push(log ? `/worklog/${log.id}` : t.state === 'blocked' ? '/channel/commands' : `/profile/${t.owner}`);
      }}>
      <T w="bold" size={16} lh={21} color="#fff">
        <T w="bold" size={16} lh={21} color={C.muted}>{`#${t.id} `}</T>
        {t.title}
      </T>
      {t.why ? <T size={14} lh={19} color={C.redText} style={{ marginTop: 2 }}>{t.why}</T> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
        <Avatar id={t.owner} size={18} />
        <T w="medium" size={13} lh={17} color={C.sub}>{p.name}</T>
        {t.state === 'doing' ? (
          <>
            <Icon name="apple.terminal" size={11} color={C.green} />
            <Shimmer size={13}>Working on it</Shimmer>
          </>
        ) : (
          <T size={13} lh={17} color={C.muted}>{`· ${t.note}`}</T>
        )}
      </View>
    </Row>
  );
}

const st = StyleSheet.create({
  group: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8, letterSpacing: 0.3 },
  card: { marginHorizontal: 16, marginBottom: 8, padding: 14, borderRadius: 14, backgroundColor: C.surface },
});
