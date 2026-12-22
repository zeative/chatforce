// Development only (see metro.config.js): a browser has no status or gesture bar, so the preview makes room for a phone's.
export * from 'react-native-safe-area-context';

export const useSafeAreaInsets = () => ({ top: 52, bottom: 24, left: 0, right: 0 });
