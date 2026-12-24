import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { t } from '@/i18n';
import { useTheme } from '@/theme';
import { Button, Icon, Txt } from '@/ui';

/**
 * The lock screen: lock badge, "Starter is locked", how to unlock (what the phone really asks for), a message after a
 * failed try, Unlock. Scrolls (large text, landscape tablet); centred and never wider than 640.
 */
export function LockScreen({ hint, message, busy, onUnlock }: { hint: string; message: string | null; busy: boolean; onUnlock: () => void }) {
  const { colors } = useTheme();
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.bg }]} testID="lock-screen">
      <ScrollView contentContainerStyle={styles.page} accessibilityViewIsModal>
        <View style={[styles.badge, { backgroundColor: colors.primarySoft }]}>
          <Icon name="lock" size={40} color={colors.primaryInk} />
        </View>
        <Txt variant="titleLg" align="center" accessibilityRole="header">
          {t('settings:lock.title')}
        </Txt>
        <Txt color="inkMuted" align="center">
          {hint}
        </Txt>
        {message ? (
          <Txt color="dangerInk" align="center" accessibilityLiveRegion="polite" testID="lock-message">
            {message}
          </Txt>
        ) : null}
        <Button label={t('settings:lock.unlock')} icon="unlock" onPress={onUnlock} loading={busy} testID="lock-unlock" style={styles.button} />
      </ScrollView>
    </SafeAreaView>
  );
}

/** What the app switcher shows while App lock is on and the app is not in front: the badge on the background colour. */
export function PrivacyCover() {
  const { colors } = useTheme();
  return (
    <View testID="lock-cover" style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: colors.bg }]} importantForAccessibility="no-hide-descendants">
      <View style={[styles.badge, { backgroundColor: colors.primarySoft }]}>
        <Icon name="lock" size={40} color={colors.primaryInk} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  page: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32, width: '100%', maxWidth: 640, alignSelf: 'center' },
  badge: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  button: { alignSelf: 'stretch', marginTop: 12 },
  center: { alignItems: 'center', justifyContent: 'center' },
});
