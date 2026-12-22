import { router } from 'expo-router';
import type { SFSymbol } from 'expo-symbols';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Tile } from '@/components/workspace';
import { Avatar, Icon, Live, Row, Section, Shimmer, T, Tag, tap } from '@/components/ui';
import type { ChannelId } from '@/data';
import { useSel, useWorld } from '@/store';
import { C } from '@/theme';

// The web's sidebar at full width, the way Discord's iPhone app lists channels.
export default function Home() {
  const insets = useSafeAreaInsets();
  const { company, channels, projects, dmOrder, people, agents, live, server, workspaces, workspace } = useWorld();
  const ws = workspaces.find((w) => w.id === workspace);
  const unreadThreads = useSel((s) => s.unreadThreads);
  const messages = useSel((s) => s.messages);
  const offline = useSel((s) => s.offline);
  const go = (href: Parameters<typeof router.push>[0]) => {
    tap();
    router.push(href);
  };
  return (
    <View style={{ flex: 1, backgroundColor: C.surface }}>
      <View style={[st.head, { paddingTop: insets.top + 6 }]}>
        <Pressable disabled={!live} onPress={() => go('/workspaces')} accessibilityRole="button" accessibilityLabel={`${ws?.name ?? company}, switch workspace`} style={({ pressed }) => [st.ws, pressed && { opacity: 0.6 }]}>
          {ws ? <Tile ws={ws} size={30} /> : null}
          <T w="heavy" size={22} lh={28} color="#fff" style={{ letterSpacing: -0.3, flexShrink: 1 }} numberOfLines={1}>{ws?.name ?? company}</T>
          {live ? <Icon name="chevron.down" size={13} color={C.muted} weight="bold" /> : null}
        </Pressable>
        {live ? null : <Tag>DEMO</Tag>}
      </View>
      {offline ? (
        <View style={st.offline}>
          <Icon name="wifi.slash" size={13} color={C.amber} />
          <T size={13} lh={17} color={C.muted}>{`Can't reach ${server}. Trying again…`}</T>
        </View>
      ) : null}
      <Pressable style={st.jump} onPress={() => go('/jump')}>
        <Icon name="magnifyingglass" size={17} color={C.muted} />
        <T size={16} lh={20} color={C.muted}>Jump to</T>
      </Pressable>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 24 }}>
        <Line icon="square.grid.2x2" label="Overview" onPress={() => go('/overview')} />
        <Line icon="person.2" label="Team" onPress={() => go('/team')} />
        {channels.commands ? <Line icon="number" label="commands" unread={unreadThreads.has('commands')} onPress={() => go('/channel/commands')} /> : null}
        <Line icon="number" label="team-activity" unread={unreadThreads.has('team-activity')} onPress={() => go('/channel/team-activity')} />

        <Section style={{ paddingTop: 18 }}>Projects</Section>
        {projects.map((id) => (
          <Project key={id} id={id} unread={unreadThreads.has(id)} onPress={() => go(`/channel/${id}`)} />
        ))}
        {projects.length ? null : <T size={14} lh={19} color={C.muted} style={st.empty}>No projects yet</T>}

        <View style={st.cat}>
          <T w="bold" size={12} lh={16} color={C.muted} style={{ letterSpacing: 0.3, flex: 1 }}>DIRECT MESSAGES</T>
          <Pressable hitSlop={10} onPress={() => go('/jump')} accessibilityLabel="New message">
            <Icon name="plus" size={15} color={C.muted} weight="semibold" />
          </Pressable>
        </View>
        {dmOrder.length ? null : <T size={14} lh={19} color={C.muted} style={st.empty}>No messages yet</T>}
        {dmOrder.map((id) => {
          const list = messages[`dm:${id}`] ?? [];
          const last = [...list].reverse().find((m) => m.text && !m.thinking);
          const un = unreadThreads.has(`dm:${id}`);
          return (
            <Row key={id} style={st.dm} onPress={() => go(`/dm/${id}`)}>
              {un ? <View style={st.pill} /> : null}
              <Avatar id={id} size={40} status={agents.includes(id)} ringColor={C.surface} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <T w={un ? 'semibold' : 'medium'} size={16} lh={20} color={un ? '#fff' : C.muted}>{people[id].name}</T>
                <T size={13.5} lh={18} color={C.muted} numberOfLines={1}>{last ? (last.author === 'owner' ? `You: ${last.text}` : last.text) : people[id].live ? people[id].live!.step : people[id].role}</T>
              </View>
            </Row>
          );
        })}
      </ScrollView>
    </View>
  );
}

function Line({ icon, label, unread, onPress }: { icon: SFSymbol; label: string; unread?: boolean; onPress: () => void }) {
  return (
    <Row style={st.ch} onPress={onPress}>
      {unread ? <View style={st.pill} /> : null}
      <Icon name={icon} size={18} color={unread ? C.icon : C.dim} weight="medium" />
      <T w={unread ? 'semibold' : 'medium'} size={16} lh={20} color={unread ? '#fff' : C.muted}>{label}</T>
    </Row>
  );
}

// A project, with whoever works in it underneath, like a voice channel in Discord.
function Project({ id, unread, onPress }: { id: ChannelId; unread: boolean; onPress: () => void }) {
  const { agents, people, channels } = useWorld();
  const here = agents.filter((a) => people[a]?.live?.channel === id);
  return (
    <View>
      <Line icon="number" label={channels[id].name} unread={unread} onPress={onPress} />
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
            <Avatar id={a} size={24} ring />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <T w="semibold" size={15} lh={19} color={C.sub}>{p.name}</T>
                <Live />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Icon name={p.live!.icon} size={11} color={C.green} />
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
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingBottom: 12 },
  ws: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1, minHeight: 40 },
  offline: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20, paddingBottom: 8 },
  empty: { paddingHorizontal: 20, paddingVertical: 6 },
  jump: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: C.deep },
  ch: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 40, marginHorizontal: 8, paddingHorizontal: 12, borderRadius: 10 },
  pill: { position: 'absolute', left: -8, top: '50%', width: 4, height: 8, marginTop: -4, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: '#fff' },
  vu: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, marginHorizontal: 8, paddingLeft: 40, paddingRight: 12, paddingVertical: 2, borderRadius: 10 },
  cat: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 18, paddingBottom: 6 },
  dm: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 56, marginHorizontal: 8, paddingHorizontal: 12, borderRadius: 10 },
});
