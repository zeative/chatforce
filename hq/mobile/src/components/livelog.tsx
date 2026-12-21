// A real work log: what an agent wrote and every tool it ran, read from HQ while it happens.
import { router, Stack } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Rich } from '@/components/message';
import { Avatar, Icon, Live, T, tap } from '@/components/ui';
import { usePoll } from '@/hq/hooks';
import { dayOf, hhmm, runStart, type RunData, type RunItem } from '@/hq/map';
import { usePerson, useWorld } from '@/store';
import { C, F } from '@/theme';

type Tool = Extract<RunItem, { t: 'tool' }>;
type Block = { kind: 'text'; text: string } | { kind: 'steps'; list: Tool[] } | { kind: 'result'; ok: boolean; ms: number | null; turns: number | null } | { kind: 'end'; code: number | null };

// A tool as a slash command, the way the demo and the web's log read.
function verb(name: string) {
  if (name === 'Bash') return 'run';
  if (name === 'Read') return 'read';
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(name)) return 'edit';
  if (name === 'Grep' || name === 'Glob') return 'search';
  if (name === 'WebFetch') return 'open';
  if (name === 'WebSearch') return 'web';
  if (name === 'Task' || name === 'Agent') return 'task';
  if (name === 'TodoWrite') return 'plan';
  if (name.startsWith('mcp__')) return (name.split('__').pop() ?? name).replace(/_/g, '-');
  return name.toLowerCase();
}
const dur = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
};

