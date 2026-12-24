/**
 * Pure rules every plan goes through before it is scheduled (A010 src/notifications/plan.ts, A007 schedule.ts):
 * only future times, soonest first, at most MAX_SCHEDULED — iOS keeps 64 pending and drops the rest silently; the app tops the
 * list up on every sync (start, data change, back to the foreground), so the 61st is scheduled once an earlier one has rung.
 */
import type { LocalNotification } from './types';

export const MAX_SCHEDULED = 60;

/** Every id the app schedules starts with this; sync / cancel never touch another id. */
export const ID_PREFIX = 'app-';

/** Stable id of one notification: kind + key (`app-note-12`). */
export const notificationId = (kind: string, key: string | number): string => `${ID_PREFIX}${kind}-${key}`;

/** Future only (strictly after `now`), soonest first (ties by id), one per id, at most MAX_SCHEDULED. */
export function finalPlan(list: readonly LocalNotification[], now: Date): LocalNotification[] {
  const seen = new Set<string>();
  return list
    .filter((n) => n.id.startsWith(ID_PREFIX) && n.at.getTime() > now.getTime())
    .sort((a, b) => a.at.getTime() - b.at.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .filter((n) => !seen.has(n.id) && !!seen.add(n.id))
    .slice(0, MAX_SCHEDULED);
}
