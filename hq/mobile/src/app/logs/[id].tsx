import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Avatar, Icon, Live, Row, Section, T, tap } from '@/components/ui';
import { channels, isChannel, people, workLogs } from '@/data';
import { C } from '@/theme';

// Every work log in a project, newest first, grouped by day like Discord's thread list.
export default function Logs() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const ch = isChannel(id) ? channels[id] : channels['website-redesign'];
  const logs = workLogs.filter((l) => l.channel === ch.id);
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <Stack.Screen
        options={{
          headerTitle: () => (
            <View style={{ alignItems: 'center' }}>
              <T w="bold" size={17} lh={21} color="#fff">Work logs</T>
              <T size={12.5} lh={16} color={C.muted}>{`#${ch.name}`}</T>
            </View>
          ),
        }}
      />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 40 }}>
        {(['Today', 'Yesterday'] as const).map((day) => {
          const list = logs.filter((l) => l.day === day);
          if (!list.length) return null;
          return (
            <View key={day}>
              <Section>{day}</Section>
              <View style={st.group}>
                {list.map((l, i) => (
                  <Row
                    key={l.id}
                    style={[st.row, i > 0 && st.rule]}
                    onPress={() => {
                      tap();
                      router.push(`/worklog/${l.id}`);
                    }}>
                    <Avatar id={l.who} size={36} ring={l.live} ringColor={C.surface} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <T w="semibold" size={16} lh={20} color={C.text}>{people[l.who].name}</T>
                        {l.live ? <Live /> : null}
                      </View>
                      <T size={13.5} lh={18} color={C.muted} numberOfLines={1}>{l.task ? `#${l.task.id} ${l.task.title}` : `Woken by ${people[l.wokeBy ?? 'ceo'].name}`}</T>
                    </View>
                    <T size={13} lh={17} color={C.muted}>{l.started}</T>
                    <Icon name="chevron.right" size={12} color={C.dim} weight="semibold" />
                  </Row>
                ))}
              </View>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  group: { marginHorizontal: 16, borderRadius: 14, backgroundColor: C.surface, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 14 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.1)' },
});
