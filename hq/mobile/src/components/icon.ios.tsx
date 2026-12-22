import { SymbolView, type SymbolWeight } from 'expo-symbols';
import type { StyleProp, ViewStyle } from 'react-native';

import { ICONS, type IconName } from '@/icons';
import { C } from '@/theme';

// SF Symbols come with iOS.
export function Icon({ name, size = 20, color = C.icon, weight = 'medium', style }: { name: IconName; size?: number; color?: string; weight?: SymbolWeight; style?: StyleProp<ViewStyle> }) {
  return <SymbolView name={ICONS[name].ios} size={size} tintColor={color} weight={weight} style={[{ width: size, height: size }, style]} />;
}
