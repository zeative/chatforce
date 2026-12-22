import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GetStarted } from '@/components/getstarted';
import { Tile } from '@/components/workspace';
import { WorkspaceSheet } from '@/components/workspaces';
import { Avatar, Icon, Live, Press, Row, Section, Shimmer, T, Tag, tap } from '@/components/ui';
import type { ChannelId } from '@/data';
import type { IconName } from '@/icons';
import { android } from '@/platform';
import { useActions, useSel, useWorld } from '@/store';
import { C } from '@/theme';

// Android's rows are 48 dp, its section names plain, its page a step darker (hq/design/android).
const BG = android ? C.base : C.surface;

// The web's sidebar at full width, the way Discord's phone app lists channels.
export default function Home() {
  const insets = useSafeAreaInsets();
  const { company, channels, projects, dmOrder, people, agents, live, server, workspaces, workspace } = useWorld();
  const ws = workspaces.find((w) => w.id === workspace);
  const unreadThreads = useSel((s) => s.unreadThreads);
  const messages = useSel((s) => s.messages);
  const offline = useSel((s) => s.offline);
  const { refresh } = useActions();
  const [switching, setSwitching] = useState(false);
  const [pulling, setPulling] = useState(false);
  const go = (href: Parameters<typeof router.push>[0]) => {
    tap();
    router.push(href);
  };
  return (
    <View style={{ flex: 1, backgroundColor: BG }}>
      <View style={[st.head, { paddingTop: insets.top + 6 }]}>
        <Press disabled={!live} onPress={() => (android ? setSwitching(true) : go('/workspaces'))} accessibilityRole="button" accessibilityLabel={`${ws?.name ?? company}, switch workspace`} style={st.ws} down={0.6}>
          {ws ? <Tile ws={ws} size={android ? 32 : 30} /> : null}
          <T w="heavy" size={22} lh={28} color="#fff" style={{ letterSpacing: -0.3, flexShrink: 1 }} numberOfLines={1}>{ws?.name ?? company}</T>
          {live ? <Icon name="down" size={android ? 24 : 13} color={C.muted} weight={android ? 'medium' : 'bold'} style={android && { marginLeft: -8 }} /> : null}
        </Press>
        {live ? null : <Tag>DEMO</Tag>}
      </View>
      {offline ? (
        <View style={st.offline}>
          <Icon name="offline" size={13} color={C.amber} />
          <T size={13} lh={17} color={C.muted}>{`Can't reach ${server}. Trying again…`}</T>
        </View>
      ) : null}
      <Press style={st.jump} onPress={() => go('/jump')}>
        <Icon name="search" size={android ? 24 : 17} color={android ? C.sub : C.muted} />
        <T size={16} lh={20} color={android ? '#b3b5bc' : C.muted}>Jump to</T>
      </Press>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: 24 }}
        refreshControl={
          android ? (
            <RefreshControl
              refreshing={pulling}
              onRefresh={async () => {
                setPulling(true);
                await refresh();
                setPulling(false);
              }}
              colors={[C.accent]}
              progressBackgroundColor={C.sel}
            />
          ) : undefined
        }>
        <GetStarted />
        <Line icon="overview" label="Overview" onPress={() => go('/overview')} />
        <Line icon="team" label="Team" onPress={() => go('/team')} />
        {channels.commands ? <Line icon="hash" label="commands" unread={unreadThreads.has('commands')} onPress={() => go('/channel/commands')} /> : null}
        <Line icon="hash" label="team-activity" unread={unreadThreads.has('team-activity')} onPress={() => go('/channel/team-activity')} />

        {android ? (
          <View style={st.cat}>
            <T w="semibold" size={14} lh={20} color={C.muted} accessibilityRole="header">Projects</T>
          </View>
        ) : (
          <Section style={{ paddingTop: 18 }}>Projects</Section>
        )}
        {projects.map((id) => (
          <Project key={id} id={id} unread={unreadThreads.has(id)} onPress={() => go(`/channel/${id}`)} />
        ))}
        {projects.length ? null : <T size={14} lh={19} color={C.muted} style={st.empty}>No projects yet</T>}

        <View style={st.cat}>
          {android ? <T w="semibold" size={14} lh={20} color={C.muted} style={{ flex: 1 }} accessibilityRole="header">Direct messages</T> : <T w="bold" size={12} lh={16} color={C.muted} style={{ letterSpacing: 0.3, flex: 1 }}>DIRECT MESSAGES</T>}
          <Press round hitSlop={android ? undefined : 10} onPress={() => go('/jump')} accessibilityRole="button" accessibilityLabel="New message" style={android && st.add}>
            <Icon name="plus" size={android ? 24 : 15} color={android ? C.icon : C.muted} weight="semibold" />
          </Press>
        </View>
        {dmOrder.length ? null : <T size={14} lh={19} color={C.muted} style={st.empty}>No messages yet</T>}
        {dmOrder.map((id) => {
          const list = messages[`dm:${id}`] ?? [];
          const last = [...list].reverse().find((m) => m.text && !m.thinking);
          const un = unreadThreads.has(`dm:${id}`);
          return (
            <Slot key={id} unread={un}>
              <Row style={st.dm} onPress={() => go(`/dm/${id}`)}>
                {un && !android ? <View style={st.pill} /> : null}
                <Avatar id={id} size={40} status={agents.includes(id)} ringColor={BG} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T w={un ? (android ? 'bold' : 'semibold') : 'medium'} size={16} lh={android ? 22 : 20} color={un ? '#fff' : android ? C.sub : C.muted} numberOfLines={1}>{people[id].name}</T>
                  <T size={android ? 14 : 13.5} lh={18} color={android && un ? C.sub : C.muted} numberOfLines={1}>{last ? (last.author === 'owner' ? `You: ${last.text}` : last.text) : people[id].live ? people[id].live!.step : people[id].role}</T>
                </View>
              </Row>
            </Slot>
          );
        })}
      </ScrollView>
      {android ? <WorkspaceSheet open={switching} onClose={() => setSwitching(false)} /> : null}
    </View>
  );
}

