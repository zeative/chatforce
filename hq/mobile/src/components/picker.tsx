import { Host, Picker as SwiftPicker, Text } from '@expo/ui/swift-ui';
import { pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers';

import { tap } from '@/components/ui';
import { C } from '@/theme';

export type PickOpt = { value: string; label: string };
// SwiftUI can't tag an empty string, so "" (the default) travels as this.
const NONE = '__none__';

// The iOS menu picker, drawn by SwiftUI: the chosen option and ⌃⌄, a menu of the rest on tap.
export function Picker({ value, options, onChange, label, disabled }: { value: string; options: PickOpt[]; onChange: (v: string) => void; label: string; disabled?: boolean }) {
  return (
    <Host matchContents>
      <SwiftPicker
        label={label}
        modifiers={[pickerStyle('menu'), tint(disabled ? C.dim : C.muted)]}
        selection={value || NONE}
        onSelectionChange={(v) => {
          if (disabled) return;
          tap();
          const next = v === NONE ? '' : String(v);
          if (next !== value) onChange(next);
        }}>
        {options.map((o) => (
          <Text key={o.value || NONE} modifiers={[tag(o.value || NONE)]}>
            {o.label}
          </Text>
        ))}
      </SwiftPicker>
    </Host>
  );
}
