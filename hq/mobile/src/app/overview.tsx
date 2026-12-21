import { router, Stack } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Row, Stack3, T, tap } from '@/components/ui';
import { agents, channels, people, projects } from '@/data';
import { C } from '@/theme';

// The web's project table, one card per project. The date column is gone, as on a narrow web window.
export default function Overview() {
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <Stack.Screen options={{ title: 'Overview', headerLargeTitleEnabled: true, headerLargeTitleStyle: { fontFamily: 'DMSans_800ExtraBold', color: '#fff' } }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 10 }}>
          <T w="bold" size={15} lh={20} color={C.text}>Active projects</T>
          <T size={15} lh={20} color={C.muted}>{`· ${projects.length}`}</T>
        </View>
        {projects.map((id) => {
          const ch = channels[id];
          const s = ch.stats!;
          const here = agents.filter((a) => people[a].live?.channel === id);
          return (
            <Row
              key={id}
              style={st.card}
              onPress={() => {
                tap();
                router.push(`/channel/${id}`);
              }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <T w="bold" size={17} lh={22} color="#fff">{ch.title!}</T>
                  <T size={13} lh={17} color={C.muted}>{`#${ch.name}`}</T>
                </View>
                {here.length ? <Stack3 ids={here} size={24} /> : <T size={15} color={C.dim}>—</T>}
              </View>
              <View style={st.bar}>
                <View style={{ width: `${(s.done / s.total) * 100}%`, height: 4, borderRadius: 2, backgroundColor: C.green }} />
              </View>
              <View style={{ flexDirection: 'row' }}>
                <Stat label="Done" value={`${s.done}`} total={`/${s.total}`} />
                <Stat label="Blocked" value={`${s.blocked}`} red={s.blocked > 0} />
                <Stat label="Queued" value={`${s.queued}`} />
              </View>
            </Row>
          );
        })}
      </ScrollView>
    </View>
  );
}

function Stat({ label, value, total, red }: { label: string; value: string; total?: string; red?: boolean }) {
  return (
    <View style={{ flex: 1 }}>
      <T size={12} lh={16} color={C.muted}>{label}</T>
      <T w="bold" size={20} lh={26} color={red ? C.redText : C.text}>
        {value}
        {total ? <T size={14} lh={26} color={C.muted}>{total}</T> : null}
      </T>
    </View>
  );
}

const st = StyleSheet.create({
  card: { marginHorizontal: 16, marginBottom: 10, padding: 16, borderRadius: 16, backgroundColor: C.surface, gap: 12 },
  bar: { height: 4, borderRadius: 2, backgroundColor: C.raised, overflow: 'hidden' },
});
