import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NoEnvironment } from '@/components/environment';
import { Rich } from '@/components/message';
import { Avatar, Chip, Dot, Icon, Press, Section, T, tap } from '@/components/ui';
import type { Notif } from '@/data';
import { android } from '@/platform';
import { isUnreadNotif, personOf, useStore, wanted } from '@/store';
import { C } from '@/theme';

const FILTERS = [
  { key: null, label: 'All' },
  { key: 'ask', label: 'Needs you' },
  { key: 'reply', label: 'Replies' },
  { key: 'blocked', label: 'Blocked' },
  { key: 'finished', label: 'Finished' },
] as const;

// Someone who waits for you, a reply, something blocked, an agent that finished.
export default function Notifications() {
  const insets = useSafeAreaInsets();
  const s = useStore();
  const { markRead, markAllRead, world, mode } = s;
  const [only, setOnly] = useState<Notif['kind'] | null>(null);
  const list = world.notifications.filter((n) => wanted(s, n) && (!only || n.kind === only));
  const now = list.filter((n) => !n.earlier);
  const earlier = list.filter((n) => n.earlier);
  const none = mode === 'none';
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <View style={[st.head, { marginTop: insets.top + 4 }]}>
        <T w="semibold" size={18} lh={24} color={C.text} style={{ flex: 1 }} accessibilityRole="header">Notifications</T>
        {none ? null : (
          <Press round style={st.icon} onPress={() => (tap(), markAllRead())} accessibilityRole="button" accessibilityLabel="Mark all as read" down={0.6}>
            <Icon name="readAll" size={android ? 24 : 17} color={C.muted} weight="semibold" />
          </Press>
        )}
      </View>
      {none ? (
        <NoEnvironment />
      ) : (
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 24 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 8 }}>
            {FILTERS.map((f) => (
              <Chip key={f.label} label={f.label} on={only === f.key} onPress={() => setOnly(f.key)} />
            ))}
          </ScrollView>
          {now.map((n) => (
            <Item key={n.id} n={n} unread={isUnreadNotif(s, n)} onRead={() => markRead(n.id)} />
          ))}
          {list.length ? null : <T size={14} lh={20} color={C.muted} style={{ textAlign: 'center', paddingTop: 48 }}>Nothing yet</T>}
          {earlier.length ? <Section>Earlier</Section> : null}
          {earlier.map((n) => (
            <Item key={n.id} n={n} unread={false} onRead={() => markRead(n.id)} />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function Item({ n, unread, onRead }: { n: Notif; unread: boolean; onRead: () => void }) {
  const sw = useRef<SwipeableMethods>(null);
  // Swipe left to mark it read.
  const action = () => (
    <View style={st.action}>
      <T w="semibold" size={13} lh={18} color={C.ink}>Read</T>
    </View>
  );
  const name = n.who ? personOf(n.who).name : n.title;
  const what = n.who ? n.title : n.where;
  return (
    <Animated.View layout={LinearTransition.duration(180)}>
      <ReanimatedSwipeable ref={sw} renderRightActions={action} rightThreshold={60} overshootRight={false} onSwipeableOpen={() => { tap(); onRead(); sw.current?.close(); }}>
        <Press
          onPress={() => {
            onRead();
            router.push(n.href as never);
          }}
          // Solid when pressed too: a see-through row would let the orange Read action behind it show.
          style={st.row} down={android ? C.base : C.surface} accessibilityRole="button">
          <View style={{ width: 28, alignItems: 'center', paddingTop: 1 }}>{n.who ? <Avatar id={n.who} size={28} /> : <Icon name="blocked" size={20} color={C.amber} style={{ marginTop: 3 }} />}</View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <T size={15} lh={21} color={C.muted} style={{ flex: 1 }} numberOfLines={2}>
                <T w="semibold" size={15} lh={21} color={C.text}>{name}</T>
                <T size={15} lh={21} color={n.kind === 'ask' || n.kind === 'blocked' ? C.amber : C.muted}>{` ${what}`}</T>
                {n.who && n.where ? <T size={15} lh={21} color={C.sub}>{` ${n.where}`}</T> : null}
              </T>
              {unread ? <Dot /> : <T size={12} lh={16} color={C.muted}>{n.ago}</T>}
            </View>
            {n.body ? <Rich text={n.body} size={14} color={C.sub} lines={2} /> : null}
            {n.meta ? <T size={13} lh={18} color={C.muted}>{n.meta}</T> : null}
          </View>
        </Press>
      </ReanimatedSwipeable>
    </Animated.View>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingLeft: 16, paddingRight: 6 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: C.base },
  action: { width: 84, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
});
