import * as Haptics from 'expo-haptics';

// Android answers a tap with a ripple, not a buzz. What does buzz there goes through the system's own feedback, which
// follows the owner's touch-feedback setting and needs no permission.
const play = (type: Haptics.AndroidHaptics) => Haptics.performAndroidHapticsAsync(type).catch(() => {});

export const tap = () => {};
export const thud = () => play(Haptics.AndroidHaptics.Long_Press);
export const flick = (on: boolean) => play(on ? Haptics.AndroidHaptics.Toggle_On : Haptics.AndroidHaptics.Toggle_Off);
