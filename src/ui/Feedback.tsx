import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, useWindowDimensions, View, type AccessibilityActionEvent, type GestureResponderEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { font, useTheme } from '@/theme';

import { Icon, type IconName } from './icons/Icon';
import { TOUCH_MIN } from './touch';
import { Txt } from './Txt';

/** Empty state: an icon in a soft disc, title, one line, then the buttons as children. STARTER: the app's own art here. */
export function EmptyState({ title, body, icon = 'info', children, style }: { title: string; body?: string; icon?: IconName; children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.empty, style]}>
      <View style={[styles.emptyArt, { backgroundColor: colors.secondarySoft }]}>
        <Icon name={icon} size={44} color={colors.secondaryInk} />
      </View>
      <Txt variant="title" align="center" accessibilityRole="header">
        {title}
      </Txt>
      {body ? (
        <Txt color="inkMuted" align="center">
          {body}
        </Txt>
      ) : null}
      {children ? <View style={styles.emptyActs}>{children}</View> : null}
    </View>
  );
}

export type NoteTone = 'lavender' | 'danger' | 'mint' | 'plain';

/** Tinted box with an icon: tips and info (lavender), an error that stays on screen (danger), done (mint). */
export function Note({ title, icon = 'info', tone = 'lavender', children, action, style }: { title?: string; icon?: IconName; tone?: NoteTone; children?: ReactNode; action?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors, radius } = useTheme();
  const [bg, fg] = {
    lavender: [colors.secondarySoft, colors.secondaryInk],
    danger: [colors.dangerSoft, colors.dangerInk],
    mint: [colors.accentSoft, colors.accentInk],
    plain: [colors.surfaceSunken, colors.ink],
  }[tone] as [string, string];
  return (
    <View style={[styles.note, { backgroundColor: bg, borderRadius: radius.card }, style]}>
      <Icon name={icon} size={20} color={fg} />
      <View style={styles.noteText}>
        {title ? (
          <Txt variant="bodyStrong" style={{ color: fg }}>
            {title}
          </Txt>
        ) : null}
        {typeof children === 'string' ? <Txt>{children}</Txt> : children}
        {action}
      </View>
    </View>
  );
}

/** Manga speech bubble for a tip, tail at the bottom left (over the mascot or the thing it talks about). */
export function Bubble({ children, tail = 'left', style }: { children: string; tail?: 'left' | 'center' | 'none'; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.bubble, { backgroundColor: colors.surface, borderColor: colors.ink }, tail !== 'none' && styles.bubbleRoom, style]}>
      {tail === 'none' ? null : <View style={[styles.tail, tail === 'center' ? styles.tailCenter : styles.tailLeft, { backgroundColor: colors.surface, borderColor: colors.ink }]} />}
      <Txt style={font(700, 14, 20)}>{children}</Txt>
    </View>
  );
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Progress bar 8 dp ("4 / 6 designs for Sketcher", "Backing up…"). `value` 0–1. */
export function ProgressBar({ value, tone = 'primary', accessibilityLabel }: { value: number; tone?: 'primary' | 'mint'; accessibilityLabel?: string }) {
  const { colors } = useTheme();
  const v = clamp01(value);
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={accessibilityLabel} accessibilityValue={{ min: 0, max: 100, now: Math.round(v * 100) }} style={[styles.bar, { backgroundColor: colors.surfaceSunken }]}>
      <View style={[styles.barIn, { width: `${v * 100}%`, backgroundColor: tone === 'mint' ? colors.accent : colors.primary }]} />
    </View>
  );
}

const RING_TEXT_MAX = 1.6;

