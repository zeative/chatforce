import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { confirm } from '@/ask';
import { NoEnvironment } from '@/components/environment';
import { Toggle } from '@/components/toggle';
import { Avatar, Icon, Press, Section, T, tap } from '@/components/ui';
import { VersionRow } from '@/components/version';
import { PRIVACY } from '@/links';
import { android } from '@/platform';
import { useStore } from '@/store';
import { C, TILES, Z } from '@/theme';

// Who you are in the open environment, and what belongs to this phone.
export default function You() {
  const insets = useSafeAreaInsets();
  const { settings, setSetting, signOut, world, mode, envs } = useStore();
  const { company, asks } = world;
  const none = mode === 'none';
  const here = envs.find((e) => e.here);
  const me = world.people.owner;
  const working = new Set(world.running.map((r) => r.who)).size;
  const blocked = world.projects.reduce((n, id) => n + (world.channels[id]?.stats?.blocked ?? 0), 0);
  const toggle = (k: keyof typeof settings, label: string, first?: boolean) => (
    <View style={[st.item, !first && st.rule]}>
      <Name>{label}</Name>
      <Toggle value={settings[k]} onChange={(v) => setSetting(k, v)} label={label} />
    </View>
  );
  const place = mode === 'demo' ? 'Demo' : here ? here.name : null;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.base }} contentInsetAdjustmentBehavior="never" contentContainerStyle={{ paddingTop: insets.top + 4, paddingBottom: android ? 24 : insets.bottom + 90 }}>
      <View style={st.top}>
        <T w="semibold" size={18} lh={24} color={C.text} style={{ flex: 1 }} accessibilityRole="header">You</T>
        {none ? null : (
          <Press round onPress={() => { tap(); router.push('/settings'); }} accessibilityRole="button" accessibilityLabel="Settings" style={st.icon} down={0.6}>
            <Icon name="gear" size={android ? 24 : 19} color={C.muted} />
          </Press>
        )}
      </View>
      {none ? (
        <NoEnvironment />
      ) : (
        <>
          <Press onPress={() => { tap(); router.push('/avatar'); }} accessibilityRole="button" accessibilityLabel="Edit avatar" style={st.me} down={0.7}>
            <Avatar id="owner" size={56} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T w="semibold" size={17} lh={24} color={C.text} numberOfLines={1}>{me.name}</T>
              <T size={14} lh={20} color={C.muted} numberOfLines={1}>{company}</T>
            </View>
            <Icon name="edit" size={android ? 22 : 16} color={C.muted} style={{ marginRight: 8 }} />
          </Press>
          <View style={[st.group, st.stats]}>
            <Stat n={working} label="Working" to="/team" />
            <Stat n={world.projects.length} label="Projects" to="/overview" rule />
            <Stat n={blocked + asks.length} label="Need you" color={blocked + asks.length ? C.amber : undefined} to="/overview" rule />
          </View>

          <Section>{android ? 'Notify me when' : 'Notifications'}</Section>
          <View style={st.group}>
            {toggle('replies', 'Someone replies to me', true)}
            {toggle('blocked', 'A task is blocked')}
            {toggle('finished', 'An agent finishes')}
          </View>

          {/* The Lock Screen's Live Activity is an iPhone's. */}
          {android ? null : (
            <>
              <Section>Lock Screen</Section>
              <View style={st.group}>{toggle('liveActivity', 'Agents at work', true)}</View>
            </>
          )}
        </>
      )}

      {place ? (
        <>
          <Section>Connection</Section>
          <View style={st.group}>
            <Press style={st.item} down="rgba(255,255,255,0.05)" onPress={() => { tap(); router.push('/environments'); }} accessibilityRole="button">
              <Icon name="host" size={android ? 24 : 18} color={C.muted} />
              <Name>Environments</Name>
              <T size={14} lh={20} color={here?.state === 'offline' ? C.amber : C.muted} numberOfLines={1} style={{ flexShrink: 1 }}>{here?.state === 'offline' ? 'Offline' : place}</T>
              <Icon name="next" size={android ? 20 : 12} color={C.muted} weight="semibold" />
            </Press>
            {mode === 'live' && here ? (
              <Press
                style={[st.item, st.rule]} down="rgba(255,255,255,0.05)"
                onPress={async () => {
                  if (await confirm({ title: `Sign out of ${here.name}?`, ok: 'Sign out', danger: true })) signOut(here.id);
                }}
                accessibilityRole="button">
                <Icon name="signOut" size={android ? 24 : 18} color={C.red} />
                <Name color={C.red}>Sign out</Name>
              </Press>
            ) : null}
          </View>
        </>
      ) : null}

      <Section>About</Section>
      <View style={st.group}>
        <VersionRow />
        <Press style={[st.item, st.rule]} down="rgba(255,255,255,0.05)" onPress={() => { tap(); WebBrowser.openBrowserAsync(PRIVACY); }} accessibilityRole="link">
          <Icon name="privacy" size={android ? 24 : 18} color={C.muted} />
          <Name>Privacy policy</Name>
          <Icon name="outside" size={android ? 20 : 12} color={C.muted} weight="semibold" />
        </Press>
      </View>
    </ScrollView>
  );
}

const Name = ({ children, color = C.text }: { children: string; color?: string }) => <T w="medium" size={Z.name.size} lh={Z.name.lh} color={color} style={{ flex: 1 }}>{children}</T>;

// The company at a glance; each number opens the page behind it.
function Stat({ n, label, color = C.text, to, rule }: { n: number; label: string; color?: string; to: '/team' | '/overview'; rule?: boolean }) {
  return (
    <Press onPress={() => { tap(); router.push(to); }} accessibilityRole="button" accessibilityLabel={`${n} ${label}`} style={[st.stat, rule && st.statRule]} down="rgba(255,255,255,0.05)">
      <T w="semibold" size={18} lh={24} color={color} style={{ fontVariant: ['tabular-nums'] }}>{String(n)}</T>
      <T size={13} lh={18} color={C.muted}>{label}</T>
    </Press>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingLeft: 16, paddingRight: 6 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  me: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 8 },
  group: { marginHorizontal: 16, ...TILES.group },
  stats: { flexDirection: 'row', marginTop: 12 },
  stat: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 64, paddingVertical: 10, ...(android ? { backgroundColor: C.surface } : {}) },
  statRule: android ? {} : { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: C.edge },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: android ? 56 : 50, paddingHorizontal: 16, ...(android ? { paddingVertical: 6 } : {}), ...TILES.row },
  rule: android ? {} : { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.edge },
});
