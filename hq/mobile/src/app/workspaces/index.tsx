import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Header, Rule, S, st } from '@/components/settings';
import { Icon, T, tap } from '@/components/ui';
import { Tile } from '@/components/workspace';
import { useActions, useSel, useWorld } from '@/store';
import { C } from '@/theme';

export default function Workspaces() {
  const insets = useSafeAreaInsets();
  const { workspaces, workspace, everyProject, channels } = useWorld();
  const unread = useSel((s) => s.unreadThreads);
  const { openWorkspace } = useActions();
  return (
    <View style={{ flex: 1, backgroundColor: S.sheet }}>
      <Header title="Workspaces" />
      <ScrollView indicatorStyle="white" contentContainerStyle={{ paddingTop: 14, paddingBottom: insets.bottom + 40, gap: 24 }}>
        <View style={st.group}>
          {workspaces.map((w, i) => {
            const on = w.id === workspace;
            const news = !on && everyProject.some((p) => (channels[p]?.ws ?? 'main') === w.id && unread.has(p));
            return (
              <View key={w.id} style={s.line}>
                {i ? <Rule left={62} /> : null}
                <Pressable
                  onPress={() => {
                    tap();
                    openWorkspace(w.id);
                    router.back();
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  style={({ pressed }) => [s.pick, pressed && { backgroundColor: S.press }]}>
                  <Tile ws={w} size={32} />
                  <T w={on ? 'bold' : 'medium'} size={16} lh={21} color="#fff" numberOfLines={1} style={{ flex: 1 }}>{w.name}</T>
                  {news ? <View style={s.dot} accessible accessibilityLabel="Unread" /> : null}
                  {on ? <Icon name="checkmark" size={16} color={C.accent} weight="bold" /> : null}
                </Pressable>
                <Pressable onPress={() => (tap(), router.push({ pathname: '/workspaces/[id]', params: { id: w.id } }))} accessibilityRole="button" accessibilityLabel={`Edit ${w.name}`} style={({ pressed }) => [s.edit, pressed && { opacity: 0.6 }]}>
                  <Icon name="pencil" size={17} color={S.head} />
                </Pressable>
              </View>
            );
          })}
        </View>
        <View style={st.group}>
          <Pressable onPress={() => (tap(), router.push({ pathname: '/workspaces/[id]', params: { id: 'new' } }))} accessibilityRole="button" style={({ pressed }) => [st.row, pressed && { backgroundColor: S.press }]}>
            <View style={s.plus}>
              <Icon name="plus" size={16} color="#fff" weight="bold" />
            </View>
            <T w="medium" size={16} lh={21} color="#fff" style={{ flex: 1 }}>New workspace</T>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  line: { flexDirection: 'row' },
  pick: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingLeft: 16, paddingRight: 8 },
  edit: { width: 52, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#fff' },
  plus: { width: 32, height: 32, borderRadius: 10, borderCurve: 'continuous', backgroundColor: S.lift, alignItems: 'center', justifyContent: 'center' },
});
