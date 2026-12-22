import { router } from 'expo-router';
import type { SFSymbol } from 'expo-symbols';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Toggle } from '@/components/toggle';
import { Avatar, Icon, T, tap } from '@/components/ui';
import { useStore } from '@/store';
import { C } from '@/theme';

// Your profile with a banner in your avatar colour, like the popout on the web. Settings are plain iOS lists in Chatforce orange.
export default function You() {
  const insets = useSafeAreaInsets();
  const { settings, setSetting, signOut, world, offline } = useStore();
  const { company, server, live } = world;
  const me = world.people.owner;
  const working = world.agents.filter((a) => world.people[a]?.live).length;
  const blocked = world.projects.reduce((n, id) => n + (world.channels[id]?.stats?.blocked ?? 0), 0);
  const toggle = (k: keyof typeof settings, label: string, first?: boolean) => (
    <View style={[st.item, !first && st.rule]}>
      <T size={16} lh={21} color={C.text} style={{ flex: 1 }}>{label}</T>
      <Toggle value={settings[k]} onChange={(v) => setSetting(k, v)} label={label} />
    </View>
  );
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.base }} contentInsetAdjustmentBehavior="never" contentContainerStyle={{ paddingBottom: insets.bottom + 90 }}>
      <View style={[st.banner, { height: insets.top + 74, backgroundColor: me.color }]}>
        <Pressable style={[st.pencil, { top: insets.top + 12, right: 60 }]} onPress={() => { tap(); router.push('/avatar'); }} accessibilityLabel="Edit avatar">
          <Icon name="pencil" size={16} color="#fff" weight="semibold" />
        </Pressable>
        <Pressable style={[st.pencil, { top: insets.top + 12 }]} onPress={() => { tap(); router.push('/settings'); }} accessibilityLabel="Settings">
          <Icon name="gearshape.fill" size={17} color="#fff" />
        </Pressable>
      </View>
      <View style={{ paddingHorizontal: 16, marginTop: -44 }}>
        <View style={st.avWrap}>
          <Avatar id="owner" size={88} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
          <T w="heavy" size={24} lh={30} color="#fff">{me.name}</T>
          <Icon name="crown.fill" size={15} color="#f0b232" />
        </View>
        <T size={15} lh={20} color={C.muted}>{`Owner · ${company}`}</T>
      </View>

      <View style={[st.group, st.stats]}>
        <Stat n={working} label="Working" color={working ? C.green : undefined} to="/team" />
        <Stat n={world.projects.length} label="Projects" to="/overview" rule />
        <Stat n={blocked} label="Blocked" color={blocked ? C.redText : undefined} to="/overview" rule />
      </View>

      <Head>Notifications</Head>
      <View style={st.group}>
        {toggle('replies', 'Someone replies to me', true)}
        {toggle('blocked', 'A task is blocked')}
        {toggle('finished', 'An agent finishes')}
      </View>

      <Head>Lock Screen</Head>
      <View style={st.group}>{toggle('liveActivity', 'Agents at work', true)}</View>

      <Head>Server</Head>
      <View style={st.group}>
        {live ? (
          <Line
            icon="globe"
            label={server}
            right={
              offline ? (
                <>
                  <Icon name="wifi.slash" size={12} color={C.amber} weight="bold" />
                  <T size={14} color={C.muted}>Offline</T>
                </>
              ) : (
                <>
                  <Icon name="checkmark" size={12} color={C.green} weight="bold" />
                  <T size={14} color={C.muted}>Connected</T>
                </>
              )
            }
          />
        ) : (
          <Pressable style={({ pressed }) => [st.item, pressed && { backgroundColor: 'rgba(255,255,255,0.05)' }]} onPress={() => { tap(); signOut(); }}>
            <Icon name="link" size={18} color={C.accent} />
            <T size={16} lh={21} color={C.text} style={{ flex: 1 }}>Connect your HQ</T>
            <Icon name="chevron.right" size={12} color={C.dim} weight="semibold" />
          </Pressable>
        )}
        {live ? (
          <Pressable
            style={({ pressed }) => [st.item, st.rule, pressed && { backgroundColor: 'rgba(255,255,255,0.05)' }]}
            onPress={() =>
              Alert.alert('Sign out?', `You'll need the password for ${server} to come back.`, [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Sign out', style: 'destructive', onPress: signOut },
              ])
            }>
            <Icon name="rectangle.portrait.and.arrow.right" size={18} color={C.redText} />
            <T size={16} lh={21} color={C.redText} style={{ flex: 1 }}>Sign out</T>
          </Pressable>
        ) : null}
      </View>
    </ScrollView>
  );
}

function Head({ children }: { children: string }) {
  return <T w="medium" size={14} lh={19} color={C.muted} style={{ paddingHorizontal: 16, paddingTop: 24, paddingBottom: 10 }} accessibilityRole="header">{children}</T>;
}

// The company at a glance; each number opens the page behind it.
function Stat({ n, label, color, to, rule }: { n: number; label: string; color?: string; to: '/team' | '/overview'; rule?: boolean }) {
  return (
    <Pressable onPress={() => { tap(); router.push(to); }} accessibilityRole="button" accessibilityLabel={`${n} ${label}`} style={({ pressed }) => [st.stat, rule && st.statRule, pressed && { backgroundColor: 'rgba(255,255,255,0.05)' }]}>
      <T w="heavy" size={22} lh={28} color={color ?? '#fff'} style={{ fontVariant: ['tabular-nums'] }}>{String(n)}</T>
      <T size={13} lh={17} color={C.muted}>{label}</T>
    </Pressable>
  );
}

function Line({ icon, label, right }: { icon: SFSymbol; label: string; right?: React.ReactNode }) {
  return (
    <View style={st.item}>
      <Icon name={icon} size={18} color={C.icon} />
      <T size={16} lh={21} color={C.text} style={{ flex: 1 }}>{label}</T>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>{right}</View>
    </View>
  );
}

const st = StyleSheet.create({
  banner: { width: '100%' },
  pencil: { position: 'absolute', right: 16, width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.28)', alignItems: 'center', justifyContent: 'center' },
  avWrap: { alignSelf: 'flex-start', padding: 6, borderRadius: 50, backgroundColor: C.base },
  group: { marginHorizontal: 16, borderRadius: 14, backgroundColor: C.surface, overflow: 'hidden' },
  stats: { flexDirection: 'row', marginTop: 20 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  statRule: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: 'rgba(255,255,255,0.1)' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingHorizontal: 16 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
});
