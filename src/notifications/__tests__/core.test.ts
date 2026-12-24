/** Pure parts of the notifications block: the plan rules, permission states, "Turn on", tap targets, the switch. */
const mockConfig: { expoConfig: { extra?: Record<string, unknown> } | null } = { expoConfig: {} };
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return mockConfig.expoConfig;
    },
  },
}));

/* eslint-disable import/first -- after the mocks */
import { exactAlarmsEnabled, notificationsEnabled } from '../enabled';
import { finalPlan, ID_PREFIX, MAX_SCHEDULED, notificationId } from '../plan';
import { NO_PROMPT_MS, toPermission, turnOn } from '../permissions';
import { notificationTarget } from '../target';
import type { LocalNotification } from '../types';
/* eslint-enable import/first */

const n = (id: string, at: number): LocalNotification => ({ id, title: id, body: '', at: new Date(at), url: '/' });

describe('plan', () => {
  it('notificationId: prefix + kind + key', () => {
    expect(notificationId('note', 12)).toBe('app-note-12');
    expect(notificationId('due', 'x')).toBe(`${ID_PREFIX}due-x`);
  });

  it('finalPlan: future only, soonest first, ties by id, one per id, only the app\'s ids', () => {
    const now = new Date(1000);
    const out = finalPlan([n('app-b', 3000), n('app-a', 3000), n('app-past', 1000), n('app-older', 500), n('app-c', 2000), n('app-c', 2500), n('other', 5000)], now);
    expect(out.map((x) => x.id)).toEqual(['app-c', 'app-a', 'app-b']);
    expect(finalPlan([n('app-b', 3000), n('app-a', 3000)], now).map((x) => x.id)).toEqual(['app-a', 'app-b']);
    // The same id twice at the same time (two rows planned it): one kept.
    expect(finalPlan([n('app-a', 3000), n('app-z', 3000), n('app-a', 3000)], now).map((x) => x.id)).toEqual(['app-a', 'app-z']);
  });

  it(`finalPlan: at most ${MAX_SCHEDULED} (iOS keeps 64), the soonest kept`, () => {
    const list = Array.from({ length: 75 }, (_, i) => n(`app-${i}`, 10_000 + (75 - i) * 1000));
    const out = finalPlan(list, new Date(0));
    expect(out).toHaveLength(MAX_SCHEDULED);
    expect(out[0]!.id).toBe('app-74');
    expect(out.at(-1)!.id).toBe('app-15');
  });
});

describe('toPermission (A007 B-140 / B-40)', () => {
  it('granted', () => expect(toPermission({ granted: true, canAskAgain: true, status: 'granted' })).toBe('granted'));
  it('Android 13+ fresh install reads "denied" + can ask → undetermined (the prompt can still show)', () =>
    expect(toPermission({ granted: false, canAskAgain: true, status: 'denied' })).toBe('undetermined'));
  it('refused for good → denied', () => expect(toPermission({ granted: false, canAskAgain: false, status: 'denied' })).toBe('denied'));
  it('switched off in phone Settings while the permission stays granted → denied', () =>
    expect(toPermission({ granted: true, canAskAgain: true, status: 'denied' })).toBe('denied'));
  it('never asked → undetermined; cannot ask any more → denied', () => {
    expect(toPermission({ granted: false, canAskAgain: true, status: 'undetermined' })).toBe('undetermined');
    expect(toPermission({ granted: false, canAskAgain: false, status: 'undetermined' })).toBe('denied');
  });
  it('iOS provisional / ephemeral show notifications → granted; other iOS states follow the rest', () => {
    expect(toPermission({ granted: false, canAskAgain: true, status: 'undetermined', ios: { status: 3 } })).toBe('granted');
    expect(toPermission({ granted: false, canAskAgain: true, status: 'undetermined', ios: { status: 4 } })).toBe('granted');
    expect(toPermission({ granted: false, canAskAgain: false, status: 'denied', ios: { status: 1 } })).toBe('denied');
    expect(toPermission({ granted: false, canAskAgain: true, status: 'undetermined', ios: null })).toBe('undetermined');
  });
});

describe('turnOn', () => {
  const adapter = (answer: 'granted' | 'undetermined' | 'denied') => ({ requestPermission: jest.fn(async () => answer) });

  it('already on → nothing asked', async () => {
    const a = adapter('granted');
    const open = jest.fn();
    expect(await turnOn(a, 'granted', open)).toBe('granted');
    expect(a.requestPermission).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('blocked → the phone\'s Settings, no prompt', async () => {
    const a = adapter('granted');
    const open = jest.fn();
    expect(await turnOn(a, 'denied', open)).toBe('denied');
    expect(a.requestPermission).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('not on yet → the prompt; allowed → done', async () => {
    const open = jest.fn();
    expect(await turnOn(adapter('granted'), 'undetermined', open, () => 0)).toBe('granted');
    expect(open).not.toHaveBeenCalled();
  });

  it(`refused at once (< ${NO_PROMPT_MS} ms: no prompt was shown) → the phone's Settings; refused after a while → nothing more`, async () => {
    const fast = jest.fn();
    let t = 0;
    expect(await turnOn(adapter('denied'), 'undetermined', fast, () => (t += 100))).toBe('denied');
    expect(fast).toHaveBeenCalledTimes(1);
    const slow = jest.fn();
    let u = 0;
    expect(await turnOn(adapter('undetermined'), 'undetermined', slow, () => (u += 5000))).toBe('undetermined');
    expect(slow).not.toHaveBeenCalled();
  });

  it('uses the real clock by default', async () => {
    const open = jest.fn();
    expect(await turnOn(adapter('denied'), 'undetermined', open)).toBe('denied');
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('notificationTarget', () => {
  it('a plain in-app path', () => {
    expect(notificationTarget({ url: '/note/12' })).toBe('/note/12');
    expect(notificationTarget({ url: '/' })).toBe('/');
  });
  it('anything else → null (the tap just opens the app)', () => {
    for (const data of [null, undefined, 'x', 5, {}, { url: 5 }, { url: 'note/1' }, { url: '//evil.com' }, { url: 'https://x' }, { url: '/a/../b' }, { url: '/a\\b' }, { url: `/${'a'.repeat(200)}` }])
      expect(notificationTarget(data)).toBeNull();
  });
});

describe('notificationsEnabled (app.json plugin → extra.notifications)', () => {
  it('true / missing → on; false → off', () => {
    mockConfig.expoConfig = { extra: { notifications: true } };
    expect(notificationsEnabled()).toBe(true);
    mockConfig.expoConfig = { extra: {} };
    expect(notificationsEnabled()).toBe(true);
    mockConfig.expoConfig = {};
    expect(notificationsEnabled()).toBe(true);
    mockConfig.expoConfig = null;
    expect(notificationsEnabled()).toBe(true);
    mockConfig.expoConfig = { extra: { notifications: false } };
    expect(notificationsEnabled()).toBe(false);
  });

  it('exactAlarmsEnabled: only notificationsExact true with the block on', () => {
    mockConfig.expoConfig = { extra: { notificationsExact: true } };
    expect(exactAlarmsEnabled()).toBe(true);
    mockConfig.expoConfig = { extra: { notifications: false, notificationsExact: true } };
    expect(exactAlarmsEnabled()).toBe(false);
    mockConfig.expoConfig = { extra: { notifications: true } };
    expect(exactAlarmsEnabled()).toBe(false);
    mockConfig.expoConfig = null;
    expect(exactAlarmsEnabled()).toBe(false);
  });
});
