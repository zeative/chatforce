import { Redirect } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';

import { isUnreadNotif, useSel } from '@/store';
import { C } from '@/theme';

// Discord on iPhone has three tabs. So does Chatforce: the native iOS 26 glass bar.
export default function TabLayout() {
  // A number, so the bar redraws only when the badge changes.
  const unread = useSel((s) => s.world.notifications.filter((n) => isUnreadNotif(s, n)).length);
  const out = useSel((s) => s.mode === 'out');
  if (out) return <Redirect href="/signin" />;
  return (
    <NativeTabs tintColor="#ffffff" labelStyle={{ color: C.muted, fontWeight: '600' }}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={require('@/assets/images/tab-mark.png')} renderingMode="template" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="notifications">
        <NativeTabs.Trigger.Label>Notifications</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'bell', selected: 'bell.fill' }} />
        {unread ? <NativeTabs.Trigger.Badge>{String(unread)}</NativeTabs.Trigger.Badge> : <NativeTabs.Trigger.Badge hidden />}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="you" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>You</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={require('@/assets/images/tab-you.png')} renderingMode="original" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
