import { Platform } from 'react-native';

// Which look the app wears. platform.android.ts answers for Android, so the browser preview can wear that look too
// (see "Seeing the Android look in a browser" in the README).
export const android: boolean = Platform.OS === 'android';
export const ios: boolean = Platform.OS === 'ios';
