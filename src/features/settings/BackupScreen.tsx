/**
 * Backup & restore (A003 S-20 + A010 weekly backup): last backup, optional password, "Back up now" (folder or share sheet),
 * "Automatic backup: Weekly" into a folder kept across restarts, "Restore from file" (→ password → "Replace everything on
 * this phone?"). The phone's data is only touched after "Replace"; every error is a one-button dialog. While a job runs the
 * screen cannot be left. All the work is `backupActions` (src/backup).
 */
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useFocusEffect, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { backupActions, backupEstimate, useBackupStatus, useWeeklyStatus, type BackUpResult, type MadeBackup, type OpenedBackup, type PickedFile } from '@/backup';
import { t } from '@/i18n';
import { dayLabel } from '@/i18n/dates';
import { useTheme } from '@/theme';
import { Button, Card, ConfirmDialog, Icon, ListGroup, ListRow, ProgressBar, Sheet, showToast, TextField, Txt, useFocusOnOpen, useFormErrors, type SheetHandle, type TextInputRef } from '@/ui';

import { modalGone } from './afterModal';
import { aboutText, backupErrorText, isWrongPassword, progressView, shareOf, stepText, type Job, type Progress } from './backupText';
import { dropPickedFile } from './cacheNative';
import { PageScroll } from './page';

/** The system picker's file; `name` when it says one. */
type Picked = PickedFile & { name?: string };

type Ask =
  | null
  | { kind: 'where' }
  | { kind: 'didSave'; made: MadeBackup }
  | { kind: 'password'; file: Picked; /** The password just refused. */ refused: string | null; attempt: number }
  | { kind: 'replace'; opened: OpenedBackup }
  | { kind: 'error'; title: string; body: string };

const AWAKE = 'backup';

/** A line may end before the extension: else one letter of it falls alone on the next line. */
const breakable = (name?: string) => name?.replace(/(\.[a-z]+)$/i, '\u200b$1');

