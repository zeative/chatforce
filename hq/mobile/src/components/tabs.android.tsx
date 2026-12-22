import { NativeTabs } from 'expo-router/native-tabs';

import { C, F } from '@/theme';

// Material's own navigation bar: a pill behind the tab you're on, filled icons, labels always shown.
export function AppTabs({ unread }: { unread: number }) {
  return (
    <NativeTabs
      backgroundColor={C.surface}
      indicatorColor="#404146"
      rippleColor="rgba(255,255,255,0.1)"
      iconColor={{ default: C.icon, selected: '#ffffff' }}
      labelVisibilityMode="labeled"
      labelStyle={{ default: { color: C.icon, fontFamily: F.semibold, fontSize: 12 }, selected: { color: '#ffffff', fontFamily: F.semibold, fontSize: 12 } }}
      badgeBackgroundColor={C.red}
      badgeTextColor="#ffffff"
      backBehavior="initialRoute">
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={require('@/assets/images/tab-mark.png')} renderingMode="template" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="notifications">
        <NativeTabs.Trigger.Label>Notifications</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={{ default: require('@/assets/images/tab-bell.png'), selected: require('@/assets/images/tab-bell-on.png') }} renderingMode="template" />
        {unread ? <NativeTabs.Trigger.Badge>{unread > 99 ? '99+' : String(unread)}</NativeTabs.Trigger.Badge> : <NativeTabs.Trigger.Badge hidden />}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="you">
        <NativeTabs.Trigger.Label>You</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={{ default: require('@/assets/images/tab-face.png'), selected: require('@/assets/images/tab-face-on.png') }} renderingMode="original" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
