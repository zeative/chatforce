import { Image } from 'expo-image';
import { useEffect, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { Easing, interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { SvgXml } from 'react-native-svg';

import { tap } from '@/components/haptics';
import { Press, type PressProps } from '@/components/press';
import { hairStyles, type PersonId } from '@/data';
import { LOGOS } from '@/logos';
import { android } from '@/platform';
import { usePerson, useSel } from '@/store';
import { C, F } from '@/theme';

// The parts every screen reaches for, whichever platform file draws them.
export { tap, thud } from '@/components/haptics';
export { Icon } from '@/components/icon';
export { Press } from '@/components/press';

type W = 'regular' | 'medium' | 'semibold';
export function T({ w = 'regular', size = 16, lh, color = C.sub, style, ...rest }: TextProps & { w?: W; size?: number; lh?: number; color?: string }) {
  return <Text {...rest} style={[{ fontFamily: F[w], fontSize: size, lineHeight: lh ?? Math.round(size * 1.375), color, ...(android ? { includeFontPadding: false } : {}) }, style]} />;
}

// A brand's own logo, in its own colours (hq/public/logos). False when we don't have it, so a plain icon can stand in.
export const hasLogo = (name?: string | null): name is string => !!name && name in LOGOS;
export function Logo({ name, size = 22, faint }: { name: string; size?: number; faint?: boolean }) {
  return <SvgXml xml={LOGOS[name]} width={size} height={size} opacity={faint ? 0.4 : 1} />;
}

// A row of a list: lighter while it's held down.
export function Row(props: PressProps) {
  return <Press down="rgba(255,255,255,0.06)" {...props} />;
}

// Open Peeps on the member's colour, the web's own faces.
export function Avatar({ id, size = 40 }: { id: PersonId; size?: number }) {
  const p = usePerson(id);
  const hair = useSel((s) => (s.mode === 'demo' ? s.hair : -1));
  const src = id === 'owner' && hair >= 0 ? hairStyles[hair] : p.avatar;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: p.color, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      <Face src={src} size={size} name={p.name} />
    </View>
  );
}

// A bundled face, a face drawn from SVG markup, or their initials when there is neither.
export function Face({ src, size, name }: { src: number | string; size: number; name: string }) {
  if (typeof src === 'string' && src.startsWith('<svg')) return <SvgXml xml={src} width={size} height={size} />;
  // A bundled image is a number on iOS and an object on the web.
  if (src && typeof src !== 'string') return <Image source={src} style={{ width: size, height: size }} contentFit="cover" transition={0} />;
  return (
    <T w="semibold" size={Math.round(size * 0.38)} lh={Math.round(size * 0.5)} color={C.text}>
      {initials(name)}
    </T>
  );
}
export function initials(name: string) {
  const w = name.replace(/[^\p{L}\p{N}\s-]/gu, '').split(/[\s-]+/).filter(Boolean);
  if (!w.length) return '?';
  return (w.length === 1 ? w[0].slice(0, 2) : w[0][0] + w[1][0]).toUpperCase();
}

// Who takes part, a few faces laid over each other.
export function Faces({ ids, size = 20, ring = C.base }: { ids: PersonId[]; size?: number; ring?: string }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      {ids.map((id, i) => (
        <View key={id} style={{ marginLeft: i ? -size / 4 - 2 : -1.5, borderRadius: size, borderWidth: 1.5, borderColor: ring }}>
          <Avatar id={id} size={size} />
        </View>
      ))}
    </View>
  );
}

// Something new: orange, since it's yours to read.
export const Dot = () => <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.accent }} accessible accessibilityLabel="Unread" />;

// A quiet word beside a title: "Demo".
export function Tag({ children }: { children: string }) {
  return (
    <View style={{ borderRadius: 9, paddingHorizontal: 8, height: 20, justifyContent: 'center', backgroundColor: C.sel }}>
      <T w="medium" size={12} lh={16} color={C.muted}>{children}</T>
    </View>
  );
}

// A button inside a card: the main one orange, a quiet one grey, or words only.
export function Button({ label, kind = 'main', busy, off, onPress, role = 'button' }: { label: string; kind?: 'main' | 'quiet' | 'plain'; busy?: boolean; off?: boolean; onPress: () => void; role?: 'button' | 'link' }) {
  const color = kind === 'main' ? C.ink : C.text;
  return (
    <Press onPress={() => (tap(), onPress())} disabled={busy || off} hitSlop={4} onAccent={kind === 'main'} down={0.7} accessibilityRole={role} accessibilityState={{ busy, disabled: off }} style={[s.button, kind === 'main' && { backgroundColor: C.accent }, kind === 'quiet' && { backgroundColor: C.sel }, off && { opacity: 0.45 }]}>
      {busy ? <ActivityIndicator size="small" color={color} /> : null}
      <T w={kind === 'main' ? 'semibold' : 'medium'} size={14} lh={20} color={color}>{label}</T>
    </Press>
  );
}

// The live phrase shimmers, as on the web. Still under Reduce Motion.
export function Shimmer({ children, size = 13, style }: { children: ReactNode; size?: number; style?: StyleProp<TextStyle> }) {
  const reduce = useReducedMotion();
  const v = useSharedValue(0);
  useEffect(() => {
    if (!reduce) v.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [reduce, v]);
  const st = useAnimatedStyle(() => ({ color: interpolateColor(v.value, [0, 1], [C.muted, C.text]) }));
  return (
    <Animated.Text numberOfLines={1} style={[{ fontFamily: F.medium, fontSize: size, lineHeight: Math.round(size * 1.3) }, st, style]}>
      {children}
    </Animated.Text>
  );
}

// Filters a list: a pill, filled when it's the one.
export function Chip({ label, on, onPress }: { label: string; on?: boolean; onPress?: () => void }) {
  return (
    <Press
      onPress={() => {
        tap();
        onPress?.();
      }}
      hitSlop={{ top: 8, bottom: 8 }}
      accessibilityRole="button"
      accessibilityState={{ selected: !!on }}
      style={[s.chip, on && { backgroundColor: C.sel, borderColor: 'transparent' }]}>
      <T w="medium" size={14} lh={20} color={on ? C.text : C.muted}>{label}</T>
    </Press>
  );
}

// The name over a group of rows.
export function Section({ children, style }: { children: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ paddingHorizontal: 16, paddingTop: 20, paddingBottom: 8 }, style]}>
      <T w="medium" size={13} lh={18} color={C.muted} accessibilityRole="header">{children}</T>
    </View>
  );
}

const s = StyleSheet.create({
  chip: { justifyContent: 'center', minHeight: 32, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: C.line },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 36, paddingHorizontal: 14, borderRadius: 8 },
});
