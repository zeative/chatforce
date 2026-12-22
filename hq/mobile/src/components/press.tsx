import type { ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

export type PressProps = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  // How it looks held down on iOS: a number fades it, a colour fills it, nothing leaves it alone. Android ripples instead.
  down?: number | string;
  // An icon button: on Android its ripple is a circle around the icon.
  round?: boolean;
  // Sits on orange, so Android's ripple is dark.
  onAccent?: boolean;
  children?: ReactNode;
};

// Everything that can be tapped.
export function Press({ style, down, round: _round, onAccent: _on, ...rest }: PressProps) {
  if (down === undefined) return <Pressable {...rest} style={style} />;
  return <Pressable {...rest} style={({ pressed }) => [style, pressed && (typeof down === 'number' ? { opacity: down } : { backgroundColor: down })]} />;
}
