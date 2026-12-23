/**
 * S-24 Delete all data (mockup S24_DeleteAll): what goes, "Copies already saved to Photos are not deleted.", type DELETE,
 * then "Delete everything". Until the word is there the button is a plain outline one (not the red one) that answers a
 * tap with what is missing — never a dimmed label (STARTER B-12: 1.3 : 1 contrast on a button that can be pressed). The
 * emptied settings close the app's first-open gate (RootStack), which shows Onboarding.
 */
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { markTablesChanged } from '@/db';
import { appDeps } from '@/db/app';
import { TABLE_NAMES } from '@/db/repos/data';
import { deleteAllData, deleteConfirmed } from '@/db/services/housekeeping';
import { t } from '@/i18n';
import { useTheme } from '@/theme';
import { Button, Icon, ListGroup, showToast, TextField, Txt, useFormErrors } from '@/ui';

import { emptyCache } from './cacheNative';
import { PageScroll } from './page';

/** What goes. STARTER: the app's own kinds of data. */
const ITEMS = [() => t('settings:s24.notes'), () => t('settings:s24.photos'), () => t('settings:s24.settings')];

export function DeleteAllScreen() {
  const { colors, radius } = useTheme();
  const form = useFormErrors<'word'>();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const once = useRef(false);
  const ok = deleteConfirmed(typed);

  const run = () => {
    if (once.current || !form.check({ word: ok ? null : t('settings:s24.confirmMissing') })) return;
    once.current = true;
    setBusy(true);
    // One frame for the busy button, then the (synchronous) delete.
    setTimeout(() => {
      // The cache first: killed in between, the next start still finds the data and the ask again — never an empty
      // database with photo copies and backup files left in the cache.
      emptyCache();
      try {
        deleteAllData(appDeps);
      } catch {
        once.current = false;
        setBusy(false);
        return showToast({ message: t('settings:s24.failed'), tone: 'error' });
      }
      // Emptying whole tables sends no change event.
      markTablesChanged(TABLE_NAMES);
    }, 50);
  };

  return (
    <PageScroll form testID="delete-all">
      <View style={[styles.warning, { backgroundColor: colors.dangerSoft, borderRadius: radius.card }]}>
        <Icon name="alert" size={28} color={colors.dangerInk} />
        <Txt variant="bodyStrong" style={styles.flex}>
          {t('settings:s24.warning')}
        </Txt>
      </View>
      <ListGroup style={styles.gap12}>
        {ITEMS.map((label, i) => (
          <View key={i} style={styles.item}>
            <Icon name="trash" size={20} color={colors.dangerInk} />
            <Txt variant="bodyStrong" style={styles.flex}>
              {label()}
            </Txt>
          </View>
        ))}
      </ListGroup>
      <View style={styles.kept}>
        <Icon name="info" size={20} color={colors.inkMuted} />
        <Txt variant="caption" color="inkMuted" style={styles.flex}>
          {t('settings:s24.photosKept')}
        </Txt>
      </View>
      <TextField
        ref={form.ref('word')}
        label={t('settings:s24.confirmLabel')}
        value={typed}
        onChangeText={(v) => {
          setTyped(v);
          form.clear('word');
        }}
        error={form.errors.word}
        placeholder={t('settings:s24.confirmWord')}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        disabled={busy}
        returnKeyType="done"
        style={styles.gap16}
        testID="delete-confirm"
      />
      <Button label={t('settings:s24.button')} icon="trash" variant={ok ? 'danger' : 'secondary'} block loading={busy} onPress={run} style={styles.gap16} testID="delete-everything" />
    </PageScroll>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  warning: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  gap12: { marginTop: 12 },
  gap16: { marginTop: 16 },
  item: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 10 },
  kept: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
});
