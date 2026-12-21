import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

import { Icon, T, tap, thud } from '@/components/ui';
import { useActions, useSel } from '@/store';
import { C } from '@/theme';

// Where the address field starts: the last server you used, or one set for this build in .env.local (never committed).
const PRESET = process.env.EXPO_PUBLIC_HQ_URL ?? '';

// The same server address you open on the web, plus its password. Nothing else.
export default function SignIn() {
  const { signIn, tryDemo, lastServer } = useActions();
  const notice = useSel((s) => s.notice);
  const [server, setServer] = useState(() => (lastServer() ?? PRESET).replace(/^https:\/\//, ''));
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pwRef = useRef<TextInputInstance>(null);

  const go = async () => {
    if (busy) return;
    if (!server.trim()) return setError('Type the address you open HQ at.');
    if (!pw) {
      pwRef.current?.focus();
      return setError('Type the password.');
    }
    tap();
    setBusy(true);
    setError(null);
    try {
      await signIn(server, pw);
      setPw('');
      router.replace('/');
    } catch (e) {
      thud();
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const demo = () => {
    tap();
    tryDemo();
    router.replace('/');
  };

  return (
    <KeyboardAvoidingView behavior="padding" automaticOffset style={{ flex: 1, backgroundColor: C.base, justifyContent: 'center', padding: 24 }}>
      <View style={st.card}>
        <Image source={require('@/assets/images/splash-icon.png')} style={{ width: 56, height: 56, alignSelf: 'center' }} />
        <T w="heavy" size={22} lh={28} color="#fff" style={{ textAlign: 'center', marginTop: 14 }}>Sign in to Chatforce</T>
        <T size={14} lh={19} color={C.muted} style={{ textAlign: 'center', marginTop: 4, marginBottom: 14 }}>The same address and password as HQ on the web.</T>
        {notice ? (
          <View style={st.notice}>
            <Icon name="info.circle" size={14} color={C.amber} />
            <T size={14} lh={19} color={C.sub} style={{ flex: 1 }}>{notice}</T>
          </View>
        ) : null}
        <T w="bold" size={12} lh={16} color={C.muted} style={st.label}>SERVER</T>
        <TextInput
          value={server}
          onChangeText={(v) => {
            setServer(v);
            setError(null);
          }}
          style={st.input}
          placeholder="hq.example.com"
          placeholderTextColor={C.dim}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          textContentType="URL"
          returnKeyType="next"
          onSubmitEditing={() => pwRef.current?.focus()}
          keyboardAppearance="dark"
          selectionColor={C.accent}
          editable={!busy}
        />
        <T w="bold" size={12} lh={16} color={C.muted} style={st.label}>PASSWORD</T>
        <TextInput
          ref={pwRef}
          value={pw}
          onChangeText={(v) => {
            setPw(v);
            setError(null);
          }}
          style={st.input}
          secureTextEntry
          keyboardAppearance="dark"
          textContentType="password"
          returnKeyType="go"
          selectionColor={C.accent}
          onSubmitEditing={go}
          editable={!busy}
        />
        {error ? (
          <T size={14} lh={19} color={C.redText} style={{ marginTop: 10 }} accessibilityLiveRegion="polite">
            {error}
          </T>
        ) : null}
        <Pressable style={[st.btn, busy && { opacity: 0.7 }]} onPress={go} disabled={busy}>
          {busy ? <ActivityIndicator color={C.ink} /> : <T w="bold" size={16} color={C.ink}>Sign in</T>}
        </Pressable>
      </View>
      <Pressable onPress={demo} hitSlop={10} style={{ alignSelf: 'center', marginTop: 18 }}>
        <T w="semibold" size={15} lh={20} color={C.muted}>
          {'No HQ yet? '}
          <T w="semibold" size={15} lh={20} color={C.accent}>Try the demo</T>
        </T>
      </Pressable>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  card: { borderRadius: 20, backgroundColor: C.surface, padding: 22 },
  label: { marginTop: 10, marginBottom: 6, letterSpacing: 0.3 },
  input: { height: 46, borderRadius: 10, backgroundColor: C.deep, paddingHorizontal: 12, color: C.text, fontSize: 16, fontFamily: 'DMSans_400Regular' },
  btn: { height: 48, borderRadius: 12, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, backgroundColor: 'rgba(240,178,50,0.1)', marginBottom: 6 },
});
