jest.unmock('@/navigation/tabPreload');

/* eslint-disable import/first -- after the unmock */
import { noteTouch, PRELOAD_FIRST_MS, PRELOAD_GAP_MS, PRELOAD_QUIET_MS, PRELOAD_RETRY_MS, preloadTabs, resetTouches } from '../tabPreload';
/* eslint-enable import/first */

beforeEach(() => {
  jest.useFakeTimers();
  resetTouches();
});
afterEach(() => jest.useRealTimers());

it('the other tabs, one at a time with room between them (STARTER: only Settings)', () => {
  const calls: string[] = [];
  preloadTabs((h) => calls.push(h));
  jest.advanceTimersByTime(PRELOAD_FIRST_MS - 1);
  expect(calls).toEqual([]);
  jest.advanceTimersByTime(1);
  expect(calls).toEqual(['/settings']);
  jest.advanceTimersByTime(PRELOAD_GAP_MS * 5);
  expect(calls).toEqual(['/settings']);
});

it('waits while a finger is at work', () => {
  const calls: string[] = [];
  preloadTabs((h) => calls.push(h));
  jest.advanceTimersByTime(PRELOAD_FIRST_MS - 100);
  noteTouch();
  jest.advanceTimersByTime(100);
  expect(calls).toEqual([]);
  jest.advanceTimersByTime(PRELOAD_QUIET_MS + PRELOAD_RETRY_MS);
  expect(calls[0]).toBe('/settings');
});

it('waits while another screen is above the tabs', () => {
  const calls: string[] = [];
  let front = false;
  preloadTabs((h) => calls.push(h), () => front);
  jest.advanceTimersByTime(10_000);
  expect(calls).toEqual([]);
  front = true;
  jest.advanceTimersByTime(PRELOAD_RETRY_MS);
  expect(calls).toEqual(['/settings']);
});

it('one that fails does not stop the loop; stopped = no more', () => {
  const calls: string[] = [];
  const stop = preloadTabs((h) => {
    calls.push(h);
    throw new Error('not mounted');
  });
  jest.advanceTimersByTime(PRELOAD_FIRST_MS + PRELOAD_GAP_MS);
  expect(calls).toEqual(['/settings']);
  stop();
  jest.advanceTimersByTime(20_000);
  expect(calls).toHaveLength(1);
});
