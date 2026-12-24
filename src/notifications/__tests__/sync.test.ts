/** Keeping the phone's schedule equal to the plan: permission, diff, the queue, failures (A010 perf2, A008 B-58 / B-61). */
import { makeNotificationSync } from '../sync';
import type { LocalNotification, NotificationAdapter, PermissionState } from '../types';

const NOW = new Date(2026, 11, 23, 12, 0);
const n = (id: string, minutes: number, title = id): LocalNotification => ({ id, title, body: '', at: new Date(NOW.getTime() + minutes * 60_000), url: '/' });

function fakeAdapter(permission: PermissionState = 'granted') {
  const scheduled = new Map<string, LocalNotification>([['other-app-thing', n('other-app-thing', 5)]]);
  const calls: string[] = [];
  const fail = new Set<string>();
  const step = (name: string) => {
    calls.push(name);
    if (fail.delete(name)) throw new Error(name);
  };
  const adapter: NotificationAdapter = {
    permission: async () => (step('permission'), permission),
    requestPermission: async () => permission,
    schedule: async (x) => {
      step(`schedule ${x.id}`);
      scheduled.set(x.id, x);
    },
    cancel: async (id) => {
      step(`cancel ${id}`);
      scheduled.delete(id);
    },
    scheduledIds: async () => (step('ids'), [...scheduled.keys()]),
    exactAllowed: async () => true,
    requestExact: async () => true,
  };
  return { adapter, scheduled, calls, fail, setPermission: (p: PermissionState) => (permission = p) };
}

