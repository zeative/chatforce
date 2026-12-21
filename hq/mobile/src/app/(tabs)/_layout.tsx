import { NativeTabs } from 'expo-router/native-tabs';

import { notifications } from '@/data';
import { useStore } from '@/store';
import { C } from '@/theme';

// Discord on iPhone has three tabs. So does Chatforce: the native iOS 26 glass bar.
export default function TabLayout() {
  const { read } = useStore();
  const unread = notifications.filter((n) => !read.has(n.id)).length;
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
