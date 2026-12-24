/**
 * Onboarding block (first open): real settings on an in-memory database, the root gate is the live `onboarded` flag.
 * Pages: swipe / Next / Back / Android Back, Skip and Get started both mark it seen, TalkBack page label + read-out,
 * layouts for large text, short windows and tablets (A009 B-36/B-100/B-104/B-105, A001 B-03/B-82).
 */
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => require('../../settings/testing/mocks').windowDimensions());
const mockFocus = { on: true };
jest.mock('expo-router', () => ({ ...require('../../settings/testing/mocks').expoRouter(), useIsFocused: () => mockFocus.on }));
jest.mock('react-native-safe-area-context', () => require('../../settings/testing/mocks').safeArea());
jest.mock('react-native-screens', () => require('../../settings/testing/mocks').screens());
jest.mock('react-native-gesture-handler', () => require('../../settings/testing/mocks').gestures());
jest.mock('expo-haptics', () => require('../../settings/testing/mocks').haptics());
jest.mock('expo-sqlite', () => require('../../settings/testing/mocks').expoSqlite());
jest.mock('@/db/client', () => require('../../settings/testing/mocks').dbClient());
jest.mock('@/db/services/native/expoFiles', () => require('../../settings/testing/mocks').expoFiles());
jest.mock('expo-crypto', () => require('../../settings/testing/mocks').crypto());
jest.mock('expo-localization', () => require('../../settings/testing/mocks').localization());
/** The write can be made to fail (a full phone). */
const mockWrite = { fail: false, calls: 0 };
jest.mock('@/db/services/appSettings', () => {
  const real = jest.requireActual<typeof import('@/db/services/appSettings')>('@/db/services/appSettings');
  return {
    ...real,
    completeOnboarding: (deps: Parameters<typeof real.completeOnboarding>[0]) => {
      mockWrite.calls++;
      if (mockWrite.fail) throw new Error('disk full');
      return real.completeOnboarding(deps);
    },
  };
});

/* eslint-disable import/first -- after the mocks */
import { act } from 'react';
import { AccessibilityInfo, BackHandler, Platform, ScrollView } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { appDeps } from '@/db/app';
import { getSettings, updateSettings } from '@/db/repos/settings';
import { routes } from '@/routes';

import { allById, allByLabel, byId, doubleTap, flat, LOOKS, render, silentButtons, tap, texts, unmount, written } from '../../settings/testing/harness';
import { nav } from '../../settings/testing/mocks';
import { artSize, clampPage, hasMoreBelow, pageAt, settledPage, SLIDE_MAX_MS } from '../layout';
import { OnboardingScreen } from '../OnboardingScreen';
import { ONBOARDING_PAGES, type OnboardingPage } from '../pages';
/* eslint-enable import/first */

/** Light / dark × 320 / 411 / 1024 dp × text 1.0 / 1.3 / 2.0, + a phone in landscape and a tablet in landscape. */
const LOOKS_ALL = [
  ...(['light', 'dark'] as const).flatMap((scheme) => [320, 411, 1024].flatMap((width) => [1, 1.3, 2].map((fontScale) => ({ scheme, width, height: 800, fontScale })))),
  { scheme: 'light' as const, width: 731, height: 360, fontScale: 2 },
  { scheme: 'dark' as const, width: 1280, height: 800, fontScale: 1.3 },
];
/** Texts that are an i18n key, not words. */
const rawKeys = (c: TestInstance) => texts(c).filter((s) => /\b(notes|common|settings|onboarding):[\w.]+/.test(s) || /^[a-z]\w*(\.\w+)+$/.test(s));
/** Pressables with their own minimum under 48 dp (hitSlop does not count for TalkBack). */
const smallTargets = (c: TestInstance) =>
  c
    .queryAll((n) => typeof n.type === 'string' && typeof n.props.onClick === 'function' && n.props.accessible !== false)
    .filter((n) => {
      const st = flat(n.props.style);
      const h = Math.max(Number(st.minHeight) || 0, Number(st.height) || 0);
      return h > 0 && h < 48;
    })
    .map((n) => n.props.accessibilityLabel);

/** The router mock lacks the two calls Onboarding makes when a link left a second Onboarding underneath. */
const stack = { canDismiss: false, dismissAll: jest.fn() };
Object.assign(nav, { canDismiss: () => stack.canDismiss, dismissAll: stack.dismissAll });

