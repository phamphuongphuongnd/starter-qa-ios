import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme, type ColorKey, type TypeKey } from '@/theme';

import { Icon, type IconName } from './icons/Icon';
import { Txt } from './Txt';

/**
 * A line of text with its symbol drawn as an icon: "Drawn on 12 Dec 2026" + `iconRight="check"`, "Up next" + `arrowr`,
 * "3-day streak" + `icon="flamef"`. Screen readers read the text only. The dictionary text has no ✓ ● ▶ ‖ ■ ← → ▾.
 */
export function IconText({
  children,
  icon,
  iconRight,
  variant = 'caption',
  color = 'ink',
  iconColor,
  center,
  style,
}: {
  children: string;
  icon?: IconName;
  iconRight?: IconName;
  variant?: TypeKey;
  color?: ColorKey;
  iconColor?: ColorKey;
  center?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, type } = useTheme();
  const size = Math.round(type[variant].fontSize * 1.3);
  const draw = (name: IconName) => <Icon name={name} size={size} color={colors[iconColor ?? color]} />;
  return (
    <View style={[styles.row, center && styles.center, style]}>
      {icon ? draw(icon) : null}
      <Txt variant={variant} color={color} style={styles.text}>
        {children}
      </Txt>
      {iconRight ? draw(iconRight) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  center: { justifyContent: 'center' },
  text: { flexShrink: 1 },
});
