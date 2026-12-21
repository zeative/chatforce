import { DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, DMSans_700Bold, DMSans_800ExtraBold, useFonts } from '@expo-google-fonts/dm-sans';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { StoreProvider, useBoot, useMode } from '@/store';
import { C, F } from '@/theme';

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

  const sheet = { presentation: 'formSheet', headerShown: false, sheetGrabberVisible: true, contentStyle: { backgroundColor: C.surface } } as const;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.base }}>
      <KeyboardProvider>
        <StoreProvider>
          <ThemeProvider value={theme}>
            <StatusBar style="light" />
            <Stack
              screenOptions={{
                headerTransparent: false,
                headerStyle: { backgroundColor: C.base },
                headerTintColor: C.text,
                headerTitleStyle: { fontFamily: F.bold, fontSize: 17, color: '#fff' },
                headerBackButtonDisplayMode: 'minimal',
                headerShadowVisible: false,
                contentStyle: { backgroundColor: C.base },
              }}>
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="signin" options={{ headerShown: false, animation: 'fade', gestureEnabled: false }} />
              <Stack.Screen name="profile/[id]" options={{ ...sheet, sheetAllowedDetents: [0.5, 0.92] }} />
              <Stack.Screen name="message" options={{ ...sheet, sheetAllowedDetents: [0.56, 0.8] }} />
              <Stack.Screen name="pins/[id]" options={{ ...sheet, sheetAllowedDetents: [0.6, 0.92] }} />
              <Stack.Screen name="jump" options={{ presentation: 'modal', headerShown: false, contentStyle: { backgroundColor: C.surface } }} />
              <Stack.Screen name="avatar" options={{ presentation: 'modal', headerTransparent: false, headerStyle: { backgroundColor: C.surface }, title: 'Edit avatar', contentStyle: { backgroundColor: C.surface } }} />
              <Stack.Screen name="settings" options={{ presentation: 'modal', headerShown: false, contentStyle: { backgroundColor: C.base } }} />
              <Stack.Screen name="viewer" options={{ presentation: 'fullScreenModal', headerShown: false, animation: 'fade', contentStyle: { backgroundColor: '#000' } }} />
            </Stack>
          </ThemeProvider>
        </StoreProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
