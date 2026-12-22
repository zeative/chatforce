import { Stack } from 'expo-router';

import { S } from '@/components/settings';

// Settings opens as a sheet over the app (the iOS take on the web's popup) with its own stack: the list of sections,
// then a section's page. Each screen draws its own header.
export default function SettingsLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: S.sheet } }} />;
}
