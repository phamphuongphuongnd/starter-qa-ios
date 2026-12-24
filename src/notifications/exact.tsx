/**
 * "Get reminders on time?" — only for an app whose switch has `exactAlarms: true` (medicine, a timer, an appointment; STARTER
 * BUGS B-N1, mẫu A008 B-151). Android 12+ alarms ring on the minute only with "Alarms & reminders" allowed, and Android 14+ never
 * allows it by default: the app explains in its OWN dialog first, then opens that settings page. "Not now" is respected for the
 * rest of the run (Settings › Notifications keeps a row for it). Elsewhere (iOS, below Android 12, the option off) nothing shows.
 */
import { useRef, useState } from 'react';

import { t } from '@/i18n';
import { ConfirmDialog } from '@/ui';

import { exactAlarmsEnabled } from './enabled';

export interface ExactDeps {
  allowed: () => Promise<boolean>;
  /** Opens the settings page; resolves when the user is back. */
  request: () => Promise<boolean>;
  /** After the answer: re-plan (reminders armed inexact are armed again). */
  refresh: () => Promise<void>;
}

/** "Not now" pressed in this run. */
let declined = false;

/** Tests only. */
export function resetExactPrompt(): void {
  declined = false;
}

/**
 * `ask()` before a reminder is saved: resolves once the dialog is answered (or at once when nothing needs asking). Never throws.
 * Render `dialog` on the screen.
 */
export function useExactAlarmPrompt(deps: ExactDeps) {
  const [open, setOpen] = useState(false);
  const answer = useRef<((allow: boolean) => void) | null>(null);

  const ask = async (): Promise<void> => {
    try {
      if (!exactAlarmsEnabled() || declined || (await deps.allowed())) return;
      const allow = await new Promise<boolean>((resolve) => {
        answer.current = resolve;
        setOpen(true);
      });
      if (!allow) {
        declined = true;
        return;
      }
      await deps.request();
      await deps.refresh();
    } catch {
      // The page could not open (no SCHEDULE_EXACT_ALARM in this build): the reminder is saved anyway, just not exact.
    }
  };

  const close = (allow: boolean) => {
    setOpen(false);
    answer.current?.(allow);
    answer.current = null;
  };

  const dialog = (
    <ConfirmDialog
      visible={open}
      title={t('notifications:exact.title')}
      body={t('notifications:exact.body')}
      cancelLabel={t('notifications:exact.notNow')}
      confirmLabel={t('notifications:exact.allow')}
      onCancel={() => close(false)}
      onConfirm={() => close(true)}
    />
  );
  return { ask, dialog };
}
