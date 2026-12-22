import { View } from 'react-native';

import { T } from '@/components/ui';
import type { Workspace } from '@/data';

// A workspace's face: its first letter on its colour, the same tile the web draws.
export function Tile({ ws, size }: { ws: Workspace; size: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, borderCurve: 'continuous', backgroundColor: ws.color, alignItems: 'center', justifyContent: 'center' }}>
      <T w="heavy" size={size * 0.52} lh={size * 0.68} color="#17181b">{([...ws.name.trim()][0] ?? '?').toUpperCase()}</T>
    </View>
  );
}
