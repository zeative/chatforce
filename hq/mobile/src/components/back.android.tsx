import { BackHandler, Host } from '@expo/ui/jetpack-compose';
import { router, useCanGoBack } from 'expo-router';
import { Platform } from 'react-native';

// The system's Back. React Native hooks into it on Android 16 (ReactActivity.java), and before 13 there is nothing to hook
// into. In between, `predictiveBackGestureEnabled` in app.json asks for a hook that nobody makes, and Back would leave
// the app from any page. So here is one, for as long as there is a page to go back to: on Home, Back still leaves.
const needed = Number(Platform.Version) >= 33 && Number(Platform.Version) < 36;

export function Back() {
  const some = useCanGoBack();
  if (!needed) return null;
  return (
    <Host pointerEvents="none" style={{ position: 'absolute', width: 1, height: 1 }}>
      <BackHandler enabled={some} onBack={() => router.back()} />
    </Host>
  );
}
