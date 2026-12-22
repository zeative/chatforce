import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Dots } from '@/components/dots';
import { Avatar, hasLogo, Icon, Logo, Press, Row, Shimmer, T, Tag, tap } from '@/components/ui';
import type { PersonId, World } from '@/data';
import { android } from '@/platform';
import { personOf, useWorld } from '@/store';
import { C } from '@/theme';

// Works-with: who they wake and message most, both ways (the web counts it from the edge log).
function worksWith({ links, people }: World, who: PersonId) {
  const n = new Map<PersonId, number>();
  for (const l of links) {
    const other = l.from === who ? l.to : l.to === who ? l.from : null;
    if (other && other !== who && people[other] && !people[other].gone) n.set(other, (n.get(other) ?? 0) + l.n);
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k);
}

// The web's profile popout as a sheet: half height first, drag up for the rest.
export default function Profile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const world = useWorld();
  const { company, people } = world;
  const p = personOf(id, world);
  const who = p.id;
  const log = p.live?.log;
  const canChat = !world.live || world.agents.includes(who);
  const mates = worksWith(world, who);
  const insets = useSafeAreaInsets();
  const go = (href: string) => {
    tap();
    router.back();
    setTimeout(() => router.push(href as never), 250);
  };
  return (
    <ScrollView nestedScrollEnabled style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: android ? insets.bottom + 24 : 40 }}>
      <View style={[st.banner, { backgroundColor: p.color }]}>
        {android ? (
          <>
            <Dots color="rgba(0,0,0,0.16)" />
            <View style={st.grip} />
          </>
        ) : null}
      </View>
      <View style={{ paddingHorizontal: 20, marginTop: -40 }}>
        <View style={st.avWrap}>
          <Avatar id={who} size={80} status={!!p.live} ringColor={C.surface} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
          <T w="heavy" size={22} lh={28} color="#fff">{p.name}</T>
          {p.owner ? <Icon name="crown" size={14} color="#f0b232" /> : <Tag>AGENT</Tag>}
        </View>
        <T size={15} lh={21} color={C.sub} style={{ marginTop: 2 }}>{p.owner ? `Owner · ${company}` : p.about}</T>
        {p.live ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
            <Icon name={p.live.icon} size={12} color={C.green} />
            <Shimmer size={14} style={{ flex: 1 }}>{`${p.live.step} · #${p.live.channel}${p.live.since ? ` since ${p.live.since}` : ''}`}</Shimmer>
          </View>
        ) : null}

        {p.owner || p.gone ? null : (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
            {canChat ? (
              <Press style={[st.btn, { backgroundColor: C.accent }]} onPress={() => go(`/dm/${who}`)}>
                <Icon name="chat" size={15} color={C.ink} />
                <T w="bold" size={15} lh={20} color={C.ink}>Message</T>
              </Press>
            ) : null}
            {log ? (
              <Press style={[st.btn, { backgroundColor: C.raised }]} onPress={() => go(`/worklog/${log}`)}>
                <Icon name="logs" size={15} color={C.text} />
                <T w="bold" size={15} lh={20} color={C.text}>Watch work log</T>
              </Press>
            ) : null}
          </View>
        )}

        {p.owner ? null : (
          <>
            <View style={st.card}>
              <Fact label="Model" value={p.model ?? 'Default'} logo={hasLogo(p.modelLogo) ? p.modelLogo : /opus|sonnet|haiku|fable|claude/i.test(p.model ?? '') ? 'claude' : undefined} />
              <Fact label="Reports to" value={p.parent ? (people[p.parent]?.name ?? '—') : '—'} rule />
            </View>
            {mates.length ? <T w={android ? 'semibold' : 'bold'} size={android ? 14 : 12} lh={android ? 20 : 16} color={android ? '#b3b5bc' : C.muted} style={{ marginTop: 22, marginBottom: 8, letterSpacing: android ? 0 : 0.3 }}>{android ? 'Works with' : 'WORKS WITH'}</T> : null}
            <View style={[st.card, { marginTop: 0 }]}>
              {mates.map((w, i) => (
                <Row key={w} style={[st.fact, i > 0 && st.rule]} onPress={() => go(`/profile/${w}`)}>
                  <Avatar id={w} size={28} />
                  <T w="medium" size={16} lh={21} color={C.text} style={{ flex: 1 }}>{people[w].name}</T>
                  {android ? null : <Icon name="next" size={12} color={C.dim} weight="semibold" />}
                </Row>
              ))}
            </View>
          </>
        )}
      </View>
    </ScrollView>
  );
}

function Fact({ label, value, rule, logo }: { label: string; value: string; rule?: boolean; logo?: string }) {
  return (
    <View style={[st.fact, rule && st.rule]}>
      <T size={16} lh={21} color={android ? '#b3b5bc' : C.muted} style={{ flex: 1 }}>{label}</T>
      {logo ? <Logo name={logo} size={17} /> : null}
      <T w="medium" size={16} lh={21} color={C.text}>{value}</T>
    </View>
  );
}

const st = StyleSheet.create({
  banner: { height: 84 },
  avWrap: { alignSelf: 'flex-start', padding: 5, borderRadius: 50, backgroundColor: C.surface },
  grip: { position: 'absolute', top: 12, alignSelf: 'center', width: 32, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.6)' },
  btn: { flex: 1, minHeight: 44, borderRadius: android ? 22 : 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  card: { marginTop: 18, borderRadius: android ? 16 : 14, backgroundColor: android ? 'transparent' : C.base, overflow: 'hidden', gap: android ? 2 : 0 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: android ? 56 : 48, paddingHorizontal: android ? 16 : 14, ...(android ? { backgroundColor: C.raised, borderRadius: 4 } : {}) },
  rule: android ? {} : { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
});
