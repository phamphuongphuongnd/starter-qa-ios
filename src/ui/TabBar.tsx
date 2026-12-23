import { useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '@/i18n';
import { font, isTabletWidth, size, useTheme } from '@/theme';

import { Icon, type IconName } from './icons/Icon';
import { TAB_LABEL_BASE, estimateWidestAtBase, tabBarHeight, tabLabelFont } from './tabLabel';

/** product.md §4: the five tabs; `route` = the file in app/(tabs). */
export const TABS = [
  // STARTER: the app's tabs (app/(tabs)/ files, routes.ts, tabPreload PRELOAD_ORDER).
  { route: 'index', icon: 'home', label: () => t('common:tabs.home') },
  { route: 'settings', icon: 'gear', label: () => t('common:tabs.settings') },
] as const satisfies readonly { route: string; icon: IconName; label: () => string }[];
export type TabRoute = (typeof TABS)[number]['route'];

/** Width of the side rail that replaces the bar from 600 dp. */
export const RAIL_WIDTH = 88;

// ---- width of the widest label at 11 px, measured once on the device (A009 B-30)
let widest: number | null = null;
const probes = new Set<() => void>();
const subscribe = (l: () => void) => {
  probes.add(l);
  return () => {
    probes.delete(l);
  };
};
function record(w: number) {
  if (!Number.isFinite(w) || w <= 0 || (widest != null && w <= widest)) return;
  widest = w;
  probes.forEach((l) => l());
}

function TabLabelProbe() {
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.probe}>
      {TABS.map((tab) => (
        <Text key={tab.route} allowFontScaling={false} style={[font(800, TAB_LABEL_BASE, 14), styles.spacing]} onTextLayout={(e) => record(Math.max(0, ...e.nativeEvent.lines.map((l) => l.width)))}>
          {tab.label()}
        </Text>
      ))}
    </View>
  );
}

function useTabLabel(room: number) {
  const { fontScale } = useWindowDimensions();
  const measured = useSyncExternalStore(subscribe, () => widest);
  return { ...tabLabelFont(room, fontScale, measured ?? estimateWidestAtBase(TABS.map((x) => x.label()))), probe: measured == null };
}

/** True when the window is wide enough for the rail: the bar at the bottom is gone, the page is RAIL_WIDTH narrower. */
export const useRail = () => isTabletWidth(useWindowDimensions().width);

/** Height of the bottom bar without the safe area — also what a toast has to clear on a tab screen. */
export function useTabBarHeight(): number {
  const { width } = useWindowDimensions();
  return tabBarHeight(useTabLabel(width / TABS.length).lineHeight, size.tabBar);
}

interface TabBarProps {
  active: string;
  onSelect: (route: TabRoute) => void;
}

function TabItem({ tab, on, fontSize, lineHeight, onPress, style }: { tab: (typeof TABS)[number]; on: boolean; fontSize: number; lineHeight: number; onPress: () => void; style: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityLabel={tab.label()} accessibilityState={{ selected: on }} testID={`tab-${tab.route}`} style={style}>
      <View style={styles.pill}>
        {/* A view of its own: Android drops the round corners of a view that gets its ground later (seen on API 37). */}
        {on ? <View style={[StyleSheet.absoluteFill, styles.pillOn, { backgroundColor: colors.primarySoft }]} /> : null}
        <Icon name={tab.icon} size={24} color={on ? colors.primaryInk : colors.inkMuted} />
      </View>
      <Text numberOfLines={1} allowFontScaling={false} style={[font(800, fontSize, lineHeight), styles.spacing, styles.label, { color: on ? colors.ink : colors.inkMuted }]}>
        {tab.label()}
      </Text>
    </Pressable>
  );
}

/** Bottom tab bar (phones): 72 dp + safe area, active tab in a soft cherry pill. */
export function TabBar({ active, onSelect }: TabBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const label = useTabLabel(width / TABS.length);
  const height = tabBarHeight(label.lineHeight, size.tabBar);
  return (
    <View accessibilityRole="tablist" style={[styles.bar, { minHeight: height + insets.bottom, paddingBottom: insets.bottom, backgroundColor: colors.surface, borderTopColor: colors.line }]}>
      {TABS.map((tab) => (
        <TabItem key={tab.route} tab={tab} on={tab.route === active} fontSize={label.fontSize} lineHeight={label.lineHeight} onPress={() => onSelect(tab.route)} style={styles.item} />
      ))}
      {label.probe ? <TabLabelProbe /> : null}
    </View>
  );
}

/** Side rail (tablets, from 600 dp): the same five tabs, top to bottom. */
export function TabRail({ active, onSelect }: TabBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const label = useTabLabel(RAIL_WIDTH);
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.rail, { width: RAIL_WIDTH + insets.left, paddingLeft: insets.left, paddingTop: insets.top + 12, backgroundColor: colors.surface, borderRightColor: colors.line }]}
    >
      {TABS.map((tab) => (
        <TabItem key={tab.route} tab={tab} on={tab.route === active} fontSize={label.fontSize} lineHeight={label.lineHeight} onPress={() => onSelect(tab.route)} style={styles.railItem} />
      ))}
      {label.probe ? <TabLabelProbe /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: 1 },
  item: { flex: 1, minWidth: 0, alignItems: 'center', gap: 4, paddingTop: 8 },
  pill: { width: 60, maxWidth: '100%', height: 32, alignItems: 'center', justifyContent: 'center' },
  pillOn: { borderRadius: 16 },
  label: { textAlign: 'center', alignSelf: 'stretch', paddingHorizontal: 2 },
  spacing: { letterSpacing: 0.44 },
  probe: { position: 'absolute', left: 0, top: 0, width: 1000, opacity: 0 },
  rail: { alignItems: 'center', gap: 10, borderRightWidth: 1 },
  railItem: { width: RAIL_WIDTH, minHeight: 56, alignItems: 'center', gap: 4, paddingVertical: 2 },
});
