import { Switch } from 'react-native';

import { C } from '@/theme';

// SwiftUI isn't on the web; the plain switch is fine there.
export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: C.accent, false: '#3f4046' }} />;
}