/** Progress ring (S-11 "Making your timelapse… 42 %"): `label` = the percentage in the middle (the ring grows with the text), or your own `children`. */
export function ProgressRing({ value, size: base = 64, thickness = 7, color, track, label, children, accessibilityLabel }: { value: number; size?: number; thickness?: number; color?: string; track?: string; label?: string; children?: ReactNode; accessibilityLabel?: string }) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const size = label ? Math.round(base * Math.min(RING_TEXT_MAX, Math.max(1, fontScale))) : base;
  const v = clamp01(value);
  const r = (size - thickness) / 2;
  const len = 2 * Math.PI * r;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={accessibilityLabel} accessibilityValue={{ min: 0, max: 100, now: Math.round(v * 100) }} style={[styles.ring, { width: size, height: size }]}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track ?? colors.surfaceSunken} strokeWidth={thickness} />
        <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={v > 0 ? (color ?? colors.primary) : 'none'} strokeWidth={thickness} strokeDasharray={[len * v, len]} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      {label ? (
        <Txt variant="label" align="center" numberOfLines={1} maxFontSizeMultiplier={RING_TEXT_MAX}>
          {label}
        </Txt>
      ) : null}
      {children}
    </View>
  );
}

/** Busy, no percentage known. */
export function Spinner({ label }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.spin} accessible accessibilityRole="progressbar" accessibilityLabel={label}>
      <ActivityIndicator size="large" color={colors.primary} />
      {label ? (
        <Txt color="inkMuted" align="center">
          {label}
        </Txt>
      ) : null}
    </View>
  );
}

/** Page dots of S-01: current = cherry pill. Decorative (the pager says "Page 1 of 3"). */
export function PageDots({ count, index }: { count: number; index: number }) {
  const { colors } = useTheme();
  return (
    <View style={styles.dots} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.dot, i === index ? { width: 24, backgroundColor: colors.primary } : { backgroundColor: colors.lineStrong, opacity: 0.5 }]} />
      ))}
    </View>
  );
}

/** Step (0-based) under a touch at `x` in a row of `count` dots `width` wide. Pure, tested. */
export const stepAt = (x: number, width: number, count: number) => Math.min(count - 1, Math.max(0, Math.floor((x / Math.max(1, width)) * count)));

const DOT = 8;
const DOT_NOW = 22;
const DOT_GAP = 6;

/**
 * Step bar under the preview of S-05: one dot per step — drawn ink, current cherry pill, next grey. Tap or slide along
 * it; one adjustable control for screen readers ("Step 2 of 5"). `index` 0-based.
 */
export function StepBar({ count, index, onChange, accessibilityLabel, style }: { count: number; index: number; onChange: (i: number) => void; accessibilityLabel: string; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const width = (count - 1) * (DOT + DOT_GAP) + DOT_NOW + 2 * 12;
  const go = (i: number) => {
    const next = Math.min(count - 1, Math.max(0, i));
    if (next !== index) onChange(next);
  };
  const touch = (e: GestureResponderEvent) => go(stepAt(e.nativeEvent.locationX, width, count));
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e: AccessibilityActionEvent) => go(index + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={touch}
      onResponderMove={touch}
      style={[styles.steps, { width }, style]}
    >
      <View style={styles.dots} pointerEvents="none">
        {Array.from({ length: count }, (_, i) => (
          <View key={i} style={[styles.dot, i === index ? { width: DOT_NOW, backgroundColor: colors.primary } : i < index ? { backgroundColor: colors.ink, opacity: 0.7 } : { backgroundColor: colors.lineStrong, opacity: 0.5 }]} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  emptyArt: { width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', paddingHorizontal: 28, paddingVertical: 24, gap: 8 },
  // A row: a Button's own alignSelf (flex-start) beats alignItems, so a column would put it at the left edge.
  emptyActs: { alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 8 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14 },
  noteText: { flex: 1, minWidth: 0, gap: 4 },
  bubble: { borderWidth: 2, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleRoom: { marginBottom: 12 },
  tail: { position: 'absolute', bottom: -10, width: 16, height: 16, borderRightWidth: 2, borderBottomWidth: 2, transform: [{ rotate: '45deg' }] },
  tailLeft: { left: 26 },
  tailCenter: { left: '50%', marginLeft: -2 },
  bar: { height: 8, borderRadius: 4, overflow: 'hidden', alignSelf: 'stretch' },
  barIn: { height: '100%', borderRadius: 4 },
  ring: { alignItems: 'center', justifyContent: 'center' },
  spin: { alignItems: 'center', gap: 12, padding: 24 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: DOT_GAP },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  steps: { height: TOUCH_MIN, justifyContent: 'center', paddingHorizontal: 12 },
});
