import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { runOnJS } from 'react-native-worklets';

import { Handle } from '@/components/handle';
import { Icon, Press, T } from '@/components/ui';
import type { IconName } from '@/icons';
import { C, EM } from '@/theme';

// Material's modal bottom sheet, for short lists on Android: as high as what's in it, closed by a drag, a tap beside it
// or Back. `onGone` runs once it has left the screen.
export function Sheet({ open, title, onClose, onGone, children }: { open: boolean; title?: string; onClose: () => void; onGone?: () => void; children: ReactNode }) {
  const [shown, setShown] = useState(open);
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const y = useSharedValue(height);
  const tall = useSharedValue(height);
  if (open && !shown) setShown(true);
  const gone = useCallback(() => {
    setShown(false);
    onGone?.();
  }, [onGone]);
  useEffect(() => {
    if (!shown) return;
    if (open) {
      y.set(reduce ? 0 : tall.get());
      y.set(withTiming(0, { duration: 300, easing: Easing.bezier(...EM.in) }));
    } else
      y.set(
        withTiming(tall.get(), { duration: reduce ? 1 : 200, easing: Easing.bezier(...EM.out) }, () => {
          'worklet';
          runOnJS(gone)();
        }),
      );
  }, [open, shown, reduce, y, tall, gone]);
  const drag = Gesture.Pan()
    .activeOffsetY(8)
    .failOffsetY(-8)
    .onUpdate((e) => {
      'worklet';
      y.set(Math.max(0, e.translationY));
    })
    .onEnd((e) => {
      'worklet';
      if (e.translationY > tall.get() * 0.3 || e.velocityY > 900) runOnJS(onClose)();
      else y.set(withTiming(0, { duration: 200 }));
    });
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  const dim = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, y.get() / Math.max(1, tall.get())) }));
  if (!shown) return null;
  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={onClose}>
      <GestureHandlerRootView style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.45)' }, dim]}>
          <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
        </Animated.View>
        <GestureDetector gesture={drag}>
          <Animated.View onLayout={(e) => tall.set(e.nativeEvent.layout.height)} style={[st.sheet, { paddingBottom: insets.bottom + 8 }, move]} accessibilityViewIsModal>
            <Handle />
            {title ? <T w="bold" size={20} lh={28} color="#fff" numberOfLines={2} style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12, letterSpacing: -0.2 }} accessibilityRole="header">{title}</T> : null}
            {children}
          </Animated.View>
        </GestureDetector>
      </GestureHandlerRootView>
    </Modal>
  );
}

export function SheetRow({ icon, lead, label, bold, danger, end, onPress }: { icon?: IconName; lead?: ReactNode; label: string; bold?: boolean; danger?: boolean; end?: ReactNode; onPress: () => void }) {
  return (
    <Press onPress={onPress} accessibilityRole="button" style={[st.row, !!lead && { minHeight: 64 }]} down="rgba(255,255,255,0.06)">
      {lead ?? (icon ? <Icon name={icon} size={24} color={danger ? C.redText : C.icon} /> : null)}
      <T w={bold ? 'bold' : 'medium'} size={16} lh={24} color={danger ? C.redText : bold ? '#fff' : C.text} numberOfLines={1} style={{ flex: 1 }}>{label}</T>
      {end}
    </Press>
  );
}

const st = StyleSheet.create({
  sheet: { width: '100%', maxWidth: 640, alignSelf: 'center', borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: C.surface },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 56, paddingHorizontal: 16 },
});
