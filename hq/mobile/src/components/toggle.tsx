import { Switch } from 'react-native';

import { C } from '@/theme';

// The browser's stand-in for SwiftUI's switch (toggle.ios.tsx) and Material's (toggle.android.tsx).
export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: C.accent, false: '#3f4046' }} />;
}
