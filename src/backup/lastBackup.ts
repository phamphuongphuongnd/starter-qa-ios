/**
 * S-20 "Last backup: 3 Dec 2026" / "Never". A stored time in the future (the clock was set forward, a backup made,
 * then the clock set back — A010 B-02) is shown as now, never as a future day. Pure; no imports beyond dates.
 */
import type { IsoDate } from '@/domain/dates';
import { localDate } from '@/domain/dates';

/** `iso` clamped to `now` (local ISO back when clamped); null when missing / not a time. */
export function clampToNow(iso: string | null | undefined, now: Date): string | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return t > now.getTime() ? now.toISOString() : iso;
}

/** The day to show after "Last backup:", or null for "Never". */
export function lastBackupDay(lastBackupAt: string | null | undefined, now: Date): IsoDate | null {
  const at = clampToNow(lastBackupAt, now);
  return at ? localDate(new Date(at)) : null;
}

/**
 * For "is a backup due": `last` when it is a valid time not in the future (one day of slack for a time-zone change);
 * else null = "never backed up", so a clock set forward then back never postpones the weekly backup (A010 B-02).
 */
export function usableLastBackup(last: string | null | undefined, now: Date): string | null {
  if (!last) return null;
  const t = new Date(last).getTime();
  if (Number.isNaN(t) || t > now.getTime() + 24 * 60 * 60 * 1000) return null;
  return last;
}
