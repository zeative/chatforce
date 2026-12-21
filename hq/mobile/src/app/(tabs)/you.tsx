import { router } from 'expo-router';
import type { SFSymbol } from 'expo-symbols';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, Icon, T, tap } from '@/components/ui';
import { company, people, server } from '@/data';
import { useStore } from '@/store';
import { C } from '@/theme';

// Your profile with a banner in your avatar colour, like the popout on the web. Settings are plain iOS lists in Chatforce orange.
export default function You() {
  const insets = useSafeAreaInsets();
  const { settings, setSetting, setSignedIn } = useStore();
  const me = people.owner;
  const toggle = (k: keyof typeof settings, label: string, first?: boolean) => (
    <View style={[st.item, !first && st.rule]}>
      <T size={16} lh={21} color={C.text} style={{ flex: 1 }}>{label}</T>
      <Switch value={settings[k]} onValueChange={(v) => { tap(); setSetting(k, v); }} trackColor={{ true: C.accent, false: '#3f4046' }} ios_backgroundColor="#3f4046" />
    </View>
  );
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.base }} contentInsetAdjustmentBehavior="never" contentContainerStyle={{ paddingBottom: insets.bottom + 90 }}>
      <View style={[st.banner, { height: insets.top + 74, backgroundColor: me.color }]}>
        <Pressable style={[st.pencil, { top: insets.top + 12 }]} onPress={() => { tap(); router.push('/avatar'); }} accessibilityLabel="Edit avatar">
          <Icon name="pencil" size={16} color="#fff" weight="semibold" />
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

      <Head>Notify me when</Head>
      <View style={st.group}>
        {toggle('replies', 'Someone replies to me', true)}
        {toggle('blocked', 'A task is blocked')}
        {toggle('finished', 'An agent finishes')}
        {toggle('anyMessage', 'Any new message')}
      </View>

      <Head>Lock Screen</Head>
      <View style={st.group}>{toggle('liveActivity', 'Agents at work', true)}</View>
      <T size={13} lh={18} color={C.muted} style={{ paddingHorizontal: 32, paddingTop: 6 }}>{"Shows who is working as a Live Activity. Needs the App Store build; Expo Go can't show it."}</T>

      <Head>Server</Head>
      <View style={st.group}>
        <Line icon="globe" label={server} right={<><Icon name="checkmark" size={12} color={C.green} weight="bold" /><T size={14} color={C.muted}>Connected</T></>} />
        <Pressable
          style={({ pressed }) => [st.item, st.rule, pressed && { backgroundColor: 'rgba(255,255,255,0.05)' }]}
          onPress={() =>
            Alert.alert('Sign out?', `You'll need the password for ${server} to come back.`, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Sign out', style: 'destructive', onPress: () => { setSignedIn(false); router.replace('/signin'); } },
            ])
          }>
          <Icon name="rectangle.portrait.and.arrow.right" size={18} color={C.redText} />
          <T size={16} lh={21} color={C.redText} style={{ flex: 1 }}>Sign out</T>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function Head({ children }: { children: string }) {
  return <T w="bold" size={12} lh={16} color={C.muted} style={{ paddingHorizontal: 32, paddingTop: 24, paddingBottom: 8, letterSpacing: 0.3 }}>{children.toUpperCase()}</T>;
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
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingHorizontal: 16 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
});
