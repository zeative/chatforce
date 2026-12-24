import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { View, type TextInputInstance } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BigButton } from '@/components/bigbutton';
import { openSetup, useSignIn } from '@/components/signin';
import { TextField } from '@/components/textfield';
import { TopBar } from '@/components/topbar';
import { Icon, Press } from '@/components/ui';
import { android } from '@/platform';
import { useSel } from '@/store';
import { C } from '@/theme';

// The way in for a phone without a camera at hand: an address, and the password or a code. With an `id` it's an
// environment you know, which only wants the second.
export default function Address() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const at = useSel((s) => s.envs.find((e) => e.id === id));
  const f = useSignIn(at?.host);
  const [open, setOpen] = useState(false);
  const address = useRef<TextInputInstance>(null);
  const secret = useRef<TextInputInstance>(null);
  const go = () => {
    const need = f.go();
    if (need) (need === 'address' ? address : secret).current?.focus();
  };
  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      <TopBar title={at?.name ?? 'Add environment'} />
      <KeyboardAwareScrollView bottomOffset={96} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: 12, paddingBottom: insets.bottom + 24, gap: 20, width: '100%', maxWidth: 592, alignSelf: 'center' }}>
        <TextField
          ref={address}
          label="Address"
          value={f.server}
          onChangeText={f.setServer}
          autoFocus={!f.server}
          style={at && { color: C.muted }}
          error={f.error?.at === 'address' ? f.error.text : undefined}
          placeholder="chatforce.example.com"
          keyboardType="url"
          autoComplete="url"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => secret.current?.focus()}
          editable={!f.busy && !at}
        />
        {f.error?.setup ? (
          <View style={{ marginHorizontal: 16 }}>
            <BigButton label="Set it up in the browser" icon="outside" kind="tonal" role="link" onPress={() => openSetup(f.error!.setup!)} />
          </View>
        ) : null}
        <TextField
          ref={secret}
          label="Password or code"
          value={f.secret}
          onChangeText={f.setSecret}
          autoFocus={!!f.server}
          error={f.error?.at === 'secret' ? f.error.text : undefined}
          secureTextEntry={!open}
          autoComplete="current-password"
          returnKeyType="go"
          onSubmitEditing={go}
          editable={!f.busy}
          end={
            <Press round onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityLabel={open ? 'Hide password' : 'Show password'} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={open ? 'hide' : 'show'} size={android ? 24 : 19} color={C.muted} />
            </Press>
          }
        />
        <View style={{ marginHorizontal: 16 }}>
          <BigButton label="Sign in" busy={f.busy} onPress={go} />
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}
