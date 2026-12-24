import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Avatar, Faces, Icon, Press, Shimmer, T, tap } from '@/components/ui';
import type { PersonId } from '@/data';
import { since, took } from '@/hq/lines';
import { android } from '@/platform';
import { personOf } from '@/store';
import { C } from '@/theme';

// The agents' work in a conversation: one quiet line each. Who, what, how long; while it goes on, a moving light.
type Props = {
  who: PersonId;
  what: string;
  live?: boolean;
  bad?: boolean;
  // Since when (ms), while it goes on; how long it took, afterwards.
  at?: number;
  ms?: number;
  // In a direct message there is no one else it could be, so its line goes without the name.
  alone?: boolean;
  // Opened in place: what is behind it lies below.
  open?: boolean;
  onPress?: () => void;
};
export function Work({ who, what, live, bad, at, ms, alone, open, onPress }: Props) {
  const name = personOf(who).name;
  return (
    <Press disabled={!onPress} onPress={() => (tap(), onPress?.())} accessibilityRole={onPress ? 'button' : 'text'} accessibilityState={open === undefined ? undefined : { expanded: open }} accessibilityLabel={`${name}, ${what}`} style={[st.line, alone && { paddingLeft: 52 }]} down="rgba(255,255,255,0.03)">
      {alone ? null : (
        <>
          <Avatar id={who} size={20} />
          <T w="medium" size={14} lh={20} color={C.sub} numberOfLines={1} style={{ marginLeft: 6 }}>{name}</T>
        </>
      )}
      {live ? <Shimmer size={14} style={{ flex: 1 }}>{what}</Shimmer> : <T size={14} lh={20} color={bad ? C.red : C.muted} numberOfLines={1} style={{ flex: 1 }}>{what}</T>}
      {at ? <Elapsed at={at} /> : ms ? <T size={13} lh={18} color={C.muted} style={st.time}>{took(ms)}</T> : null}
      {onPress ? <Icon name={open ? 'down' : 'next'} size={android ? 16 : 11} color={C.muted} weight="semibold" /> : null}
    </Press>
  );
}

// Ticks by itself, and only redraws when what it says changes.
function Elapsed({ at }: { at: number }) {
  const [text, setText] = useState(() => since(at));
  useEffect(() => {
    const t = setInterval(() => setText(since(at)), 1000);
    return () => clearInterval(t);
  }, [at]);
  return <T size={13} lh={18} color={C.muted} style={st.time}>{text}</T>;
}

// A round that is over: "Worked 42m · 14 messages", with who took part. What lies in it unfolds below.
export function Round({ who, ms, said, open, onPress }: { who: PersonId[]; ms: number; said: number; open: boolean; onPress: () => void }) {
  const text = [ms >= 60_000 ? `Worked ${took(ms)}` : null, said ? `${said} ${said === 1 ? 'message' : 'messages'}` : null].filter(Boolean).join(' · ') || 'Worked';
  return (
    <Press onPress={() => (tap(), onPress())} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={text} style={[st.line, { marginTop: 12 }]} down="rgba(255,255,255,0.03)">
      <Faces ids={who} size={16} />
      <T size={14} lh={20} color={C.muted} style={{ marginLeft: 4 }}>{text}</T>
      <Icon name={open ? 'down' : 'next'} size={android ? 16 : 11} color={C.muted} weight="semibold" />
    </Press>
  );
}

// "2 more", under or over three lines of work.
export function More({ n, open, onPress }: { n: number; open: boolean; onPress: () => void }) {
  return (
    <Press onPress={() => (tap(), onPress())} accessibilityRole="button" accessibilityState={{ expanded: open }} style={[st.line, { paddingLeft: 52 }]} down="rgba(255,255,255,0.03)">
      <T size={14} lh={20} color={C.muted}>{open ? 'Show less' : `${n} more`}</T>
      <Icon name={open ? 'up' : 'down'} size={android ? 16 : 11} color={C.muted} weight="semibold" />
    </Press>
  );
}

export const Day = ({ label }: { label: string }) => <T size={12} lh={16} color={C.muted} style={{ textAlign: 'center', marginTop: 24, marginBottom: 4 }} accessibilityRole="header">{label}</T>;

export function New() {
  return (
    <View style={st.fresh} accessible accessibilityLabel="New messages">
      <View style={{ flex: 1, height: 1, backgroundColor: 'rgba(255,122,43,0.35)' }} />
      <T w="medium" size={12} lh={16} color={C.accentText}>New</T>
    </View>
  );
}

const st = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34, paddingLeft: 18, paddingRight: 16, marginTop: 2 },
  time: { fontVariant: ['tabular-nums'] },
  fresh: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 16 },
});
