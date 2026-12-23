import { Image as Bitmap, type ImageSource } from 'expo-image';
import { memo, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme, withAlpha } from '@/theme';

import { Icon, type IconName } from './icons/Icon';
import { Txt } from './Txt';

/** Content card: surface, radius 16, soft shadow. `panel` = framed card (2 px ink border + offset shadow), one per screen at most. */
export function Card({
  children,
  onPress,
  panel,
  padded = true,
  accessibilityLabel,
  style,
  testID,
}: {
  children: ReactNode;
  onPress?: () => void;
  panel?: boolean;
  padded?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { colors, radius, shadows } = useTheme();
  const look = [
    { backgroundColor: colors.surface, borderRadius: radius.card, boxShadow: panel ? shadows.panel : shadows.card },
    panel && { borderWidth: 2, borderColor: colors.ink },
    padded && styles.pad,
    style,
  ];
  if (!onPress)
    return (
      <View testID={testID} style={look}>
        {children}
      </View>
    );
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} style={({ pressed }) => [look, { opacity: pressed ? 0.85 : 1 }]}>
      {children}
    </Pressable>
  );
}

/**
 * A user's photo (a note's thumbnail), covering its box. `recyclingKey` = id: a recycled list cell never shows its old
 * picture. `onError`: the file is missing or unreadable — the caller shows a stand-in (STARTER B-11: an empty box).
 */
export const Thumbnail = memo(function Thumbnail({ id, source, priority = 'low', onError }: { id: string; source: ImageSource | number; priority?: 'low' | 'high'; onError?: () => void }) {
  return <Bitmap source={source} recyclingKey={id} contentFit="cover" cachePolicy="memory" transition={0} priority={priority} onError={onError} accessible={false} importantForAccessibility="no" style={styles.flex} />;
});

/**
 * A way to go on, as a card with icon, title and one line of text (`primary` = the main one).
 */
export function ActionCard({ title, body, icon, primary, onPress, testID, style }: { title: string; body?: string; icon: IconName; primary?: boolean; onPress: () => void; testID?: string; style?: StyleProp<ViewStyle> }) {
  const { colors, radius, fixed } = useTheme();
  const fg = primary ? colors.onPrimary : colors.ink;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={body ? `${title}. ${body}` : title}
      style={({ pressed }) => [styles.action, { borderRadius: radius.card, backgroundColor: primary ? colors.primary : colors.surface, borderColor: primary ? colors.primary : colors.line, opacity: pressed ? 0.8 : 1 }, style]}
    >
      <View style={[styles.tile, { backgroundColor: primary ? withAlpha(fixed.onGlass, 0.35) : colors.surfaceSunken }]}>
        <Icon name={icon} size={22} color={fg} />
      </View>
      <View style={styles.flex}>
        <Txt variant="bodyStrong" style={{ color: fg }}>
          {title}
        </Txt>
        {body ? (
          <Txt variant="caption" style={{ color: primary ? colors.onPrimary : colors.inkMuted }}>
            {body}
          </Txt>
        ) : null}
      </View>
      <Icon name="right" size={20} color={fg} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pad: { padding: 16 },
  action: { minHeight: 68, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  tile: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
