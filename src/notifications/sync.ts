/**
 * Keeps the phone's scheduled notifications equal to the plan (A010 sync.ts + A007 scheduler.ts queue):
 * - one run at a time; calls made while one runs share ONE next run, which reads the plan fresh (bursts of writes → 1 run);
 * - only the app's ids (`ID_PREFIX`) are touched: what left the plan is cancelled, what is new or changed is (re)scheduled,
 *   the rest is left alone (A010 perf2: a sync after every write must not re-schedule 60 alarms);
 * - nothing is scheduled without permission. Granting it later is caught by the next sync (the root syncs when the app
 *   comes back to the foreground; the in-app prompt syncs right after) — A008 B-58: a reminder planned while off never came;
 * - never throws: a failure is logged and the next sync tries again.
 */
import { finalPlan, ID_PREFIX } from './plan';
import type { LocalNotification, NotificationAdapter } from './types';

export interface SyncOptions {
  /** Once before the first run (foreground display, Android channel); retried on the next run if it failed. */
  setup?: () => Promise<void>;
  /**
   * How the phone schedules right now ('exact' / 'inexact'). When it changes, everything is scheduled again: Android keeps an
   * alarm as it was armed, so reminders armed inexact stay late after "Alarms & reminders" is allowed (STARTER B-N1).
   */
  mode?: () => Promise<string>;
  now?: () => Date;
  onError?: (e: unknown) => void;
}

export interface NotificationSync {
  /** Re-plan. Resolves to what is scheduled now, or null (no permission, or it failed). */
  sync(): Promise<LocalNotification[] | null>;
  /** Cancels every notification of the app (the next sync plans again). */
  cancelAll(): Promise<void>;
}

const warn = (e: unknown) => console.warn('notifications sync failed', e);

export function makeNotificationSync(adapter: NotificationAdapter, plan: () => readonly LocalNotification[], opts: SyncOptions = {}): NotificationSync {
  const now = opts.now ?? (() => new Date());
  const onError = opts.onError ?? warn;
  /** What this runtime scheduled last: id → the notification as JSON. */
  const last = new Map<string, string>();
  let ready: Promise<void> | null = null;
  let tail: Promise<unknown> = Promise.resolve();
  let next: Promise<LocalNotification[] | null> | null = null;
  let lastMode: string | null = null;

  const setupOnce = () =>
    (ready ??= (opts.setup?.() ?? Promise.resolve()).catch((e: unknown) => {
      ready = null;
      throw e;
    }));

  // Jobs never reject (both catch their own errors), so the chain never jams.
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const p = tail.then(job);
    tail = p;
    return p;
  };

  async function run(): Promise<LocalNotification[] | null> {
    next = null;
    try {
      await setupOnce();
      if ((await adapter.permission()) !== 'granted') return null;
      const mode = opts.mode ? await opts.mode() : '';
      if (mode !== lastMode) last.clear();
      lastMode = mode;
      const list = finalPlan(plan(), now());
      const keep = new Set(list.map((n) => n.id));
      const scheduled = new Set(await adapter.scheduledIds());
      for (const id of scheduled) if (id.startsWith(ID_PREFIX) && !keep.has(id)) await adapter.cancel(id);
      for (const id of [...last.keys()]) if (!keep.has(id) || !scheduled.has(id)) last.delete(id);
      for (const n of list) {
        const json = JSON.stringify(n);
        if (last.get(n.id) === json) continue;
        await adapter.schedule(n);
        last.set(n.id, json);
      }
      return list;
    } catch (e) {
      // What was half done is unknown: schedule everything again next time.
      last.clear();
      onError(e);
      return null;
    }
  }

  return {
    sync: () => (next ??= enqueue(run)),
    cancelAll: () =>
      enqueue(async () => {
        last.clear();
        try {
          for (const id of await adapter.scheduledIds()) if (id.startsWith(ID_PREFIX)) await adapter.cancel(id);
        } catch (e) {
          onError(e);
        }
      }),
  };
}
