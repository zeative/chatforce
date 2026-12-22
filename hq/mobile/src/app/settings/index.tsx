import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Header, Heading, Note, rowText, Rule, S, Search, st, SYMBOL, Toast } from '@/components/settings';
import { Icon, T, tap } from '@/components/ui';
import { useSettings } from '@/hq/settings';
import { isUnreadNotif, useActions, useSel } from '@/store';
import { C } from '@/theme';

// The sections, grouped like the web's sidebar. Appearance, Chat, Notifications and Keybindings belong to the web
// browser; on iPhone your notification choices sit on the You tab.
export default function SettingsHome() {
  const insets = useSafeAreaInsets();
  const live = useSel((s) => s.mode === 'live');
  const unread = useSel((s) => s.world.notifications.filter((n) => isUnreadNotif(s, n)).length);
  const { signOut } = useActions();
  const { data, error } = useSettings();
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();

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
    <View style={{ flex: 1, backgroundColor: S.sheet }}>
      <Header title="Settings" badge={unread} />
      <ScrollView indicatorStyle="white" keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: 14, paddingBottom: insets.bottom + 40 }}>
        {!live ? (
          <View style={st.group}>
            <NavRow icon="plug" title="Connect your HQ" first onPress={() => (router.back(), signOut())} />
          </View>
        ) : !data ? (
          error ? <Note warn text={`Settings didn't load: ${error}`} /> : <ActivityIndicator style={{ marginTop: 40 }} color={S.muted} />
        ) : (
          <>
            <Search value={q} onChange={setQ} />
            <View style={{ gap: 24 }}>
              {!data.agent.connected && !query ? <Note warn text="Agent server isn't connected" /> : null}
              {groups.map((g) => (
                <View key={g.heading}>
                  <View style={st.head}>
                    <Heading>{g.heading}</Heading>
                  </View>
                  <View style={st.group}>
                    {g.items.map((it, i) => (
                      <NavRow
                        key={it.id}
                        icon={it.icon}
                        title={it.title}
                        first={i === 0}
                        count={it.id === 'maintenance' ? pending : 0}
                        onPress={() => router.push({ pathname: '/settings/[id]', params: query && !it.title.toLowerCase().includes(query) ? { id: it.id, q: query } : { id: it.id } })}
                      />
                    ))}
                  </View>
                </View>
              ))}
              {query && !groups.length ? <T size={15} color={S.muted} style={{ textAlign: 'center', marginTop: 24 }}>Nothing matches. Try another word.</T> : null}
            </View>
          </>
        )}
      </ScrollView>
      <Toast />
    </View>
  );
}

function NavRow({ icon, title, first, count, onPress }: { icon: string; title: string; first: boolean; count?: number; onPress: () => void }) {
  return (
    <Pressable onPress={() => (tap(), onPress())} accessibilityRole="button" style={({ pressed }) => [st.row, { gap: 16 }, pressed && { backgroundColor: S.press }]}>
      {first ? null : <Rule left={56} />}
      <View style={st.lead}>
        <Icon name={SYMBOL[icon] ?? 'circle.fill'} size={22} color="#fff" />
      </View>
      <T w="medium" size={15} lh={20} color="#fff" style={{ flex: 1 }}>{title}</T>
      {count ? (
        <View style={s.count}>
          <T w="bold" size={12} lh={16} color={C.ink}>{String(count)}</T>
        </View>
      ) : null}
      <Icon name="chevron.right" size={14} color={S.head} weight="semibold" />
    </Pressable>
  );
}

const s = StyleSheet.create({
  count: { minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
});
