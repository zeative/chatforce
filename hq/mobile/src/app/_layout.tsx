import { DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, DMSans_700Bold, DMSans_800ExtraBold, useFonts } from '@expo-google-fonts/dm-sans';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { S } from '@/components/settings';
import { StoreProvider, useBoot, useMode } from '@/store';
import { C } from '@/theme';

SplashScreen.preventAutoHideAsync();

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, primary: C.accent, background: C.base, card: C.surface, text: C.text, border: C.line, notification: C.red },
};

export default function RootLayout() {
  const [loaded] = useFonts({ DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, DMSans_700Bold, DMSans_800ExtraBold });
  // The splash stays until the fonts are in and the app knows whether you're signed in, so nothing flashes.
  useBoot();
  const mode = useMode();
  useEffect(() => {
    if (loaded && mode !== 'loading') SplashScreen.hideAsync();
  }, [loaded, mode]);
  if (!loaded) return null;

  const sheet = { presentation: 'formSheet', sheetGrabberVisible: true, contentStyle: { backgroundColor: C.surface } } as const;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.base }}>
      <KeyboardProvider>
        <StoreProvider>
          <ThemeProvider value={theme}>
            <StatusBar style="light" />
            <Stack
              // Screens draw their own top (components/topbar.tsx), so none of them wears iOS's floating glass buttons.
              screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.base } }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="signin" options={{ animation: 'fade', gestureEnabled: false }} />
              <Stack.Screen name="profile/[id]" options={{ ...sheet, sheetAllowedDetents: [0.5, 0.92] }} />
              <Stack.Screen name="message" options={{ ...sheet, sheetAllowedDetents: [0.56, 0.8] }} />
              <Stack.Screen name="pins/[id]" options={{ ...sheet, sheetAllowedDetents: [0.6, 0.92] }} />
              <Stack.Screen name="jump" options={{ presentation: 'modal', contentStyle: { backgroundColor: C.surface } }} />
              <Stack.Screen name="avatar" options={{ presentation: 'modal', contentStyle: { backgroundColor: C.surface } }} />
              <Stack.Screen name="settings" options={{ presentation: 'modal', contentStyle: { backgroundColor: S.sheet } }} />
              <Stack.Screen name="workspaces" options={{ presentation: 'modal', contentStyle: { backgroundColor: S.sheet } }} />
              <Stack.Screen name="viewer" options={{ presentation: 'fullScreenModal', animation: 'fade', contentStyle: { backgroundColor: '#000' } }} />
            </Stack>
          </ThemeProvider>
        </StoreProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
