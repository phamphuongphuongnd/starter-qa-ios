import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

import { font, useTheme, valueRowStacked } from '@/theme';

import { LinkText } from './Button';
import { haptics } from './haptics';
import { Icon, type IconName } from './icons/Icon';
import { SwitchTrack } from './Selection';
import { useSpokenToggle } from './spokenToggle';
import { Txt } from './Txt';

/**
 * Row of a settings list (≥ 56 dp): title, subtitle, then a value, a chevron, a switch (`switchValue`: the whole row
 * toggles) or any `right` part. From 150 % text the value goes under the title. `danger` = red title.
 */
export function ListRow({
  title,
  subtitle,
  value,
  icon,
  leading,
  chevron,
  danger,
  switchValue,
  onSwitch,
  onPress,
  right,
  disabled,
  testID,
}: {
  title: string;
  subtitle?: string;
  value?: string;
  icon?: IconName;
  /** Before the texts instead of an icon (colour swatch). */
  leading?: ReactNode;
  chevron?: boolean;
  danger?: boolean;
  switchValue?: boolean;
  onSwitch?: (v: boolean) => void;
  onPress?: () => void;
  right?: ReactNode;
  disabled?: boolean;
  testID?: string;
}) {
  const { colors } = useTheme();
  const stacked = valueRowStacked(useWindowDimensions().fontScale);
  const isSwitch = switchValue != null;
  const speak = useSpokenToggle(switchValue);
  const press = isSwitch
    ? () => {
        haptics.tick();
        speak();
        onSwitch?.(!switchValue);
      }
    : onPress;
  const texts = (
    <>
      {leading}
      {icon ? <Icon name={icon} size={22} color={danger ? colors.dangerInk : colors.ink} /> : null}
      <View style={styles.texts}>
        <Txt variant="bodyStrong" color={danger ? 'dangerInk' : 'ink'}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="caption" color="inkMuted">
            {subtitle}
          </Txt>
        ) : null}
        {value && stacked ? (
          <Txt color="inkMuted" style={font(700, 14, 18)}>
            {value}
          </Txt>
        ) : null}
      </View>
      {value && !stacked ? (
        <Txt color="inkMuted" style={[font(700, 14, 18), styles.value]}>
          {value}
        </Txt>
      ) : null}
    </>
  );
  // A row with its own control on the right is not one button: the control stays reachable by itself.
  if (!press)
    return (
      <View testID={testID} style={styles.row}>
        {texts}
        {right}
      </View>
    );
  return (
    <Pressable
      testID={testID}
      onPress={press}
      disabled={disabled}
      accessibilityRole={isSwitch ? 'switch' : 'button'}
      accessibilityState={{ disabled: !!disabled, ...(isSwitch ? { checked: switchValue } : null) }}
      accessibilityLabel={[title, value, subtitle].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceSunken }, disabled && styles.dim]}
    >
      {texts}
      {right}
      {isSwitch ? <SwitchTrack value={switchValue} /> : null}
      {chevron ? <Icon name="right" size={20} color={colors.inkMuted} /> : null}
    </Pressable>
  );
}

/** Rows on one card, hairline between them. */
export function ListGroup({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors, radius } = useTheme();
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <View style={[styles.group, { backgroundColor: colors.surface, borderRadius: radius.card }, style]}>
      {items.map((c, i) => (
        <Fragment key={c.key ?? i}>
          {i > 0 ? <View style={[styles.hair, { backgroundColor: colors.line }]} /> : null}
          {c}
        </Fragment>
      ))}
    </View>
  );
}

/** "TRACING", "DECEMBER 2026": small capitals above a group. Screen readers get the text as written. */
export function GroupLabel({ children }: { children: string }) {
  return (
    <Txt color="inkMuted" accessibilityRole="header" accessibilityLabel={children} style={[font(800, 12, 16), styles.label]}>
      {children.toUpperCase()}
    </Txt>
  );
}

/** Section title on Home with an optional link or chip on the right ("Your path" · "See path"). */
export function SectionHeader({ title, linkLabel, onLink, right }: { title: string; linkLabel?: string; onLink?: () => void; right?: ReactNode }) {
  return (
    <View style={styles.section}>
      <Txt variant="title" accessibilityRole="header" style={styles.sectionTitle}>
        {title}
      </Txt>
      {right ?? (linkLabel && onLink ? <LinkText label={linkLabel} onPress={onLink} /> : null)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 10 },
  dim: { opacity: 0.4 },
  texts: { flex: 1, minWidth: 0, gap: 1 },
  value: { flexShrink: 1, maxWidth: '50%', textAlign: 'right' },
  group: { overflow: 'hidden' },
  hair: { height: 1 },
  label: { letterSpacing: 0.72, paddingHorizontal: 4, paddingTop: 20, paddingBottom: 8 },
  section: { minHeight: 48, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  sectionTitle: { flexShrink: 1 },
});
