/**
 * Settings tab: Appearance · Your data (backup, delete all, storage used) · Help (tips, about) · version. Every row writes
 * at once; a choice opens a sheet of radio rows. STARTER: add the app's own groups above "Your data".
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, View, type ScrollView } from 'react-native';

import { autoBackupFailedAt } from '@/backup/auto';
import { lastBackupDay } from '@/backup/lastBackup';
import { appDeps, useSettings } from '@/db/app';
import { THEME_MODES, type ThemeMode } from '@/db/repos/settings';
import { showTipsAgain } from '@/db/services/appSettings';
import { formatBytes, storageUse } from '@/db/services/housekeeping';
import { t } from '@/i18n';
import { AppLockSettings } from '@/lock/AppLockSettings';
import { dayLabel } from '@/i18n/dates';
import { push } from '@/navigation/push';
import { NotificationsSettings } from '@/notifications';
import { useTopOnTabPress } from '@/navigation/useTopOnTabPress';
import { routes } from '@/routes';
import { setThemeMode } from '@/theme/preference';
import { Button, GroupLabel, IconText, ListGroup, ListRow, RadioRow, Sheet, showToast, TabHeader, Txt } from '@/ui';

import { PageScroll } from './page';
import { appVersion } from './version';

const MODE: Record<ThemeMode, () => string> = {
  system: () => t('settings:s19.themeSystem'),
  light: () => t('settings:s19.themeLight'),
  dark: () => t('settings:s19.themeDark'),
};

/** File sizes: read after the screen has slid in, never during render. */
function useStorageUse(): string | null {
  const [using, setUsing] = useState<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      const id = setTimeout(() => {
        try {
          setUsing(formatBytes(storageUse(appDeps.files)));
        } catch {
          setUsing(null);
        }
      }, 300);
      return () => clearTimeout(id);
    }, []),
  );
  return using;
}

export function SettingsScreen() {
  const s = useSettings();
  const [open, setOpen] = useState<null | 'theme'>(null);
  const using = useStorageUse();
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  useTopOnTabPress(() => page.current?.scrollTo({ y: 0, animated: true }));

  const pickTheme = (mode: ThemeMode) => {
    setOpen(null);
    try {
      setThemeMode(mode);
    } catch {
      showToast({ message: t('settings:s19.failed'), tone: 'error' });
    }
  };
  const last = lastBackupDay(s.lastBackupAt, new Date());

  return (
    <View style={styles.flex}>
      <TabHeader title={t('settings:s19.title')} />
      <PageScroll tab ref={page} testID="settings">
        <GroupLabel>{t('settings:s19.appearance')}</GroupLabel>
        <ListGroup>
          <ListRow title={t('settings:s19.theme')} value={MODE[s.themeMode]()} onPress={() => setOpen('theme')} testID="row-theme" />
        </ListGroup>

        <AppLockSettings />

        {/* Notifications block (nothing when app.json switches it off). */}
        <NotificationsSettings />

        <GroupLabel>{t('settings:s19.data')}</GroupLabel>
        <ListGroup>
          <ListRow title={t('settings:s19.backup')} subtitle={t('settings:s20.lastBackup', { date: last ? dayLabel(last) : t('settings:s20.never') })} chevron onPress={() => push(routes.backup())} testID="row-backup" />
          {/* The weekly backup lost its folder: said here too, not only on the Backup screen (STARTER BB-73). `s` re-reads
              on every settings change, the failure mark included. */}
          {s && autoBackupFailedAt(appDeps.db) ? (
            <ListRow title={t('settings:s20.weeklyFailed')} danger chevron onPress={() => push(routes.backup())} testID="row-weekly-failed" />
          ) : null}
          <ListRow title={t('export:row')} chevron onPress={() => push(routes.exportNotes())} testID="row-export" />
          <ListRow title={t('settings:s19.deleteAll')} danger chevron onPress={() => push(routes.deleteAll())} testID="row-delete-all" />
          <View style={styles.using}>
            <IconText icon="storage" variant="caption" color="inkMuted">
              {t('settings:s19.using', { size: using ?? '…' })}
            </IconText>
          </View>
        </ListGroup>

        <GroupLabel>{t('settings:s19.help')}</GroupLabel>
        <ListGroup>
          <ListRow
            title={t('settings:s19.showTips')}
            right={
              <Button
                label={t('settings:s19.show')}
                variant="tonal"
                size="sm"
                testID="show-tips"
                onPress={() => {
                  showTipsAgain(appDeps);
                  showToast({ message: t('settings:s19.tipsReset') });
                }}
              />
            }
          />
          <ListRow title={t('settings:s19.about')} chevron onPress={() => push(routes.about())} testID="row-about" />
        </ListGroup>

        <Txt variant="caption" color="inkMuted" align="center" style={styles.version}>
          {t('settings:s19.version', appVersion())}
        </Txt>
      </PageScroll>

      <Sheet visible={open === 'theme'} onClose={() => setOpen(null)} title={t('settings:s19.theme')}>
        <View>
          {THEME_MODES.map((m) => (
            <RadioRow key={m} label={MODE[m]()} selected={s.themeMode === m} onPress={() => pickTheme(m)} testID={`theme-${m}`} />
          ))}
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  using: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  version: { marginTop: 20 },
});
