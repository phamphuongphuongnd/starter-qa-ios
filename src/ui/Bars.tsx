import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '@/i18n';
import { useTheme } from '@/theme';

import { IconButton } from './Button';
import { Txt } from './Txt';

/** Titles in a fixed bar grow to 160 % and wrap to a second line — never "Backup & res…". */
const BAR_TITLE_MAX_SCALE = 1.6;

/**
 * Top bar of a pushed screen (56 dp + status bar): ← · title · actions. The stack draws it for every screen with a
 * header (`StackHeader`); use it directly only in a screen that hides the header. `inset={false}` inside a padded view.
 */
export function AppBar({ title, onBack, right, inset = true, style }: { title?: string; onBack?: () => void; right?: ReactNode; inset?: boolean; style?: StyleProp<ViewStyle> }) {
  const { colors, size } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[{ backgroundColor: colors.bg, paddingTop: inset ? insets.top : 0, paddingLeft: insets.left, paddingRight: insets.right }, style]}>
      <View style={[styles.bar, { minHeight: size.appBar }]}>
        {onBack ? <IconButton icon="back" accessibilityLabel={t('common:actions.back')} onPress={onBack} testID="nav-back" /> : <View style={styles.lead} />}
        <Txt variant="titleSm" accessibilityRole="header" maxFontSizeMultiplier={BAR_TITLE_MAX_SCALE} style={styles.title}>
          {title ?? ''}
        </Txt>
        {right}
      </View>
    </View>
  );
}

interface StackHeaderProps {
  options: { title?: string; headerRight?: (props: { tintColor?: string; canGoBack?: boolean }) => ReactNode; headerBackVisible?: boolean };
  navigation: { goBack: () => void };
  back?: unknown;
}

/**
 * `header` of the root stack: an `AppBar` fed by the screen's usual options —
 * `<Stack.Screen options={{ title: t('…'), headerRight: () => <IconButton … /> }} />`.
 */
export function StackHeader({ options, navigation, back }: StackHeaderProps) {
  const { colors } = useTheme();
  return <AppBar title={options.title} onBack={back && options.headerBackVisible !== false ? () => navigation.goBack() : undefined} right={options.headerRight?.({ tintColor: colors.ink, canGoBack: !!back })} />;
}

/** Top of a tab screen: big title, optional line under it ("23 drawings"), actions. `logo` replaces the title on S-02. */
export function TabHeader({ title, subtitle, logo, right, style }: { title?: string; subtitle?: string; logo?: ReactNode; right?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.big, { paddingTop: insets.top }, style]}>
      <View style={styles.bigText}>
        {logo ?? (
          <Txt variant="titleLg" accessibilityRole="header">
            {title ?? ''}
          </Txt>
        )}
        {subtitle ? (
          <Txt variant="caption" color="inkMuted">
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 4, paddingRight: 6 },
  lead: { width: 8 },
  title: { flex: 1, minWidth: 0, paddingLeft: 4, paddingVertical: 8 },
  big: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 16, paddingRight: 8 },
  bigText: { flex: 1, minWidth: 0, paddingVertical: 8 },
});
