import { router } from 'expo-router';
import type { SFSymbol } from 'expo-symbols';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, T, tap } from '@/components/ui';
import { C } from '@/theme';

export type BarAction = { icon: SFSymbol; label: string; onPress: () => void };

// The top of every pushed screen, laid out like Discord's: a plain ← , the title beside it, plain icons on the right.
// `lead` sits before the title (an avatar, a #), `tag` after it, `sub` is where the screen belongs ("#billing-api").
// `line` draws the edge that chat scrolls under.
export function TopBar({ title, sub, lead, tag, center, actions, line, onPress }: { title?: string; sub?: string; lead?: ReactNode; tag?: ReactNode; center?: ReactNode; actions?: BarAction[]; line?: boolean; onPress?: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[st.bar, { paddingTop: insets.top }, line && st.line]}>
      <Pressable hitSlop={4} onPress={() => (tap(), router.back())} accessibilityRole="button" accessibilityLabel="Back" style={({ pressed }) => [st.btn, pressed && st.down]}>
        <Icon name="arrow.left" size={20} color={C.sub} weight="medium" />
      </Pressable>
      {center ? (
        <View style={{ flex: 1 }}>{center}</View>
      ) : (
        <Pressable disabled={!onPress} onPress={() => (tap(), onPress?.())} accessibilityRole={onPress ? 'button' : 'header'} style={({ pressed }) => [st.title, pressed && st.down]}>
          {lead}
          <View style={{ flexShrink: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <T w="bold" size={17} lh={22} color="#fff" numberOfLines={1} style={{ flexShrink: 1 }}>{title}</T>
              {tag}
            </View>
            {sub ? <T size={12.5} lh={16} color={C.muted} numberOfLines={1}>{sub}</T> : null}
          </View>
          {onPress ? <Icon name="chevron.right" size={11} color={C.muted} weight="bold" /> : null}
        </Pressable>
      )}
      {actions?.map((a) => (
        <Pressable key={a.label} hitSlop={2} onPress={() => (tap(), a.onPress())} accessibilityRole="button" accessibilityLabel={a.label} style={({ pressed }) => [st.btn, pressed && st.down]}>
          <Icon name={a.icon} size={20} color={C.sub} weight="medium" />
        </Pressable>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, backgroundColor: C.base },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  btn: { width: 44, height: 52, alignItems: 'center', justifyContent: 'center' },
  down: { opacity: 0.6 },
  title: { flex: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6 },
});
