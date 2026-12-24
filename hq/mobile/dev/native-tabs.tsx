// Development only (see metro.config.js): Android's navigation bar, which React Native Screens draws on a phone, drawn
// in JavaScript for the browser, from the same children.
import { router, Tabs } from 'expo-router';
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { Image, Pressable, Text, View, type ImageSourcePropType } from 'react-native';

type Src = ImageSourcePropType | { default: ImageSourcePropType; selected: ImageSourcePropType };
const Label = (_: { children?: ReactNode }) => null;
const Icon = (_: { src?: Src; renderingMode?: 'template' | 'original' }) => null;
const Badge = (_: { children?: ReactNode; hidden?: boolean }) => null;
const Trigger = Object.assign((_: { name: string; children?: ReactNode; disableAutomaticContentInsets?: boolean }) => null, { Label, Icon, Badge });

type Bar = { backgroundColor?: string; indicatorColor?: string; badgeBackgroundColor?: string; badgeTextColor?: string; children?: ReactNode; [k: string]: unknown };
function NativeTabsStandIn({ backgroundColor, indicatorColor, badgeBackgroundColor, badgeTextColor, children }: Bar) {
  const items = Children.toArray(children).filter(isValidElement) as ReactElement<{ name: string; children?: ReactNode }>[];
  const part = (it: ReactElement<{ children?: ReactNode }>, type: unknown) => (Children.toArray(it.props.children) as ReactElement<Record<string, unknown>>[]).find((c) => c.type === type)?.props;
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={({ state }) => (
        <View style={{ flexDirection: 'row', height: 104, paddingTop: 12, paddingHorizontal: 8, backgroundColor }}>
          {items.map((it) => {
            const i = state.routes.findIndex((r: { name: string }) => r.name === it.props.name);
            const on = state.index === i;
            const icon = part(it, Icon) as { src: Src; renderingMode?: string };
            const src = icon.src && typeof icon.src === 'object' && 'selected' in icon.src ? (on ? icon.src.selected : icon.src.default) : (icon.src as ImageSourcePropType);
            const badge = part(it, Badge);
            const tint = on ? '#ededef' : '#9a9ba2';
            return (
              <Pressable key={it.props.name} accessibilityRole="tab" onPress={() => router.navigate((it.props.name === 'index' ? '/' : `/${it.props.name}`) as never)} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                <View style={{ width: 64, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? indicatorColor : 'transparent' }}>
                  <Image source={src} style={{ width: 24, height: 24, tintColor: icon.renderingMode === 'original' ? undefined : tint }} />
                  {badge && !badge.hidden ? (
                    <View style={{ position: 'absolute', left: 34, top: 1, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: badgeBackgroundColor, alignItems: 'center' }}>
                      <Text style={{ color: badgeTextColor, fontSize: 11, lineHeight: 16, fontFamily: 'DMSans_700Bold' }}>{badge.children as string}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={{ color: tint, fontSize: 12, lineHeight: 16, fontFamily: 'DMSans_600SemiBold' }}>{part(it, Label)?.children as string}</Text>
              </Pressable>
            );
          })}
        </View>
      )}>
      {items.map((it) => (
        <Tabs.Screen key={it.props.name} name={it.props.name} />
      ))}
    </Tabs>
  );
}

export const NativeTabs = Object.assign(NativeTabsStandIn, { Trigger });
