/**
 * STARTER demo — first open: what the app does in three lines, then "Get started" (onboarded → the tabs open; RootStack's
 * gate). Replace with the app's own onboarding (keep `completeOnboarding` + `firstContentShown`).
 */
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { db } from '@/db';
import { completeOnboarding } from '@/db/services/appSettings';
import { t } from '@/i18n';
import { useOnboarded } from '@/navigation/useOnboarded';
import { routes } from '@/routes';
import { firstContentShown } from '@/theme';
import { Button, IconText, showToast, Txt } from '@/ui';

import { PageScroll } from '../settings/page';

export function OnboardingScreen() {
  const insets = useSafeAreaInsets();
  const onboarded = useOnboarded();
  const [finishing, setFinishing] = useState(false);
  const left = useRef(false);
  // Home opens only once the root gate has seen the flag (a live query, a moment after the write): replacing earlier is
  // redirected straight back here and the user is stuck on onboarding (A003).
  useEffect(() => {
    if (!finishing || !onboarded) return;
    // A link the gate turned away left a second onboarding underneath: Back on Home must not show it.
    if (router.canDismiss()) router.dismissAll();
    router.replace(routes.home());
  }, [finishing, onboarded]);
  const start = () => {
    if (left.current) return; // a second fast tap
    try {
      completeOnboarding({ db });
      left.current = true;
      setFinishing(true);
    } catch {
      showToast({ message: t('notes:onboarding.failed'), tone: 'error' });
    }
  };
  return (
    <View style={[styles.flex, { paddingTop: insets.top + 32 }]} onLayout={firstContentShown}>
      <PageScroll style={styles.gap} testID="onboarding">
        <Txt variant="display" accessibilityRole="header">
          {t('common:appName')}
        </Txt>
        <Txt color="inkMuted">{t('notes:onboarding.lead')}</Txt>
        <IconText icon="note">{t('notes:onboarding.point1')}</IconText>
        <IconText icon="shield">{t('notes:onboarding.point2')}</IconText>
        <IconText icon="archive">{t('notes:onboarding.point3')}</IconText>
        <Button label={t('notes:onboarding.start')} onPress={start} testID="get-started" />
      </PageScroll>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 20 },
});
