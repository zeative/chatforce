import { Host, Picker, Text } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import type { StyleProp, ViewStyle } from 'react-native';

import { tap } from '@/components/ui';

// The iOS segmented control, drawn by SwiftUI.
export function Segmented<T extends string>({ options, value, onChange, style }: { options: readonly T[]; value: T; onChange: (v: T) => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Host style={style}>
      <Picker
        modifiers={[pickerStyle('segmented')]}
        selection={value}
        onSelectionChange={(v) => {
          tap();
          onChange(v as T);
        }}>
        {options.map((o) => (
          <Text key={o} modifiers={[tag(o)]}>
            {o}
          </Text>
        ))}
      </Picker>
    </Host>
  );
}
