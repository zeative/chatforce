import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, Press, T } from '@/components/ui';
import { C } from '@/theme';

// Material's segmented buttons: one of a few, the chosen one filled and checked.
export function Segmented<O extends string>({ options, value, onChange, style }: { options: readonly O[]; value: O; onChange: (v: O) => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: 'row', minHeight: 40, borderRadius: 20, borderWidth: 1, borderColor: C.edge, overflow: 'hidden' }, style]} accessibilityRole="tablist">
      {options.map((o, i) => {
        const on = o === value;
        return (
          <Press key={o} onPress={() => onChange(o)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8 }, i > 0 && { borderLeftWidth: 1, borderLeftColor: C.edge }, on && { backgroundColor: C.sel }]}>
            {on ? <Icon name="check" size={18} color={C.text} /> : null}
            <T w="semibold" size={14} lh={20} color={on ? C.text : C.sub} numberOfLines={1}>{o}</T>
          </Press>
        );
      })}
    </View>
  );
}
