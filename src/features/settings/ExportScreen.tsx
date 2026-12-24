/**
 * S-25 Export notes (PDF / CSV block, src/export): format (PDF with small photos, or CSV with every note), paper size for
 * the PDF, then Share (system share sheet) or Save to a folder. A progress card with Cancel while the file is made; the
 * phone stays awake and Back waits. No notes → says so, no buttons, no empty file. STARTER: the app's own rows and words.
 */
import { usePreventRemove } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { appDeps } from '@/db/app';
import { countNotes } from '@/db/repos/notes';
import { useLive } from '@/db/useLive';
import { defaultPaper, ExportError, exportNotes, LIMITS, PAPERS, type ExportKind, type ExportProgress, type ExportTarget, type Paper } from '@/export';
import { count } from '@/export/format';
import { t } from '@/i18n';
import { Button, Card, ConfirmDialog, EmptyState, GroupLabel, ListGroup, Note, ProgressBar, RadioRow, Segmented, showToast, Txt } from '@/ui';

import { modalGone } from './afterModal';
import { PageScroll } from './page';

const AWAKE = 'export';
const KINDS: readonly ExportKind[] = ['pdf', 'csv'];
const KIND_TEXT: Record<ExportKind, () => { label: string; detail: string }> = {
  pdf: () => ({ label: t('export:s25.pdf'), detail: t('export:s25.pdfHint') }),
  csv: () => ({ label: t('export:s25.csv'), detail: t('export:s25.csvHint') }),
};
const PAPER_TEXT: Record<Paper, () => string> = { a4: () => t('export:s25.a4'), letter: () => t('export:s25.letter') };

/** What the progress card says. */
export function progressText(p: ExportProgress): string {
  if (p.step === 'reading') return t('export:s25.reading', { done: count(p.done), total: count(p.total) });
  return p.step === 'printing' ? t('export:s25.printing') : t('export:s25.saving');
}

/** 0…1: reading is most of the bar, printing and the share sheet the rest. */
export function progressValue(p: ExportProgress): number {
  if (p.step === 'reading') return p.total > 0 ? (0.8 * p.done) / p.total : 0;
  return p.step === 'printing' ? 0.85 : 1;
}

export function exportErrorText(e: unknown): string {
  const code = e instanceof ExportError ? e.code : 'failed';
  return code === 'too_slow' ? t('export:s25.tooSlow') : code === 'no_space' ? t('export:s25.noSpace') : t('export:s25.failed');
}

export function ExportScreen() {
  'use no memo';
  const total = useLive(() => countNotes(appDeps.db), [], ['notes']);
  const [kind, setKind] = useState<ExportKind>('pdf');
  const [paper, setPaper] = useState<Paper>(defaultPaper);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const cancel = useRef(false);
  const busy = progress !== null;

  // The phone going to sleep would stop the export half-way.
  useEffect(() => {
    if (!busy) return;
    void activateKeepAwakeAsync(AWAKE).catch(() => undefined);
    return () => void deactivateKeepAwake(AWAKE).catch(() => undefined);
  }, [busy]);
  usePreventRemove(busy, () => showToast({ message: t('export:s25.inProgress'), tone: 'info' }));
  // Leaving the screen (the app closing it) stops a running export at its next chunk.
  useEffect(
    () => () => {
      cancel.current = true;
    },
    [],
  );

  const run = async (target: ExportTarget) => {
    if (running.current) return;
    running.current = true;
    cancel.current = false;
    setStopping(false);
    setProgress({ step: 'reading', done: 0, total });
    let out: Awaited<ReturnType<typeof exportNotes>>;
    try {
      out = await exportNotes({ kind, target, paper, dialogTitle: t('export:s25.title'), onProgress: setProgress, cancelled: () => cancel.current });
    } catch (e) {
      running.current = false;
      setProgress(null);
      await modalGone();
      return setError(exportErrorText(e));
    }
    running.current = false;
    setProgress(null);
    if (out.status === 'empty') showToast({ message: t('export:s25.nothingLeft') });
    else if (out.status === 'saved') showToast({ message: t('export:s25.saved', { name: out.fileName }) });
    else if (out.status === 'not_shared') {
      await modalGone();
      setError(t('export:s25.notShared'));
    }
  };

  // `single`: OK, Back and a tap outside all close it.
  const closeError = () => setError(null);
  const stop = () => {
    cancel.current = true;
    setStopping(true);
  };

  if (total === 0)
    return (
      <PageScroll testID="export">
        <EmptyState icon="note" title={t('export:s25.emptyTitle')} body={t('export:s25.emptyBody')} />
      </PageScroll>
    );

  return (
    <>
      <PageScroll testID="export">
        <Txt color="inkMuted" testID="export-count">
          {t('export:s25.count', { count: total, n: count(total) })}
        </Txt>

        <GroupLabel>{t('export:s25.format')}</GroupLabel>
        <ListGroup>
          {KINDS.map((k) => (
            <RadioRow
              key={k}
              {...KIND_TEXT[k]()}
              selected={kind === k}
              onPress={() => (busy ? undefined : setKind(k))}
              testID={`kind-${k}`}
            />
          ))}
        </ListGroup>

        {kind === 'pdf' ? (
          <>
            <GroupLabel>{t('export:s25.paper')}</GroupLabel>
            <Segmented
              options={PAPERS.map((p) => ({ value: p, label: PAPER_TEXT[p]() }))}
              value={paper}
              onChange={(p) => (busy ? undefined : setPaper(p))}
              accessibilityLabel={t('export:s25.paper')}
            />
            {total > LIMITS.pdfRows ? (
              <Note style={styles.gap} tone="plain">
                {t('export:s25.pdfCapped', { max: count(LIMITS.pdfRows), n: count(total) })}
              </Note>
            ) : null}
          </>
        ) : null}

        {progress ? (
          <Card style={[styles.gap, styles.progress]} testID="export-progress">
            <Txt variant="bodyStrong" accessibilityLiveRegion="polite">
              {progressText(progress)}
            </Txt>
            <ProgressBar value={progressValue(progress)} accessibilityLabel={progressText(progress)} />
            {/* The share sheet / folder picker is open: the file is made, nothing left to stop (BUGS B-EX-02). */}
            {progress.step === 'saving' ? null : (
              <Button label={t('export:s25.cancel')} variant="secondary" size="sm" disabled={stopping} onPress={stop} testID="export-cancel" />
            )}
          </Card>
        ) : null}

        <View style={styles.buttons}>
          <Button label={t('export:s25.share')} icon="share" block disabled={busy} onPress={() => void run('share')} testID="export-share" />
          <Button label={t('export:s25.saveToFolder')} icon="download" variant="secondary" block disabled={busy} onPress={() => void run('folder')} testID="export-folder" />
        </View>
      </PageScroll>
      <ConfirmDialog
        visible={error !== null}
        title={t('export:s25.errorTitle')}
        body={error ?? undefined}
        single
        confirmLabel={t('export:s25.ok')}
        onCancel={closeError}
        onConfirm={closeError}
      />
    </>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: 16 },
  progress: { gap: 10 },
  buttons: { marginTop: 24, gap: 12 },
});
