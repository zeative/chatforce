import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as { privacyUrl?: string; reportUrl?: string };

// Set in app.json (`extra`) by whoever publishes the app: where its privacy policy is, and an address of theirs that takes
// reports about AI answers. Without the second, reports go to the server you're signed in to.
export const PRIVACY = extra.privacyUrl || 'https://github.com/zeative/chatforce/blob/main/docs/privacy.md';
export const REPORT = extra.reportUrl || null;
