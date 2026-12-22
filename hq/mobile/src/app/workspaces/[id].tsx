import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Header, Heading, Rule, S, st } from '@/components/settings';
import { Icon, T, tap } from '@/components/ui';
import { useActions, useWorld } from '@/store';
import { C, F } from '@/theme';

// Making a workspace, or changing one: its name, and which projects belong to it. The first workspace holds whatever
// isn't filed elsewhere, so it only has a name.
export default function EditWorkspace() {
  const insets = useSafeAreaInsets();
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
      Alert.alert(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const save = () => attempt(() => saveWorkspace({ id: isNew ? undefined : id, name: name.trim(), projects: main ? undefined : [...mine] }));
  const remove = () => {
    const go = () => attempt(() => deleteWorkspace(id));
    if (Platform.OS === 'web') return globalThis.confirm?.(`Delete ${ws?.name}?`) && go();
    Alert.alert(`Delete ${ws?.name}?`, 'Its projects move to your first workspace.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: go },
    ]);
  };
  const flip = (p: string) => {
    tap();
    const next = new Set(mine);
    if (!next.delete(p)) next.add(p);
    setMine(next);
  };

  return (
    <View style={{ flex: 1, backgroundColor: S.sheet }}>
      <Header
        title={isNew ? 'New workspace' : 'Edit workspace'}
        back
        right={
          <Pressable hitSlop={12} disabled={!ready} onPress={() => (tap(), save())} accessibilityRole="button" accessibilityState={{ disabled: !ready }} style={({ pressed }) => [{ paddingHorizontal: 6 }, pressed && { opacity: 0.6 }]}>
            <T w="bold" size={16} lh={22} color={ready ? S.accent : S.dim}>{isNew ? 'Create' : 'Save'}</T>
          </Pressable>
        }
      />
      <KeyboardAwareScrollView indicatorStyle="white" keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled" bottomOffset={24} contentContainerStyle={{ paddingTop: 14, paddingBottom: insets.bottom + 60, gap: 24 }}>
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
        {main || !offered.length ? null : (
          <View>
            <View style={st.head}>
              <Heading>Projects</Heading>
            </View>
            <View style={st.group}>
              {offered.map((p, i) => {
                const on = mine.has(p);
                return (
                  <Pressable key={p} onPress={() => flip(p)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={({ pressed }) => [st.row, pressed && { backgroundColor: S.press }]}>
                    {i ? <Rule left={16} /> : null}
                    <T w="medium" size={15} lh={20} color="#fff" numberOfLines={1} style={{ flex: 1 }}>{channels[p]?.title ?? p}</T>
                    <View style={[s.box, on && { backgroundColor: C.accent, borderColor: C.accent }]}>{on ? <Icon name="checkmark" size={12} color={C.ink} weight="heavy" /> : null}</View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
        {isNew || main ? null : (
          <View style={st.group}>
            <Pressable disabled={busy} onPress={() => (tap(), remove())} accessibilityRole="button" style={({ pressed }) => [st.row, pressed && { backgroundColor: S.press }]}>
              <T w="semibold" size={15} lh={20} color={C.redText}>Delete workspace</T>
            </Pressable>
          </View>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  input: { marginHorizontal: 16, height: 50, paddingHorizontal: 14, borderRadius: 12, borderCurve: 'continuous', borderWidth: 1, borderColor: S.edge, backgroundColor: S.field, color: '#fff', fontFamily: F.regular, fontSize: 16 },
  box: { width: 22, height: 22, borderRadius: 7, borderCurve: 'continuous', borderWidth: 2, borderColor: S.dim, alignItems: 'center', justifyContent: 'center' },
});