describe('makeNotificationSync', () => {
  it('schedules the plan; a second sync with the same plan schedules nothing again', async () => {
    const f = fakeAdapter();
    let plan = [n('app-a', 10), n('app-b', 20)];
    const s = makeNotificationSync(f.adapter, () => plan, { now: () => NOW });
    expect((await s.sync())!.map((x) => x.id)).toEqual(['app-a', 'app-b']);
    expect([...f.scheduled.keys()].sort()).toEqual(['app-a', 'app-b', 'other-app-thing']);
    f.calls.length = 0;
    await s.sync();
    expect(f.calls).toEqual(['permission', 'ids']);
    // A changed one is scheduled again (same id replaces), a removed one cancelled (B-61: a closed / deleted item never rings).
    plan = [n('app-a', 15)];
    f.calls.length = 0;
    await s.sync();
    expect(f.calls).toEqual(['permission', 'ids', 'cancel app-b', 'schedule app-a']);
    expect(f.scheduled.get('app-a')!.at).toEqual(n('app-a', 15).at);
    // Never another app's / the system's ids.
    expect(f.scheduled.has('other-app-thing')).toBe(true);
  });

  it('the scheduling mode changes (Alarms & reminders allowed / taken back) → everything is scheduled again, once', async () => {
    const f = fakeAdapter();
    let mode = 'inexact';
    const s = makeNotificationSync(f.adapter, () => [n('app-a', 10), n('app-b', 20)], { now: () => NOW, mode: async () => mode });
    await s.sync();
    f.calls.length = 0;
    await s.sync();
    expect(f.calls.filter((c) => c.startsWith('schedule'))).toEqual([]);
    mode = 'exact';
    await s.sync();
    expect(f.calls.filter((c) => c.startsWith('schedule'))).toEqual(['schedule app-a', 'schedule app-b']);
    f.calls.length = 0;
    await s.sync();
    expect(f.calls.filter((c) => c.startsWith('schedule'))).toEqual([]);
  });

  it('one that is no longer pending (rang, or the phone lost it) is scheduled again when still in the plan', async () => {
    const f = fakeAdapter();
    const s = makeNotificationSync(f.adapter, () => [n('app-a', 10)], { now: () => NOW });
    await s.sync();
    f.scheduled.delete('app-a');
    await s.sync();
    expect(f.scheduled.has('app-a')).toBe(true);
  });

  it('no permission → nothing scheduled; granted later → the next sync schedules (A008 B-58)', async () => {
    const f = fakeAdapter('undetermined');
    const s = makeNotificationSync(f.adapter, () => [n('app-a', 10)], { now: () => NOW });
    expect(await s.sync()).toBeNull();
    expect(f.scheduled.has('app-a')).toBe(false);
    f.setPermission('granted');
    await s.sync();
    expect(f.scheduled.has('app-a')).toBe(true);
  });

  it('setup runs once before the first run; a failed setup is retried next time (and that run does nothing)', async () => {
    const f = fakeAdapter();
    const setup = jest.fn().mockRejectedValueOnce(new Error('channel')).mockResolvedValue(undefined);
    const onError = jest.fn();
    const s = makeNotificationSync(f.adapter, () => [n('app-a', 10)], { now: () => NOW, setup, onError });
    expect(await s.sync()).toBeNull();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'channel' }));
    await s.sync();
    await s.sync();
    expect(setup).toHaveBeenCalledTimes(2);
    expect(f.scheduled.has('app-a')).toBe(true);
  });

  it('calls while one runs share ONE next run, which reads the plan fresh', async () => {
    const f = fakeAdapter();
    let reads = 0;
    let plan = [n('app-a', 10)];
    const s = makeNotificationSync(
      f.adapter,
      () => {
        reads++;
        return plan;
      },
      { now: () => NOW },
    );
    const first = s.sync();
    const second = s.sync();
    expect(second).toBe(first); // not started yet: the same run
    await Promise.resolve();
    plan = [n('app-b', 10)];
    const later = [s.sync(), s.sync(), s.sync()];
    expect(new Set(later).size).toBe(1);
    await Promise.all([first, ...later]);
    expect(reads).toBe(2);
    expect([...f.scheduled.keys()].filter((k) => k.startsWith('app-'))).toEqual(['app-b']);
  });

  it('a failure mid-way is reported, never thrown; the next sync schedules everything again', async () => {
    const f = fakeAdapter();
    const onError = jest.fn();
    const s = makeNotificationSync(f.adapter, () => [n('app-a', 10), n('app-b', 20)], { now: () => NOW, onError });
    f.fail.add('schedule app-b');
    expect(await s.sync()).toBeNull();
    expect(onError).toHaveBeenCalledTimes(1);
    f.calls.length = 0;
    await s.sync();
    expect(f.calls).toEqual(['permission', 'ids', 'schedule app-a', 'schedule app-b']);
  });

  it('logs with console.warn by default and uses the real clock', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const f = fakeAdapter();
    f.fail.add('permission');
    const s = makeNotificationSync(f.adapter, () => [{ ...n('app-a', 0), at: new Date(Date.now() + 60_000) }]);
    expect(await s.sync()).toBeNull();
    expect(warn).toHaveBeenCalledWith('notifications sync failed', expect.any(Error));
    expect((await s.sync())!.map((x) => x.id)).toEqual(['app-a']);
    warn.mockRestore();
  });

  it('cancelAll: only the app\'s ids, then the next sync plans again; a failure is reported', async () => {
    const f = fakeAdapter();
    const onError = jest.fn();
    const s = makeNotificationSync(f.adapter, () => [n('app-a', 10)], { now: () => NOW, onError });
    await s.sync();
    await s.cancelAll();
    expect([...f.scheduled.keys()]).toEqual(['other-app-thing']);
    await s.sync();
    expect(f.scheduled.has('app-a')).toBe(true);
    f.fail.add('ids');
    await s.cancelAll();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('a run after a failed one still runs (the queue does not jam)', async () => {
    const f = fakeAdapter();
    const s = makeNotificationSync(f.adapter, () => [n('app-a', 10)], { now: () => NOW, onError: () => {} });
    f.fail.add('ids');
    const a = s.cancelAll();
    const b = s.sync();
    await a;
    expect((await b)!.length).toBe(1);
  });
});
