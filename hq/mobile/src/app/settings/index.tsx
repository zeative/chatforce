import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Chevron, Empty, Heading, Note, Page, rowText, Rule, S, Search, st, Wait } from '@/components/settings';
import { Icon, Press, T, tap } from '@/components/ui';
import { useSettings } from '@/hq/settings';
import { iconOf } from '@/icons';
import { android } from '@/platform';
import { isUnreadNotif, useActions, useSel } from '@/store';
import { C, Z } from '@/theme';

// The sections, grouped like the web's sidebar. Appearance, Chat, Notifications and Keybindings belong to the web
// browser; on the phone your notification choices sit on the You tab.
export default function SettingsHome() {
  const demo = useSel((s) => s.mode === 'demo');
  const unread = useSel((s) => s.world.notifications.filter((n) => isUnreadNotif(s, n)).length);
  const { signOut } = useActions();
  const { data, error } = useSettings();
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();

  const groups = (data?.nav || [])
    .map((g) => ({
      ...g,
      items: g.items.filter((it) => {
        if (it.local || it.only === 'web') return false;
        if (!query) return true;
        const cards = data?.sections[it.id] || [];
        return it.title.toLowerCase().includes(query) || cards.some((c) => (c.title || '').toLowerCase().includes(query) || (c.rows || []).some((r) => rowText(r).includes(query)));
      }),
    }))
    .filter((g) => g.items.length);
  const pending = data?.jobs.pending.length || 0;

  return (
    <Page title="Settings" kind={android ? 'page' : 'first'} badge={unread} bottom={40}>
      {demo ? (
        <View style={[st.group, { marginBottom: android ? 12 : 24 }]}>
          <NavRow icon="link" title="Connect your server" first onPress={() => (router.back(), signOut())} />
        </View>
      ) : null}
      {!data ? (
        error ? <Note warn text={`Settings didn't load: ${error}`} /> : <Wait />
      ) : (
        <>
          <Search value={q} onChange={setQ} placeholder={android ? 'Search settings' : 'Search'} />
          <View style={{ gap: android ? 0 : 24 }}>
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
            {query && !groups.length ? <Empty /> : null}
          </View>
        </>
      )}
    </Page>
  );
}

function NavRow({ icon, title, first, count, onPress }: { icon: string; title: string; first: boolean; count?: number; onPress: () => void }) {
  return (
    <Press onPress={() => (tap(), onPress())} accessibilityRole="button" style={[st.row, { gap: 16 }]} down={S.press}>
      {first ? null : <Rule left={56} />}
      <View style={st.lead}>
        <Icon name={iconOf(icon)} size={android ? 24 : 22} color="#fff" />
      </View>
      <T w="medium" size={Z.name.size} lh={Z.name.lh} color="#fff" style={{ flex: 1 }}>{title}</T>
      {count ? (
        <View style={s.count}>
          <T w="bold" size={12} lh={16} color={C.ink}>{String(count)}</T>
        </View>
      ) : null}
      <Chevron />
    </Press>
  );
}

const s = StyleSheet.create({
  count: { minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
});