export function BackupScreen() {
  const { colors } = useTheme();
  const status = useBackupStatus();
  const weekly = useWeeklyStatus();
  const [estimate, setEstimate] = useState<number | null>(null);
  const [password, setPassword] = useState('');
  const [ask, setAsk] = useState<Ask>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  /** From the tap until the job is over, pickers included: one thing at a time. */
  const running = useRef(false);
  /** An opened backup waits in the staging folder until "Replace" / "Cancel"; its picked copy in the cache. */
  const staged = useRef(false);
  const picked = useRef<string | null>(null);

  const forget = useCallback(() => {
    if (staged.current) backupActions.cancelRestore();
    staged.current = false;
    if (picked.current) dropPickedFile(picked.current);
    picked.current = null;
  }, []);
  // Leaving with the question still open counts as "Cancel".
  useEffect(() => forget, [forget]);

  const measure = useCallback(() => {
    try {
      setEstimate(backupEstimate().bytes);
    } catch {
      setEstimate(null);
    }
  }, []);
  // Reads the size of every file: after the screen has slid in.
  useFocusEffect(
    useCallback(() => {
      const id = setTimeout(measure, 300);
      return () => clearTimeout(id);
    }, [measure]),
  );

  const busy = job !== null;
  // The phone going to sleep would stop the job half-way.
  useEffect(() => {
    if (!busy) return;
    void activateKeepAwakeAsync(AWAKE).catch(() => undefined);
    return () => void deactivateKeepAwake(AWAKE).catch(() => undefined);
  }, [busy]);
  usePreventRemove(busy, () => showToast({ message: job === 'restore' ? t('settings:s20.restoreInProgress') : t('settings:s20.inProgress'), tone: 'info' }));

  const begin = (j: Job, step: Progress['step']) => {
    setJob(j);
    setProgress({ step, done: null });
  };
  const end = () => {
    running.current = false;
    setJob(null);
    setProgress(null);
  };
  const onStep = (step: Progress['step']) => setProgress((p) => ({ step, done: p?.done ?? null }));
  const onBytes = (done: number, total: number) => {
    const share = shareOf(done, total);
    // One re-render per whole percent at most.
    setProgress((p) => (p && share !== null && p.done !== null && Math.floor(share * 100) === Math.floor(p.done * 100) ? p : { step: p?.step ?? 'packing', done: share }));
  };
  const fail = (e: unknown, during: Job) => {
    forget();
    end();
    setAsk({ kind: 'error', ...backupErrorText(e, during) });
  };

  // ---------------------------------------------------------------- back up

  const backUp = async (where: 'folder' | 'share') => {
    if (running.current) return;
    running.current = true;
    await modalGone();
    begin('backup', 'packing');
    const opts = { password: password || null };
    let out: BackUpResult;
    try {
      out = where === 'folder' ? await backupActions.backUpToFolder(opts, onStep, onBytes) : await backupActions.backUpAndShare(opts, onStep, onBytes);
    } catch (e) {
      return fail(e, 'backup');
    }
    end();
    if (out.where === 'folder') return showToast({ message: t('settings:s20.saved') });
    if (out.where === 'cancelled') return;
    await modalGone();
    if (out.where === 'shared') setAsk({ kind: 'didSave', made: out.made });
    else setAsk({ kind: 'error', title: t('settings:s20.errorTitle.notShared'), body: t('settings:s20.errorUnchanged') });
  };

  // ---------------------------------------------------------------- restore

  const pick = async () => {
    if (running.current) return;
    running.current = true;
    let file: Awaited<ReturnType<typeof backupActions.pickRestoreFile>>;
    try {
      file = await backupActions.pickRestoreFile();
      await modalGone();
    } catch (e) {
      await modalGone();
      return fail(e, 'restore');
    }
    running.current = false;
    if (!file) return;
    picked.current = file.uri;
    if (file.needsPassword) setAsk({ kind: 'password', file, refused: null, attempt: 0 });
    else await open(file, null);
  };

  /** Reads and checks the whole file; nothing on the phone changes yet. */
  const open = async (file: Picked, pw: string | null, attempt = 0) => {
    if (running.current) return;
    running.current = true;
    begin('restore', 'reading');
    try {
      const opened = await backupActions.open(file, pw, onStep, onBytes);
      staged.current = true;
      end();
      setAsk({ kind: 'replace', opened });
    } catch (e) {
      if (pw === null || !isWrongPassword(e)) return fail(e, 'restore');
      end();
      setAsk({ kind: 'password', file, refused: pw, attempt: attempt + 1 });
    }
  };

  const replace = async (opened: OpenedBackup) => {
    if (running.current) return;
    running.current = true;
    setAsk(null);
    begin('restore', 'restoring');
    // The restore uses up the staging folder itself.
    staged.current = false;
    try {
      await backupActions.restore(opened, onStep);
    } catch (e) {
      return fail(e, 'restore');
    }
    forget();
    end();
    measure();
    showToast({ message: t('settings:s20.restored') });
  };

  // ---------------------------------------------------------------- weekly (A010)

  /** On: pick the folder, then one backup right away (the password field, if filled, protects every weekly file). */
  const weeklyOn = async (on: boolean) => {
    if (running.current) return;
    if (!on) return backupActions.turnOffWeekly();
    running.current = true;
    begin('backup', 'packing');
    try {
      const picked = await backupActions.turnOnWeekly(password || null);
      end();
      if (picked && !backupActions.weeklyStatus().failedAt) showToast({ message: t('settings:s20.weeklyOn') });
    } catch (e) {
      fail(e, 'backup');
    }
  };
  const chooseAgain = async () => {
    if (running.current) return;
    running.current = true;
    try {
      if (await backupActions.chooseFolderAgain()) await backupActions.runAutoIfDue();
    } finally {
      running.current = false;
    }
  };

  const last = status.lastBackupDay;
  const view = progress ? progressView(progress) : null;
  const size = estimate === null ? null : aboutText(estimate);

  return (
    <>
      <PageScroll form testID="backup">
        <Card style={styles.last}>
          <View style={[styles.tile, { backgroundColor: colors.secondarySoft }]}>
            <Icon name="archive" size={24} color={colors.secondaryInk} />
          </View>
          <View style={styles.flex}>
            <Txt variant="bodyStrong" testID="last-backup">
              {t('settings:s20.lastBackup', { date: last ? dayLabel(last) : t('settings:s20.never') })}
            </Txt>
            <Txt variant="caption" color="inkMuted">
              {t('settings:s20.covers')}
            </Txt>
          </View>
        </Card>
        <ListGroup style={styles.gap}>
          <ListRow
            title={t('settings:s20.weekly')}
            subtitle={
              weekly.mode === 'weekly'
                ? [weekly.folderLabel ? t('settings:s20.weeklyTo', { folder: weekly.folderLabel }) : null, weekly.hasPassword ? t('settings:s20.weeklyLocked') : null, size]
                    .filter(Boolean)
                    .join('\n')
                : [t('settings:s20.weeklyHint'), size].filter(Boolean).join('\n')
            }
            switchValue={weekly.mode === 'weekly'}
            onSwitch={(on) => void weeklyOn(on)}
            disabled={busy}
            testID="weekly"
          />
          {weekly.mode === 'weekly' && weekly.failedAt ? (
            <ListRow title={t('settings:s20.weeklyFailed')} danger chevron onPress={() => void chooseAgain()} disabled={busy} testID="weekly-choose-again" />
          ) : null}
        </ListGroup>
        <TextField
          label={t('settings:s20.password')}
          value={password}
          onChangeText={setPassword}
          placeholder={t('settings:s20.passwordPlaceholder')}
          help={t('settings:s20.passwordHelp')}
          password
          autoComplete="off"
          textContentType="none"
          disabled={busy}
          style={styles.gap}
          testID="backup-password"
        />
        {progress && view ? (
          <Card style={[styles.gap, styles.progress]} testID="backup-progress">
            <View style={styles.row}>
              <Txt variant="bodyStrong" accessibilityLiveRegion="polite" style={styles.flex}>
                {stepText(progress.step)}
              </Txt>
              {view.percent !== null ? (
                <Txt variant="caption" color="inkMuted">
                  {t('settings:s20.percent', { percent: view.percent })}
                </Txt>
              ) : null}
            </View>
            <ProgressBar value={view.value} accessibilityLabel={stepText(progress.step)} />
            <Txt variant="caption" color="inkMuted">
              {t('settings:s20.keepOpen')}
            </Txt>
          </Card>
        ) : null}
        <View style={styles.buttons}>
          <Button label={t('settings:s20.backUpNow')} icon="archive" block disabled={busy} onPress={() => (running.current ? undefined : setAsk({ kind: 'where' }))} testID="back-up-now" />
          <Button label={t('settings:s20.restore')} icon="restore" variant="secondary" block disabled={busy} onPress={() => void pick()} testID="restore" />
        </View>
      </PageScroll>

      {ask?.kind === 'where' ? <WhereSheet onClose={() => setAsk(null)} onPick={(where) => void backUp(where)} /> : null}
      {ask?.kind === 'password' ? (
        <PasswordSheet
          // A fresh sheet per question, even when the refusal comes at once.
          key={ask.attempt}
          title={breakable(ask.file.name)}
          refused={ask.refused}
          onCancel={() => {
            setAsk(null);
            forget();
          }}
          onOpen={(pw) => {
            const { file, attempt } = ask;
            setAsk(null);
            void open(file, pw, attempt);
          }}
        />
      ) : null}
      <ConfirmDialog
        visible={ask?.kind === 'didSave'}
        title={t('settings:s20.didSaveTitle')}
        body={t('settings:s20.didSaveBody')}
        cancelLabel={t('settings:s20.didSaveNo')}
        confirmLabel={t('settings:s20.didSaveYes')}
        onCancel={() => setAsk(null)}
        onConfirm={() => {
          if (ask?.kind !== 'didSave') return;
          backupActions.confirmShared(ask.made);
          setAsk(null);
          showToast({ message: t('settings:s20.saved') });
        }}
      />
      <ConfirmDialog
        visible={ask?.kind === 'replace'}
        title={t('settings:s20.replaceTitle')}
        body={t('settings:s20.replaceBody')}
        confirmLabel={t('settings:s20.replace')}
        destructive
        onCancel={() => {
          setAsk(null);
          forget();
        }}
        onConfirm={() => {
          if (ask?.kind === 'replace') void replace(ask.opened);
        }}
      >
        {ask?.kind === 'replace' ? (
          <Txt variant="caption" color="inkMuted">
            {t('settings:s20.replaceFrom', { date: dayLabel(ask.opened.createdAt) })}
          </Txt>
        ) : null}
      </ConfirmDialog>
      <ConfirmDialog visible={ask?.kind === 'error'} title={ask?.kind === 'error' ? ask.title : ''} body={ask?.kind === 'error' ? ask.body : undefined} single confirmLabel={t('common:actions.ok')} onCancel={() => setAsk(null)} onConfirm={() => setAsk(null)} />
    </>
  );
}

