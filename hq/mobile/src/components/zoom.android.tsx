import type { ReactNode } from 'react';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { clamp, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { runOnJS } from 'react-native-worklets';

const MOST = 4;

// One picture in the viewer: pinch or double-tap to zoom, drag to look around. While it's zoomed in the pages behind it
// stay put (`onZoom`).
export function Zoom({ width, height, children, onZoom }: { width: number; height: number; children: ReactNode; onZoom?: (zoomed: boolean) => void }) {
  const scale = useSharedValue(1);
  const from = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const fx = useSharedValue(0);
  const fy = useSharedValue(0);
  const tell = (z: boolean) => onZoom?.(z);
  const to = (s: number, dx = 0, dy = 0) => {
    'worklet';
    const mx = (width * (s - 1)) / 2;
    const my = (height * (s - 1)) / 2;
    scale.set(withTiming(s, { duration: 200 }));
    from.set(s);
    fx.set(clamp(dx, -mx, mx));
    fy.set(clamp(dy, -my, my));
    x.set(withTiming(fx.get(), { duration: 200 }));
    y.set(withTiming(fy.get(), { duration: 200 }));
    runOnJS(tell)(s > 1);
  };
  const pinch = Gesture.Pinch()
    .onUpdate((e) => {
      'worklet';
      scale.set(clamp(from.get() * e.scale, 0.8, MOST));
    })
    .onEnd(() => {
      'worklet';
      to(clamp(scale.get(), 1, MOST), x.get(), y.get());
    });
  const pan = Gesture.Pan()
    .manualActivation(true)
    .onTouchesMove((_, m) => {
      'worklet';
      if (from.get() > 1) m.activate();
      else m.fail();
    })
    .onUpdate((e) => {
      'worklet';
      const mx = (width * (scale.get() - 1)) / 2;
      const my = (height * (scale.get() - 1)) / 2;
      x.set(clamp(fx.get() + e.translationX, -mx, mx));
      y.set(clamp(fy.get() + e.translationY, -my, my));
    })
    .onEnd(() => {
      'worklet';
      fx.set(x.get());
      fy.set(y.get());
    });
  const twice = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((e) => {
      'worklet';
      if (from.get() > 1) to(1);
      else to(2.5, (width / 2 - e.x) * 1.5, (height / 2 - e.y) * 1.5);
    });
  const move = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }] }));
  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, twice)}>
      <Animated.View style={{ width, height, overflow: 'hidden' }}>
        <Animated.View style={[{ width, height, alignItems: 'center', justifyContent: 'center' }, move]}>{children}</Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}
