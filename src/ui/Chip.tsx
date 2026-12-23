import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

import { font, levelColor, useTheme } from '@/theme';

import { haptics } from './haptics';
import { Icon, type IconName } from './icons/Icon';
import { TOUCH_MIN } from './touch';
import { Txt } from './Txt';
import { SlackText, slackPad } from './wrapSlack';

/**
 * Chip, 36 dp pill in a 48 dp touch frame. `kind="single"`: the one chosen is an ink pill (Library themes, My art
 * filter). `kind="multi"`: chosen = cherry ring + soft fill + read as a checkbox (Filters sheet). `outline` = the rest
 * look with a border ("Filters", "Under 10 min"). Without `onPress` it is an info chip (S-05 "~15 min", "5 steps").
 */
export function Chip({
  label,
  selected = false,
  kind = 'single',
  outline,
  onPress,
  icon,
  leading,
  badge,
  accessibilityLabel,
  style,
  testID,
}: {
  label: string;
  selected?: boolean;
  kind?: 'single' | 'multi';
  outline?: boolean;
  onPress?: () => void;
  icon?: IconName;
  /** Anything before the label (LevelDots). */
  leading?: ReactNode;
  /** Count bubble ("Filters 2"). */
  badge?: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const pad = slackPad(label, 13, fontScale);
  const multi = kind === 'multi';
  const bg = selected ? (multi ? colors.primarySoft : colors.ink) : outline ? 'transparent' : colors.surfaceSunken;
  const fg = selected ? (multi ? colors.primaryInk : colors.bg) : colors.ink;
  const edge = selected && multi ? colors.primary : !selected && outline ? colors.lineStrong : 'transparent';
  const name = accessibilityLabel ?? (badge ? `${label}, ${badge}` : label);
  const body = (
    <View style={[styles.chip, { backgroundColor: bg, borderColor: edge, paddingHorizontal: Math.max(6, 12.5 - pad / 2) }]}>
      {leading ? <View style={{ marginRight: -pad / 2 }}>{leading}</View> : null}
      {icon ? (
        <View style={{ marginRight: -pad / 2 }}>
          <Icon name={icon} size={18} color={fg} />
        </View>
      ) : null}
      <SlackText pad={pad} style={[font(700, 13, 18), { color: fg }]}>
        {label}
      </SlackText>
      {badge ? (
        <View style={[styles.badge, { backgroundColor: colors.primary, marginLeft: -pad / 2 }]}>
          <Txt maxFontSizeMultiplier={1.6} style={[font(800, 11, 14), { color: colors.onPrimary }]}>
            {String(badge)}
          </Txt>
        </View>
      ) : null}
    </View>
  );
  if (!onPress)
    return (
      <View testID={testID} accessible accessibilityLabel={name} style={style}>
        {body}
      </View>
    );
  return (
    <Pressable
      testID={testID}
      onPress={() => {
        haptics.tick();
        onPress();
      }}
      accessibilityRole={multi ? 'checkbox' : 'button'}
      accessibilityLabel={name}
      accessibilityState={multi ? { checked: selected } : { selected }}
      style={({ pressed }) => [styles.frame, { opacity: pressed ? 0.7 : 1 }, style]}
    >
      {body}
    </Pressable>
  );
}

/** Chips in one row that scrolls sideways, or wrapping with `wrap` (Filters sheet groups). `inset` = side padding of the scrolling row. */
export function ChipRow({ children, wrap, inset = 16, style }: { children: ReactNode; wrap?: boolean; inset?: number; style?: StyleProp<ViewStyle> }) {
  if (wrap) return <View style={[styles.wrap, style]}>{children}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.scroll, { paddingHorizontal: inset }]} style={[styles.noGrow, style]}>
      {children}
    </ScrollView>
  );
}

export type TagTone = 'plain' | 'mint' | 'pink' | 'lavender' | 'solidMint';

/** Small status tag, not pressable: "Drawn" (mint + check), "Up next" (pink), "Sheet 2 of 4" (lavender). */
export function Tag({ label, tone = 'plain', icon, style }: { label: string; tone?: TagTone; icon?: IconName; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const pad = slackPad(label, 11.5, fontScale);
  const [bg, fg] = {
    plain: [colors.surfaceSunken, colors.ink],
    mint: [colors.accentSoft, colors.accentInk],
    pink: [colors.primarySoft, colors.primaryInk],
    lavender: [colors.secondarySoft, colors.secondaryInk],
    solidMint: [colors.accent, colors.onPrimary],
  }[tone] as [string, string];
  return (
    <View style={[styles.tag, { backgroundColor: bg, paddingLeft: icon ? 5 : Math.max(4, 9 - pad / 2), paddingRight: Math.max(4, 9 - pad / 2) }, style]}>
      {icon ? <Icon name={icon} size={16} color={fg} /> : null}
      <SlackText pad={pad} style={[font(800, 11.5, 15), { color: fg }]}>
        {label}
      </SlackText>
    </View>
  );
}

/** Five dots, `level` of them in the level's colour. Decorative: put "Level 2" in the text beside it. */
export function LevelDots({ level, size = 7 }: { level: 1 | 2 | 3 | 4 | 5; size?: number }) {
  const { colors } = useTheme();
  return (
    <View style={styles.dots} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {[1, 2, 3, 4, 5].map((i) => (
        <View key={i} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: i <= level ? colors[levelColor(level)] : colors.line }} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { minHeight: TOUCH_MIN, justifyContent: 'center', maxWidth: '100%' },
  chip: { minHeight: 36, borderRadius: 18, borderWidth: 1.5, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', maxWidth: '100%' },
  badge: { minWidth: 20, minHeight: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 },
  scroll: { alignItems: 'center', gap: 8 },
  noGrow: { flexGrow: 0 },
  tag: { minHeight: 24, borderRadius: 12, paddingVertical: 3, flexDirection: 'row', alignItems: 'center', gap: 3, alignSelf: 'flex-start', maxWidth: '100%' },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 3 },
});
