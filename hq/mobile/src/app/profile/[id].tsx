import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Avatar, Icon, Row, Shimmer, T, Tag, tap } from '@/components/ui';
import { company, liveLogFor, people, type PersonId } from '@/data';
import { C } from '@/theme';

// Works-with, from who wakes and messages whom (the web counts this from the edge log).
const WORKS_WITH: Partial<Record<PersonId, PersonId[]>> = {
  manager: ['ceo', 'owner'],
  ceo: ['manager', 'backend', 'frontend', 'designer'],
  backend: ['ceo', 'frontend', 'qa'],
  frontend: ['designer', 'backend', 'ceo'],
  designer: ['frontend', 'ceo'],
  devops: ['qa', 'ceo'],
  qa: ['devops', 'backend'],
};

// The web's profile popout as an iOS sheet: half height first, drag up for the rest.
export default function Profile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const who = (id in people ? id : 'backend') as PersonId;
  const p = people[who];
  const log = liveLogFor(who);
  const go = (href: string) => {
    tap();
    router.back();
    setTimeout(() => router.push(href as never), 250);
  };
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 40 }}>
      <View style={[st.banner, { backgroundColor: p.color }]} />
      <View style={{ paddingHorizontal: 20, marginTop: -40 }}>
        <View style={st.avWrap}>
          <Avatar id={who} size={80} status={!!p.live} ringColor={C.surface} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
          <T w="heavy" size={22} lh={28} color="#fff">{p.name}</T>
          {p.owner ? <Icon name="crown.fill" size={14} color="#f0b232" /> : <Tag>AGENT</Tag>}
        </View>
        <T size={15} lh={21} color={C.sub} style={{ marginTop: 2 }}>{p.owner ? `Owner · ${company}` : p.about}</T>
        {p.live ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
            <Icon name="apple.terminal" size={12} color={C.green} />
            <Shimmer size={14} style={{ flex: 1 }}>{`Working in #${p.live.channel} since ${p.live.since}`}</Shimmer>
          </View>
        ) : null}

        {p.owner ? null : (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
            <Pressable style={[st.btn, { backgroundColor: C.accent }]} onPress={() => go(`/dm/${who}`)}>
              <Icon name="bubble.left.fill" size={15} color={C.ink} />
              <T w="bold" size={15} lh={20} color={C.ink}>Message</T>
            </Pressable>
            {log ? (
              <Pressable style={[st.btn, { backgroundColor: C.raised }]} onPress={() => go(`/worklog/${log.id}`)}>
                <Icon name="text.bubble" size={15} color={C.text} />
                <T w="bold" size={15} lh={20} color={C.text}>Watch work log</T>
              </Pressable>
            ) : null}
          </View>
        )}

        {p.owner ? null : (
          <>
            <View style={st.card}>
              <Fact label="Model" value={p.model ?? '—'} />
              <Fact label="Reports to" value={p.parent ? people[p.parent].name : '—'} rule />
            </View>
            <T w="bold" size={12} lh={16} color={C.muted} style={{ marginTop: 22, marginBottom: 8, letterSpacing: 0.3 }}>WORKS WITH</T>
            <View style={[st.card, { marginTop: 0 }]}>
              {(WORKS_WITH[who] ?? []).map((w, i) => (
                <Row key={w} style={[st.fact, i > 0 && st.rule]} onPress={() => go(`/profile/${w}`)}>
                  <Avatar id={w} size={28} />
                  <T w="medium" size={16} lh={21} color={C.text} style={{ flex: 1 }}>{people[w].name}</T>
                  <Icon name="chevron.right" size={12} color={C.dim} weight="semibold" />
                </Row>
              ))}
            </View>
          </>
        )}
      </View>
    </ScrollView>
  );
}

function Fact({ label, value, rule }: { label: string; value: string; rule?: boolean }) {
  return (
    <View style={[st.fact, rule && st.rule]}>
      <T size={16} lh={21} color={C.muted} style={{ flex: 1 }}>{label}</T>
      <T w="medium" size={16} lh={21} color={C.text}>{value}</T>
    </View>
  );
}

const st = StyleSheet.create({
  banner: { height: 84 },
  avWrap: { alignSelf: 'flex-start', padding: 5, borderRadius: 50, backgroundColor: C.surface },
  btn: { flex: 1, height: 44, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  card: { marginTop: 18, borderRadius: 14, backgroundColor: C.base, overflow: 'hidden' },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 14 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
});
