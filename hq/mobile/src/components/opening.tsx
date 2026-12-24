import { isRunningInExpoGo } from 'expo';
import * as SplashScreen from 'expo-splash-screen';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useDerivedValue, useFrameCallback, useReducedMotion, useSharedValue, withTiming, type DerivedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { runOnJS } from 'react-native-worklets';

import { HELLO, leave, poseAt, type Pose } from '@/components/opening.motion';
import { C } from '@/theme';

// The same mark, size, place and grey as the phone's own splash screen (app.json), so one turns into the other unseen. That
// screen is part of the installed app: changing its grey takes a new APK, so until then this one keeps it too.
const PAGE = '#27282c';
const SIZE = 120;
const U = SIZE / 84;
const MIDDLE = { x: 50, y: 51.5 };
const EDGE = (74 - MIDDLE.y) * U;
const HEART = (44 - MIDDLE.y) * U;
const DOT = 21;
const MOUTH = { w: 17, h: 10 };

const EXIT = 560;
// The phone's splash screen fades out over this, and Expo Go lays its own on top and takes longer. Nothing moves until
// it can be seen.
const FADE = 200;
const UNDER = isRunningInExpoGo() ? 500 : FADE;
if (!isRunningInExpoGo()) SplashScreen.setOptions({ fade: true, duration: FADE });

type Shown = Pose & { bubble: number };

// What's on the screen from launch until the app can show itself: the mark comes alive over it, and once the app is
// `ready` its big dot opens onto it. `onUp` says it's on the screen: drawing the app before that would hold it back.
export function Opening({ ready, onUp }: { ready: boolean; onUp: () => void }) {
  const [gone, setGone] = useState(false);
  const finish = useCallback(() => setGone(true), []);
  // Taken away for good, clock and all: nothing of it may keep the phone busy afterwards.
  return gone ? null : <Alive ready={ready} onUp={onUp} onGone={finish} />;
}

function Alive({ ready, onUp, onGone }: { ready: boolean; onUp: () => void; onGone: () => void }) {
  const [up, setUp] = useState(false);
  const still = useReducedMotion();
  const clock = useSharedValue(-UNDER / 1000);
  const out = useSharedValue(0);
  const may = useSharedValue(false);

  // A busy phone drops frames while the app loads. The clock only moves on by what one frame can show, so the mark slows
  // down there instead of jumping.
  const ticking = useFrameCallback((f) => {
    'worklet';
    if (out.get() > 0) return;
    clock.set(clock.get() + Math.min(40, f.timeSincePreviousFrame ?? 0) / 1000);
    if (!may.get() || clock.get() < HELLO) return;
    may.set(false);
    out.set(
      withTiming(1, { duration: EXIT, easing: Easing.linear }, () => {
        'worklet';
        runOnJS(onGone)();
      }),
    );
  }, false);

  // The phone's splash screen goes as soon as this is drawn under it.
  const drawn = () => requestAnimationFrame(() => requestAnimationFrame(() => (SplashScreen.hide(), setUp(true), onUp())));
  useEffect(() => {
    if (up && !still) ticking.setActive(true);
  }, [up, still, ticking]);

  useEffect(() => {
    if (!up || !ready) return;
    // The first pages are being drawn right now; let them, then leave. Somebody who asked their phone for less motion gets
    // the mark standing still, then the app.
    const t = still ? setTimeout(onGone, UNDER + 120) : setTimeout(() => may.set(true), 120);
    return () => clearTimeout(t);
  }, [up, ready, still, may, onGone]);

  const pose = useDerivedValue<Shown>(() => {
    const now = poseAt(clock.get());
    return out.get() > 0 ? leave(now, out.get()) : { ...now, bubble: 1 };
  });
  const cover = useAnimatedStyle(() => ({ opacity: Math.min(1, (1 - out.get()) / 0.36) }));
  const bubble = useAnimatedStyle(() => {
    const p = pose.get();
    return {
      transform: [
        { translateX: p.x * U },
        { translateY: p.y * U + EDGE },
        { rotate: `${p.turn}deg` },
        { scaleX: p.sx },
        { scaleY: p.sy },
        { translateY: HEART - EDGE },
        { scale: p.bubble },
        { translateY: -HEART },
      ],
    };
  });
  const mouth = useAnimatedStyle(() => {
    const { mouth: m, grin } = pose.get();
    const top = (m.y - MIDDLE.y) * U;
    return { opacity: grin > 0 ? 1 : 0, transform: [{ translateX: (m.x - MIDDLE.x) * U }, { translateY: top + (MOUTH.h / 2) * U * grin }, { scaleY: Math.max(0.001, grin) }] };
  });

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, st.page, cover]}
      onLayout={up ? undefined : drawn}
      // Fades as one picture; Android would fade each piece, and the bubble would show through its own dots.
      needsOffscreenAlphaCompositing
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading">
      <Animated.View style={[st.mark, bubble]}>
        <Svg width={SIZE} height={SIZE} viewBox="8 9.5 84 84">
          <Path d="M30 14H70C82.15 14 92 23.85 92 36V52C92 64.15 82.15 74 70 74H36.07Q24.9 84.75 13 89L17.86 70.35C11.92 66.41 8 59.66 8 52V36C8 23.85 17.85 14 30 14Z" fill={C.accent} />
        </Svg>
        <Hole pose={pose} i={0} />
        <Hole pose={pose} i={1} />
        <Hole pose={pose} i={2} />
        <View style={st.middle}>
          <Animated.View style={[st.mouth, mouth]} />
        </View>
      </Animated.View>
    </Animated.View>
  );
}

// A dot is a hole in the bubble: a disc the colour of the page.
function Hole({ pose, i }: { pose: DerivedValue<Shown>; i: 0 | 1 | 2 }) {
  const disc = useAnimatedStyle(() => {
    const p = pose.get();
    const d = p.dots[i];
    return {
      opacity: i === 1 && p.grin > 0 ? 0 : 1,
      transform: [{ translateX: (d.x - MIDDLE.x) * U }, { translateY: (d.y - MIDDLE.y) * U }, { scaleX: Math.max(0.001, d.w / DOT) }, { scaleY: Math.max(0.001, d.h / DOT) }],
    };
  });
  return (
    <View style={st.middle}>
      <Animated.View style={[st.dot, disc]} />
    </View>
  );
}

const st = StyleSheet.create({
  page: { backgroundColor: PAGE, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  mark: { width: SIZE, height: SIZE },
  middle: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  dot: { width: DOT * U, height: DOT * U, borderRadius: (DOT * U) / 2, backgroundColor: PAGE },
  mouth: { width: MOUTH.w * U, height: MOUTH.h * U, borderRadius: 2 * U, borderBottomLeftRadius: 8.5 * U, borderBottomRightRadius: 8.5 * U, backgroundColor: PAGE },
});