export function LiveWorkLog({ id }: { id: string }) {
  const [agent, file] = id.split('~');
  const p = usePerson(agent);
  const { channels } = useWorld();
  const { data: d, error } = usePoll<RunData>(`/api/run/${encodeURIComponent(agent)}/${encodeURIComponent(file)}`, (x) => (x?.running ? 1200 : 15000));
  const live = !!d?.running;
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

  const header = useMemo(
    () => ({
      headerTitle: () => (
        <View style={{ alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <T w="bold" size={17} lh={21} color="#fff">{p.name}</T>
            {live ? <Live /> : null}
          </View>
          <T size={12.5} lh={16} color={C.muted}>{`#${project} · ${live ? `since ${hhmm(at)}` : `${dayOf(at)} ${hhmm(at)}`}`}</T>
        </View>
      ),
    }),
    [p.name, live, project, at],
  );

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

  const title = tasks[0];
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <Stack.Screen options={header} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="number" onPress={() => router.push(`/channel/${where}`)} accessibilityLabel={`Open #${project}`} />
      </Stack.Toolbar>
      <ScrollView
        ref={ref}
        contentInsetAdjustmentBehavior="automatic"
        onLayout={(e) => (box.current = e.nativeEvent.layout.height)}
        onScroll={onScroll}
        scrollEventThrottle={64}
        onContentSizeChange={follow}
        contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={{ paddingHorizontal: 16, paddingTop: 28 }}>
          <View style={st.badge}>
            <Icon name="text.bubble" size={22} color={C.text} />
          </View>
          {title ? (
            <T w="heavy" size={24} lh={30} color="#fff" style={{ marginTop: 12 }}>
              <T w="heavy" size={24} lh={30} color={C.muted}>{`#${title.id} `}</T>
              {title.title || 'Task'}
            </T>
          ) : (
            <T w="heavy" size={24} lh={30} color="#fff" style={{ marginTop: 12 }}>{`${p.name}'s work log`}</T>
          )}
          {tasks.length > 1 ? <T size={15} lh={21} color={C.sub} style={{ marginTop: 4 }}>{tasks.slice(1).map((t) => `#${t.id} ${t.title}`.trim()).join('\n')}</T> : null}
          <T size={13} lh={17} color={C.muted} style={{ marginTop: 10 }}>{`Started ${dayOf(at).toLowerCase() === 'today' ? 'today' : dayOf(at)} at ${hhmm(at)} in #${project}`}</T>
        </View>
        <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.1)', marginHorizontal: 16, marginVertical: 16 }} />

        {!d ? (
          error ? <T size={15} color={C.muted} style={{ paddingHorizontal: 16 }}>{error}</T> : <ActivityIndicator color={C.muted} style={{ marginTop: 20 }} />
        ) : (
          <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 16 }}>
            <Avatar id={agent} size={40} ring={live} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                <T w="semibold" size={16} lh={21} color={C.text}>{p.name}</T>
                <T size={12} lh={16} color={C.muted}>{hhmm(at)}</T>
              </View>
              {d.trimmed ? <T size={13} lh={17} color={C.muted} style={{ marginBottom: 6 }}>{`${d.trimmed} earlier steps aren't shown.`}</T> : null}
              {blocks.map((b, i) => {
                if (b.kind === 'text') return <View key={i} style={{ marginVertical: 4 }}><Rich text={b.text} /></View>;
                if (b.kind === 'steps') return <Steps key={i} list={b.list} live={live && i === blocks.length - 1} />;
                return null;
              })}
              {live && d.partial ? (
                <Animated.View entering={FadeIn.duration(160)} style={{ marginVertical: 4 }}>
                  <Rich text={d.partial} tail={<T size={16} lh={22} color={C.accent}> ●</T>} />
                </Animated.View>
              ) : null}
              {live && !d.partial && blocks.at(-1)?.kind !== 'steps' ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
                  <ActivityIndicator size="small" color={C.accent} />
                  <T size={14} lh={19} color={C.muted}>Thinking…</T>
                </View>
              ) : null}
            </View>
          </View>
        )}
        {blocks.map((b, i) =>
          b.kind === 'result' || b.kind === 'end' ? (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 68, marginTop: 14 }}>
              <Icon name={(b.kind === 'result' ? b.ok : b.code === 0) ? 'checkmark.circle.fill' : 'xmark.circle.fill'} size={14} color={(b.kind === 'result' ? b.ok : b.code === 0) ? C.green : C.redText} />
              <T size={13} lh={17} color={C.muted}>
                {b.kind === 'result'
                  ? [b.ok ? `${p.name} finished` : `${p.name} stopped with an error`, b.turns ? `${b.turns} turns` : null, b.ms ? dur(b.ms) : null].filter(Boolean).join(' · ')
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

function Steps({ list, live }: { list: Tool[]; live: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <View style={st.steps}>
      {list.map((s, i) => {
        const waiting = s.out == null && live && i === list.length - 1;
        return (
          <Pressable key={i} onPress={() => { tap(); setOpen(open === i ? null : i); }}>
            <View style={st.step}>
              <View style={st.cmd}>
                <T w="semibold" size={13} lh={18} color={C.text} style={{ fontFamily: F.mono }}>{`/${verb(s.name)}`}</T>
              </View>
              <T size={13.5} lh={18} color={C.sub} style={{ flex: 1, fontFamily: F.mono }} numberOfLines={1}>{s.desc || s.sum}</T>
              {waiting ? <ActivityIndicator size="small" color={C.accent} /> : s.err ? <Icon name="xmark" size={13} color={C.redText} weight="bold" /> : <Icon name="checkmark" size={13} color={C.green} weight="bold" />}
            </View>
            {open === i ? (
              <View style={st.detail}>
                <T size={12.5} lh={17} color={C.sub} style={{ fontFamily: F.mono }}>{s.sum}</T>
                {s.out ? (
                  <T size={12.5} lh={17} color={s.err ? C.redText : C.muted} style={{ fontFamily: F.mono, marginTop: 6 }}>
                    {s.out.length > 1500 ? `${s.out.slice(0, 1500)}…` : s.out}
                  </T>
                ) : null}
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  badge: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center' },
  steps: { marginVertical: 8, borderRadius: 10, backgroundColor: C.deep, paddingVertical: 4 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34, paddingHorizontal: 10 },
  cmd: { paddingHorizontal: 6, height: 22, justifyContent: 'center', borderRadius: 5, backgroundColor: C.raised },
  detail: { marginHorizontal: 10, marginBottom: 8, padding: 10, borderRadius: 8, backgroundColor: C.base },
});
