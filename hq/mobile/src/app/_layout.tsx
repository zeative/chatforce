import { DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, useFonts } from '@expo-google-fonts/dm-sans';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Asker } from '@/components/asker';
import { Back } from '@/components/back';
import { Opening } from '@/components/opening';
import { S } from '@/components/settings';
import { android } from '@/platform';
import { StoreProvider, useBoot, useMode } from '@/store';
import { C } from '@/theme';
import { useUpdates } from '@/update';

SplashScreen.preventAutoHideAsync();

// Opened from a link (chatforce://settings/…), a page still has Home behind it.
export const unstable_settings = { anchor: '(tabs)' };

const COLUMN = 720;

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, primary: C.accent, background: C.base, card: C.base, text: C.text, border: C.line, notification: C.accent },
};

export default function RootLayout() {
  const [loaded, failed] = useFonts({ DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold });
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // The opening stays until the fonts are in and the app knows which environment is open, so nothing flashes.
  useBoot();
  useUpdates();
  const mode = useMode();
  // Without an environment there is Home, its tabs and the ways to add one. Any other page, also one a link asks for, or one
  // that was open when a session ended, gives way to Home.
  const some = mode !== 'none';
  const [up, setUp] = useState(false);
  const onUp = useCallback(() => setUp(true), []);
  const drawn = up && (loaded || !!failed);

  // Android turns with the phone and runs on tablets: a page stays clear of what sits at the side (a camera cutout, the
  // three buttons), and where there is room to spare it is one column you can read.
  const paddingHorizontal = android ? Math.max(insets.left, insets.right, (width - COLUMN) / 2) : 0;
  const page = (backgroundColor: string) => ({ contentStyle: { backgroundColor, ...(paddingHorizontal ? { paddingHorizontal } : {}) } });
  // iOS brings its own sheets. Android's bottom sheets get the web's corners, and Settings is a page there, not a sheet.
  const sheet = { presentation: 'formSheet', sheetGrabberVisible: true, ...page(C.pop), ...(android ? { sheetCornerRadius: 16, sheetElevation: 0 } : {}) } as const;
  const over = (bg: string) => (android ? page(C.base) : ({ presentation: 'modal', ...page(bg) } as const));
  // As high as what's in it: the grip, whose it is, the faces and a row for each action.
  const actions = Math.min(0.96, (36 + 32 + 72 + 9 * 56 + 8 + 24) / height);
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.base }}>
      <StatusBar style="light" />
      {drawn ? (
        <KeyboardProvider>
          <StoreProvider>
            <ThemeProvider value={theme}>
              <Stack
                // Screens draw their own top (components/topbar.tsx), so none of them wears iOS's floating glass buttons.
                screenOptions={{ headerShown: false, ...page(C.base) }}>
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="pair" options={{ animation: 'fade' }} />
                <Stack.Screen name="scan" options={{ presentation: 'fullScreenModal', animation: 'fade', contentStyle: { backgroundColor: '#0c0c0e' } }} />
                <Stack.Screen name="address" />
                <Stack.Screen name="environments" options={over(S.sheet)} />
                <Stack.Protected guard={some}>
                  <Stack.Screen name="channel/[id]" />
                  <Stack.Screen name="dm/[id]" />
                  <Stack.Screen name="team" />
                  <Stack.Screen name="overview" />
                  <Stack.Screen name="tasks/[id]" />
                  <Stack.Screen name="logs/[id]" />
                  <Stack.Screen name="worklog/[id]" />
                  <Stack.Screen name="profile/[id]" options={{ ...sheet, sheetAllowedDetents: [0.5, 0.92] }} />
                  <Stack.Screen name="message" options={{ ...sheet, sheetAllowedDetents: android ? [actions] : [0.56, 0.8] }} />
                  <Stack.Screen name="pins/[id]" options={{ ...sheet, sheetAllowedDetents: [0.6, 0.92] }} />
                  <Stack.Screen name="report" options={over(S.sheet)} />
                  <Stack.Screen name="jump" options={over(C.base)} />
                  <Stack.Screen name="avatar" options={over(C.base)} />
                  <Stack.Screen name="settings" options={over(S.sheet)} />
                  <Stack.Screen name="workspaces" options={over(S.sheet)} />
                  <Stack.Screen name="viewer" options={{ presentation: 'fullScreenModal', animation: 'fade', contentStyle: { backgroundColor: '#000' } }} />
                </Stack.Protected>
              </Stack>
              <Back />
              <Asker />
            </ThemeProvider>
          </StoreProvider>
        </KeyboardProvider>
      ) : null}
      <Opening ready={drawn && mode !== 'loading'} onUp={onUp} />
    </GestureHandlerRootView>
  );
}
