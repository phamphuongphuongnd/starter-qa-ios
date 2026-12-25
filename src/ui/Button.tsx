import { createContext, useContext, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View, type AccessibilityProps, type StyleProp, type ViewStyle } from 'react-native';

import { dangerGround, cellBasis, font, useTheme, withAlpha, type Theme } from '@/theme';

import { Icon, type IconName } from './icons/Icon';
import { TOUCH_MIN } from './touch';
import { Txt } from './Txt';
import { SlackText, useSlackPad } from './wrapSlack';

/**
 * primary (cherry, ONE per screen) · secondary (outline) · tonal (sunken) · lavender · danger (red, right side of a
 * dialog) · text (cherry text) · white and glass (over the camera / lightbox).
 */
export type ButtonVariant = 'primary' | 'secondary' | 'tonal' | 'lavender' | 'danger' | 'text' | 'white' | 'glass';
export type TextTone = 'default' | 'muted' | 'danger';

/** Inside `<ButtonRow>` every Button fills its cell. */
const FillContext = createContext(false);

export interface ButtonProps extends Pick<AccessibilityProps, 'accessibilityLabel' | 'accessibilityHint'> {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  /** Colour of a `text` button. */
  tone?: TextTone;
  /** md = 52 high, sm = 40 high drawn inside the 48 touch frame. */
  size?: 'md' | 'sm';
  icon?: IconName;
  /** After the label ("Featured" + `down`): symbols are icons, never characters in the text. */
  iconRight?: IconName;
  /** Full width. */
  block?: boolean;
  /** 40 % opacity. Never for a form's Save: let it be tapped and say what is missing (`useFormErrors`). */
  disabled?: boolean;
  loading?: boolean;
  /** Cap on the label's growth, for buttons in a fixed bar. */
  maxScale?: number;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

function look(t: Theme, variant: ButtonVariant, tone: TextTone): { bg: string; fg: string; border?: string } {
  const c = t.colors;
  switch (variant) {
    case 'primary':
      return { bg: c.primary, fg: c.onPrimary };
    case 'secondary':
      return { bg: 'transparent', fg: c.ink, border: c.lineStrong };
    case 'tonal':
      return { bg: c.surfaceSunken, fg: c.ink };
    case 'lavender':
      return { bg: c.secondarySoft, fg: c.secondaryInk };
    case 'danger':
      // White on `danger` is only 3.9 : 1: the light theme takes the darker red (dark: ink on light red, as in the mockup).
      return { bg: dangerGround(t.scheme), fg: c.onDanger };
    case 'text':
      return { bg: 'transparent', fg: tone === 'danger' ? c.dangerInk : tone === 'muted' ? c.inkMuted : c.primaryInk };
    case 'white':
      return { bg: t.fixed.onGlass, fg: t.fixed.glassInk };
    case 'glass':
      return { bg: t.fixed.glass, fg: t.fixed.onGlass };
  }
}

/** Focus ring (keyboard / switch access): 2 px `focus`, 2 px outside the control. Drawn only while focused. */
export function FocusOutline({ radius, inset = 0 }: { radius: number; inset?: number }) {
  const { colors } = useTheme();
  const o = inset - 4;
  return <View pointerEvents="none" style={[styles.ring, { top: o, left: o, right: o, bottom: o, borderRadius: radius + 4, borderColor: colors.focus }]} />;
}

/** Button (design system › Controls). The label wraps instead of being cut; the pill keeps its round ends when it does. */
export function Button({
  label,
  onPress,
  variant = 'primary',
  tone = 'default',
  size = 'md',
  icon,
  iconRight,
  block,
  disabled,
  loading,
  maxScale,
  accessibilityLabel,
  accessibilityHint,
  testID,
  style,
}: ButtonProps) {
  const t = useTheme();
  const fill = useContext(FillContext);
  const [focused, setFocused] = useState(false);
  const sm = size === 'sm';
  const height = sm ? 40 : 52;
  const fontSize = sm ? 14 : 15;
  const pad = useSlackPad(label, fontSize);
  // The icon is pulled `pad / 2` into the label's slack so it sits as close as on the mockup. At big text the label
  // fills (and wraps across) its whole box, slack included: then no pull, the plain 8 dp gap (A011 dc8130d).
  const big = useWindowDimensions().fontScale > 1.3;
  const pull = big ? 0 : pad / 2;
  // The label box is `pad` wider than its text (A001 B-80); the sides give it back. At big text that slack is filled by the
  // label, so an icon side keeps ≥ 12 dp from the edge (A011 B-30: icon at 6 dp, 200 % on 320 dp).
  const side = Math.max(6, (variant === 'text' ? 12 : sm ? 16 : 22) - pad / 2);
  const iconSide = big ? Math.max(12, side) : side;
  const v = look(t, variant, tone);
  const off = !!(disabled || loading);
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={off}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: off, busy: !!loading }}
      style={[styles.frame, block || fill ? styles.block : styles.inline, fill && styles.grow, disabled && styles.dim, style]}
    >
      {({ pressed }) => (
        <View
          style={[
            styles.btn,
            fill && styles.grow,
            {
              minHeight: height,
              borderRadius: height / 2,
              paddingLeft: icon ? iconSide : side,
              paddingRight: iconRight ? iconSide : side,
              backgroundColor: v.bg,
              borderWidth: v.border ? 1.5 : 0,
              borderColor: v.border,
            },
          ]}
        >
          {icon ? (
            <View style={{ marginRight: -pull }}>
              <Icon name={icon} size={20} color={loading ? 'transparent' : v.fg} />
            </View>
          ) : null}
          <SlackText pad={pad} maxFontSizeMultiplier={maxScale} style={[font(800, fontSize, 20), { color: v.fg, textAlign: 'center' }, loading && styles.hidden]}>
            {label}
          </SlackText>
          {iconRight ? (
            <View style={{ marginLeft: -pull }}>
              <Icon name={iconRight} size={20} color={loading ? 'transparent' : v.fg} />
            </View>
          ) : null}
          {loading ? (
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
              <ActivityIndicator size={22} color={v.fg} />
            </View>
          ) : null}
          {pressed ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: height / 2, backgroundColor: withAlpha(t.colors.ink, 0.08) }]} /> : null}
          {focused ? <FocusOutline radius={height / 2} inset={v.border ? -1.5 : 0} /> : null}
        </View>
      )}
    </Pressable>
  );
}

