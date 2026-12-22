import { Redirect } from 'expo-router';

import { AppTabs } from '@/components/tabs';
import { isUnreadNotif, useSel } from '@/store';

export default function TabLayout() {
  // A number, so the bar redraws only when the badge changes.
  const unread = useSel((s) => s.world.notifications.filter((n) => isUnreadNotif(s, n)).length);
  const out = useSel((s) => s.mode === 'out');
  if (out) return <Redirect href="/signin" />;
  return <AppTabs unread={unread} />;
}
