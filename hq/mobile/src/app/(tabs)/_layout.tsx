import { AppTabs } from '@/components/tabs';
import { isUnreadNotif, useSel } from '@/store';

export default function TabLayout() {
  // A number, so the bar redraws only when the badge changes.
  const unread = useSel((s) => s.world.notifications.filter((n) => isUnreadNotif(s, n)).length);
  return <AppTabs unread={unread} />;
}
