/**
 * White-box, src/db/useLive.ts: both sides of the suspend / resume counters, the deps comparison and the focus
 * listener. Fake timers: the coalescing flush (16 ms) runs exactly where a test advances the clock. Each test uses its
 * own table names, so versions never leak between tests. Order matters for the first test: it needs a module in which
 * no screen has subscribed yet (`started` false).
 */
import { NavigationContext } from 'expo-router/build/react-navigation/core/NavigationContext.js';
import { act, type ReactNode } from 'react';
import { createRoot } from 'test-renderer';

import { markTablesChanged, stampOf, suspendLiveUpdates, useLive } from '../useLive';

const mockSubs = { added: 0, removed: 0 };
jest.mock('expo-sqlite', () => ({
  addDatabaseChangeListener: () => {
    mockSubs.added++;
    return { remove: () => mockSubs.removed++ };
  },
}));

function fakeNavigation() {
  let focused = true;
  const listeners: Record<string, Set<() => void>> = { focus: new Set(), blur: new Set() };
  return {
    isFocused: () => focused,
    addListener: (e: string, cb: () => void) => {
      listeners[e]?.add(cb);
      return () => listeners[e]?.delete(cb);
    },
    setFocused(f: boolean) {
      focused = f;
      (f ? listeners.focus : listeners.blur)!.forEach((cb) => cb());
    },
  };
}
type Nav = ReturnType<typeof fakeNavigation>;
const inScreen = (nav: Nav, el: ReactNode) => <NavigationContext.Provider value={nav as never}>{el}</NavigationContext.Provider>;
const tick = (ms = 20) => act(async () => void jest.advanceTimersByTime(ms));

beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());

it('L41 false, L50 true, L51 false: nested suspends before any screen subscribed — one refresh after the last resume, no listener', () => {
  const resumeA = suspendLiveUpdates();
  const resumeB = suspendLiveUpdates(); // second: the listener is not touched again
  markTablesChanged(['t-nested']);
  jest.advanceTimersByTime(20);
  expect(stampOf(['t-nested'])).toBe('0'); // held
  resumeA(); // one still suspended → nothing yet
  jest.advanceTimersByTime(20);
  expect(stampOf(['t-nested'])).toBe('0');
  resumeB(); // last one: no screen ever started → no database listener added
  expect(mockSubs.added).toBe(0);
  jest.advanceTimersByTime(20);
  expect(stampOf(['t-nested'])).toBe('1');
});

describe('with a screen', () => {
  let reads = 0;
  let seen: unknown = null;
  function Probe({ deps, tables, query }: { deps: unknown[]; tables: string[]; query: () => unknown }) {
    seen = useLive(() => (reads++, query()), deps, tables as never);
    return null;
  }
  let root: ReturnType<typeof createRoot>;
  const render = (nav: Nav, p: Parameters<typeof Probe>[0]) => act(async () => root.render(inScreen(nav, <Probe {...p} />)));

  beforeEach(() => {
    reads = 0;
    root = createRoot();
  });
  afterEach(() => act(async () => root.unmount()));

  it('L73 false: a screen that starts while updates are suspended listens only once resumed', async () => {
    const resume = suspendLiveUpdates();
    await render(fakeNavigation(), { deps: [], tables: ['t-start'], query: () => 1 });
    expect(mockSubs.added).toBe(0);
    resume();
    expect(mockSubs.added).toBe(1);
  });

  it('L90 / L91 both sides: same deps → cached; a changed value or a changed length → re-query', async () => {
    const nav = fakeNavigation();
    let v = 'a';
    const p = (deps: unknown[]) => ({ deps, tables: ['t-deps'], query: () => v });
    await render(nav, p([1]));
    await render(nav, p([1])); // same length, same values
    expect(reads).toBe(1);
    v = 'b';
    await render(nav, p([2])); // same length, a value changed
    expect([reads, seen]).toEqual([2, 'b']);
    v = 'c';
    await render(nav, p([2, 3])); // length changed
    expect([reads, seen]).toEqual([3, 'c']);
  });

  it('L148 false: focus again with nothing changed meanwhile → no re-read', async () => {
    const nav = fakeNavigation();
    await render(nav, { deps: [], tables: ['t-calm'], query: () => 1 });
    await act(async () => nav.setFocused(false));
    await act(async () => nav.setFocused(true));
    expect(reads).toBe(1);
  });

  it('L148 `skipped`: re-rendered with new deps while hidden keeps the old value, re-reads on focus', async () => {
    const nav = fakeNavigation();
    let v = 'old';
    const p = (deps: unknown[]) => ({ deps, tables: ['t-skip'], query: () => v });
    await render(nav, p([1]));
    await act(async () => nav.setFocused(false));
    v = 'new';
    await render(nav, p([2]));
    expect([reads, seen]).toEqual([1, 'old']);
    await act(async () => nav.setFocused(true));
    expect([reads, seen]).toEqual([2, 'new']);
  });

  it('L148 stamp differs: focus arrives after a write but before its re-render committed → one re-read with the new rows', async () => {
    const nav = fakeNavigation();
    let v = 1;
    await render(nav, { deps: [], tables: ['t-race'], query: () => v });
    await act(async () => {
      v = 2;
      markTablesChanged(['t-race']);
      jest.advanceTimersByTime(20); // flush: onChange → re-render queued, not committed yet
      nav.setFocused(false);
      nav.setFocused(true); // not stale, not skipped, but the shown stamp is behind
    });
    expect([reads, seen]).toEqual([2, 2]);
  });

  it('L154 true: a write that lands between render and subscribing is caught right away', async () => {
    const nav = fakeNavigation();
    let v = 0;
    await render(nav, {
      deps: [],
      tables: ['t-between'],
      query: () => {
        v++;
        if (v === 1) {
          // Inside the first render, after its stamp was taken: another writer's change is flushed.
          markTablesChanged(['t-between']);
          jest.advanceTimersByTime(20);
        }
        return v;
      },
    });
    expect([reads, seen, stampOf(['t-between'])]).toEqual([2, 2, '1']);
  });

  it('a hidden screen: a write only marks it stale (no re-read) until focused', async () => {
    const nav = fakeNavigation();
    let v = 1;
    await render(nav, { deps: [], tables: ['t-hidden'], query: () => v });
    await act(async () => nav.setFocused(false));
    v = 2;
    markTablesChanged(['t-hidden']);
    await tick();
    expect([reads, seen]).toEqual([1, 1]);
    await act(async () => nav.setFocused(true));
    expect([reads, seen]).toEqual([2, 2]);
  });
});
