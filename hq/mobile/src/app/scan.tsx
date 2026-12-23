import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, Mask, Path, Rect } from 'react-native-svg';

import { failure, openSetup, type Failure } from '@/components/signin';
import { Icon, Press, T, tap, thud } from '@/components/ui';
import { hostOf, parsePair } from '@/hq/address';
import { land } from '@/land';
import { android } from '@/platform';
import { useActions } from '@/store';
import { C } from '@/theme';

// Points the camera at the code on the server's Connect a phone page. Coming here is what asks for the camera; anything
// that isn't a Chatforce link is ignored.
export default function Scan() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { pair } = useActions();
  const [permission, ask, look] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const last = useRef('');

  const asked = useRef(false);
  useEffect(() => {
    if (!permission || permission.granted || !permission.canAskAgain || asked.current) return;
    asked.current = true;
    ask();
  }, [permission, ask]);
  // Back from the phone's settings, where the camera may have been turned on.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => void (s === 'active' && look()));
    return () => sub.remove();
  }, [look]);

  const read = useCallback(
    async (data: string) => {
      if (busy || data === last.current) return;
      const link = parsePair(data);
      if (!link) return;
      // The same code isn't tried twice: it works once.
      last.current = data;
      thud();
      setError(null);
      setBusy(hostOf(link.base));
      try {
        await pair(link.base, link.code);
        land('/');
      } catch (e) {
        thud();
        setError(failure(e));
      }
      setBusy(null);
    },
    [busy, pair],
  );
  const typeIt = () => {
    tap();
    if (android) router.replace('/address');
    else router.back();
  };

  const box = Math.min(280, width - 96, height - 360);
  const x = (width - box) / 2;
  const y = Math.max(insets.top + 150, (height - box) / 2 - 29);
  const on = !!permission?.granted;
  const denied = !!permission && !on && !permission.canAskAgain;
  return (
    <View style={{ flex: 1, backgroundColor: '#0c0c0e' }}>
      {on ? (
        <>
          <CameraView style={StyleSheet.absoluteFill} facing="back" enableTorch={torch} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={busy ? undefined : ({ data }) => read(data)} />
          <Frame width={width} height={height} x={x} y={y} box={box} />
        </>
      ) : null}
      <View style={[st.bar, { paddingTop: insets.top }]}>
        <Press round onPress={() => (tap(), router.back())} accessibilityRole="button" accessibilityLabel="Close" style={st.btn} down={0.6}>
          <Icon name="close" size={24} color="#fff" />
        </Press>
        {on ? (
          <Press round onPress={() => (tap(), setTorch(!torch))} accessibilityRole="switch" accessibilityState={{ checked: torch }} accessibilityLabel="Light" style={st.btn} down={0.6}>
            <Icon name={torch ? 'torchOn' : 'torch'} size={24} color="#fff" />
          </Press>
        ) : null}
      </View>
      {on ? (
        <View style={[st.words, { top: 0, height: y - 20 }]} pointerEvents="none" accessibilityLiveRegion="polite">
          <T w="bold" size={20} lh={28} color={error ? C.redText : '#fff'} style={{ textAlign: 'center' }}>{error?.text ?? (busy ? `Connecting to ${busy}` : 'Scan the code on your computer')}</T>
        </View>
      ) : null}
      {busy ? <ActivityIndicator size="large" color="#fff" style={{ position: 'absolute', left: x, top: y, width: box, height: box }} /> : null}
      {permission && !on && permission.status !== 'undetermined' ? (
        <View style={st.off}>
          <Icon name="scan" size={48} color={C.muted} />
          <T w="bold" size={20} lh={28} color="#fff" style={{ textAlign: 'center' }}>The camera is off for Chatforce</T>
          <Press onPress={() => (tap(), denied ? Linking.openSettings() : ask())} accessibilityRole="button" onAccent style={[st.pill, { backgroundColor: C.accent }]} down={0.7}>
            <T w="bold" size={14} lh={20} color={C.ink}>{denied ? 'Open settings' : 'Turn on'}</T>
          </Press>
        </View>
      ) : null}
      <View style={[st.foot, { bottom: insets.bottom + 48 }]}>
        {error?.setup ? (
          <Press onPress={() => (tap(), openSetup(error.setup!))} accessibilityRole="link" style={[st.pill, { backgroundColor: C.accent }]} onAccent down={0.7}>
            <T w="bold" size={14} lh={20} color={C.ink}>Set it up in the browser</T>
          </Press>
        ) : null}
        <Press onPress={typeIt} accessibilityRole="button" style={st.pill} down={0.7}>
          <T w="bold" size={14} lh={20} color="#fff">Enter address</T>
        </Press>
      </View>
    </View>
  );
}

// Everything but the square is dimmed; four corners hold it.
function Frame({ width, height, x, y, box }: { width: number; height: number; x: number; y: number; box: number }) {
  const r = 28;
  const n = 56;
  const c = (sx: number, sy: number) => {
    const px = sx > 0 ? x : x + box;
    const py = sy > 0 ? y : y + box;
    return `M${px} ${py + sy * n}V${py + sy * r}Q${px} ${py} ${px + sx * r} ${py}H${px + sx * n}`;
  };
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <Mask id="hole">
          <Rect width={width} height={height} fill="#fff" />
          <Rect x={x} y={y} width={box} height={box} rx={r} fill="#000" />
        </Mask>
      </Defs>
      <Rect width={width} height={height} fill="rgba(12,12,14,0.62)" mask="url(#hole)" />
      <Path d={[c(1, 1), c(-1, 1), c(1, -1), c(-1, -1)].join('')} stroke="#fff" strokeWidth={4} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4, zIndex: 2 },
  btn: { width: 48, height: 48, marginVertical: 8, alignItems: 'center', justifyContent: 'center' },
  words: { position: 'absolute', left: 32, right: 32, justifyContent: 'flex-end' },
  off: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 },
  foot: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 12 },
  pill: { minHeight: 40, paddingHorizontal: 20, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#45464c' },
});
