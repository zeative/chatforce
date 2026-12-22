import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import type { PressProps } from '@/components/press';
import { C } from '@/theme';

const WHITE = 'rgba(255,255,255,0.1)';
const INK = 'rgba(27,27,31,0.12)';

// Everything that can be tapped: a Material ripple from the finger over the whole shape, or a 48 dp circle around an icon.
// A keyboard or D-pad draws an orange line around what it's on.
export function Press({ style, down: _down, round, onAccent, onFocus, onBlur, ...rest }: PressProps) {
  const [focus, setFocus] = useState(false);
  const s = StyleSheet.flatten(style);
  const shaped = !round && !!s && Object.keys(s).some((k) => /Radius$/.test(k));
  return (
    <Pressable
      {...rest}
      onFocus={(e) => (setFocus(true), onFocus?.(e))}
      onBlur={(e) => (setFocus(false), onBlur?.(e))}
      android_ripple={{ color: onAccent ? INK : WHITE, foreground: true, ...(round ? { borderless: true, radius: 24 } : {}) }}
      style={[shaped && { overflow: 'hidden' }, s, focus && { outlineWidth: 3, outlineColor: C.accent, outlineStyle: 'solid', outlineOffset: -3 }]}
    />
  );
}
