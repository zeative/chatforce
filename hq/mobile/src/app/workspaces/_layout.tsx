import { Stack } from 'expo-router';

import { S } from '@/components/settings';

// The workspace switcher is a sheet over Home, with its own stack: the list, then the one you're making or changing.
export default function WorkspacesLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: S.sheet } }} />;
}