/**
 * Buttons side by side, equal widths; they go under each other when the text is too big for the row. `minCell` = the
 * width a button wants at 100 % text.
 */
export function ButtonRow({ children, minCell = 120, style }: { children: ReactNode; minCell?: number; style?: StyleProp<ViewStyle> }) {
  const basis = cellBasis(useWindowDimensions().fontScale, minCell);
  return (
    <View style={[styles.row, style]}>
      <FillContext value={true}>
        {(Array.isArray(children) ? children : [children]).map((c, i) =>
          c ? (
            <View key={i} style={[styles.cell, { flexBasis: basis }]}>
              {c}
            </View>
          ) : null,
        )}
      </FillContext>
    </View>
  );
}

/** Round 48 dp icon button (back, ♡, ⋯, ⚙, ✕). Always needs an accessibilityLabel. */
export function IconButton({
  icon,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  tone = 'plain',
  color,
  iconSize = 24,
  selected,
  disabled,
  ref,
  testID,
  style,
}: {
  icon: IconName;
  onPress?: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  /** plain = no ground · tonal = sunken disc · glass = black 40 %, white icon (over the camera or a photo). */
  tone?: 'plain' | 'tonal' | 'glass';
  /** Icon colour when it is not the tone's own (♡ on = colors.primaryInk). */
  color?: string;
  iconSize?: number;
  /** For a toggle (♡): read as "selected". */
  selected?: boolean;
  disabled?: boolean;
  ref?: Ref<ComponentRef<typeof View>>;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, fixed } = useTheme();
  const [focused, setFocused] = useState(false);
  const bg = tone === 'glass' ? fixed.glass : tone === 'tonal' ? colors.surfaceSunken : 'transparent';
  return (
    <Pressable
      ref={ref}
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled, ...(selected != null ? { selected } : null) }}
      style={({ pressed }) => [styles.icon, { backgroundColor: pressed && tone === 'plain' ? withAlpha(colors.ink, 0.08) : bg, opacity: disabled ? 0.4 : pressed && tone !== 'plain' ? 0.75 : 1 }, style]}
    >
      <Icon name={icon} size={iconSize} color={color ?? (tone === 'glass' ? fixed.onGlass : colors.ink)} />
      {focused ? <FocusOutline radius={TOUCH_MIN / 2} /> : null}
    </Pressable>
  );
}

/** Small text link inside a card or section header ("See path"), 48 high. */
export function LinkText({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="link" accessibilityLabel={label} style={({ pressed }) => [styles.link, { opacity: pressed ? 0.6 : 1 }]}>
      <Txt color="primaryInk" style={font(800, 14, 20)}>
        {label}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Not color 'transparent': Android draws that label black (seen on API 37).
  hidden: { opacity: 0 },
  frame: { minHeight: TOUCH_MIN, justifyContent: 'center' },
  block: { alignSelf: 'stretch' },
  inline: { alignSelf: 'flex-start' },
  grow: { flexGrow: 1 },
  dim: { opacity: 0.4 },
  center: { alignItems: 'center', justifyContent: 'center' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 8 },
  ring: { position: 'absolute', borderWidth: 2 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cell: { flexGrow: 1, flexShrink: 1, minWidth: 0, maxWidth: '100%' },
  icon: { width: TOUCH_MIN, height: TOUCH_MIN, borderRadius: TOUCH_MIN / 2, alignItems: 'center', justifyContent: 'center' },
  link: { minHeight: TOUCH_MIN, justifyContent: 'center', paddingHorizontal: 4 },
});
