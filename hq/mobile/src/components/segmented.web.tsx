import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { T } from '@/components/ui';
import { C } from '@/theme';

// Web stand-in for the SwiftUI control, so the screens still render in a browser.
export function Segmented<T extends string>({ options, value, onChange, style }: { options: readonly T[]; value: T; onChange: (v: T) => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: 'row', padding: 2, borderRadius: 9, backgroundColor: C.raised }, style]}>
      {options.map((o) => (
        <Pressable key={o} onPress={() => onChange(o)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 7, backgroundColor: o === value ? C.sel : 'transparent' }}>
          <T w="semibold" size={13} lh={17} color={C.text}>{o}</T>
        </Pressable>
      ))}
    </View>
  );
}
