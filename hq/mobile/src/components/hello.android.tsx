import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BigButton } from '@/components/bigbutton';
import { Dots } from '@/components/dots';
import { Mark } from '@/components/mark';
import { Icon, T } from '@/components/ui';
import { land } from '@/land';
import { useActions, useSel } from '@/store';
import { C } from '@/theme';

// Three ways in, the easiest first: scan the code the server shows, type its address, or look around without a server.
export function Hello() {
  const insets = useSafeAreaInsets();
  const { tryDemo } = useActions();
  const notice = useSel((s) => s.notice);
  return (
    <View style={{ flex: 1, backgroundColor: C.base, paddingTop: insets.top }}>
      <View style={st.top}>
        <Dots step={16} fade />
        <Mark size={96} />
        <T w="heavy" size={32} lh={40} color="#fff" style={{ marginTop: 14, letterSpacing: -0.6 }} accessibilityRole="header">Chatforce</T>
      </View>
      <View style={[st.ways, { paddingBottom: insets.bottom + 24 }]}>
        {notice ? (
          <View style={st.notice}>
            <Icon name="about" size={20} color={C.amber} />
            <T size={14} lh={20} color={C.sub} style={{ flex: 1 }}>{notice}</T>
          </View>
        ) : null}
        <BigButton label="Scan code" icon="scan" onPress={() => router.push('/scan')} />
        <BigButton label="Enter address" kind="tonal" onPress={() => router.push('/address')} />
        <BigButton
          label="Try the demo"
          kind="text"
          onPress={() => {
            tryDemo();
            land('/');
          }}
        />
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  top: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ways: { gap: 12, paddingHorizontal: 24, width: '100%', maxWidth: 560, alignSelf: 'center' },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 16, backgroundColor: 'rgba(240,178,50,0.1)' },
});
