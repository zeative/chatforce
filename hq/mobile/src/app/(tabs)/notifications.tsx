import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Rich } from '@/components/message';
import { Avatar, Chip, Icon, Press, Section, T, tap } from '@/components/ui';
import type { Notif } from '@/data';
import type { IconName } from '@/icons';
import { android } from '@/platform';
import { isUnreadNotif, personOf, useStore, wanted } from '@/store';
import { C } from '@/theme';

const FILTERS = [
  { key: null, label: 'All' },
  { key: 'reply', label: 'Replies' },
  { key: 'blocked', label: 'Blocked' },
  { key: 'finished', label: 'Finished' },
] as const;

const BG = android ? C.base : C.surface;

// Only the three kinds the owner asked for: a reply, something blocked, an agent finished.
export default function Notifications() {
  const insets = useSafeAreaInsets();
  const s = useStore();
  const { markRead, markAllRead, world } = s;
  const [only, setOnly] = useState<Notif['kind'] | null>(null);
  const list = world.notifications.filter((n) => wanted(s, n) && (!only || n.kind === only));
  const now = list.filter((n) => !n.earlier);
  const earlier = list.filter((n) => n.earlier);
  return (
    <View style={{ flex: 1, backgroundColor: BG }}>
      <View style={[st.head, { paddingTop: insets.top + (android ? 0 : 8) }]}>
        <T w={android ? 'bold' : 'heavy'} size={android ? 22 : 30} lh={android ? 28 : 36} color="#fff" style={{ flex: 1, letterSpacing: android ? -0.2 : -0.4 }} accessibilityRole="header">Notifications</T>
        <Press
          round={android}
          style={st.glass}
          accessibilityLabel="Mark all as read"
          onPress={() => {
            tap();
            markAllRead();
          }}>
          <Icon name="readAll" size={android ? 24 : 17} color={android ? C.sub : C.text} weight={android ? 'medium' : 'semibold'} />
        </Press>
      </View>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 24 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingTop: android ? 4 : 0, paddingBottom: 8 }}>
          {FILTERS.map((f) => (
            <Chip key={f.label} label={f.label} on={only === f.key} onPress={() => setOnly(f.key)} />
          ))}
        </ScrollView>
        {now.map((n) => (
          <Item key={n.id} n={n} unread={isUnreadNotif(s, n)} onRead={() => markRead(n.id)} />
        ))}
        {list.length ? null : (
          <View style={{ alignItems: 'center', paddingTop: 60, gap: 8 }}>
            <Icon name="bellOff" size={30} color={C.muted} />
            <T size={15} color={C.muted}>{only ? 'Nothing of this kind yet.' : 'Nothing yet.'}</T>
          </View>
        )}
        {earlier.length ? <Section>Earlier</Section> : null}
        {earlier.map((n) => (
          <Item key={n.id} n={n} unread={false} onRead={() => markRead(n.id)} />
        ))}
      </ScrollView>
    </View>
  );
}

const BADGE: Record<Notif['kind'], { icon: IconName; bg: string }> = {
  reply: { icon: 'replied', bg: android ? '#45464c' : C.sel },
  blocked: { icon: 'blocked', bg: C.red },
  finished: { icon: 'check', bg: C.green },
};

function Item({ n, unread, onRead }: { n: Notif; unread: boolean; onRead: () => void }) {
  const b = BADGE[n.kind];
  const sw = useRef<SwipeableMethods>(null);
  // Swipe left to mark it read: the iOS swipe action.
  const action = () => (
    <View style={st.action}>
      <Icon name="markRead" size={20} color="#fff" />
      <T w="semibold" size={12} lh={15} color="#fff">Read</T>
    </View>
  );
  return (
    <Animated.View layout={LinearTransition.duration(180)}>
      <ReanimatedSwipeable ref={sw} renderRightActions={action} rightThreshold={60} overshootRight={false} onSwipeableOpen={() => { tap(); onRead(); sw.current?.close(); }}>
        <Press
          onPress={() => {
            onRead();
            router.push(n.href as never);
          }}
          // Solid when pressed too: a see-through row let the orange Read action behind it show.
          style={st.row} down={PRESSED}>
          {unread ? <View style={st.pill} /> : null}
          <View style={{ width: 40, height: 40 }}>
            {n.who ? (
              <Avatar id={n.who} size={40} />
            ) : (
              <View style={[st.sys]}>
                <Icon name="blocked" size={20} color={C.redText} weight="semibold" />
              </View>
            )}
            {n.who ? (
              <View style={[st.badge, { backgroundColor: b.bg }]}>
                <Icon name={b.icon} size={9} color="#fff" weight="bold" />
              </View>
            ) : null}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
              <T size={15} lh={20} color={C.sub} style={{ flex: 1 }}>
                <T w="bold" size={15} lh={20} color={unread ? '#fff' : C.text}>{n.who ? `${nameOf(n)} ` : `${n.title} `}</T>
                {n.who ? n.title : n.where}
                {n.who && n.where ? <T w="bold" size={15} lh={20} color={unread ? '#fff' : C.text}>{` ${n.where}`}</T> : null}
              </T>
              <T size={android ? 12 : 12.5} lh={android ? 20 : 18} color={C.muted}>{n.ago}</T>
            </View>
            {n.body ? (
              <View style={st.body}>
                <Rich text={n.body} size={14} color={C.sub} lines={2} />
              </View>
            ) : null}
            {n.meta ? <T size={12.5} lh={17} color={C.muted} style={{ marginTop: 4 }}>{n.meta}</T> : null}
          </View>
        </Press>
      </ReanimatedSwipeable>
    </Animated.View>
  );
}

// The surface with 5% white on top, as one opaque colour.
const PRESSED = android ? BG : '#36373c';

const nameOf = (n: Notif) => (n.who ? personOf(n.who).name : '');

const st = StyleSheet.create({
  head: android ? { flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingLeft: 16, paddingRight: 4 } : { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 10, backgroundColor: C.surface },
  glass: android ? { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' } : { width: 44, height: 44, borderRadius: 22, backgroundColor: C.glass, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: BG },
  pill: { position: 'absolute', left: 0, top: 24, width: 4, height: 8, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: '#fff' },
  badge: { position: 'absolute', right: -3, bottom: -3, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: BG },
  sys: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(229,57,61,0.16)', alignItems: 'center', justifyContent: 'center' },
  body: android ? { marginTop: 6, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: C.deep } : { marginTop: 6, padding: 10, borderRadius: 10, backgroundColor: C.base },
  action: { width: 84, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', gap: 2 },
});
