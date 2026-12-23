import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Icon, Press, T, tap } from '@/components/ui';
import type { SetupItem } from '@/hq/map';
import { android } from '@/platform';
import { useActions, useSel } from '@/store';
import { C } from '@/theme';

// What a new server still needs, as the server sends it. A finished step keeps its place and steps back; the card
// leaves by itself when everything required is done, or with its ✕.
export function GetStarted() {
  const items = useSel((s) => (s.mode === 'live' ? s.st?.setup?.items : undefined));
  const { setupStep } = useActions();
  if (!items?.length) return null;
  // A step is a place in the app or a settings page. Connecting a phone happens on the web, and this phone just did.
  const open = (i: SetupItem) => {
    tap();
    if (i.to === 'team') router.push('/team');
    else if (i.to === 'commands') router.push('/channel/commands');
    else router.push({ pathname: '/settings/[id]', params: { id: i.to } });
  };
  return (
    <View style={st.card}>
      <View style={st.head}>
        <T w="bold" size={android ? 18 : 17} lh={24} color="#fff" style={{ flex: 1 }} accessibilityRole="header">Get started</T>
        <Press round onPress={() => (tap(), setupStep(null))} accessibilityRole="button" accessibilityLabel="Dismiss" style={st.x} down={0.6}>
          <Icon name="close" size={android ? 24 : 14} color={android ? '#b3b5bc' : C.muted} weight="semibold" />
        </Press>
      </View>
      {items.map((x) => {
        const here = x.to !== 'phone';
        const i = here ? x : { ...x, done: true };
        return (
          <Press key={i.id} disabled={!here} onPress={() => open(i)} accessibilityRole="button" accessibilityLabel={`${i.label}${i.done ? ', done' : i.optional ? ', optional' : ''}`} style={st.row} down="rgba(255,255,255,0.05)">
            <Icon name={i.done ? 'ok' : 'todo'} size={android ? 24 : 20} color={i.done ? '#5fd08d' : android ? '#b3b5bc' : C.dim} />
            <T w="medium" size={android ? 16 : 15.5} lh={android ? 24 : 20} color={i.done ? '#b3b5bc' : '#fff'} style={{ flex: 1 }}>{i.label}</T>
            {i.optional && !i.done ? <T size={14} lh={20} color="#b3b5bc">Optional</T> : null}
            {here && !i.done && !android ? <Icon name="next" size={12} color={C.dim} weight="semibold" /> : null}
          </Press>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  card: { marginHorizontal: 16, marginTop: 4, marginBottom: 8, paddingTop: 4, paddingBottom: 8, borderRadius: android ? 16 : 14, borderCurve: 'continuous', backgroundColor: C.raised, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', minHeight: android ? 52 : 46, paddingLeft: 16, paddingRight: 4 },
  x: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: android ? 16 : 12, minHeight: android ? 48 : 44, paddingHorizontal: 16, paddingVertical: 6 },
});
