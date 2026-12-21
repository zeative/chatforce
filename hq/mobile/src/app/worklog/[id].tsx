import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Avatar, Icon, Live, T, tap } from '@/components/ui';
import { channels, people, workLogs, type Step } from '@/data';
import { C, F } from '@/theme';

const PARA_A = 'Adding the Retry-After header so clients know when to try again. It counts down from the next free slot, in whole seconds.';
const PARA_B = 'All 14 limit tests pass. #97 is ready for review.';

// A Discord thread: the task on top, then the agent's words and each tool step as a slash command.
export default function WorkLog() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const log = workLogs.find((l) => l.id === id) ?? workLogs[0];
  const p = people[log.who];
  const live = !!log.live;
  const ref = useRef<ScrollViewInstance>(null);

  const [steps, setSteps] = useState<Step[]>([
    { kind: 'edit', arg: 'src/router.ts', done: true },
    { kind: 'run', arg: 'npm test -- limit', done: true },
    { kind: 'edit', arg: p.live?.step.replace('Editing ', 'src/') ?? 'src/limit.ts', done: !live },
  ]);
  const [a, setA] = useState(live ? 0 : 99);
  const [b, setB] = useState(live ? -1 : 99);
  const wordsA = PARA_A.split(' ');
  const wordsB = PARA_B.split(' ');

  // The text being written arrives word by word, only while the agent is live.
  useEffect(() => {
    if (!live) return;
    let t: ReturnType<typeof setTimeout>;
    if (a < wordsA.length) t = setTimeout(() => setA((n) => n + 1), 110);
    else if (b === -1) {
      t = setTimeout(() => {
        setSteps((s) => [...s.map((x) => ({ ...x, done: true })), { kind: 'run', arg: 'npm test -- limit', done: false }]);
        setTimeout(() => {
          setSteps((s) => s.map((x) => ({ ...x, done: true })));
          setB(0);
        }, 2600);
      }, 700);
    } else if (b >= 0 && b < wordsB.length) t = setTimeout(() => setB((n) => n + 1), 110);
    return () => clearTimeout(t);
  }, [a, b, live, wordsA.length, wordsB.length]);

  const writing = live && (a < wordsA.length || (b >= 0 && b < wordsB.length));
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <Stack.Screen
        options={{
          headerTitle: () => (
            <View style={{ alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <T w="bold" size={17} lh={21} color="#fff">{p.name}</T>
                {live && b < wordsB.length ? <Live /> : null}
              </View>
              <T size={12.5} lh={16} color={C.muted}>{`#${channels[log.channel].name} · since ${log.started}`}</T>
            </View>
          ),
        }}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="bubble.left" onPress={() => router.push(`/dm/${log.who}`)} accessibilityLabel={`Message ${p.name}`} />
      </Stack.Toolbar>
      <ScrollView ref={ref} contentInsetAdjustmentBehavior="automatic" onContentSizeChange={() => live && ref.current?.scrollToEnd({ animated: true })} contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={{ paddingHorizontal: 16, paddingTop: 28 }}>
          <View style={st.badge}>
            <Icon name="text.bubble" size={22} color={C.text} />
          </View>
          {log.task ? (
            <>
              <T w="heavy" size={24} lh={30} color="#fff" style={{ marginTop: 12 }}>
                <T w="heavy" size={24} lh={30} color={C.muted}>{`#${log.task.id} `}</T>
                {log.task.title}
              </T>
              <T size={15} lh={21} color={C.sub} style={{ marginTop: 4 }}>{log.task.brief}</T>
            </>
          ) : (
            <T w="heavy" size={24} lh={30} color="#fff" style={{ marginTop: 12 }}>{`${p.name}'s work log`}</T>
          )}
          {log.wokeBy ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
              <Avatar id={log.wokeBy} size={18} />
              <T size={13} lh={17} color={C.muted}>
                <T w="semibold" size={13} lh={17} color={C.sub}>{people[log.wokeBy].name}</T>
                {` woke ${p.name} · ${log.started}`}
              </T>
            </View>
          ) : null}
        </View>
        <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.1)', marginHorizontal: 16, marginVertical: 16 }} />

        <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 16 }}>
          <Avatar id={log.who} size={40} ring={live && b < wordsB.length} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
              <T w="semibold" size={16} lh={21} color={C.text}>{p.name}</T>
              <T size={12} lh={16} color={C.muted}>{log.started}</T>
            </View>
            <T size={16} lh={22} color={C.sub}>{"I'll add a token bucket per API key in src/limit.ts and wire it into the router before the handlers."}</T>
            <Pressable onPress={tap} style={st.tool}>
              <Icon name="checkmark" size={13} color={C.green} weight="bold" />
              <T w="medium" size={14} lh={18} color={C.sub} style={{ flex: 1 }}>Read 3 files, ran a command</T>
              <T size={13} lh={18} color={C.muted}>4 steps</T>
              <Icon name="chevron.right" size={11} color={C.muted} weight="semibold" />
            </Pressable>
            <T size={16} lh={22} color={C.sub}>The router already parses the key, so the bucket can sit right after auth. Tests pass, now the header.</T>

            <View style={st.steps}>
              {steps.map((s, i) => (
                <Animated.View key={i} entering={FadeIn.duration(200)} style={st.step}>
                  <View style={st.cmd}>
                    <T w="semibold" size={13} lh={18} color={C.text} style={{ fontFamily: F.mono }}>{`/${s.kind}`}</T>
                  </View>
                  <T size={13.5} lh={18} color={C.sub} style={{ flex: 1, fontFamily: F.mono }} numberOfLines={1}>{s.arg}</T>
                  {s.done ? <Icon name="checkmark" size={13} color={C.green} weight="bold" /> : <ActivityIndicator size="small" color={C.accent} />}
                </Animated.View>
              ))}
            </View>

            <T size={16} lh={22} color={C.sub}>
              {wordsA.slice(0, a).join(' ')}
              {live && a < wordsA.length ? <T size={16} lh={22} color={C.accent}> ●</T> : null}
            </T>
            {b >= 0 ? (
              <T size={16} lh={22} color={C.sub} style={{ marginTop: 8 }}>
                {wordsB.slice(0, b).join(' ')}
                {live && b < wordsB.length ? <T size={16} lh={22} color={C.accent}> ●</T> : null}
              </T>
            ) : null}
          </View>
        </View>
        {live && !writing && b >= wordsB.length ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 68, marginTop: 14 }}>
            <Icon name="checkmark.circle.fill" size={14} color={C.green} />
            <T size={13} lh={17} color={C.muted}>{`${p.name} finished · just now`}</T>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  badge: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center' },
  tool: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, paddingHorizontal: 10, marginVertical: 8, borderRadius: 8, backgroundColor: C.deep },
  steps: { marginVertical: 8, borderRadius: 10, backgroundColor: C.deep, paddingVertical: 4 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 34, paddingHorizontal: 10 },
  cmd: { paddingHorizontal: 6, height: 22, justifyContent: 'center', borderRadius: 5, backgroundColor: C.raised },
});
