import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Cards, Header, Note, S, Search, Toast } from '@/components/settings';
import { useSettings } from '@/hq/settings';

// One section's page. Long lists (secrets, skills) get a search field that filters their rows; coming from a search on
// the list, it starts with that word.
export default function SettingsSection() {
  const insets = useSafeAreaInsets();
  const { id, q: from } = useLocalSearchParams<{ id: string; q?: string }>();
  const { data, error } = useSettings();
  const [q, setQ] = useState(from || '');
  const meta = data?.nav.flatMap((g) => g.items).find((x) => x.id === id);
  const cards = data?.sections[id] || [];
  const searchable = cards.some((c) => c.search) || !!from;
  return (
    <View style={{ flex: 1, backgroundColor: S.sheet }}>
      <Header title={meta?.title || 'Settings'} back />
      <KeyboardAwareScrollView indicatorStyle="white" keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" bottomOffset={24} contentContainerStyle={{ paddingTop: 14, paddingBottom: insets.bottom + 90 }}>
        {data && searchable ? <Search value={q} onChange={setQ} placeholder={`Search ${meta?.title.toLowerCase() || 'here'}`} /> : null}
        {!data ? error ? <Note warn text={`Settings didn't load: ${error}`} /> : <ActivityIndicator style={{ marginTop: 40 }} color={S.muted} /> : <Cards cards={cards} sid={id} q={q} />}
      </KeyboardAwareScrollView>
      <Toast />
    </View>
  );
}
