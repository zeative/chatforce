import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Search } from '@/components/settings';
import { TopBar } from '@/components/topbar';
import { Avatar, Icon, Press, Row, Section, T, tap } from '@/components/ui';
import type { ChannelId, PersonId } from '@/data';
import { android } from '@/platform';
import { useWorld } from '@/store';
import { C } from '@/theme';

type Hit = { kind: 'channel'; id: ChannelId } | { kind: 'person'; id: PersonId };

// The web's quick switcher. # for channels only, @ for people only.
export default function Jump() {
  const { agents, channels, company, people, projects, dmOrder } = useWorld();
  // Before you type: where you'd most likely go next.
  const RECENT: Hit[] = [
    ...(channels.commands ? [{ kind: 'channel' as const, id: 'commands' }] : []),
    ...projects.slice(0, 2).map((id) => ({ kind: 'channel' as const, id })),
    ...[...dmOrder, ...agents.filter((a) => people[a]?.live)].filter((v, i, a) => a.indexOf(v) === i).slice(0, 2).map((id) => ({ kind: 'person' as const, id })),
    ...projects.slice(2, 3).map((id) => ({ kind: 'channel' as const, id })),
  ];
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const onlyCh = q.startsWith('#');
  const onlyPeople = q.startsWith('@');
  const term = q.replace(/^[#@]/, '').trim().toLowerCase();
  const hits: Hit[] = !q
    ? RECENT
    : [
        // Active channels before paused and closed ones.
        ...(onlyPeople ? [] : Object.values(channels).filter((c) => c.id.includes(term) || (c.title ?? '').toLowerCase().includes(term)).sort((a, b) => Number(a.status === 'closed') - Number(b.status === 'closed')).slice(0, 30).map((c) => ({ kind: 'channel' as const, id: c.id }))),
        ...(onlyCh ? [] : agents.filter((a) => people[a] && (people[a].name.toLowerCase().includes(term) || a.includes(term))).map((id) => ({ kind: 'person' as const, id }))),
      ];
  const open = (h: Hit) => {
    tap();
    router.back();
    setTimeout(() => router.push(h.kind === 'channel' ? `/channel/${h.id}` : `/dm/${h.id}`), 260);
  };
  return (
    <View style={{ flex: 1, paddingTop: android ? 0 : 14 }}>
      {android ? <TopBar center={<Search value={q} onChange={setQ} placeholder="Jump to" inBar autoFocus onSubmit={() => hits[0] && open(hits[0])} />} /> : (
      <>
      <View style={st.top}>
        <T w="heavy" size={20} lh={26} color="#fff" style={{ flex: 1 }}>{company}</T>
        <Press hitSlop={10} onPress={() => router.back()}>
          <T w="semibold" size={16} color={C.accent}>Done</T>
        </Press>
      </View>
      <View style={st.field}>
        <Icon name="search" size={17} color={C.muted} />
        <TextInput
          autoFocus
          value={q}
          onChangeText={setQ}
          placeholder="Where to? # channels, @ people"
          placeholderTextColor={C.muted}
          style={st.input}
          keyboardAppearance="dark"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          selectionColor={C.accent}
          onSubmitEditing={() => hits[0] && open(hits[0])}
        />
      </View>
      </>
      )}
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + (android ? 16 : 40) }}>
        <Section>{q ? 'Results' : 'Recent'}</Section>
        {hits.map((h) => (
          <Row key={`${h.kind}:${h.id}`} style={st.row} onPress={() => open(h)}>
            {h.kind === 'channel' ? (
              <View style={st.hash}>
                <Icon name="hash" size={18} color={C.icon} weight="semibold" />
              </View>
            ) : (
              <Avatar id={h.id} size={32} status={!!people[h.id].live} ringColor={android ? C.base : C.surface} />
            )}
            <View style={{ flex: 1 }}>
              <T w="semibold" size={16} lh={21} color={C.text}>{h.kind === 'channel' ? channels[h.id].name : people[h.id].name}</T>
              <T size={13} lh={17} color={C.muted}>
                {h.kind === 'channel'
                  ? `${channels[h.id].title ?? (h.id === 'commands' ? 'Your line to the Manager' : 'What the team did')}${channels[h.id].status && channels[h.id].status !== 'active' ? ` · ${channels[h.id].status}` : ''}`
                  : people[h.id].live
                    ? `Working in #${people[h.id].live!.channel}`
                    : people[h.id].role}
              </T>
            </View>
          </Row>
        ))}
        {q && !hits.length ? <T size={15} color={C.muted} style={{ padding: 20 }}>Nothing matches.</T> : null}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 12 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, marginHorizontal: 16, paddingHorizontal: 12, borderRadius: 12, backgroundColor: C.deep },
  input: { flex: 1, color: C.text, fontSize: 17, fontFamily: 'DMSans_400Regular' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: android ? 64 : 54, paddingHorizontal: android ? 16 : 20 },
  hash: { width: 32, height: 32, borderRadius: 16, backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center' },
});
