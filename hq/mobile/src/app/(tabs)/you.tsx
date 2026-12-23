import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { confirm } from '@/ask';
import { Dots } from '@/components/dots';
import { Toggle } from '@/components/toggle';
import { Avatar, Icon, Press, Section, T, tap } from '@/components/ui';
import { VersionRow } from '@/components/version';
import type { IconName } from '@/icons';
import { PRIVACY } from '@/links';
import { android } from '@/platform';
import { useStore } from '@/store';
import { C, TILES, Z } from '@/theme';

// Your profile with a banner in your avatar colour, like the popout on the web, and what belongs to this phone.
export default function You() {
  const insets = useSafeAreaInsets();
  const { settings, setSetting, signOut, world, offline } = useStore();
  const { company, server, live } = world;
  const me = world.people.owner;
  const working = world.agents.filter((a) => world.people[a]?.live).length;
  const blocked = world.projects.reduce((n, id) => n + (world.channels[id]?.stats?.blocked ?? 0), 0);
  const toggle = (k: keyof typeof settings, label: string, first?: boolean) => (
    <View style={[st.item, !first && st.rule]}>
      <Name>{label}</Name>
      <Toggle value={settings[k]} onChange={(v) => setSetting(k, v)} label={label} />
    </View>
  );
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.base }} contentInsetAdjustmentBehavior="never" contentContainerStyle={{ paddingBottom: android ? 24 : insets.bottom + 90 }}>
      <View style={[st.banner, { height: insets.top + (android ? 96 : 74), backgroundColor: me.color }]}>
        {android ? <Dots color="rgba(0,0,0,0.16)" /> : null}
        <Press style={[st.pencil, { top: insets.top + 12, right: android ? 56 : 60 }]} onPress={() => { tap(); router.push('/avatar'); }} accessibilityLabel="Edit avatar">
          <Icon name="edit" size={android ? 24 : 16} color="#fff" weight={android ? 'medium' : 'semibold'} />
        </Press>
        <Press style={[st.pencil, { top: insets.top + 12 }]} onPress={() => { tap(); router.push('/settings'); }} accessibilityLabel="Settings">
          <Icon name="gear" size={android ? 24 : 17} color="#fff" />
        </Press>
      </View>
      <View style={{ paddingHorizontal: 16, marginTop: -44 }}>
        <View style={st.avWrap}>
          <Avatar id="owner" size={88} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
          <T w="heavy" size={24} lh={30} color="#fff">{me.name}</T>
          <Icon name="crown" size={android ? 20 : 15} color="#f0b232" />
        </View>
        <T size={15} lh={20} color={C.muted}>{`Owner · ${company}`}</T>
      </View>

      <View style={[st.group, st.stats]}>
        <Stat n={working} label="Working" color={working ? C.green : undefined} to="/team" />
        <Stat n={world.projects.length} label="Projects" to="/overview" rule />
        <Stat n={blocked} label="Blocked" color={blocked ? C.redText : undefined} to="/overview" rule />
      </View>

      <Head>{android ? 'Notify me when' : 'Notifications'}</Head>
      <View style={st.group}>
        {toggle('replies', 'Someone replies to me', true)}
        {toggle('blocked', 'A task is blocked')}
        {toggle('finished', 'An agent finishes')}
      </View>

      {/* The Lock Screen's Live Activity is an iPhone's. */}
      {android ? null : (
        <>
          <Head>Lock Screen</Head>
          <View style={st.group}>{toggle('liveActivity', 'Agents at work', true)}</View>
        </>
      )}

      <Head>Server</Head>
      <View style={st.group}>
        {live ? (
          <Line
            icon="host"
            label={server}
            right={
              offline ? (
                <>
                  <Icon name="offline" size={12} color={C.amber} weight="bold" />
                  <T size={14} color={C.muted}>Offline</T>
                </>
              ) : (
                <>
                  {android ? null : <Icon name="check" size={12} color={C.green} weight="bold" />}
                  <T size={14} color={android ? '#5fd08d' : C.muted}>Connected</T>
                </>
              )
            }
          />
        ) : (
          <Press style={st.item} down="rgba(255,255,255,0.05)" onPress={() => { tap(); signOut(); }}>
            <Icon name="link" size={android ? 24 : 18} color={android ? '#fff' : C.accent} />
            <Name>Connect your server</Name>
            {android ? null : <Icon name="next" size={12} color={C.dim} weight="semibold" />}
          </Press>
        )}
        {live ? (
          <Press
            style={[st.item, st.rule]} down="rgba(255,255,255,0.05)"
            onPress={async () => {
              if (await confirm({ title: 'Sign out?', text: `You'll need the password for ${server} to come back.`, ok: 'Sign out', danger: true })) signOut();
            }}>
            <Icon name="signOut" size={android ? 24 : 18} color={C.redText} />
            <Name color={C.redText}>Sign out</Name>
          </Press>
        ) : null}
      </View>

      <Head>About</Head>
      <View style={st.group}>
        <VersionRow />
        <Press style={[st.item, st.rule]} down="rgba(255,255,255,0.05)" onPress={() => { tap(); WebBrowser.openBrowserAsync(PRIVACY); }} accessibilityRole="link">
          <Icon name="privacy" size={android ? 24 : 18} color={android ? '#fff' : C.icon} />
          <Name>Privacy policy</Name>
          <Icon name="outside" size={android ? 20 : 12} color={android ? '#b3b5bc' : C.dim} weight="semibold" />
        </Press>
      </View>
    </ScrollView>
  );
}

