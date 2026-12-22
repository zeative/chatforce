import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { confirm, tell } from '@/ask';
import { Checkbox, Done, Heading, Page, Rule, S, st } from '@/components/settings';
import { TextField } from '@/components/textfield';
import { Icon, Press, T, tap } from '@/components/ui';
import { android } from '@/platform';
import { useActions, useWorld } from '@/store';
import { C, F, Z } from '@/theme';

// Making a workspace, or changing one: its name, and which projects belong to it. The first workspace holds whatever
// isn't filed elsewhere, so it only has a name.
export default function EditWorkspace() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { workspaces, everyProject, channels } = useWorld();
  const { saveWorkspace, deleteWorkspace } = useActions();
  const ws = workspaces.find((w) => w.id === id);
  const isNew = id === 'new';
  const main = id === 'main';
  const offered = [...everyProject, ...Object.values(channels).filter((c) => c.status === 'paused').map((c) => c.id)];
  const [name, setName] = useState(ws?.name ?? '');
  const [mine, setMine] = useState(() => new Set(isNew ? [] : offered.filter((p) => channels[p]?.ws === id)));
  const [busy, setBusy] = useState(false);
  const ready = !!name.trim() && !busy;

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      router.dismissTo('/');
    } catch (e) {
      tell(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const save = () => attempt(() => saveWorkspace({ id: isNew ? undefined : id, name: name.trim(), projects: main ? undefined : [...mine] }));
  const remove = async () => {
    if (await confirm({ title: `Delete ${ws?.name}?`, text: 'Its projects move to your first workspace.', ok: 'Delete', danger: true })) attempt(() => deleteWorkspace(id));
  };
  const flip = (p: string) => {
    tap();
    const next = new Set(mine);
    if (!next.delete(p)) next.add(p);
    setMine(next);
  };

  return (
    <Page title={isNew ? 'New workspace' : 'Edit workspace'} kind={android ? 'form' : 'page'} typing toast={false} bottom={60} gap={24} right={<Done label={isNew ? 'Create' : 'Save'} on={ready} busy={busy && android} onPress={save} />}>
      {android ? (
        <TextField label="Name" value={name} onChangeText={setName} autoFocus={isNew} maxLength={40} autoCapitalize="words" box={{ marginTop: 8 }} />
      ) : (
        <TextInput
          value={name}
          onChangeText={setName}
          autoFocus={isNew}
          placeholder="Name"
          placeholderTextColor={S.dim}
          maxLength={40}
          returnKeyType="done"
          autoCorrect={false}
          keyboardAppearance="dark"
          selectionColor={C.accent}
          style={s.input}
          accessibilityLabel="Name"
        />
      )}
      {main || !offered.length ? null : (
        <View style={android && { marginTop: -20 }}>
          <View style={st.head}>
            <Heading>Projects</Heading>
          </View>
          <View style={st.group}>
            {offered.map((p, i) => {
              const on = mine.has(p);
              return (
                <Press key={p} onPress={() => flip(p)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={st.row} down={S.press}>
                  {i ? <Rule left={16} /> : null}
                  <T w="medium" size={Z.name.size} lh={Z.name.lh} color="#fff" numberOfLines={1} style={{ flex: 1 }}>{channels[p]?.title ?? p}</T>
                  <Checkbox on={on} />
                </Press>
              );
            })}
          </View>
        </View>
      )}
      {isNew || main ? null : (
        <View style={st.group}>
          <Press disabled={busy} onPress={() => (tap(), remove())} accessibilityRole="button" style={st.row} down={S.press}>
            {android ? <Icon name="trash" size={24} color={C.redText} /> : null}
            <T w={android ? 'medium' : 'semibold'} size={Z.name.size} lh={Z.name.lh} color={C.redText}>Delete workspace</T>
          </Press>
        </View>
      )}
    </Page>
  );
}

const s = StyleSheet.create({
  input: { marginHorizontal: 16, height: 50, paddingHorizontal: 14, borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: S.edge, backgroundColor: S.field, color: '#fff', fontFamily: F.regular, fontSize: 16 },
});
