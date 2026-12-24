import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Icon, Press, T, tap } from '@/components/ui';
import type { ToolStep } from '@/data';
import { android } from '@/platform';
import { C, F } from '@/theme';

const nameOf = (n: string) => (n.startsWith('mcp__') ? (n.split('__').pop() ?? n) : n);

// What an agent did, tool by tool; a tap shows what went in and what came out.
export function Steps({ list, live }: { list: ToolStep[]; live?: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <View style={st.box}>
      {list.map((s, i) => {
        const waiting = s.out == null && live && i === list.length - 1;
        return (
          <Press key={i} onPress={() => (tap(), setOpen(open === i ? null : i))} accessibilityRole="button" accessibilityState={{ expanded: open === i }}>
            <View style={st.step}>
              <T w="medium" size={13} lh={18} color={s.err ? C.red : C.sub} numberOfLines={1} style={{ maxWidth: '45%' }}>{nameOf(s.name)}</T>
              <T size={13} lh={18} color={C.muted} style={{ flex: 1 }} numberOfLines={1}>{s.desc || s.sum}</T>
              {waiting ? <ActivityIndicator size="small" color={C.muted} /> : <Icon name={open === i ? 'down' : 'next'} size={android ? 16 : 11} color={C.muted} weight="semibold" />}
            </View>
            {open === i ? (
              <View style={st.detail}>
                <T size={12} lh={17} color={C.sub} style={{ fontFamily: F.mono }}>{s.sum}</T>
                {s.out ? <T size={12} lh={17} color={s.err ? C.red : C.muted} style={{ fontFamily: F.mono, marginTop: 6 }}>{s.out.length > 1500 ? `${s.out.slice(0, 1500)}…` : s.out}</T> : null}
              </View>
            ) : null}
          </Press>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  box: { marginVertical: 6, paddingVertical: 4, borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: C.line },
  step: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36, paddingHorizontal: 12 },
  detail: { marginHorizontal: 12, marginBottom: 8, padding: 10, borderRadius: 8, backgroundColor: C.surface },
});