function Head({ children }: { children: string }) {
  if (android) return <Section>{children}</Section>;
  return <T w="medium" size={14} lh={19} color={C.muted} style={{ paddingHorizontal: 16, paddingTop: 24, paddingBottom: 10 }} accessibilityRole="header">{children}</T>;
}

const Name = ({ children, color }: { children: string; color?: string }) => (android ? <T w="medium" size={Z.name.size} lh={Z.name.lh} color={color ?? '#fff'} style={{ flex: 1 }}>{children}</T> : <T size={16} lh={21} color={color ?? C.text} style={{ flex: 1 }}>{children}</T>);

// The company at a glance; each number opens the page behind it.
function Stat({ n, label, color, to, rule }: { n: number; label: string; color?: string; to: '/team' | '/overview'; rule?: boolean }) {
  return (
    <Press onPress={() => { tap(); router.push(to); }} accessibilityRole="button" accessibilityLabel={`${n} ${label}`} style={[st.stat, rule && st.statRule]} down="rgba(255,255,255,0.05)">
      <T w="heavy" size={22} lh={28} color={color ?? '#fff'} style={{ fontVariant: ['tabular-nums'] }}>{String(n)}</T>
      <T size={13} lh={17} color={android ? '#b3b5bc' : C.muted}>{label}</T>
    </Press>
  );
}

function Line({ icon, label, right }: { icon: IconName; label: string; right?: React.ReactNode }) {
  return (
    <View style={st.item}>
      <Icon name={icon} size={android ? 24 : 18} color={android ? '#fff' : C.icon} />
      <Name>{label}</Name>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>{right}</View>
    </View>
  );
}

const st = StyleSheet.create({
  banner: { width: '100%' },
  pencil: { position: 'absolute', right: android ? 8 : 16, width: android ? 40 : 36, height: android ? 40 : 36, borderRadius: 20, backgroundColor: android ? 'rgba(0,0,0,0.32)' : 'rgba(0,0,0,0.28)', alignItems: 'center', justifyContent: 'center' },
  avWrap: { alignSelf: 'flex-start', padding: 6, borderRadius: 50, backgroundColor: C.base },
  group: { marginHorizontal: 16, borderRadius: 14, backgroundColor: C.surface, overflow: 'hidden', ...TILES.group },
  stats: { flexDirection: 'row', marginTop: android ? 16 : 20 },
  stat: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 12, ...(android ? { minHeight: 72, borderRadius: 4, backgroundColor: C.raised } : {}) },
  statRule: android ? {} : { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: 'rgba(255,255,255,0.1)' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: android ? 56 : 50, paddingHorizontal: 16, ...(android ? { paddingVertical: 6 } : {}), ...TILES.row },
  rule: android ? {} : { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
});
