import { View } from 'react-native';

import { android } from '@/platform';
import { C } from '@/theme';

// The grip at the top of a bottom sheet. iOS draws its own (sheetGrabberVisible); Android's sheets need one from us.
export function Handle() {
  if (!android) return null;
  return (
    <View style={{ alignItems: 'center', paddingVertical: 18 }} pointerEvents="none">
      <View style={{ width: 32, height: 4, borderRadius: 2, backgroundColor: C.muted }} />
    </View>
  );
}
