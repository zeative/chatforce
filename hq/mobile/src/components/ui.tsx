import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { SymbolView, type SFSymbol, type SymbolWeight } from 'expo-symbols';
import { useEffect, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { Easing, interpolateColor, useAnimatedStyle, useSharedValue, withRepeat, withTiming, useReducedMotion } from 'react-native-reanimated';
import { SvgXml } from 'react-native-svg';

import { hairStyles, type PersonId } from '@/data';
import { LOGOS } from '@/logos';
import { usePerson, useSel } from '@/store';
import { C, F } from '@/theme';

type W = 'regular' | 'medium' | 'semibold' | 'bold' | 'heavy';
export function T({ w = 'regular', size = 16, lh, color = C.sub, style, ...rest }: TextProps & { w?: W; size?: number; lh?: number; color?: string }) {
  return <Text {...rest} style={[{ fontFamily: F[w], fontSize: size, lineHeight: lh ?? Math.round(size * 1.375), color }, style]} />;
}

export function Icon({ name, size = 20, color = C.icon, weight = 'medium', style }: { name: SFSymbol; size?: number; color?: string; weight?: SymbolWeight; style?: StyleProp<ViewStyle> }) {
  return <SymbolView name={name} size={size} tintColor={color} weight={weight} style={[{ width: size, height: size }, style]} />;
}

// A brand's own logo, in its own colours (hq/public/logos). False when we don't have it, so a plain icon can stand in.
export const hasLogo = (name?: string | null): name is string => !!name && name in LOGOS;
export function Logo({ name, size = 22, faint }: { name: string; size?: number; faint?: boolean }) {
  return <SvgXml xml={LOGOS[name]} width={size} height={size} opacity={faint ? 0.4 : 1} />;
}

export const tap = () => Haptics.selectionAsync();
export const thud = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

// A row that dims while pressed, the way iOS list rows do.
export function Row({ style, children, ...rest }: PressableProps & { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <Pressable {...rest} style={({ pressed }) => [style, pressed && { backgroundColor: 'rgba(255,255,255,0.06)' }]}>
      {children}
    </Pressable>
  );
}

// Open Peeps on the member's colour, the web's own faces.
export function Avatar({ id, size = 40, status, ring, ringColor = C.base }: { id: PersonId; size?: number; status?: boolean; ring?: boolean; ringColor?: string }) {
  const p = usePerson(id);
  const hair = useSel((s) => (s.mode === 'demo' ? s.hair : -1));
  const src = id === 'owner' && hair >= 0 ? hairStyles[hair] : p.avatar;
  const dot = size >= 72 ? 22 : size >= 36 ? 14 : 11;
  return (
    <View style={{ width: size, height: size }}>
      {ring ? <Ring size={size} /> : null}
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: p.color, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
        <Face src={src} size={size} name={p.name} />
      </View>
      {status ? (
        <View style={{ position: 'absolute', right: -2, bottom: -2, width: dot + 2, height: dot + 2, borderRadius: dot, backgroundColor: C.green, borderWidth: size >= 72 ? 4 : 2.5, borderColor: ringColor }} />
      ) : null}
    </View>
  );
}

// A bundled face, a face drawn from SVG markup, or their initials when there is neither.
export function Face({ src, size, name }: { src: number | string; size: number; name: string }) {
  if (typeof src === 'string' && src.startsWith('<svg')) return <SvgXml xml={src} width={size} height={size} />;
  // A bundled image is a number on iOS and an object on the web.
  if (src && typeof src !== 'string') return <Image source={src} style={{ width: size, height: size }} contentFit="cover" transition={0} />;
  return (
    <T w="bold" size={Math.round(size * 0.38)} lh={Math.round(size * 0.5)} color="#fff">
      {initials(name)}
    </T>
  );
}
export function initials(name: string) {
  const w = name.replace(/[^\p{L}\p{N}\s-]/gu, '').split(/[\s-]+/).filter(Boolean);
  if (!w.length) return '?';
  return (w.length === 1 ? w[0].slice(0, 2) : w[0][0] + w[1][0]).toUpperCase();
}

// The green ring around someone at work breathes slowly, as on the web.
function Ring({ size }: { size: number }) {
  const reduce = useReducedMotion();
  const v = useSharedValue(0);
  useEffect(() => {
    if (!reduce) v.value = withRepeat(withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [reduce, v]);
  const st = useAnimatedStyle(() => ({ borderColor: interpolateColor(v.value, [0, 1], [C.green, 'rgba(35,165,90,0.35)']) }));
  return <Animated.View style={[{ position: 'absolute', left: -3.5, top: -3.5, width: size + 7, height: size + 7, borderRadius: (size + 7) / 2, borderWidth: 2 }, st]} />;
}

export function Stack3({ ids, size = 20, ring = C.surface }: { ids: PersonId[]; size?: number; ring?: string }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      {ids.map((id, i) => (
        <View key={id} style={{ marginLeft: i ? -5 : 0, borderRadius: size, borderWidth: 2, borderColor: ring }}>
          <Avatar id={id} size={size} />
        </View>
      ))}
    </View>
  );
}

export function Live() {
  return (
    <View style={{ backgroundColor: C.red, borderRadius: 4, paddingHorizontal: 4, height: 16, justifyContent: 'center' }}>
      <T w="heavy" size={11} lh={15} color="#fff" style={{ letterSpacing: 0.4 }}>LIVE</T>
    </View>
  );
}

export function Tag({ children }: { children: string }) {
  return (
    <View style={{ backgroundColor: C.accent, borderRadius: 4, paddingHorizontal: 5, height: 17, justifyContent: 'center' }}>
      <T w="heavy" size={11} lh={16} color={C.ink} style={{ letterSpacing: 0.4 }}>{children}</T>
    </View>
  );
}

// The live phrase shimmers, as on the web. Still under Reduce Motion.
export function Shimmer({ children, size = 13, style }: { children: ReactNode; size?: number; style?: StyleProp<TextStyle> }) {
  const reduce = useReducedMotion();
  const v = useSharedValue(0);
  useEffect(() => {
    if (!reduce) v.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [reduce, v]);
  const st = useAnimatedStyle(() => ({ color: interpolateColor(v.value, [0, 1], [C.muted, '#eceef0']) }));
  return (
    <Animated.Text numberOfLines={1} style={[{ fontFamily: F.medium, fontSize: size, lineHeight: Math.round(size * 1.3) }, st, style]}>
      {children}
    </Animated.Text>
  );
}

export function Chip({ label, on, onPress }: { label: string; on?: boolean; onPress?: () => void }) {
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={{ height: 34, paddingHorizontal: 14, borderRadius: 17, justifyContent: 'center', backgroundColor: on ? '#f1f1f2' : C.raised }}>
      <T w="semibold" size={14} lh={18} color={on ? C.ink : C.sub}>{label}</T>
    </Pressable>
  );
}

export function Divider({ label, red }: { label: string; red?: boolean }) {
  return (
    <View style={s.div}>
      <View style={[s.divLine, red && { backgroundColor: C.red }]} />
      {red ? (
        <View style={s.newTag}>
          <T w="heavy" size={10.5} lh={14} color="#fff" style={{ letterSpacing: 0.4 }}>{label}</T>
        </View>
      ) : (
        <T w="semibold" size={12} lh={16} color={C.muted} style={{ paddingHorizontal: 8 }}>{label}</T>
      )}
      {red ? null : <View style={s.divLine} />}
    </View>
  );
}

export function Section({ children, style }: { children: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 6 }, style]}>
      <T w="bold" size={12} lh={16} color={C.muted} style={{ letterSpacing: 0.3, textTransform: 'uppercase' }}>{children}</T>
    </View>
  );
}

const s = StyleSheet.create({
  div: { flexDirection: 'row', alignItems: 'center', marginVertical: 10, marginHorizontal: 16 },
  divLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.12)' },
  newTag: { backgroundColor: C.red, borderRadius: 4, paddingHorizontal: 4, marginLeft: -1 },
});
