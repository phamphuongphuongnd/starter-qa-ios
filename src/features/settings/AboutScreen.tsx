/**
 * Privacy & about: icon, version, the promise, what each permission is for. No privacy-policy link (studio rule
 * 18/12: the publisher adds one at store time if needed). STARTER: the app's own permissions.
 */
import { Image, StyleSheet, View } from 'react-native';

import { t } from '@/i18n';
import { useTheme } from '@/theme';
import { Card, Icon, ListGroup, ListRow, Txt } from '@/ui';

import { PageScroll } from './page';
import { appVersion } from './version';

const ICON = require('../../../assets/images/icon.png');

export function AboutScreen() {
  const { colors, shadows } = useTheme();
  return (
    <PageScroll testID="about">
      <View style={styles.head}>
        <View style={[styles.icon, { boxShadow: shadows.card }]}>
          <Image source={ICON} style={styles.icon} accessible={false} />
        </View>
        <Txt variant="title" accessibilityRole="header" align="center" style={styles.name}>
          {t('common:appName')}
        </Txt>
        <Txt variant="caption" color="inkMuted" align="center">
          {t('settings:s23.version', appVersion())}
        </Txt>
      </View>
      <Card style={styles.card}>
        <View style={styles.lead}>
          <Icon name="shield" size={28} color={colors.accentInk} />
          <Txt variant="bodyStrong" style={styles.flex}>
            {t('settings:s23.lead')}
          </Txt>
        </View>
        <Txt color="inkMuted">{t('settings:s23.body')}</Txt>
      </Card>
      <ListGroup style={styles.group}>
        <ListRow icon="image" title={t('settings:s23.photos')} subtitle={t('settings:s23.photosHint')} />
        <ListRow icon="x" title={t('settings:s23.never')} subtitle={t('settings:s23.neverHint')} />
      </ListGroup>
    </PageScroll>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  head: { alignItems: 'center', paddingTop: 12, paddingBottom: 18 },
  icon: { width: 84, height: 84, borderRadius: 22 },
  name: { marginTop: 12 },
  card: { gap: 8 },
  lead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  group: { marginTop: 12 },
});
