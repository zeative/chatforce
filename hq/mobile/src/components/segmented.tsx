import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Press, T } from '@/components/ui';
import { C } from '@/theme';

// The browser's stand-in for SwiftUI's control (segmented.ios.tsx) and Material's (segmented.android.tsx).
export function Segmented<T extends string>({ options, value, onChange, style }: { options: readonly T[]; value: T; onChange: (v: T) => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: 'row', padding: 2, borderRadius: 9, backgroundColor: C.raised }, style]}>
      {options.map((o) => (
        <Press key={o} onPress={() => onChange(o)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 7, backgroundColor: o === value ? C.sel : 'transparent' }}>
          <T w="semibold" size={13} lh={17} color={C.text}>{o}</T>
        </Press>
      ))}
    </View>
  );
}
