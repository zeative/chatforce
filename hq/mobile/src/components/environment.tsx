import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { choose, confirm, type Choice } from '@/ask';
import { Button, T } from '@/components/ui';
import { modeNow, storeActions, useSel, type EnvRow } from '@/store';
import { C } from '@/theme';

// Three ways in, the easiest first: scan the code a computer shows, type its address, or look around without one.
export async function addEnvironment() {
  const ways: (Choice & { go: () => void })[] = [
    { label: 'Scan code', icon: 'scan', go: () => router.push('/scan') },
    { label: 'Enter address', icon: 'link', go: () => router.push('/address') },
    ...(modeNow() === 'none' ? [{ label: 'Try the demo', icon: 'test' as const, go: storeActions.tryDemo }] : []),
  ];
  const i = await choose('Add environment', ways);
  if (i != null) ways[i].go();
}
export const signInTo = (id: string) => router.push({ pathname: '/address', params: { id } });
export async function removeEnvironment(e: { id: string; name: string }) {
  if (!(await confirm({ title: `Remove ${e.name}?`, ok: 'Remove', danger: true }))) return false;
  storeActions.removeEnvironment(e.id);
  return true;
}

export const STATE: Record<NonNullable<EnvRow['state']>, string> = { online: 'Online', offline: 'Offline', out: 'Signed out' };

// Where the content would be when there is nothing to connect to, or when the open environment signed this phone out.
export function NoEnvironment() {
  const here = useSel((s) => s.envs.find((e) => e.here));
  return (
    <View style={st.card}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T w="semibold" size={15} lh={22} color={C.text} numberOfLines={1} accessibilityRole="header">{here?.name ?? 'No environment'}</T>
        {here ? <T size={13} lh={18} color={C.amber}>Signed out</T> : null}
      </View>
      <Button label={here ? 'Sign in' : 'Add environment'} onPress={() => (here ? signInTo(here.id) : addEnvironment())} />
    </View>
  );
}

const st = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, marginHorizontal: 16, marginVertical: 8, paddingLeft: 16, paddingRight: 14, paddingVertical: 10, borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: C.line, backgroundColor: C.surface },
});
