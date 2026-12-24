import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addEnvironment, NoEnvironment, signInTo } from '@/components/environment';
import { GetStarted } from '@/components/getstarted';
import { Loading } from '@/components/loading';
import { Mark } from '@/components/mark';
import { Avatar, Dot, Faces, Icon, Press, Row, Shimmer, T, Tag, tap } from '@/components/ui';
import { UpdatePill } from '@/components/version';
import { WorkspaceSheet } from '@/components/workspaces';
import type { ChannelId, PersonId } from '@/data';
import { chatHref, short } from '@/hq/map';
import { android } from '@/platform';
import { useActions, useSel, useWorld } from '@/store';
import { C } from '@/theme';

// The web's sidebar at full width: search and a new order; the projects, each with who is at work in it; direct messages,
// the Manager first; closed projects behind one line. A row never changes its height, and projects keep their order.
export default function Home() {
  const insets = useSafeAreaInsets();
  const { company, channels, projects, dmOrder, server, workspaces, workspace } = useWorld();
  const mode = useSel((s) => s.mode);
  const none = mode === 'none';
  const here = useSel((s) => s.envs.find((e) => e.here));
  const several = useSel((s) => s.envs.length > 1);
  // Signed in, and still waiting for the first word from there.
  const waiting = useSel((s) => s.mode === 'live' && !s.st);
  const offline = useSel((s) => s.offline);
  const { refresh } = useActions();
  const [switching, setSwitching] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const ws = workspaces.find((w) => w.id === workspace);
  const closed = Object.values(channels).filter((c) => c.kind === 'project' && c.status && c.status !== 'active' && (c.ws ?? 'main') === workspace);
  // Without an environment everything leads to the one thing that is missing.
  const go = (href: Parameters<typeof router.push>[0]) => {
    tap();
    if (!none) router.push(href);
    else if (here) signInTo(here.id);
    else addEnvironment();
  };
  const change = mode === 'live' || several;
  const menu = () => {
    tap();
    if (none) router.push('/environments');
    else if (android) setSwitching(true);
    else router.push('/workspaces');
  };
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <View style={[st.head, { paddingTop: insets.top + 4 }]}>
        <Press disabled={!change} onPress={menu} accessibilityRole="button" accessibilityLabel={`${ws?.name ?? company}, switch`} style={st.ws} down={0.6}>
          <Mark size={24} />
          <T w="semibold" size={18} lh={24} color={C.text} style={{ flexShrink: 1 }} numberOfLines={1}>{ws?.name ?? company}</T>
          {change ? <Icon name="down" size={android ? 20 : 12} color={C.muted} weight="semibold" /> : null}
        </Press>
        {mode === 'demo' ? <Tag>Demo</Tag> : null}
        <View style={{ flex: 1 }} />
        <UpdatePill />
        <Press round onPress={() => go('/team')} accessibilityRole="button" accessibilityLabel="Team" style={st.icon} down={0.6}>
          <Icon name="team" size={android ? 24 : 19} color={C.muted} />
        </Press>
      </View>
      <View style={st.find}>
        <Press style={st.search} onPress={() => go('/jump')} accessibilityRole="search" accessibilityLabel="Search" down={0.6}>
          <Icon name="search" size={android ? 22 : 16} color={C.muted} />
          <T size={15} lh={20} color={C.muted}>Search</T>
        </Press>
        {channels.commands || none ? (
          <Press round onPress={() => go('/channel/commands')} accessibilityRole="button" accessibilityLabel="New order" style={st.icon} down={0.6}>
            <Icon name="compose" size={android ? 22 : 18} color={C.text} />
          </Press>
        ) : null}
      </View>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: 24 }}
        refreshControl={
          android && mode === 'live' ? (
            <RefreshControl
              refreshing={pulling}
              onRefresh={async () => {
                setPulling(true);
                await refresh();
                setPulling(false);
              }}
              colors={[C.accent]}
              progressBackgroundColor={C.raised}
            />
          ) : undefined
        }>
        {offline ? (
          <View style={st.offline}>
            <Icon name="offline" size={android ? 16 : 13} color={C.amber} />
            <T size={13} lh={18} color={C.amber} style={{ flex: 1 }}>{`Can't reach ${server}. Trying again…`}</T>
          </View>
        ) : null}
        {none ? <NoEnvironment /> : <GetStarted />}
        {waiting ? (
          offline ? null : <Loading />
        ) : (
          <>
            {projects.map((id) => (
              <Project key={id} id={id} onPress={() => go(`/channel/${id}`)} />
            ))}
            {projects.length ? null : <T size={14} lh={20} color={C.muted} style={st.empty}>No projects yet</T>}

            <View style={st.cat}>
              <T w="medium" size={13} lh={18} color={C.muted} style={{ flex: 1 }} accessibilityRole="header">Direct messages</T>
              <Press round hitSlop={android ? undefined : 6} onPress={() => go({ pathname: '/jump', params: { q: '@' } })} accessibilityRole="button" accessibilityLabel="New message" style={st.icon} down={0.6}>
                <Icon name="plus" size={android ? 22 : 15} color={C.muted} />
              </Press>
            </View>
            {channels.commands ? <Direct id="manager" thread="commands" onPress={() => go('/channel/commands')} /> : null}
            {dmOrder.map((id) => (
              <Direct key={id} id={id} thread={`dm:${id}`} onPress={() => go(chatHref(id, channels) as `/dm/${string}`)} />
            ))}
            {channels.commands || dmOrder.length ? null : <T size={14} lh={20} color={C.muted} style={st.empty}>No messages yet</T>}

            {closed.length ? (
              <Press onPress={() => (tap(), setShowClosed(!showClosed))} accessibilityRole="button" accessibilityState={{ expanded: showClosed }} style={[st.cat, { gap: 6 }]} down={0.6}>
                <T w="medium" size={13} lh={18} color={C.muted}>{`${closed.length} closed`}</T>
                <Icon name={showClosed ? 'down' : 'next'} size={android ? 16 : 10} color={C.muted} weight="semibold" />
              </Press>
            ) : null}
            {showClosed
              ? closed.map((c) => (
                  <Row key={c.id} style={st.dm} onPress={() => go(`/channel/${c.id}`)}>
                    <T w="medium" size={15} lh={20} color={C.muted} numberOfLines={1}>{c.name}</T>
                  </Row>
                ))
              : null}
          </>
        )}
      </ScrollView>
      {android ? <WorkspaceSheet open={switching} onClose={() => setSwitching(false)} /> : null}
    </View>
  );
}

