import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Icon, Press, T, tap } from '@/components/ui';
import { android } from '@/platform';
import { C, TILES, Z } from '@/theme';
import { useUpdate } from '@/update';

// You → About: the version you have, and a press that looks for a newer one. When there is one the row becomes the way to it.
export function VersionRow() {
  const { ready, version, busy, progress, act } = useUpdate();
  const color = ready ? C.accent : android ? '#fff' : C.text;
  const label = ready === 'restart' ? 'Restart to update' : ready === 'download' ? 'Download update' : act ? 'Check for updates' : 'Version';
  return (
    <Press
      style={st.item} down="rgba(255,255,255,0.05)" disabled={busy || !act} onPress={() => { tap(); act?.(); }}
      accessibilityRole={act ? 'button' : 'text'} accessibilityLabel={`${label}, version ${version}`} accessibilityState={{ busy }}>
      <Icon name={ready === 'download' ? 'download' : act ? 'refresh' : 'about'} size={android ? 24 : 18} color={ready ? C.accent : android ? '#fff' : C.icon} />
      <T w={android ? 'medium' : undefined} size={android ? Z.name.size : 16} lh={android ? Z.name.lh : 21} color={color} style={{ flex: 1 }}>{label}</T>
      <View style={st.right}>
        {busy ? <ActivityIndicator size="small" color={C.muted} /> : null}
        <T size={14} color={C.muted} style={{ fontVariant: ['tabular-nums'] }}>{progress === null ? version : `${Math.round(progress * 100)}%`}</T>
      </View>
    </Press>
  );
}

// The web's Update button, beside the company's name: there only when a new version is waiting.
export function UpdatePill() {
  const { ready, busy, act } = useUpdate();
  if (!ready) return null;
  return (
    <Press style={st.pill} onAccent down={0.7} hitSlop={10} disabled={busy} onPress={() => { tap(); act?.(); }} accessibilityRole="button">
      <T w="bold" size={14} lh={18} color={C.ink}>Update</T>
    </Press>
  );
}

const st = StyleSheet.create({
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: android ? 56 : 50, paddingHorizontal: 16, ...(android ? { paddingVertical: 6 } : {}), ...TILES.row },
  right: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pill: { height: 30, paddingHorizontal: 14, borderRadius: 15, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
});
