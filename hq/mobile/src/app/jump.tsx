import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Search } from '@/components/settings';
import { TopBar } from '@/components/topbar';
import { Avatar, Icon, Press, Row, Shimmer, T, tap } from '@/components/ui';
import type { ChannelId, PersonId } from '@/data';
import { chatHref } from '@/hq/map';
import { android } from '@/platform';
import { useWorld } from '@/store';
import { C, F } from '@/theme';

type Hit = { kind: 'channel'; id: ChannelId } | { kind: 'person'; id: PersonId };

// The web's search: any project or person by name. With an @ it's people only.
export default function Jump() {
  const { q: from } = useLocalSearchParams<{ q?: string }>();
  const { agents, channels, people, projects } = useWorld();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const onlyPeople = from === '@' || q.startsWith('@');
  const term = q.replace(/^[#@]/, '').trim().toLowerCase();
  const known = agents.filter((a) => people[a]);
  const hits: Hit[] = term
    ? [
        // Open projects before closed ones.
        ...(onlyPeople ? [] : Object.values(channels).filter((c) => c.kind !== 'commands' && (c.id.includes(term) || c.name.toLowerCase().includes(term))).sort((a, b) => Number(a.status === 'closed') - Number(b.status === 'closed')).slice(0, 30).map((c) => ({ kind: 'channel' as const, id: c.id }))),
        ...known.filter((a) => people[a].name.toLowerCase().includes(term) || a.includes(term)).map((id) => ({ kind: 'person' as const, id })),
      ]
    : [...(onlyPeople ? [] : [...projects, 'team-activity'].map((id) => ({ kind: 'channel' as const, id }))), ...known.map((id) => ({ kind: 'person' as const, id }))];
  const open = (h: Hit) => {
    tap();
    router.back();
    setTimeout(() => router.push((h.kind === 'channel' ? `/channel/${h.id}` : chatHref(h.id, channels)) as `/dm/${string}`), 260);
  };
  const placeholder = from === '@' ? 'New message' : 'Search';
  return (
    <View style={{ flex: 1, paddingTop: android ? 0 : 14 }}>
      {android ? <TopBar center={<Search value={q} onChange={setQ} placeholder={placeholder} inBar autoFocus onSubmit={() => hits[0] && open(hits[0])} />} /> : (
        <View style={st.top}>
          <View style={st.field}>
            <Icon name="search" size={16} color={C.muted} />
            <TextInput
              autoFocus
              value={q}
              onChangeText={setQ}
              placeholder={placeholder}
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
          <Press hitSlop={10} onPress={() => router.back()} accessibilityRole="button">
            <T w="medium" size={16} color={C.text}>Cancel</T>
          </Press>
        </View>
      )}
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: 4, paddingBottom: insets.bottom + (android ? 16 : 40) }}>
        {hits.map((h) => {
          const at = h.kind === 'channel' ? channels[h.id] : null;
          const shut = at?.status && at.status !== 'active' ? 'Closed' : null;
          return (
            <Row key={`${h.kind}:${h.id}`} style={st.row} onPress={() => open(h)} accessibilityRole="button">
              {at ? (
                <View style={st.lead}>
                  <Icon name={at.kind === 'project' ? 'folder' : 'message'} size={android ? 22 : 17} color={C.muted} />
                </View>
              ) : (
                <Avatar id={h.id} size={28} />
              )}
              <T w="medium" size={16} lh={22} color={shut ? C.muted : C.text} numberOfLines={1} style={{ flex: 1 }}>{at ? at.name : people[h.id].name}</T>
              {shut ? <T size={13} lh={18} color={C.muted}>{shut}</T> : null}
              {!at && people[h.id].live ? <Shimmer size={13}>Working</Shimmer> : null}
            </Row>
          );
        })}
        {hits.length ? null : <T size={14} lh={20} color={C.muted} style={{ padding: 16 }}>Nothing matches</T>}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingBottom: 8 },
  field: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 42, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: C.edge, backgroundColor: C.surface },
  input: { flex: 1, color: C.text, fontSize: 16, fontFamily: F.regular },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 16 },
  lead: { width: 28, alignItems: 'center' },
});
