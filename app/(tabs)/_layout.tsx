import { router, Tabs, useNavigation } from 'expo-router';
import { useEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '@/i18n';
import { preloadTabs } from '@/navigation/tabPreload';
import { useTheme } from '@/theme';
import { TabBar, TabRail, useRail, useTabBarHeight, useToastOffset } from '@/ui';

/**
 * The tabs (STARTER: Home · Settings; ui/TabBar.tsx TABS). Phones: bar at the bottom; from 600 dp: rail on the left. Toasts clear the bar while a tab is in front.
 */
export default function TabsLayout() {
  const { colors } = useTheme();
  const rail = useRail();
  const insets = useSafeAreaInsets();
  const barHeight = useTabBarHeight();
  useToastOffset(rail ? 16 : barHeight + 12);
  // The first tap on another tab then finds it built.
  const navigation = useNavigation();
  useEffect(() => preloadTabs((href) => router.prefetch(href as never), () => navigation.isFocused()), [navigation]);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // The bar at the bottom keeps the pages clear of the system bar; with the rail they do it here (three buttons, taskbar).
        sceneStyle: { backgroundColor: colors.bg, paddingBottom: rail ? insets.bottom : 0 },
        tabBarPosition: rail ? 'left' : 'bottom',
      }}
      tabBar={({ state, emitter, navigateToTab }) => {
        const active = state.routes[state.index]?.name ?? 'index';
        const select = (name: string) => {
          const target = state.routes.find((r) => r.name === name);
          if (!target) return;
          // A second tap on the open tab still reaches its screen (scroll to top).
          const event = emitter.emit({ type: 'tabPress', target: target.key, canPreventDefault: true });
          if (name !== active && !event.defaultPrevented) navigateToTab(target.key);
        };
        return rail ? <TabRail active={active} onSelect={select} /> : <TabBar active={active} onSelect={select} />;
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('common:tabs.home') }} />
      <Tabs.Screen name="settings" options={{ title: t('common:tabs.settings') }} />
    </Tabs>
  );
}
