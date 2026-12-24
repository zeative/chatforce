import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { confirm } from '@/ask';
import { removeEnvironment } from '@/components/environment';
import { Done, Page, Rule, S, st } from '@/components/settings';
import { TextField } from '@/components/textfield';
import { Icon, Press, T, tap } from '@/components/ui';
import type { IconName } from '@/icons';
import { land } from '@/land';
import { android } from '@/platform';
import { useActions, useSel } from '@/store';
import { C, Z } from '@/theme';

// One environment: the name it goes by on this phone, and the ways to part with it.
export default function EditEnvironment() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const e = useSel((s) => s.envs.find((x) => x.id === id));
  const { nameEnvironment, signOut } = useActions();
  const [name, setName] = useState(e?.name ?? '');
  if (!e) return null;
  const save = () => {
    nameEnvironment(id, name.trim());
    router.back();
  };
  const leave = async () => {
    if (!(await confirm({ title: `Sign out of ${e.name}?`, ok: 'Sign out', danger: true }))) return;
    signOut(id);
    router.back();
  };
  const remove = async () => {
    if (await removeEnvironment(e)) land();
  };
  return (
    <Page title="Edit environment" kind={android ? 'form' : 'page'} typing toast={false} bottom={60} gap={20} right={<Done label="Save" on={!!name.trim() && name.trim() !== e.name} onPress={save} />}>
      <TextField label="Name" value={name} onChangeText={setName} maxLength={40} autoCapitalize="words" box={android && { marginTop: 8 }} />
      <TextField label="Address" value={e.host} editable={false} style={{ color: C.muted }} />
      <View style={st.group}>
        {e.state === 'out' ? null : <Part icon="signOut" label="Sign out" onPress={leave} />}
        <Part icon="trash" label="Remove environment" rule={e.state !== 'out'} onPress={remove} />
      </View>
    </Page>
  );
}

function Part({ icon, label, rule, onPress }: { icon: IconName; label: string; rule?: boolean; onPress: () => void }) {
  return (
    <Press onPress={() => (tap(), onPress())} accessibilityRole="button" style={st.row} down={S.press}>
      {rule ? <Rule /> : null}
      {android ? <Icon name={icon} size={24} color={C.red} /> : null}
      <T w="medium" size={Z.name.size} lh={Z.name.lh} color={C.red}>{label}</T>
    </Press>
  );
}
