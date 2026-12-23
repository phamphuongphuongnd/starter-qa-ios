/**
 * The one place that writes a date on screen, the American way (Phương, 2026-12-16): "Dec 16, 2026" · "December 2026".
 * A day is read from its own digits, never through a time zone. Month names are our texts, not Intl: Hermes ships a small
 * one on Android. Stored days and file names stay `YYYY-MM-DD` (src/domain/dates.ts). The app shows no time of day.
 */
import { t } from './index';

export const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'] as const;

/** `2026-12-06` (or an ISO time: its own day) → "Dec 6, 2026". Anything else comes back as it is. */
export function dayLabel(day: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day ?? '');
  const month = m && MONTHS[Number(m[2]) - 1];
  return m && month ? t('common:date.day', { month: t(`common:date.short.${month}`), day: Number(m[3]), year: m[1] }) : (day ?? '');
}

/** Year + 0-based month → "December 2026" (calendar title). */
export const calendarTitle = (year: number, month0: number): string => t('common:date.month', { month: t(`common:date.long.${MONTHS[month0]!}`), year });

/** `2026-12` → "December 2026". */
export function monthLabel(month: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  return m && MONTHS[Number(m[2]) - 1] ? calendarTitle(Number(m[1]), Number(m[2]) - 1) : month;
}
