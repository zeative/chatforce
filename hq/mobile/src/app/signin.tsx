import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

import { T, tap } from '@/components/ui';
import { server as demoServer } from '@/data';
import { useStore } from '@/store';
import { C } from '@/theme';

// The same server address you open on the web, plus its password. Nothing else.
export default function SignIn() {
  const { setSignedIn } = useStore();
  const [server, setServer] = useState(demoServer);
  const [pw, setPw] = useState('');
  const go = () => {
    tap();
    setSignedIn(true);
    router.replace('/');
  };
  return (
    <KeyboardAvoidingView behavior="padding" automaticOffset style={{ flex: 1, backgroundColor: C.base, justifyContent: 'center', padding: 24 }}>
      <View style={st.card}>
        <Image source={require('@/assets/images/splash-icon.png')} style={{ width: 56, height: 56, alignSelf: 'center' }} />
        <T w="heavy" size={22} lh={28} color="#fff" style={{ textAlign: 'center', marginTop: 14, marginBottom: 18 }}>Sign in to Chatforce</T>
        <T w="bold" size={12} lh={16} color={C.muted} style={st.label}>SERVER</T>
        <TextInput value={server} onChangeText={setServer} style={st.input} autoCapitalize="none" autoCorrect={false} keyboardType="url" keyboardAppearance="dark" selectionColor={C.accent} />
        <T w="bold" size={12} lh={16} color={C.muted} style={st.label}>PASSWORD</T>
        <TextInput value={pw} onChangeText={setPw} style={st.input} secureTextEntry keyboardAppearance="dark" textContentType="password" selectionColor={C.accent} onSubmitEditing={go} placeholder="Any password works in this preview" placeholderTextColor={C.dim} />
        <Pressable style={st.btn} onPress={go}>
          <T w="bold" size={16} color={C.ink}>Sign in</T>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  card: { borderRadius: 20, backgroundColor: C.surface, padding: 22 },
  label: { marginTop: 10, marginBottom: 6, letterSpacing: 0.3 },
  input: { height: 46, borderRadius: 10, backgroundColor: C.deep, paddingHorizontal: 12, color: C.text, fontSize: 16, fontFamily: 'DMSans_400Regular' },
  btn: { height: 48, borderRadius: 12, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', marginTop: 20 },
});
