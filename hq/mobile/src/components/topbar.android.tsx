import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { TopBarProps } from '@/components/topbar';
import { Icon, Press, T } from '@/components/ui';
import { C } from '@/theme';

// Material's top app bar: 64 dp under the status bar, the title at the left, and a step lighter once content is under it.
export function TopBar({ title, sub, lead, tag, center, actions, line, over, close, right, onPress }: TopBarProps) {
  const insets = useSafeAreaInsets();
  const lit = !!(line || over);
  const bg = useAnimatedStyle(() => ({ backgroundColor: withTiming(lit ? C.surface : C.base, { duration: 200, easing: Easing.bezier(0.2, 0, 0, 1) }) }));
  return (
    <Animated.View style={[st.bar, { paddingTop: insets.top }, bg]}>
      <Press round onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={close ? 'Close' : 'Back'} style={st.btn}>
        <Icon name={close ? 'close' : 'back'} size={24} color={C.sub} />
      </Press>
      {center ? (
        <View style={{ flex: 1 }}>{center}</View>
      ) : (
        <Press disabled={!onPress} onPress={onPress} accessibilityRole={onPress ? 'button' : 'header'} style={[st.title, !!lead && { gap: 8 }]}>
          {lead}
          <View style={{ flexShrink: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <T w="bold" size={sub ? 18 : 20} lh={sub ? 24 : 28} color="#fff" numberOfLines={1} style={{ flexShrink: 1, letterSpacing: -0.2 }}>{title}</T>
              {tag}
            </View>
            {sub ? <T size={13} lh={16} color={C.muted} numberOfLines={1}>{sub}</T> : null}
          </View>
        </Press>
      )}
      {actions?.map((a) => (
        <Press round key={a.label} onPress={a.onPress} accessibilityRole="button" accessibilityLabel={a.label} style={st.btn}>
          <Icon name={a.icon} size={24} color={C.sub} />
        </Press>
      ))}
      {right as ReactNode}
    </Animated.View>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, zIndex: 1 },
  btn: { width: 48, height: 48, marginVertical: 8, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, borderRadius: 12 },
});
