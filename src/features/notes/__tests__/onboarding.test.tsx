/** Onboarding (first open): real settings on an in-memory database; the root gate is the live `onboarded` flag. */
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => require('../../settings/testing/mocks').windowDimensions());
jest.mock('expo-router', () => require('../../settings/testing/mocks').expoRouter());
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
import { appDeps } from '@/db/app';
import { getSettings, updateSettings } from '@/db/repos/settings';
import { routes } from '@/routes';

import { allByLabel, byId, doubleTap, flat, LOOKS, render, silentButtons, tap, texts, unmount, written } from '../../settings/testing/harness';
import { nav } from '../../settings/testing/mocks';
import { OnboardingScreen } from '../OnboardingScreen';
/* eslint-enable import/first */

/** Light / dark × 320 / 411 / 1024 dp × text 1.0 / 1.3 / 2.0. */
const LOOKS_ALL = (['light', 'dark'] as const).flatMap((scheme) => [320, 411, 1024].flatMap((width) => [1, 1.3, 2].map((fontScale) => ({ scheme, width, fontScale }))));
/** Texts that are an i18n key, not words. */
const rawKeys = (c: Parameters<typeof texts>[0]) => texts(c).filter((s) => /\b(notes|common|settings):[\w.]+/.test(s) || /^[a-z]\w*(\.\w+)+$/.test(s));
/** Pressables with their own minimum under 48 dp (hitSlop does not count for TalkBack). */
const smallTargets = (c: Parameters<typeof texts>[0], f: typeof flat) =>
  c
    .queryAll((n) => typeof n.type === 'string' && typeof n.props.onClick === 'function' && n.props.accessible !== false && n.type !== 'TextInput')
    .filter((n) => {
      const st = f(n.props.style);
      const h = Math.max(Number(st.minHeight) || 0, Number(st.height) || 0);
      return h > 0 && h < 48;
    })
    .map((n) => n.props.accessibilityLabel);

/** The router mock lacks the two calls Onboarding makes when a link left a second Onboarding underneath. */
const stack = { canDismiss: false, dismissAll: jest.fn() };
Object.assign(nav, { canDismiss: () => stack.canDismiss, dismissAll: stack.dismissAll });

beforeEach(() => {
  const { deleteAllRows } = require('@/db/repos/data') as typeof import('@/db/repos/data');
  deleteAllRows(appDeps.db);
  nav.reset();
  stack.canDismiss = false;
  stack.dismissAll.mockClear();
  Object.assign(mockWrite, { fail: false, calls: 0 });
});
afterEach(unmount);

describe('Onboarding', () => {
  it('shows the app name, the lead, three points and Get started', async () => {
    const c = await render(<OnboardingScreen />);
    const shown = texts(c);
    expect(shown).toEqual(expect.arrayContaining(['Starter', 'Write notes with an amount and a photo', 'Get started']));
    expect(shown.length).toBeGreaterThanOrEqual(6);
    expect(byId(c, 'get-started').props.accessibilityLabel).toBe('Get started');
  });

  it('Get started: the flag is written, Home opens only once the gate has seen it (A003 stuck-on-onboarding)', async () => {
    const c = await render(<OnboardingScreen />);
    await tap(byId(c, 'get-started'));
    expect(getSettings(appDeps.db).onboarded).toBe(true);
    // The live query has not told the screen yet: replacing now would be pushed straight back here.
    expect(nav.replace).not.toHaveBeenCalled();
    await written(['settings']);
    expect(nav.replace).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledWith(routes.home());
    expect(stack.dismissAll).not.toHaveBeenCalled();
  });

  it('a second Onboarding underneath (a link the gate turned away) is dismissed first: Back on Home never shows it', async () => {
    stack.canDismiss = true;
    const c = await render(<OnboardingScreen />);
    await tap(byId(c, 'get-started'));
    await written(['settings']);
    expect(stack.dismissAll).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledTimes(1);
  });

  it('two fast taps: one write, one Home', async () => {
    const c = await render(<OnboardingScreen />);
    await doubleTap(byId(c, 'get-started'));
    await tap(byId(c, 'get-started'));
    await written(['settings']);
    await written(['settings']);
    expect(mockWrite.calls).toBe(1);
    expect(nav.replace).toHaveBeenCalledTimes(1);
  });

  it('the write fails: says so, stays, and a later tap can still finish', async () => {
    mockWrite.fail = true;
    const c = await render(<OnboardingScreen />);
    await tap(byId(c, 'get-started'));
    await written(['settings']);
    expect(texts(c)).toContain("Couldn't save that. Try again.");
    expect(nav.replace).not.toHaveBeenCalled();
    expect(getSettings(appDeps.db).onboarded).toBe(false);
    mockWrite.fail = false;
    await tap(byId(c, 'get-started'));
    await written(['settings']);
    expect(nav.replace).toHaveBeenCalledTimes(1);
  });

  it('already onboarded when it opens (Back from a link): nothing moves until Get started', async () => {
    updateSettings(appDeps.db, { onboarded: true });
    await render(<OnboardingScreen />);
    await written(['settings']);
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it.each(LOOKS_ALL)('$scheme $width dp × $fontScale: renders, buttons named, no raw keys, targets ≥ 48 dp', async (look) => {
    const c = await render(<OnboardingScreen />, look);
    expect(texts(c).length).toBeGreaterThanOrEqual(6);
    expect(silentButtons(c)).toHaveLength(0);
    expect(allByLabel(c, /undefined|^\w+:\w/)).toHaveLength(0);
    expect(rawKeys(c)).toEqual([]);
    expect(smallTargets(c, flat)).toEqual([]);
  });

  it('LOOKS of the harness are part of the matrix', () => {
    for (const l of LOOKS) expect(LOOKS_ALL.some((x) => x.scheme === l.scheme && x.fontScale === l.fontScale)).toBe(true);
  });
});
