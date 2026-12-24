import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Handle } from '@/components/handle';
import { Avatar, hasLogo, Icon, Logo, Press, Row, Section, Shimmer, T, tap } from '@/components/ui';
import type { PersonId, World } from '@/data';
import { chatHref } from '@/hq/map';
import { android } from '@/platform';
import { personOf, useWorld } from '@/store';
import { C, TILES } from '@/theme';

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
      <Handle />
      <View style={{ paddingHorizontal: 16, paddingTop: android ? 0 : 28 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Avatar id={who} size={56} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <T w="semibold" size={18} lh={24} color={C.text} accessibilityRole="header">{p.name}</T>
            <T size={14} lh={20} color={C.muted}>{p.owner ? company : p.role}</T>
          </View>
        </View>
        {p.live ? (
          <Row style={st.live} disabled={!log} onPress={() => log && go(`/worklog/${log}`)}>
            <Shimmer size={14} style={{ flex: 1 }}>{p.live.step}</Shimmer>
            {log ? <Icon name="next" size={android ? 18 : 11} color={C.muted} weight="semibold" /> : null}
          </Row>
        ) : null}

        {p.owner || p.gone ? null : (
          canChat ? (
            <Press style={st.btn} onPress={() => go(chatHref(who, world.channels))} onAccent down={0.7} accessibilityRole="button">
              <T w="semibold" size={15} lh={20} color={C.ink}>Message</T>
            </Press>
          ) : null
        )}

        {p.owner ? null : (
          <>
            <View style={st.card}>
              {p.about && p.about !== p.role ? <T size={14} lh={20} color={C.sub} style={st.about}>{p.about}</T> : null}
              <Fact label="Model" value={p.model ?? 'Default'} logo={hasLogo(p.modelLogo) ? p.modelLogo : /opus|sonnet|haiku|fable|claude/i.test(p.model ?? '') ? 'claude' : undefined} rule={p.about !== p.role} />
              <Fact label="Reports to" value={p.parent ? (people[p.parent]?.name ?? '—') : '—'} rule />
            </View>
            {mates.length ? <Section style={{ paddingHorizontal: 0 }}>Works with</Section> : null}
            <View style={mates.length ? st.mates : null}>
              {mates.map((w, i) => (
                <Row key={w} style={[st.fact, i > 0 && st.rule]} onPress={() => go(`/profile/${w}`)}>
                  <Avatar id={w} size={28} />
                  <T w="medium" size={15} lh={20} color={C.text} style={{ flex: 1 }}>{people[w].name}</T>
                  {android ? null : <Icon name="next" size={12} color={C.muted} weight="semibold" />}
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
      <T size={15} lh={20} color={C.muted} style={{ flex: 1 }}>{label}</T>
      {logo ? <Logo name={logo} size={17} /> : null}
      <T w="medium" size={15} lh={20} color={C.text}>{value}</T>
    </View>
  );
}

const st = StyleSheet.create({
  live: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, marginTop: 8 },
  btn: { minHeight: 44, marginTop: 14, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: C.accent },
  card: { marginTop: 16, ...TILES.group },
  mates: { ...TILES.group },
  about: { paddingHorizontal: 16, paddingVertical: 12, backgroundColor: C.surface },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 16, ...TILES.row },
  rule: android ? {} : { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.edge },
});