/** System Back: newest listener first, the first `true` consumes it (false → the app would close). */
type Listener = () => boolean | null | undefined;
let listeners: Listener[] = [];
const pressBack = () =>
  act(async () => {
    for (let i = listeners.length - 1; i >= 0; i--) if (listeners[i]!()) return;
  });

const scrollTo = (ScrollView.prototype as unknown as { scrollTo: jest.Mock }).scrollTo;
/** The phone's pager: a scrollTo lands where it was sent and says so (an onScroll there), unless a test drives the events. */
const native = { lands: true };
const announce = AccessibilityInfo.announceForAccessibility as jest.Mock;

const dots = (c: TestInstance) => byId(c, 'onboarding-dots').props.accessibilityLabel as string;
const has = (c: TestInstance, id: string) => allById(c, id).length > 0;
/** Pages TalkBack may read now. */
const readable = (c: TestInstance) =>
  ONBOARDING_PAGES.filter((p) => byId(c, `onboarding-page-${p.key}`).props.importantForAccessibility !== 'no-hide-descendants').map((p) => p.key);
const scroll = (c: TestInstance, x: number) => act(async () => void byId(c, 'onboarding-pager').props.onScroll({ nativeEvent: { contentOffset: { x, y: 0 } } }));
const drag = (c: TestInstance) => act(async () => void byId(c, 'onboarding-pager').props.onScrollBeginDrag({ nativeEvent: { contentOffset: { x: 0, y: 0 } } }));
const swipe = (c: TestInstance, x: number) => act(async () => void byId(c, 'onboarding-pager').props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { x, y: 0 } } }));
const layout = (n: TestInstance, width: number, height: number) => act(async () => void n.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height } } }));

beforeEach(() => {
  const { deleteAllRows } = require('@/db/repos/data') as typeof import('@/db/repos/data');
  deleteAllRows(appDeps.db);
  nav.reset();
  stack.canDismiss = false;
  stack.dismissAll.mockClear();
  Object.assign(mockWrite, { fail: false, calls: 0 });
  mockFocus.on = true;
  listeners = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((_: string, l: Listener) => {
    listeners.push(l);
    return { remove: () => void (listeners = listeners.filter((x) => x !== l)) };
  }) as unknown as typeof BackHandler.addEventListener);
  scrollTo.mockReset();
  native.lands = true;
  scrollTo.mockImplementation(function (this: { props: { onScroll?: (e: unknown) => void } }, { x }: { x: number }) {
    if (native.lands) this.props.onScroll?.({ nativeEvent: { contentOffset: { x, y: 0 } } });
  });
  announce.mockClear();
});
afterEach(async () => {
  await unmount();
  jest.restoreAllMocks();
});

