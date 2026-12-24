import { useEffect } from 'react';
import { Pressable } from 'react-native';
import Animated, { Easing, interpolate, interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { flick } from '@/components/haptics';
import { Icon } from '@/components/icon';
import { C, EM } from '@/theme';

// Material's switch: a 52 × 32 track, and a handle that grows when it's on and a little more while held. Drawn here so it
// wears the app's orange and looks the same in Expo Go, a build and the browser preview.
export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  const reduce = useReducedMotion();
  const on = useSharedValue(value ? 1 : 0);
  const held = useSharedValue(0);
  useEffect(() => {
    on.set(withTiming(value ? 1 : 0, { duration: reduce ? 0 : 200, easing: Easing.bezier(...EM.move) }));
  }, [value, on, reduce]);
  const track = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(on.get(), [0, 1], [C.sel, C.accent]), borderColor: interpolateColor(on.get(), [0, 1], [C.muted, C.accent]) }));
  const handle = useAnimatedStyle(() => {
    const size = interpolate(held.get(), [0, 1], [interpolate(on.get(), [0, 1], [16, 24]), 28]);
    return { width: size, height: size, borderRadius: size / 2, backgroundColor: interpolateColor(on.get(), [0, 1], [C.icon, C.ink]), transform: [{ translateX: interpolate(on.get(), [0, 1], [16, 36]) - size / 2 }, { translateY: -size / 2 }] };
  });
  const tick = useAnimatedStyle(() => ({ opacity: on.get() }));
  const press = (v: number) => held.set(withTiming(v, { duration: reduce ? 0 : 100 }));
  return (
    <Pressable
      onPress={() => {
        flick(!value);
        onChange(!value);
      }}
      onPressIn={() => press(1)}
      onPressOut={() => press(0)}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 16 }}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}>
      <Animated.View style={[{ width: 52, height: 32, borderRadius: 16, borderWidth: 2 }, track]}>
        <Animated.View style={[{ position: 'absolute', left: -2, top: 14, alignItems: 'center', justifyContent: 'center' }, handle]}>
          <Animated.View style={tick}>
            <Icon name="check" size={16} color={C.accent} weight="bold" />
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}