// A project in two lines: its name and the last word in it; who is at work, or how much is done. Amber when it needs you.
function Project({ id, onPress }: { id: ChannelId; onPress: () => void }) {
  const { running, channels, asks } = useWorld();
  const unread = useSel((s) => s.unreadThreads.has(id));
  const last = useSel((s) => (s.mode === 'demo' ? s.messages[id]?.at(-1)?.time : undefined));
  const ch = channels[id];
  const here = running.filter((r) => r.channel === id);
  const who = [...new Set(here.map((r) => r.who))];
  const { done, total, blocked } = ch.stats ?? { done: 0, total: 0, blocked: 0 };
  const needs = asks.some((a) => a.channel === id) ? 'Needs you' : blocked ? `${blocked} blocked` : null;
  return (
    <Row style={st.project} onPress={onPress} accessibilityRole="button">
      <View style={st.line}>
        <T w={unread ? 'semibold' : 'medium'} size={16} lh={22} color={C.text} numberOfLines={1} style={{ flex: 1 }}>{ch.name}</T>
        {unread ? <Dot /> : <T size={12} lh={16} color={C.muted} style={{ fontVariant: ['tabular-nums'] }}>{last ?? short(ch.at)}</T>}
      </View>
      <View style={st.line}>
        {who.length ? (
          <>
            <Faces ids={who.slice(0, 3)} size={16} />
            <Shimmer size={14} style={{ flex: 1 }}>{who.length === 1 ? here[0].step : `${who.length} working`}</Shimmer>
          </>
        ) : (
          <T size={14} lh={20} color={C.muted} numberOfLines={1} style={{ flex: 1 }}>{total ? `${done} of ${total} done` : 'No tasks yet'}</T>
        )}
        {needs ? <T w="medium" size={13} lh={18} color={C.amber}>{needs}</T> : null}
      </View>
    </Row>
  );
}

function Direct({ id, thread, onPress }: { id: PersonId; thread: string; onPress: () => void }) {
  const { people, asks } = useWorld();
  const unread = useSel((s) => s.unreadThreads.has(thread));
  const p = people[id];
  if (!p) return null;
  return (
    <Row style={st.dm} onPress={onPress} accessibilityRole="button">
      <Avatar id={id} size={28} />
      <T w={unread ? 'semibold' : 'medium'} size={16} lh={22} color={C.text} numberOfLines={1} style={{ flex: 1 }}>{p.name}</T>
      {asks.some((a) => a.who === id) ? <T w="medium" size={13} lh={18} color={C.amber}>Needs you</T> : p.live ? <Shimmer size={13}>Working</Shimmer> : unread ? <Dot /> : null}
    </Row>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 8, paddingRight: 6 },
  ws: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minHeight: 48, paddingHorizontal: 8, borderRadius: 8 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  find: { flexDirection: 'row', alignItems: 'center', paddingRight: 6, marginBottom: 6 },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingLeft: 17 },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, backgroundColor: C.amberWash },
  empty: { paddingHorizontal: 16, paddingVertical: 8 },
  project: { justifyContent: 'center', gap: 2, minHeight: 62, marginHorizontal: 8, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 8 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cat: { flexDirection: 'row', alignItems: 'center', minHeight: 44, marginTop: 12, paddingLeft: 16, paddingRight: 6 },
  dm: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, marginHorizontal: 8, paddingHorizontal: 8, borderRadius: 8 },
});