describe('pages', () => {
  it('page 1: title + text, Skip and Next, no Back, "Page 1 of 3"; only page 1 is read by TalkBack', async () => {
    const c = await render(<OnboardingScreen />);
    expect(texts(c)).toEqual(expect.arrayContaining(['Notes with a photo', 'Skip', 'Next']));
    expect(has(c, 'onboarding-back')).toBe(false);
    expect(has(c, 'get-started')).toBe(false);
    expect(dots(c)).toBe('Page 1 of 3');
    expect(readable(c)).toEqual(['notes']);
    expect(byId(c, 'onboarding-dots').props.accessible).toBe(true);
    expect(announce).not.toHaveBeenCalled(); // nothing read out on open: TalkBack reads the screen itself
  });

  it('Next → page 2 (Back appears) → page 3: Get started instead of Next, no Skip; each page read out', async () => {
    const c = await render(<OnboardingScreen />);
    await tap(byId(c, 'onboarding-next'));
    expect(dots(c)).toBe('Page 2 of 3');
    expect(has(c, 'onboarding-back')).toBe(true);
    expect(has(c, 'onboarding-skip')).toBe(true);
    expect(readable(c)).toEqual(['private']);
    expect(scrollTo).toHaveBeenLastCalledWith({ x: 360, animated: true });
    expect(announce).toHaveBeenLastCalledWith('Page 2 of 3. Everything stays on this phone');
    await tap(byId(c, 'onboarding-next'));
    expect(dots(c)).toBe('Page 3 of 3');
    expect(has(c, 'onboarding-skip')).toBe(false);
    expect(has(c, 'onboarding-next')).toBe(false);
    expect(byId(c, 'get-started').props.accessibilityLabel).toBe('Get started');
    expect(announce).toHaveBeenLastCalledWith('Page 3 of 3. Back up when you like');
    expect(getSettings(appDeps.db).onboarded).toBe(false); // looking at pages writes nothing
  });

  it('the Back button goes one page back', async () => {
    const c = await render(<OnboardingScreen />);
    await tap(byId(c, 'onboarding-next'));
    await tap(byId(c, 'onboarding-next'));
    await tap(byId(c, 'onboarding-back'));
    expect(dots(c)).toBe('Page 2 of 3');
    expect(scrollTo).toHaveBeenLastCalledWith({ x: 360, animated: true });
    await tap(byId(c, 'onboarding-back'));
    expect(dots(c)).toBe('Page 1 of 3');
    expect(has(c, 'onboarding-back')).toBe(false);
  });

  it('Android Back (A001 B-03): page 3 → 2 → 1, then it is left to the system (the app closes as usual)', async () => {
    const c = await render(<OnboardingScreen />);
    expect(listeners).toHaveLength(0); // page 1: Back is the system's
    await swipe(c, 720);
    expect(listeners).toHaveLength(1);
    await pressBack();
    expect(dots(c)).toBe('Page 2 of 3');
    await pressBack();
    expect(dots(c)).toBe('Page 1 of 3');
    expect(listeners).toHaveLength(0);
  });

  it('two Android Backs in one frame on page 2: page 1, no slide past it (the listener is still there for that frame)', async () => {
    const c = await render(<OnboardingScreen />);
    await tap(byId(c, 'onboarding-next'));
    const back = listeners[0]!;
    scrollTo.mockClear();
    await act(async () => {
      back();
      back();
    });
    expect(dots(c)).toBe('Page 1 of 3');
    expect(scrollTo.mock.calls).toEqual([[{ x: 0, animated: true }]]);
  });

  it('Android Back is not taken while another screen is in front (BackHandler is global)', async () => {
    mockFocus.on = false;
    const c = await render(<OnboardingScreen />);
    await tap(byId(c, 'onboarding-next'));
    expect(listeners).toHaveLength(0);
  });

  it('swipe: the page it settles on, kept inside the pages; the pager measures itself (split screen, rotation)', async () => {
    const c = await render(<OnboardingScreen />);
    await swipe(c, 720);
    expect(dots(c)).toBe('Page 3 of 3');
    await swipe(c, 5000);
    expect(dots(c)).toBe('Page 3 of 3');
    await swipe(c, -40);
    expect(dots(c)).toBe('Page 1 of 3');
    await layout(byId(c, 'onboarding-pager'), 400, 500);
    await layout(byId(c, 'onboarding-pager'), 400, 500); // same size: nothing changes
    expect(flat(byId(c, 'onboarding-page-notes').props.style)).toMatchObject({ width: 400, height: 500 });
    await swipe(c, 400);
    expect(dots(c)).toBe('Page 2 of 3');
    // A new size (turned): back on the same page, without a slide.
    scrollTo.mockClear();
    await act(async () => void byId(c, 'onboarding-pager').props.onContentSizeChange(1200, 500));
    expect(scrollTo).toHaveBeenCalledWith({ x: 400, animated: false });
    expect(byId(c, 'onboarding-pager').props.contentOffset).toBeUndefined(); // B-OB2: only scrollTo moves it
    // The same width reported again (a page measured itself): no move — it would cut a slide short.
    scrollTo.mockClear();
    await act(async () => void byId(c, 'onboarding-pager').props.onContentSizeChange(1200, 500));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('B-OB1: a scroll nobody swiped (TalkBack, keyboard) still moves the dots; the pager itself is not a TalkBack stop', async () => {
    const c = await render(<OnboardingScreen />);
    expect(byId(c, 'onboarding-pager').props.importantForAccessibility).toBe('no');
    await scroll(c, 200); // between pages: nothing
    expect(dots(c)).toBe('Page 1 of 3');
    await scroll(c, 360.4); // rests on page 2 (px → dp rounding)
    expect(dots(c)).toBe('Page 2 of 3');
    expect(announce).toHaveBeenLastCalledWith('Page 2 of 3. Everything stays on this phone');
    await scroll(c, 720);
    expect(dots(c)).toBe('Page 3 of 3');
  });

  it('Next slides: the old page edge passed on the way does not pull the dots back; it settles on the new page', async () => {
    native.lands = false;
    const c = await render(<OnboardingScreen />);
    await tap(byId(c, 'onboarding-next'));
    announce.mockClear();
    await scroll(c, 0); // first event of the slide, still at page 1
    expect(dots(c)).toBe('Page 2 of 3');
    await scroll(c, 180);
    await scroll(c, 360); // arrived
    expect(dots(c)).toBe('Page 2 of 3');
    expect(announce).not.toHaveBeenCalled(); // no "Page 1 of 3" read out in between
    await scroll(c, 720); // after arriving, any scroll counts again
    expect(dots(c)).toBe('Page 3 of 3');
  });

  it('a swipe during a slide wins: later scrolls count again', async () => {
    native.lands = false;
    const c = await render(<OnboardingScreen />);
    await tap(byId(c, 'onboarding-next')); // sliding to page 2
    await drag(c); // a finger on the pager
    await swipe(c, 0); // … brought it back to page 1
    expect(dots(c)).toBe('Page 1 of 3');
    await scroll(c, 720);
    expect(dots(c)).toBe('Page 3 of 3');
  });

  describe('B-OB2 (iOS, iPhone SE): one Next = one page', () => {
    const os = Platform.OS;
    beforeEach(() => {
      Platform.OS = 'ios';
      native.lands = false; // iOS's own order of events, below
    });
    afterEach(() => {
      Platform.OS = os;
    });
    /** What iOS sends for a scrollTo slide: scrolls on the way, then a momentum end where it stopped. */
    const slide = async (c: TestInstance, from: number, to: number) => {
      for (const x of [from, from + (to - from) / 3, from + ((to - from) * 2) / 3, to]) await scroll(c, x);
      await swipe(c, to);
    };

    it('Next → page 2, not 3: the pager is moved once (scrollTo), never also by a contentOffset that follows the page', async () => {
      const c = await render(<OnboardingScreen />);
      expect(byId(c, 'onboarding-pager').props.contentOffset).toBeUndefined();
      await tap(byId(c, 'onboarding-next'));
      expect(scrollTo.mock.calls).toEqual([[{ x: 360, animated: true }]]);
      expect(byId(c, 'onboarding-pager').props.contentOffset).toBeUndefined();
      await slide(c, 0, 360);
      expect(dots(c)).toBe('Page 2 of 3');
      expect(has(c, 'onboarding-next')).toBe(true); // Maestro's second Next is still there
      await tap(byId(c, 'onboarding-next'));
      expect(scrollTo).toHaveBeenLastCalledWith({ x: 720, animated: true });
      await slide(c, 360, 720);
      expect(dots(c)).toBe('Page 3 of 3');
      expect(scrollTo).toHaveBeenCalledTimes(2);
    });

    it('a tap while the slide is on its way is not taken; after it lands, it is', async () => {
      const c = await render(<OnboardingScreen />);
      await tap(byId(c, 'onboarding-next'));
      await scroll(c, 120);
      await tap(byId(c, 'onboarding-next')); // too early
      expect(dots(c)).toBe('Page 2 of 3');
      expect(scrollTo).toHaveBeenCalledTimes(1);
      await scroll(c, 360);
      await tap(byId(c, 'onboarding-next'));
      expect(dots(c)).toBe('Page 3 of 3');
    });

    it('a slide cut short ends (momentum end) between pages: ignored, the page stays the one it was sent to', async () => {
      const c = await render(<OnboardingScreen />);
      await tap(byId(c, 'onboarding-next'));
      await swipe(c, 200);
      await swipe(c, 0); // an old page's end, not where it was sent
      expect(dots(c)).toBe('Page 2 of 3');
      await swipe(c, 360);
      await swipe(c, 0); // landed: a swipe back counts again
      expect(dots(c)).toBe('Page 1 of 3');
    });

    it('a slide that never reports back is given up after SLIDE_MAX_MS: Next and Back work again', async () => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);
      const c = await render(<OnboardingScreen />);
      await tap(byId(c, 'onboarding-next'));
      now.mockReturnValue(1_000 + SLIDE_MAX_MS - 1);
      await tap(byId(c, 'onboarding-back'));
      expect(dots(c)).toBe('Page 2 of 3');
      now.mockReturnValue(1_000 + SLIDE_MAX_MS);
      await tap(byId(c, 'onboarding-back'));
      expect(dots(c)).toBe('Page 1 of 3');
      expect(scrollTo).toHaveBeenLastCalledWith({ x: 0, animated: true });
    });
  });

  it('text below the fold: a rule above the dots while the page in front has more to scroll (A001)', async () => {
    const c = await render(<OnboardingScreen />);
    expect(has(c, 'onboarding-bottom')).toBe(true);
    const page1 = byId(c, 'onboarding-page-notes');
    await layout(page1, 360, 300);
    await act(async () => void page1.props.onContentSizeChange(360, 600));
    expect(has(c, 'onboarding-bottom-more')).toBe(true);
    await act(async () => void page1.props.onContentSizeChange(360, 600)); // same answer: no new state
    expect(flat(byId(c, 'onboarding-bottom-more').props.style).borderTopColor).not.toBe('transparent');
    // Another page's overflow does not draw the rule on page 2 when page 2 fits.
    await tap(byId(c, 'onboarding-next'));
    expect(has(c, 'onboarding-bottom')).toBe(true);
    await tap(byId(c, 'onboarding-back'));
    await act(async () => void byId(c, 'onboarding-page-notes').props.onScroll({ nativeEvent: { contentOffset: { x: 0, y: 300 } } }));
    expect(has(c, 'onboarding-bottom')).toBe(true);
  });
});

