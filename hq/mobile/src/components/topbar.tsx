import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, Press, T, tap } from '@/components/ui';
import type { IconName } from '@/icons';
import { C } from '@/theme';

export type BarAction = { icon: IconName; label: string; onPress: () => void };

// The top of every pushed screen: a plain ← , the title beside it, plain icons on the right. `lead` sits before the title
// (an avatar), `tag` after it, `sub` is where the screen belongs ("Billing API"). `line` draws the edge that things scroll
// under. Android has its own (topbar.android.tsx).
export type TopBarProps = {
  title?: string;
  sub?: string;
  lead?: ReactNode;
  tag?: ReactNode;
  center?: ReactNode;
  actions?: BarAction[];
  line?: boolean;
  onPress?: () => void;
  // Android: something scrolled under the bar, a ✕ instead of the arrow, and a button at the end.
  over?: boolean;
  close?: boolean;
  right?: ReactNode;
};
export function TopBar({ title, sub, lead, tag, center, actions, line, onPress }: TopBarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[st.bar, { paddingTop: insets.top }, line && st.line]}>
      <Press hitSlop={4} onPress={() => (tap(), router.back())} accessibilityRole="button" accessibilityLabel="Back" style={st.btn} down={0.6} round>
        <Icon name="back" size={19} color={C.muted} weight="medium" />
      </Press>
      {center ? (
        <View style={{ flex: 1 }}>{center}</View>
      ) : (
        <Press disabled={!onPress} onPress={() => (tap(), onPress?.())} accessibilityRole={onPress ? 'button' : 'header'} style={st.title} down={0.6}>
          {lead}
          <View style={{ flexShrink: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <T w="semibold" size={17} lh={22} color={C.text} numberOfLines={1} style={{ flexShrink: 1 }}>{title}</T>
              {tag}
            </View>
            {sub ? <T size={12.5} lh={16} color={C.muted} numberOfLines={1}>{sub}</T> : null}
          </View>
          {onPress ? <Icon name="next" size={11} color={C.muted} weight="bold" /> : null}
        </Press>
      )}
      {actions?.map((a) => (
        <Press key={a.label} hitSlop={2} onPress={() => (tap(), a.onPress())} accessibilityRole="button" accessibilityLabel={a.label} style={st.btn} down={0.6} round>
          <Icon name={a.icon} size={19} color={C.muted} weight="medium" />
        </Press>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, backgroundColor: C.base },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  btn: { width: 44, height: 52, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6 },
});
