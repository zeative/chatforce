import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Cards, Note, Toast } from '@/components/settings';
import { useSettings } from '@/hq/settings';
import { C } from '@/theme';

// One section's page. Long lists (secrets, skills) get a search bar that filters their rows.
export default function SettingsSection() {
  const insets = useSafeAreaInsets();
  const { id, q: from } = useLocalSearchParams<{ id: string; q?: string }>();
  const { data, error } = useSettings();
  const [q, setQ] = useState(from || '');
  const meta = data?.nav.flatMap((g) => g.items).find((x) => x.id === id);
  const cards = data?.sections[id] || [];
  const searchable = cards.some((c) => c.search) || !!from;
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <Stack.Screen
        options={{
          title: meta?.title || 'Settings',
          headerSearchBarOptions: searchable ? { placeholder: `Search ${meta?.title?.toLowerCase() || 'here'}`, hideWhenScrolling: false, onChangeText: (e) => setQ(e.nativeEvent.text), onCancelButtonPress: () => setQ('') } : undefined,
        }}
      />
      <KeyboardAwareScrollView contentInsetAdjustmentBehavior="automatic" keyboardDismissMode="interactive" bottomOffset={24} contentContainerStyle={{ paddingTop: 8, paddingBottom: insets.bottom + 90 }}>
        {!data ? error ? <Note warn text={`Settings didn't load: ${error}`} /> : <ActivityIndicator style={{ marginTop: 40 }} color={C.muted} /> : <Cards cards={cards} sid={id} q={q} />}
      </KeyboardAwareScrollView>
      <Toast />
    </View>
  );
}