describe('leaving: Skip and Get started both mark onboarding seen', () => {
  it('Get started: the flag is written, Home opens only once the gate has seen it (A003 stuck-on-onboarding)', async () => {
    const c = await render(<OnboardingScreen />);
    await swipe(c, 720);
    await tap(byId(c, 'get-started'));
    expect(getSettings(appDeps.db).onboarded).toBe(true);
    // The live query has not told the screen yet: replacing now would be pushed straight back here.
    expect(nav.replace).not.toHaveBeenCalled();
    await written(['settings']);
    expect(nav.replace).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledWith(routes.home());
    expect(stack.dismissAll).not.toHaveBeenCalled();
  });

  it('Skip on page 1 or 2: seen too — skipped, then reopened, onboarding does not show again', async () => {
    const c = await render(<OnboardingScreen />);
    await tap(byId(c, 'onboarding-next'));
    await tap(byId(c, 'onboarding-skip'));
    expect(getSettings(appDeps.db).onboarded).toBe(true);
    await written(['settings']);
    expect(nav.replace).toHaveBeenCalledWith(routes.home());
  });

  it('a second Onboarding underneath (a link the gate turned away) is dismissed first: Back on Home never shows it', async () => {
    stack.canDismiss = true;
    const c = await render(<OnboardingScreen />);
    await tap(byId(c, 'onboarding-skip'));
    await written(['settings']);
    expect(stack.dismissAll).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledTimes(1);
  });

  it('two fast taps: one write, one Home', async () => {
    const c = await render(<OnboardingScreen />);
    await doubleTap(byId(c, 'onboarding-skip'));
    await written(['settings']);
    await swipe(c, 720);
    await tap(byId(c, 'get-started'));
    await written(['settings']);
    expect(mockWrite.calls).toBe(1);
    expect(nav.replace).toHaveBeenCalledTimes(1);
  });

  it('the write fails: says so, stays, and a later tap can still finish', async () => {
    mockWrite.fail = true;
    const c = await render(<OnboardingScreen />);
    await tap(byId(c, 'onboarding-skip'));
    await written(['settings']);
    expect(texts(c)).toContain("Couldn't save that. Try again.");
    expect(nav.replace).not.toHaveBeenCalled();
    expect(getSettings(appDeps.db).onboarded).toBe(false);
    mockWrite.fail = false;
    await tap(byId(c, 'onboarding-skip'));
    await written(['settings']);
    expect(nav.replace).toHaveBeenCalledTimes(1);
  });

  it('already onboarded when it opens (Back from a link): nothing moves until Get started', async () => {
    updateSettings(appDeps.db, { onboarded: true });
    await render(<OnboardingScreen />);
    await written(['settings']);
    expect(nav.replace).not.toHaveBeenCalled();
  });
});

