import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Segmented } from '@/components/segmented';
import { TopBar } from '@/components/topbar';
import { Avatar, Icon, Row, Section, Shimmer, T, tap } from '@/components/ui';
import type { PersonId, World } from '@/data';
import { useScrolled } from '@/components/scrolled';
import { android } from '@/platform';
import { useActions, useSel, useWorld } from '@/store';
import { C, TILES } from '@/theme';

type Node = { id: PersonId; depth: number; last: boolean; on: boolean; trunkIn: boolean; trunkOut: boolean };
const ROW = 58;
const AV = 32;
const STEP = 34;

// Who leads whom, as a tree. The path from you to anyone at work glows green, like the web's graph.
function tree({ people }: World): Node[] {
  const out: Node[] = [];
  const kids = (id: PersonId) => Object.keys(people).filter((k) => people[k].parent === id && !people[k].gone);
  const busy = (id: PersonId): boolean => !!people[id].live || kids(id).some(busy);
  const walk = (id: PersonId, depth: number) => {
    const ks = kids(id);
    ks.forEach((k, i) => {
      out.push({ id: k, depth, last: i === ks.length - 1, on: busy(k), trunkIn: ks.slice(i).some(busy), trunkOut: ks.slice(i + 1).some(busy) });
      walk(k, depth + 1);
    });
  };
  out.push({ id: 'owner', depth: 0, last: true, on: true, trunkIn: false, trunkOut: false });
  walk('owner', 1);
  return out;
}

export default function Team() {
  // "Meet your team" on the Get started card is done by coming here.
  const { setupStep } = useActions();
  const unmet = useSel((s) => !!s.st?.setup?.items.some((i) => i.id === 'team' && !i.done));
  useEffect(() => {
    if (unmet) setupStep('team');
  }, [unmet, setupStep]);
  const [view, setView] = useState<'Graph' | 'List'>('Graph');
  const insets = useSafeAreaInsets();
  const { over, down: _, ...onScroll } = useScrolled();
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <TopBar
        over={over}
        center={
          <View style={{ alignItems: 'center' }}>
            <Segmented options={['Graph', 'List'] as const} value={view} onChange={setView} style={{ width: 190, height: android ? 40 : 32 }} />
          </View>
        }
        actions={[{ icon: 'search', label: 'Search', onPress: () => router.push('/jump') }]}
      />
      <ScrollView {...onScroll} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: android ? insets.bottom + 16 : 40, paddingTop: 8 }}>
        {view === 'Graph' ? <Graph /> : <List />}
      </ScrollView>
    </View>
  );
}

function Graph() {
  const world = useWorld();
  const { people } = world;
  const nodes = tree(world);
  return (
    <Animated.View entering={FadeIn.duration(180)}>
      {nodes.map((n) => {
        const p = people[n.id];
        const x = 16 + n.depth * STEP;
        const px = 16 + (n.depth - 1) * STEP + AV / 2;
        const live = !!p.live;
        return (
          <Row key={n.id} style={{ height: ROW, justifyContent: 'center' }} onPress={() => { tap(); router.push(`/profile/${n.id}`); }}>
            {n.depth > 0 ? (
              <>
                {/* A rounded elbow into this person, then the trunk on top so it keeps its own colour. */}
                <View style={[st.elbow, { left: px, width: x - px - 5, height: ROW / 2 + 1, borderColor: n.on ? C.green : LINE }]} />
                <View style={[st.v, { left: px, top: 0, height: ROW / 2 - 8, backgroundColor: n.trunkIn ? C.green : LINE }]} />
                {n.last ? null : <View style={[st.v, { left: px, top: ROW / 2 - 8, height: ROW / 2 + 8, backgroundColor: n.trunkOut ? C.green : LINE }]} />}
              </>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: x, paddingRight: 16 }}>
              <Avatar id={n.id} size={AV} ring={live} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <T w="semibold" size={15.5} lh={20} color={live ? '#fff' : C.sub}>{p.name}</T>
                  {p.owner ? <Icon name="crown" size={12} color="#f0b232" /> : null}
                </View>
                {live ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Icon name={p.live!.icon} size={11} color={C.green} />
                    <Shimmer size={13} style={{ flex: 1 }}>{p.live!.step}</Shimmer>
                  </View>
                ) : (
                  <T size={13} lh={17} color={C.muted} numberOfLines={1}>{p.role}</T>
                )}
              </View>
            </View>
          </Row>
        );
      })}
    </Animated.View>
  );
}
const LINE = '#45464d';

function List() {
  const { agents, people } = useWorld();
  const atWork = agents.filter((a) => people[a]?.live);
  const standby = agents.filter((a) => people[a] && !people[a].live);
  const group = (ids: PersonId[]) => (
    <View style={st.group}>
      {ids.map((id, i) => {
        const p = people[id];
        return (
          <Row key={id} style={[st.lrow, i > 0 && st.rule]} onPress={() => { tap(); router.push(`/profile/${id}`); }}>
            <Avatar id={id} size={android ? 40 : 36} status={!!p.live} ringColor={android ? C.raised : C.surface} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T w={android ? 'medium' : 'semibold'} size={16} lh={android ? 24 : 20} color={android ? '#fff' : C.text}>{p.name}</T>
              {p.live ? <Shimmer size={android ? 14 : 13}>{`${p.live.step} · #${p.live.channel}`}</Shimmer> : <T size={android ? 14 : 13} lh={android ? 20 : 17} color={android ? '#b3b5bc' : C.muted} numberOfLines={1}>{p.role}</T>}
            </View>
            {android ? null : <Icon name="next" size={12} color={C.dim} weight="semibold" />}
          </Row>
        );
      })}
    </View>
  );
  return (
    <Animated.View entering={FadeIn.duration(180)}>
      <Section>{`At work · ${atWork.length}`}</Section>
      {atWork.length ? group(atWork) : <T size={14} lh={19} color={C.muted} style={{ paddingHorizontal: 20 }}>Nobody is working right now.</T>}
      <Section style={{ paddingTop: 22 }}>{`Standby · ${standby.length}`}</Section>
      {group(standby)}
    </Animated.View>
  );
}

const st = StyleSheet.create({
  v: { position: 'absolute', width: 2, borderRadius: 1 },
  elbow: { position: 'absolute', top: 0, borderLeftWidth: 2, borderBottomWidth: 2, borderBottomLeftRadius: 10 },
  group: { marginHorizontal: 16, borderRadius: 14, backgroundColor: C.surface, overflow: 'hidden', ...TILES.group },
  lrow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: android ? 72 : 58, paddingHorizontal: 14, ...TILES.row },
  rule: android ? {} : { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
});
