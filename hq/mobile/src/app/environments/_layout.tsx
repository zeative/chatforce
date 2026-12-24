import { Stack } from 'expo-router';

import { S } from '@/components/settings';

// The environments this phone knows, and the page of one of them.
export default function EnvironmentsLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: S.sheet } }} />;
}
