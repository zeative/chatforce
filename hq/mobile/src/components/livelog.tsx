// A real work log: what an agent wrote and every tool it ran, read from the server while it happens.
import { router } from 'expo-router';
import { useMemo, useRef } from 'react';
import { ActivityIndicator, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Rich } from '@/components/message';
import { Steps } from '@/components/steps';
import { TopBar } from '@/components/topbar';
import { Avatar, Icon, Shimmer, T } from '@/components/ui';
import { usePoll } from '@/hq/hooks';
import { took } from '@/hq/lines';
import { dayOf, hhmm, runStart, type RunData, type RunItem } from '@/hq/map';
import { usePerson, useWorld } from '@/store';
import { android } from '@/platform';
import { C } from '@/theme';

type Tool = Extract<RunItem, { t: 'tool' }>;
type Block = { kind: 'text'; text: string } | { kind: 'steps'; list: Tool[] } | { kind: 'result'; ok: boolean; ms: number | null; turns: number | null } | { kind: 'end'; code: number | null };

export function LiveWorkLog({ id }: { id: string }) {
  const [agent, file] = id.split('~');
  const p = usePerson(agent);
  const { channels } = useWorld();
  const { data: d, error } = usePoll<RunData>(`/api/run/${encodeURIComponent(agent)}/${encodeURIComponent(file)}`, (x) => (x?.running ? 1200 : 15000));
  const live = !!d?.running;
  const insets = useSafeAreaInsets();
  const project = d?.meta.project ?? file.slice(file.indexOf('__') + 2, -6);
  const at = d?.meta.at ?? runStart(file.slice(0, file.indexOf('__')));
  const where = channels[project] ? project : 'team-activity';

  const { blocks, tasks } = useMemo(() => {
    const out: Block[] = [];
    let tasks: { id: string; title: string }[] = [];
    for (const it of d?.items ?? []) {
      if (it.t === 'start') tasks = it.tasks.map((x) => (typeof x === 'object' ? { id: String(x.id), title: x.title ?? '' } : { id: String(x), title: '' }));
      else if (it.t === 'text') out.push({ kind: 'text', text: it.text });
      else if (it.t === 'tool') {
        const last = out.at(-1);
        if (last?.kind === 'steps') last.list.push(it);
        else out.push({ kind: 'steps', list: [it] });
      } else if (it.t === 'result') out.push({ kind: 'result', ok: it.ok, ms: it.ms, turns: it.turns });
      else if (it.t === 'end' && !out.some((b) => b.kind === 'result')) out.push({ kind: 'end', code: it.code });
    }
    return { blocks: out, tasks };
  }, [d?.items]);

  // Follow new steps only while you're at the bottom, and only once there's something below the fold.
  const ref = useRef<ScrollViewInstance>(null);
  const atEnd = useRef(true);
  const box = useRef(0);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    box.current = layoutMeasurement.height;
    atEnd.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 80;
  };
  const follow = (_: number, h: number) => {
    if (live && atEnd.current && box.current && h > box.current) ref.current?.scrollToEnd({ animated: true });
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <TopBar
        line
        title={p.name}
        lead={<Avatar id={agent} size={24} />}
        sub={[channels[project]?.name, live ? `since ${hhmm(at)}` : `${dayOf(at)} ${hhmm(at)}`].filter(Boolean).join(' · ')}
        actions={[{ icon: 'message', label: `Open ${channels[where].name}`, onPress: () => router.push(`/channel/${where}`) }]}
      />
      <ScrollView
        ref={ref}
        contentInsetAdjustmentBehavior="automatic"
        onLayout={(e) => (box.current = e.nativeEvent.layout.height)}
        onScroll={onScroll}
        scrollEventThrottle={64}
        onContentSizeChange={follow}
        contentContainerStyle={{ paddingBottom: android ? insets.bottom + 24 : 40 }}>
        {tasks.length ? (
          <View style={{ paddingHorizontal: 16, paddingTop: 16, gap: 2 }}>
            {tasks.map((t) => (
              <T key={t.id} w="semibold" size={16} lh={24} color={C.text}>
                <T size={16} lh={24} color={C.muted}>{`#${t.id} `}</T>
                {t.title || 'Task'}
              </T>
            ))}
          </View>
        ) : null}

        {!d ? (
          error ? <T size={15} color={C.muted} style={{ paddingHorizontal: 16 }}>{error}</T> : <ActivityIndicator color={C.muted} style={{ marginTop: 20 }} />
        ) : (
          <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
            {d.trimmed ? <T size={13} lh={17} color={C.muted} style={{ marginBottom: 6 }}>{`${d.trimmed} earlier steps`}</T> : null}
            {blocks.map((b, i) => {
              if (b.kind === 'text') return <View key={i} style={{ marginVertical: 4 }}><Rich text={b.text} /></View>;
              if (b.kind === 'steps') return <Steps key={i} list={b.list} live={live && i === blocks.length - 1} />;
              return null;
            })}
            {live && d.partial ? (
              <Animated.View entering={FadeIn.duration(160)} style={{ marginVertical: 4 }}>
                <Rich text={d.partial} tail={<T size={15} lh={22} color={C.accent}> ●</T>} />
              </Animated.View>
            ) : null}
            {live && !d.partial && blocks.at(-1)?.kind !== 'steps' ? <Shimmer size={14}>Thinking…</Shimmer> : null}
          </View>
        )}
        {blocks.map((b, i) =>
          b.kind === 'result' || b.kind === 'end' ? (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, marginTop: 14 }}>
              <Icon name={(b.kind === 'result' ? b.ok : b.code === 0) ? 'ok' : 'bad'} size={14} color={(b.kind === 'result' ? b.ok : b.code === 0) ? C.green : C.red} />
              <T size={13} lh={17} color={C.muted}>
                {b.kind === 'result'
                  ? [b.ok ? `${p.name} finished` : `${p.name} stopped with an error`, b.turns ? `${b.turns} turns` : null, b.ms ? took(b.ms) : null].filter(Boolean).join(' · ')
                  : b.code === 0
                    ? `${p.name} finished`
                    : `${p.name} stopped`}
              </T>
            </View>
          ) : null,
        )}
      </ScrollView>
    </View>
  );
}
