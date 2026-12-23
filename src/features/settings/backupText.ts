/** S-20 wording. Pure. */
import type { BackupErrorCode } from '@/backup/format';
import type { BackupStep } from '@/backup/service';
import { formatBytes } from '@/db/services/housekeeping';
import { t } from '@/i18n';

export type Job = 'backup' | 'restore';

const codeOf = (e: unknown) => (e as { code?: BackupErrorCode } | null)?.code;

export const isWrongPassword = (e: unknown) => codeOf(e) === 'wrong_password' || codeOf(e) === 'password_needed';

/** Any thrown value → the one-button dialog. Backup and restore undo themselves, so nothing has changed either way. */
export function backupErrorText(e: unknown, during: Job): { title: string; body: string } {
  const unchanged = t('settings:s20.errorUnchanged');
  switch (codeOf(e)) {
    case 'no_space':
      return { title: during === 'backup' ? t('settings:s20.errorTitle.noSpace') : t('settings:s20.errorTitle.noSpaceRestore'), body: unchanged };
    case 'not_backup':
      return { title: t('settings:s20.errorTitle.notBackup'), body: unchanged };
    case 'newer_version':
      return { title: t('settings:s20.errorTitle.newer'), body: unchanged };
    case 'corrupt':
      return { title: t('settings:s20.errorTitle.corrupt'), body: unchanged };
    case 'folder_gone':
      return { title: t('settings:s20.errorTitle.folderGone'), body: unchanged };
    default:
      return { title: during === 'backup' ? t('settings:s20.errorTitle.backupFailed') : t('settings:s20.errorTitle.restoreFailed'), body: unchanged };
  }
}

const STEPS: Record<BackupStep, () => string> = {
  packing: () => t('settings:s20.packing'),
  encrypting: () => t('settings:s20.encrypting'),
  reading: () => t('settings:s20.reading'),
  checking: () => t('settings:s20.checking'),
  restoring: () => t('settings:s20.restoring'),
};
export const stepText = (s: BackupStep) => STEPS[s]();

/** Where the bar stands while no bytes are counted. */
const STEP_VALUE: Record<BackupStep, number> = { packing: 0.02, encrypting: 0.05, reading: 0.02, checking: 0.05, restoring: 0.95 };

export interface Progress {
  step: BackupStep;
  /** 0–1 of the bytes, null = not counted. */
  done: number | null;
}

/** Bar position, and the percentage when it is a real one. */
export function progressView({ step, done }: Progress): { value: number; percent: number | null } {
  if (done === null || step === 'restoring') return { value: STEP_VALUE[step], percent: null };
  return { value: done, percent: Math.floor(done * 100) };
}

export const shareOf = (done: number, total: number): number | null => (total > 0 ? Math.min(1, Math.max(0, done / total)) : null);

export const aboutText = (bytes: number) => t('settings:s20.about', { size: formatBytes(bytes) });