/** Picks where the file goes; runs `onPick` once the sheet has gone (a system picker opens next). */
function WhereSheet({ onClose, onPick }: { onClose: () => void; onPick: (where: 'folder' | 'share') => void }) {
  const sheet = useRef<SheetHandle>(null);
  const chosen = useRef<'folder' | 'share' | null>(null);
  const choose = (where: 'folder' | 'share') => {
    chosen.current ??= where;
    sheet.current?.leave();
  };
  return (
    <Sheet
      visible
      ref={sheet}
      title={t('settings:s20.whereTitle')}
      onClose={() => {
        onClose();
        if (chosen.current) onPick(chosen.current);
      }}
    >
      <View style={styles.rows}>
        <ListRow icon="archive" title={t('settings:s20.toFolder')} subtitle={t('settings:s20.toFolderHint')} chevron onPress={() => choose('folder')} testID="to-folder" />
        <ListRow icon="share" title={t('settings:s20.share')} subtitle={t('settings:s20.shareHint')} chevron onPress={() => choose('share')} testID="to-share" />
      </View>
    </Sheet>
  );
}

function PasswordSheet({ title, refused, onCancel, onOpen }: { title?: string; refused: string | null; onCancel: () => void; onOpen: (password: string) => void }) {
  const sheet = useRef<SheetHandle>(null);
  const input = useRef<TextInputRef>(null);
  const form = useFormErrors<'password'>();
  const [value, setValue] = useState(refused ?? '');
  const submitted = useRef<string | null>(null);
  useFocusOnOpen(input, true);
  const fieldRef = form.ref('password');
  const submit = () => {
    if (submitted.current !== null || !form.check({ password: value ? null : t('settings:s20.unlockMissing') })) return;
    submitted.current = value;
    sheet.current?.leave();
  };
  return (
    <Sheet
      visible
      ref={sheet}
      title={title ?? t('settings:s20.unlockTitle')}
      onClose={() => (submitted.current === null ? onCancel() : onOpen(submitted.current))}
      footer={
        <View style={styles.acts}>
          <Button label={t('common:actions.cancel')} variant="text" onPress={() => sheet.current?.close()} />
          <Button label={t('settings:s20.unlock')} onPress={submit} testID="unlock" />
        </View>
      }
    >
      <TextField
        ref={(node) => {
          input.current = node;
          fieldRef(node);
        }}
        label={t('settings:s20.unlockLabel')}
        value={value}
        onChangeText={(v) => {
          setValue(v);
          form.clear('password');
        }}
        error={form.errors.password ?? (refused !== null && value === refused ? t('settings:s20.wrongPassword') : null)}
        password
        autoComplete="off"
        textContentType="none"
        returnKeyType="done"
        onSubmitEditing={submit}
        testID="restore-password"
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  last: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tile: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  gap: { marginTop: 16 },
  progress: { gap: 8 },
  buttons: { marginTop: 24, gap: 12 },
  rows: { marginHorizontal: -16 },
  acts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
});
