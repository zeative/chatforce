import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Note, rowText, st, SYMBOL, Toast } from '@/components/settings';
import { Icon, T, tap } from '@/components/ui';
import { useSettings } from '@/hq/settings';
import { useActions, useSel } from '@/store';
import { C } from '@/theme';

// The sections, grouped like the web's sidebar. Appearance, Chat, Notifications and Keybindings belong to the web
// browser; on iPhone your notification choices sit on the You tab.
export default function SettingsHome() {
  const insets = useSafeAreaInsets();
  const live = useSel((s) => s.mode === 'live');
  const { signOut } = useActions();
  const { data, error } = useSettings();
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const header = (
    <Stack.Screen
      options={{
        title: 'Settings',
        headerLargeTitle: true,
        headerRight: () => (
          <Pressable hitSlop={10} onPress={() => router.back()} accessibilityRole="button">
            <T w="bold" size={17} lh={22} color={C.accent}>Done</T>
          </Pressable>
        ),
        headerSearchBarOptions: live ? { placeholder: 'Search settings', hideWhenScrolling: false, onChangeText: (e) => setQ(e.nativeEvent.text), onCancelButtonPress: () => setQ('') } : undefined,
      }}
    />
  );

  if (!live)
    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ flex: 1, backgroundColor: C.base }}>
        {header}
        <Note text="Settings change a real HQ: its agents, their accounts and keys, voices and servers. Connect yours to see them here." />
        <View style={[st.group, { marginTop: 16 }]}>
          <Pressable style={({ pressed }) => [st.row, pressed && { backgroundColor: 'rgba(255,255,255,0.05)' }]} onPress={() => (tap(), router.back(), signOut())}>
            <Icon name="link" size={18} color={C.accent} />
            <T size={16} lh={21} color={C.text} style={{ flex: 1 }}>Connect your HQ</T>
            <Icon name="chevron.right" size={12} color={C.dim} weight="semibold" />
          </Pressable>
        </View>
      </ScrollView>
    );

  const groups = (data?.nav || [])
    .map((g) => ({
      ...g,
      items: g.items.filter((it) => {
        if (it.local) return false;
        if (!query) return true;
        const cards = data?.sections[it.id] || [];
        return it.title.toLowerCase().includes(query) || cards.some((c) => (c.title || '').toLowerCase().includes(query) || (c.rows || []).some((r) => rowText(r).includes(query)));
      }),
    }))
    .filter((g) => g.items.length);
  const pending = data?.jobs.pending.length || 0;

  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      {header}
      <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        {!data ? (
          error ? <Note warn text={`Settings didn't load: ${error}`} /> : <ActivityIndicator style={{ marginTop: 40 }} color={C.muted} />
        ) : (
          <>
            {!data.agent.connected && !query ? <Note warn text="The agent server isn't reporting. Changes to the agents wait until it's back; HQ's own settings still save." /> : null}
            {groups.map((g, gi) => (
              <View key={g.heading} style={{ marginTop: gi || !data.agent.connected ? 26 : 8 }}>
                {g.hidden ? null : (
                  <View style={st.head}>
                    <T w="bold" size={12} lh={16} color={C.muted} style={{ letterSpacing: 0.3 }}>{g.heading.toUpperCase()}</T>
                  </View>
                )}
                <View style={st.group}>
                  {g.items.map((it, i) => (
                    <Pressable
                      key={it.id}
                      onPress={() => (tap(), router.push({ pathname: '/settings/[id]', params: query ? { id: it.id, q: query } : { id: it.id } }))}
                      style={({ pressed }) => [st.row, i > 0 && st.rule, pressed && { backgroundColor: 'rgba(255,255,255,0.05)' }]}>
                      <View style={[st.tile, s.tile]}>
                        <Icon name={SYMBOL[it.icon] ?? 'circle'} size={16} color="#fff" />
                      </View>
                      <T size={16} lh={21} color={C.text} style={{ flex: 1 }}>{it.title}</T>
                      {it.id === 'maintenance' && pending ? (
                        <View style={s.count}>
                          <T w="bold" size={12} lh={16} color={C.ink}>{String(pending)}</T>
                        </View>
                      ) : null}
                      <Icon name="chevron.right" size={12} color={C.dim} weight="semibold" />
                    </Pressable>
                  ))}
                </View>
              </View>
            ))}
            {query && !groups.length ? <T size={15} color={C.muted} style={{ textAlign: 'center', marginTop: 40 }}>Nothing matches. Try another word.</T> : null}
          </>
        )}
      </ScrollView>
      <Toast />
    </View>
  );
}

const s = StyleSheet.create({
  tile: { backgroundColor: '#45464d' },
  count: { minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
});
