import type { SymbolWeight } from 'expo-symbols';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { GLYPHS } from '@/glyphs';
import { ICONS, type IconName } from '@/icons';
import { android } from '@/platform';
import { C } from '@/theme';

// Material Symbols come in one weight here; a heavier SF Symbol becomes a slightly heavier line.
const LINE: Partial<Record<SymbolWeight, number>> = { semibold: 14, bold: 26, heavy: 40 };

// Material Symbols on Android, and in the browser. They sit inside a margin SF Symbols don't have, so where a screen
// gives an iPhone size the picture is drawn a little larger; Android's own sizes (24, 20, 18) are exact.
export function Icon({ name, size = 20, color = C.icon, weight = 'medium', style, exact = android }: { name: IconName; size?: number; color?: string; weight?: SymbolWeight; style?: StyleProp<ViewStyle>; exact?: boolean }) {
  const px = exact ? size : Math.round(size * 1.18);
  const line = LINE[weight];
  return (
    <View style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]} pointerEvents="none">
      <Svg width={px} height={px} viewBox="0 -960 960 960" style={{ margin: (size - px) / 2 }}>
        <Path d={GLYPHS[ICONS[name].android]} fill={color} stroke={line ? color : undefined} strokeWidth={line} strokeLinejoin="round" />
      </Svg>
    </View>
  );
}