// Android's ripple is cut to the row's shape, so the unread mark at the edge of the screen sits beside the row there.
function Slot({ unread, children }: { unread?: boolean; children: ReactNode }) {
  if (!android) return children;
  return (
    <View>
      {unread ? <View style={st.pill} /> : null}
      {children}
    </View>
  );
}

function Line({ icon, label, unread, onPress }: { icon: IconName; label: string; unread?: boolean; onPress: () => void }) {
  return (
    <Slot unread={unread}>
      <Row style={st.ch} onPress={onPress}>
        {unread && !android ? <View style={st.pill} /> : null}
        <Icon name={icon} size={android ? 22 : 18} color={unread ? (android ? C.sub : C.icon) : C.dim} weight="medium" />
        <T w={unread ? (android ? 'bold' : 'semibold') : 'medium'} size={16} lh={android ? 24 : 20} color={unread ? '#fff' : C.muted} numberOfLines={1} style={{ flexShrink: 1 }}>{label}</T>
      </Row>
    </Slot>
  );
}

// A project, with whoever works in it underneath, like a voice channel in Discord.
function Project({ id, unread, onPress }: { id: ChannelId; unread: boolean; onPress: () => void }) {
  const { agents, people, channels } = useWorld();
  const here = agents.filter((a) => people[a]?.live?.channel === id);
  return (
    <View>
      <Line icon="hash" label={channels[id].name} unread={unread} onPress={onPress} />
      {here.map((a) => {
        const p = people[a];
        const log = p.live?.log;
        return (
          <Row
            key={a}
            style={st.vu}
            onPress={() => {
              tap();
              if (log) router.push(`/worklog/${log}`);
              else router.push(`/profile/${a}`);
            }}>
            <Avatar id={a} size={android ? 28 : 24} ring />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <T w="semibold" size={15} lh={19} color={C.sub}>{p.name}</T>
                <Live />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Icon name={p.live!.icon} size={android ? 14 : 11} color={android ? '#5fd08d' : C.green} />
                <Shimmer size={13} style={{ flex: 1 }}>{p.live!.step}</Shimmer>
              </View>
            </View>
          </Row>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  head: android ? { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingBottom: 6 } : { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingBottom: 12 },
  ws: android ? { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1, minHeight: 52, paddingHorizontal: 8, borderRadius: 12 } : { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1, minHeight: 40 },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, paddingBottom: 8 },
  empty: { paddingHorizontal: 20, paddingVertical: 6 },
  jump: android
    ? { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 48, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 16, borderRadius: 24, backgroundColor: C.raised }
    : { flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: C.deep },
  ch: android ? { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, marginHorizontal: 4, paddingHorizontal: 16, borderRadius: 12 } : { flexDirection: 'row', alignItems: 'center', gap: 10, height: 40, marginHorizontal: 8, paddingHorizontal: 12, borderRadius: 10 },
  pill: { position: 'absolute', left: android ? 0 : -8, top: '50%', width: 4, height: 8, marginTop: -4, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: '#fff' },
  vu: android
    ? { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, marginHorizontal: 4, paddingLeft: 50, paddingRight: 16, paddingVertical: 4, borderRadius: 12 }
    : { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, marginHorizontal: 8, paddingLeft: 40, paddingRight: 12, paddingVertical: 2, borderRadius: 10 },
  cat: android ? { flexDirection: 'row', alignItems: 'center', minHeight: 40, marginTop: 6, paddingLeft: 20, paddingRight: 4 } : { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 18, paddingBottom: 6 },
  add: { width: 48, height: 48, marginVertical: -4, alignItems: 'center', justifyContent: 'center' },
  dm: android ? { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, marginHorizontal: 4, paddingHorizontal: 16, paddingVertical: 6, borderRadius: 12 } : { flexDirection: 'row', alignItems: 'center', gap: 12, height: 56, marginHorizontal: 8, paddingHorizontal: 12, borderRadius: 10 },
});
