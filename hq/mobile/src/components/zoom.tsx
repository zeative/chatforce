import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';

// One picture in the viewer. On iOS a scroll view does the pinching; Android's can't (zoom.android.tsx).
export function Zoom({ width, height, children }: { width: number; height: number; children: ReactNode; onZoom?: (zoomed: boolean) => void }) {
  return (
    <ScrollView style={{ width, height }} maximumZoomScale={3} minimumZoomScale={1} centerContent bouncesZoom showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={{ width, height, alignItems: 'center', justifyContent: 'center' }}>
      {children}
    </ScrollView>
  );
}