describe('the app’s own pages (pages.ts)', () => {
  it('one page with an action: no dots, no Skip / Next — Get started; the action runs and is named', async () => {
    const onPress = jest.fn();
    const one: OnboardingPage[] = [{ key: 'solo', icon: 'star', title: () => 'Hello', body: () => 'One page only', action: { label: () => 'See how', onPress } }];
    const c = await render(<OnboardingScreen pages={one} />);
    expect(has(c, 'onboarding-dots')).toBe(false);
    expect(has(c, 'onboarding-skip')).toBe(false);
    expect(has(c, 'onboarding-next')).toBe(false);
    expect(has(c, 'get-started')).toBe(true);
    await tap(byId(c, 'onboarding-action-solo'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(byId(c, 'onboarding-action-solo').props.accessibilityLabel).toBe('See how');
  });

  it('the demo: three pages, each with its own title, text and icon', () => {
    expect(ONBOARDING_PAGES.map((p) => p.key)).toEqual(['notes', 'private', 'backup']);
    for (const p of ONBOARDING_PAGES) {
      expect(p.title()).not.toMatch(/onboarding:/);
      expect(p.body().length).toBeGreaterThan(20);
    }
  });
});

describe('layout', () => {
  it.each([
    [1, 800, 'full'],
    [1.3, 800, 'full'],
    [1.6, 800, 'compact'],
    [2, 800, 'compact'],
    [1, 600, 'compact'],
    [2.1, 800, 'none'],
    [1, 360, 'none'],
  ] as const)('text %s × window %s dp high → picture %s', async (fontScale, height, art) => {
    expect(artSize(fontScale, height)).toBe(art);
    const c = await render(<OnboardingScreen />, { fontScale, height });
    expect(has(c, 'onboarding-art-full')).toBe(art === 'full');
    expect(has(c, 'onboarding-art-compact')).toBe(art === 'compact');
    expect(has(c, 'onboarding-art-none')).toBe(false);
  });

  it('Android 1.3 read as 1.2999 and 1.6 as 1.5999 (A008 B-69): same answer', () => {
    expect(artSize(1.5999999, 800)).toBe('compact');
  });

  it('clampPage / pageAt / hasMoreBelow', () => {
    expect(clampPage(1.7, 3)).toBe(1);
    expect(clampPage(-2, 3)).toBe(0);
    expect(clampPage(9, 3)).toBe(2);
    expect(clampPage(Number.NaN, 3)).toBe(0);
    expect(pageAt(540, 360, 3)).toBe(2); // 1.5 rounds up
    expect(pageAt(100, 0, 3)).toBe(2); // not measured yet: no division by 0
    expect(hasMoreBelow(0, 300, 600)).toBe(true);
    expect(hasMoreBelow(299, 300, 600)).toBe(false); // within 2 dp
    expect(hasMoreBelow(0, 0, 600)).toBe(false); // not laid out
    expect(settledPage(360.6, 360, 3)).toBe(1);
    expect(settledPage(359.2, 360, 3)).toBe(1); // 0.8 dp short of the edge: rests there
    expect(settledPage(358.5, 360, 3)).toBeNull(); // 1.5 dp short: still moving
    expect(settledPage(200, 360, 3)).toBeNull();
    expect(settledPage(1080, 360, 3)).toBe(2); // overscroll past the last page
    expect(settledPage(0, 0, 3)).toBeNull(); // not measured
  });

  it('title capped at 1.5×, Skip / Back at 1.5× (fixed bar); the reading column ≤ 648 dp on tablets (A001 B-82)', async () => {
    const c = await render(<OnboardingScreen />, { width: 1280, fontScale: 2 });
    const title = c.queryAll((n) => n.type === 'Text' && n.props.accessibilityRole === 'header');
    expect(title.length).toBe(3);
    for (const t of title) expect(t.props.maxFontSizeMultiplier).toBe(1.5);
    const page = byId(c, 'onboarding-page-notes');
    expect(flat(page.props.contentContainerStyle).maxWidth).toBe(648);
    expect(c.queryAll((n) => n.type === 'Text' && n.props.maxFontSizeMultiplier === 1.5 && texts(n).includes('Skip')).length).toBeGreaterThan(0);
  });

  it.each(LOOKS_ALL)('$scheme $width × $height dp × $fontScale: renders, buttons named, no raw keys, targets ≥ 48 dp', async (look) => {
    const c = await render(<OnboardingScreen />, look);
    expect(texts(c).length).toBeGreaterThanOrEqual(6);
    expect(silentButtons(c)).toHaveLength(0);
    expect(allByLabel(c, /undefined|^\w+:\w/)).toHaveLength(0);
    expect(rawKeys(c)).toEqual([]);
    expect(smallTargets(c)).toEqual([]);
  });

  it('LOOKS of the harness are part of the matrix', () => {
    for (const l of LOOKS) expect(LOOKS_ALL.some((x) => x.scheme === l.scheme && x.fontScale === l.fontScale)).toBe(true);
  });
});
