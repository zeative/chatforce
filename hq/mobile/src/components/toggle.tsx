import { Host, Toggle as SwiftToggle } from '@expo/ui/swift-ui';
import { labelsHidden, tint } from '@expo/ui/swift-ui/modifiers';

import { tap } from '@/components/ui';
import { C } from '@/theme';

// The iOS switch drawn by SwiftUI. React Native's own Switch keeps the old 51×31 frame, but iOS 26 draws a wider
// Liquid Glass switch, so it spilled out of its box: off-centre in the row and against the right edge.
export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <Host matchContents>
      <SwiftToggle
        isOn={value}
        label={label}
        modifiers={[labelsHidden(), tint(C.accent)]}
        onIsOnChange={(v) => {
          tap();
          onChange(v);
        }}
      />
    </Host>
  );
}
