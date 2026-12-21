import { Stack } from 'expo-router';

import { C, F } from '@/theme';

// Settings opens as a sheet over the app (the iOS take on the web's popup) with its own stack: the list of sections,
// then a section's page.
export default function SettingsLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: C.base },
        headerTintColor: C.text,
        headerTitleStyle: { fontFamily: F.bold, fontSize: 17, color: '#fff' },
        headerLargeTitleStyle: { fontFamily: F.heavy, color: '#fff' },
        headerBackButtonDisplayMode: 'minimal',
        headerShadowVisible: false,
        contentStyle: { backgroundColor: C.base },
      }}
    />
  );
}
