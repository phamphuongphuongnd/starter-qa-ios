/**
 * STARTER demo: the notes as an ExportSource (newest first, like Home). Replace with the app's own rows — keep one source
 * per thing the app exports; ./service.ts does the rest.
 */
import { listNotes } from '@/db/repos/notes';
import type { AppDeps } from '@/db/services/ports';
import { thumbPathFor } from '@/db/services/paths';
import type { NoteRow } from '@/db/types';
import { t } from '@/i18n';
import { dayLabel } from '@/i18n/dates';
import { formatMoneyField } from '@/ui/numberInput';

import { clockLabel, count, csvDateTime, csvStamp } from './format';
import { html, multiline, type HtmlValue } from './html';
import type { ExportSource } from './service';

/** STARTER: `Starter-notes-2026-12-23-0930.csv` (scripts/rename-app.mjs puts the app's name in). */
export const NOTES_EXPORT_BASE = 'Starter-notes';

/** Cents → "-12.50": a number every spreadsheet adds up (no currency sign, no thousands comma). */
export function centsText(cents: number): string {
  const abs = Math.abs(Math.round(cents));
  return `${cents < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** `YYYY-MM-DDTHH:mm` (local) → "Dec 23, 2026, 9:30 AM". */
const reminderLabel = (at: string) => t('export:doc.reminder', { date: dayLabel(at.slice(0, 10)), time: clockLabel(at.slice(11, 16)) });

export function notesSource(deps: Pick<AppDeps, 'db' | 'files'>): ExportSource<NoteRow> {
  return {
    baseName: NOTES_EXPORT_BASE,
    rows: () => listNotes(deps.db),
    csvHeader: () => [
      t('export:doc.colDate'),
      t('export:doc.colTitle'),
      t('export:doc.colNote'),
      t('export:doc.colAmount'),
      t('export:doc.colPhoto'),
      t('export:doc.colReminder'),
      t('export:doc.colCreated'),
      t('export:doc.colUpdated'),
    ],
    csvRow: (n) => [
      n.date,
      n.title,
      n.body,
      n.amountCents == null ? '' : centsText(n.amountCents),
      n.photoPath ? t('export:doc.yes') : t('export:doc.no'),
      csvStamp(n.remindAt),
      csvStamp(n.createdAt),
      csvStamp(n.updatedAt),
    ],
    pdfTitle: () => t('export:doc.title'),
    pdfSubtitle: (total, at) => {
      const local = csvDateTime(at);
      return t('export:doc.subtitle', { count: total, n: count(total), date: dayLabel(local), time: clockLabel(local.slice(11)) });
    },
    pdfCapped: (shown, total) => t('export:doc.capped', { shown: count(shown), total: count(total) }),
    pdfItem: (n, pic, leftOut): HtmlValue => html`<article class="item">${pic ?? ''}<div class="meta">${dayLabel(n.date)}${
      n.amountCents == null ? '' : html` · <span class="amount">${'$' + formatMoneyField(n.amountCents)}</span>`
    }</div><div class="title">${n.title}</div>${n.body ? html`<div class="body">${multiline(n.body)}</div>` : ''}${
      n.remindAt ? html`<div class="meta">${reminderLabel(n.remindAt)}</div>` : ''
    }${leftOut ? html`<div class="muted">${t('export:doc.photoLeftOut')}</div>` : ''}</article>`,
    // The 512 px thumbnail; the photo itself only when the thumbnail is missing (the service skips one too big).
    picturePath: (n) => {
      if (!n.photoPath) return null;
      const thumb = thumbPathFor(n.photoPath);
      return deps.files.exists(thumb) ? thumb : n.photoPath;
    },
    pictureAlt: () => t('export:doc.photoAlt'),
  };
}
