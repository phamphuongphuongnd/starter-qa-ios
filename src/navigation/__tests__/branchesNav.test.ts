/** Branch coverage of the small navigation helpers: what the link / tab / route gates do in the cases the app's own use never hits. */
jest.unmock('@/navigation/tabPreload');
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

/* eslint-disable import/first -- after the mocks */
import { router } from 'expo-router';

import { notFoundTarget } from '../notFound';
import { once, push, PUSH_GUARD_MS, resetPushGuard } from '../push';
import { PRELOAD_FIRST_MS, PRELOAD_GAP_MS, preloadTabs, resetTouches } from '../tabPreload';
/* eslint-enable import/first */

describe('push.ts — the double-tap guard on the real clock', () => {
  beforeEach(() => {
    resetPushGuard();
    jest.mocked(router.push).mockClear();
  });

  it('push.ts:13 / :20 default `now` = Date.now(): the second of two quick taps opens nothing', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(10_000);
    const go = jest.fn();
    expect(once(go)).toBe(true);
    expect(push('/b' as never)).toBe(false);
    now.mockReturnValue(10_000 + PUSH_GUARD_MS);
    expect(push('/c' as never)).toBe(true);
    expect(go).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith('/c');
    now.mockRestore();
  });
});

describe('tabPreload.ts — tabs built ahead', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    resetTouches();
  });
  afterEach(() => jest.useRealTimers());

  it('tabPreload.ts:41 true: an app with two other tabs builds them one after the other, a gap apart', () => {
    const calls: string[] = [];
    preloadTabs((h) => calls.push(h), undefined, ['/library', '/settings']);
    jest.advanceTimersByTime(PRELOAD_FIRST_MS);
    expect(calls).toEqual(['/library']);
    jest.advanceTimersByTime(PRELOAD_GAP_MS - 1);
    expect(calls).toEqual(['/library']);
    jest.advanceTimersByTime(1);
    expect(calls).toEqual(['/library', '/settings']);
    jest.advanceTimersByTime(PRELOAD_GAP_MS * 5);
    expect(calls).toHaveLength(2);
  });

  it('tabPreload.ts:44 false: an app with no other tab schedules nothing; stopping is still safe', () => {
    const prefetch = jest.fn();
    const stop = preloadTabs(prefetch, undefined, []);
    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(10_000);
    expect(prefetch).not.toHaveBeenCalled();
    expect(stop).not.toThrow();
  });
});

describe('devRoutes.ts — app/dev/* in a release bundle', () => {
  const g = globalThis as { __DEV__?: boolean };
  const dev = g.__DEV__;
  afterEach(() => {
    g.__DEV__ = dev;
    delete process.env.EXPO_PUBLIC_DEV_BENCH;
  });
  const load = () => {
    let v!: boolean;
    jest.isolateModules(() => {
      v = (require('../devRoutes') as typeof import('../devRoutes')).DEV_ROUTES; // eslint-disable-line @typescript-eslint/no-require-imports
    });
    return v;
  };

  it('devRoutes.ts:6 right side, false: a store build (not __DEV__, no EXPO_PUBLIC_DEV_BENCH) has no dev routes', () => {
    g.__DEV__ = false;
    expect(load()).toBe(false);
  });

  it('devRoutes.ts:6 right side, true: a QA release built with EXPO_PUBLIC_DEV_BENCH=1 has them', () => {
    g.__DEV__ = false;
    process.env.EXPO_PUBLIC_DEV_BENCH = '1';
    expect(load()).toBe(true);
  });
});

describe('notFound.ts — an unknown link', () => {
  it.each([
    ['//Settings?x=1', '/settings'],
    ['/backup#top', '/settings/backup'],
    ['', '/'],
  ])('%s lands on %s once onboarded', (path, to) => {
    expect(notFoundTarget(path, true)).toBe(to);
  });
});
