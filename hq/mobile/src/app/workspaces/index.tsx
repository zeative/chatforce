import { router } from 'expo-router';
import { useEffect } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { STATE } from '@/components/environment';
import { Header, Heading, Rule, S, st } from '@/components/settings';
import { Icon, Press, T, tap } from '@/components/ui';
import { land } from '@/land';
import { useActions, useSel, useWorld } from '@/store';
import { C } from '@/theme';

export default function Workspaces() {
  const insets = useSafeAreaInsets();
  const { workspaces, workspace, everyProject, channels } = useWorld();
  const unread = useSel((s) => s.unreadThreads);
  const envs = useSel((s) => s.envs);
  const { openWorkspace, openEnvironment, checkEnvironments } = useActions();
  useEffect(() => {
    checkEnvironments();
  }, [checkEnvironments]);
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
                {i ? <Rule left={16} /> : null}
                <Press
                  onPress={() => {
                    tap();
                    openWorkspace(w.id);
                    router.back();
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  style={s.pick} down={S.press}>
                  <T w={on ? 'semibold' : 'medium'} size={16} lh={21} color={C.text} numberOfLines={1} style={{ flex: 1 }}>{w.name}</T>
                  {news ? <View style={s.dot} accessible accessibilityLabel="Unread" /> : null}
                  {on ? <Icon name="check" size={16} color={C.accent} weight="bold" /> : null}
                </Press>
                <Press onPress={() => (tap(), router.push({ pathname: '/workspaces/[id]', params: { id: w.id } }))} accessibilityRole="button" accessibilityLabel={`Edit ${w.name}`} style={s.edit} down={0.6}>
                  <Icon name="edit" size={17} color={S.head} />
                </Press>
              </View>
            );
          })}
        </View>
        <View style={st.group}>
          <Press onPress={() => (tap(), router.push({ pathname: '/workspaces/[id]', params: { id: 'new' } }))} accessibilityRole="button" style={st.row} down={S.press}>
            <Icon name="plus" size={17} color={S.head} />
            <T w="medium" size={16} lh={21} color={C.text} style={{ flex: 1 }}>New workspace</T>
          </Press>
        </View>
        {envs.length > 1 ? (
          <View>
            <View style={st.head}>
              <Heading>Environments</Heading>
            </View>
            <View style={st.group}>
              {envs.map((e, i) => (
                <Press
                  key={e.id}
                  onPress={() => {
                    tap();
                    if (e.here) return router.back();
                    openEnvironment(e.id);
                    land();
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: e.here }}
                  style={st.row} down={S.press}>
                  {i ? <Rule /> : null}
                  <T w={e.here ? 'semibold' : 'medium'} size={16} lh={21} color={C.text} numberOfLines={1} style={{ flex: 1 }}>{e.name}</T>
                  {e.state === 'offline' || e.state === 'out' ? <T size={14} lh={20} color={C.amber}>{STATE[e.state]}</T> : null}
                  {e.here ? <Icon name="check" size={16} color={C.accent} weight="bold" /> : null}
                </Press>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  line: { flexDirection: 'row' },
  pick: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52, paddingLeft: 16, paddingRight: 8 },
  edit: { width: 52, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.accent },
});
