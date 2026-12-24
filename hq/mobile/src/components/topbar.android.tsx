import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { TopBarProps } from '@/components/topbar';
import { Icon, Press, T } from '@/components/ui';
import { C } from '@/theme';

// Android's top bar: 56 dp under the status bar, the title at the left, and a hairline once content is under it.
export function TopBar({ title, sub, lead, tag, center, actions, line, over, close, right, onPress }: TopBarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[st.bar, { paddingTop: insets.top, borderBottomColor: line || over ? C.line : 'transparent' }]}>
      <Press round onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={close ? 'Close' : 'Back'} style={st.btn}>
        <Icon name={close ? 'close' : 'back'} size={24} color={C.muted} />
      </Press>
      {center ? (
        <View style={{ flex: 1 }}>{center}</View>
      ) : (
        <Press disabled={!onPress} onPress={onPress} accessibilityRole={onPress ? 'button' : 'header'} style={st.title}>
          {lead}
          <View style={{ flexShrink: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <T w="semibold" size={17} lh={24} color={C.text} numberOfLines={1} style={{ flexShrink: 1 }}>{title}</T>
              {tag}
            </View>
            {sub ? <T size={13} lh={16} color={C.muted} numberOfLines={1}>{sub}</T> : null}
          </View>
        </Press>
      )}
      {actions?.map((a) => (
        <Press round key={a.label} onPress={a.onPress} accessibilityRole="button" accessibilityLabel={a.label} style={st.btn}>
          <Icon name={a.icon} size={22} color={C.muted} />
        </Press>
      ))}
      {right as ReactNode}
    </View>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, zIndex: 1, backgroundColor: C.base, borderBottomWidth: 1 },
  btn: { width: 48, height: 48, marginVertical: 4, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, borderRadius: 8 },
});
