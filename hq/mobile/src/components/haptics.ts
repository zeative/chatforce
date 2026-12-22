import * as Haptics from 'expo-haptics';

// iOS answers a tap with a light tick, and a long press with a knock.
export const tap = () => Haptics.selectionAsync();
export const thud = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
// A switch that flips.
export const flick = (_on: boolean) => Haptics.selectionAsync();
