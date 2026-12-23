import { ScrollView, Text } from 'react-native';

import { useTheme } from '@/theme';

/**
 * Stand-in for a screen its lane has not built yet (2A frame, neutral until the mockup lands in 3A): the product.md id
 * and name, so every route can be opened and checked. It has its own ground because the sheet routes are see-through. Delete this file once no route uses it.
 */
export function Placeholder({ id, name }: { id: string; name: string }) {
  const { colors } = useTheme();
  return (
    <ScrollView style={{ backgroundColor: colors.surface }} contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <Text accessibilityRole="header" style={{ color: colors.ink, fontSize: 18, textAlign: 'center' }}>
        {`${id} ${name}`}
      </Text>
    </ScrollView>
  );
}
