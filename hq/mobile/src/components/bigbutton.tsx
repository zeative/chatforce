import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';

import { Icon, Press, T } from '@/components/ui';
import type { IconName } from '@/icons';
import { C } from '@/theme';

// The main action of an otherwise empty page, as wide as the page. Orange for the one, grey for the other, text for the rest.
export function BigButton({ label, icon, kind = 'main', busy, onPress, role = 'button' }: { label: string; icon?: IconName; kind?: 'main' | 'tonal' | 'text'; busy?: boolean; onPress: () => void; role?: 'button' | 'link' }) {
  const color = kind === 'main' ? C.ink : kind === 'tonal' ? C.text : C.accent;
  let lead: ReactNode = null;
  if (busy) lead = <ActivityIndicator size="small" color={color} />;
  else if (icon) lead = <Icon name={icon} size={24} color={color} />;
  return (
    <Press onPress={onPress} disabled={busy} accessibilityRole={role} accessibilityState={{ busy }} onAccent={kind === 'main'} down={0.7} style={[st.btn, kind === 'main' && { backgroundColor: C.accent }, kind === 'tonal' && { backgroundColor: C.sel }, kind === 'text' && { minHeight: 48 }]}>
      {lead}
      <T w="semibold" size={16} lh={24} color={color}>{label}</T>
    </Press>
  );
}

const st = StyleSheet.create({
  btn: { minHeight: 50, paddingHorizontal: 24, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
});
