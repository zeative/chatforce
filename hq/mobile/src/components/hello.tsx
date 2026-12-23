import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useRef } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

import { openSetup, useSignIn } from '@/components/signin';
import { Icon, Press, T, tap } from '@/components/ui';
import { land } from '@/land';
import { useActions, useSel } from '@/store';
import { C } from '@/theme';

// The same server address you open on the web, plus its password or a code from it. Nothing else.
export function Hello() {
  const { tryDemo } = useActions();
  const notice = useSel((s) => s.notice);
  const f = useSignIn();
  const pw = useRef<TextInputInstance>(null);
  const go = () => {
    tap();
    if (f.go() === 'secret') pw.current?.focus();
  };
  const demo = () => {
    tap();
    tryDemo();
    land('/');
  };

  return (
    <KeyboardAvoidingView behavior="padding" automaticOffset style={{ flex: 1, backgroundColor: C.base, justifyContent: 'center', padding: 24 }}>
      <View style={st.card}>
        <Image source={require('@/assets/images/splash-icon.png')} style={{ width: 56, height: 56, alignSelf: 'center' }} />
        <T w="heavy" size={22} lh={28} color="#fff" style={{ textAlign: 'center', marginTop: 14, marginBottom: 18 }}>Sign in to Chatforce</T>
        {notice ? (
          <View style={st.notice}>
            <Icon name="about" size={14} color={C.amber} />
            <T size={14} lh={19} color={C.sub} style={{ flex: 1 }}>{notice}</T>
          </View>
        ) : null}
        <T w="bold" size={12} lh={16} color={C.muted} style={st.label}>SERVER</T>
        <TextInput
          value={f.server}
          onChangeText={f.setServer}
          style={st.input}
          placeholder="chatforce.example.com"
          placeholderTextColor={C.dim}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          textContentType="URL"
          returnKeyType="next"
          onSubmitEditing={() => pw.current?.focus()}
          keyboardAppearance="dark"
          selectionColor={C.accent}
          editable={!f.busy}
          accessibilityLabel="Server"
        />
        <T w="bold" size={12} lh={16} color={C.muted} style={st.label}>PASSWORD OR CODE</T>
        <TextInput
          ref={pw}
          value={f.secret}
          onChangeText={f.setSecret}
          style={st.input}
          secureTextEntry
          keyboardAppearance="dark"
          textContentType="password"
          returnKeyType="go"
          selectionColor={C.accent}
          onSubmitEditing={go}
          editable={!f.busy}
          accessibilityLabel="Password or code"
        />
        {f.error ? (
          <T size={14} lh={19} color={C.redText} style={{ marginTop: 10 }} accessibilityLiveRegion="polite">
            {f.error.text}
          </T>
        ) : null}
        {f.error?.setup ? (
          <Press style={[st.btn, { backgroundColor: C.raised, marginTop: 14 }]} onPress={() => (tap(), openSetup(f.error!.setup!))} down={0.6} accessibilityRole="link">
            <T w="bold" size={16} color={C.text}>Set it up in the browser</T>
          </Press>
        ) : null}
        <Press style={[st.btn, f.busy && { opacity: 0.7 }]} onPress={go} disabled={f.busy} accessibilityRole="button">
          {f.busy ? <ActivityIndicator color={C.ink} /> : <T w="bold" size={16} color={C.ink}>Sign in</T>}
        </Press>
        <Press style={[st.btn, { backgroundColor: C.raised, marginTop: 10 }]} onPress={() => (tap(), router.push('/scan'))} disabled={f.busy} down={0.6} accessibilityRole="button">
          <Icon name="scan" size={18} color={C.text} />
          <T w="bold" size={16} color={C.text}>Scan code</T>
        </Press>
      </View>
      <Press onPress={demo} hitSlop={10} style={{ alignSelf: 'center', marginTop: 18 }}>
        <T w="semibold" size={15} lh={20} color={C.muted}>
          {'No server yet? '}
          <T w="semibold" size={15} lh={20} color={C.accent}>Try the demo</T>
        </T>
      </Press>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  card: { borderRadius: 20, backgroundColor: C.surface, padding: 22 },
  label: { marginTop: 10, marginBottom: 6, letterSpacing: 0.3 },
  input: { height: 46, borderRadius: 10, backgroundColor: C.deep, paddingHorizontal: 12, color: C.text, fontSize: 16, fontFamily: 'DMSans_400Regular' },
  btn: { height: 48, borderRadius: 12, backgroundColor: C.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 20 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, backgroundColor: 'rgba(240,178,50,0.1)', marginBottom: 6 },
});
