/**
 * White-box, branch by branch (2026-12-23): AppRoot — what shows before the database and the fonts are ready, what the
 * phone is told about the theme (B-09), and when the native splash goes. Fonts, night mode and the splash are watched
 * through '@/theme'; the rest of the theme is the real one.
 */
import { act } from 'react';
import { AccessibilityInfo, Text } from 'react-native';
import { createRoot, type Root } from 'test-renderer';

import { FIRST_CONTENT_FALLBACK_MS, SPLASH_MAX_MS } from '@/theme';

import { AppRoot } from '../AppRoot';
import { resetToast, showToast } from '../Toast';

let mockFonts = true;
const mockNight = jest.fn();
const mockHide = jest.fn();
jest.mock('@/theme', () => ({
  ...jest.requireActual('@/theme'),
  useAppFonts: () => mockFonts,
  useAppNightMode: (mode: unknown) => mockNight(mode),
  hideSplash: () => mockHide(),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }) }));
jest.mock('react-native-screens', () => ({ FullWindowOverlay: ({ children }: { children: unknown }) => children }));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));

let root: Root;
beforeEach(() => {
  jest.useFakeTimers();
  mockFonts = true;
  mockNight.mockClear();
  mockHide.mockClear();
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  root = createRoot();
});
afterEach(async () => {
  await act(async () => root.unmount());
  act(() => resetToast());
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const shown = () => root.container.queryAll((n) => n.type === 'Text').map((n) => n.children.join(''));
const show = (ready: boolean, mode?: 'light' | 'dark') =>
  act(async () =>
    root.render(
      <AppRoot ready={ready} mode={mode}>
        <Text>Home</Text>
      </AppRoot>,
    ),
  );
const wait = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

it('AppRoot:15/27/33/39/40 database not open yet: nothing drawn, no toast host, the phone is told nothing; the splash still goes after SPLASH_MAX_MS', async () => {
  await show(false, 'dark');
  expect(shown()).toEqual([]);
  await act(async () => showToast({ message: 'Saved' }));
  expect(shown()).toEqual([]);
  expect(mockNight.mock.calls.every(([m]) => m === null)).toBe(true);
  await wait(FIRST_CONTENT_FALLBACK_MS);
  expect(mockHide).not.toHaveBeenCalled();
  await wait(SPLASH_MAX_MS - FIRST_CONTENT_FALLBACK_MS);
  expect(mockHide).toHaveBeenCalledTimes(1);
});

it('AppRoot:27 database open but the fonts still loading: still nothing drawn', async () => {
  mockFonts = false;
  await show(true, 'dark');
  expect(shown()).toEqual([]);
  expect(mockNight).toHaveBeenLastCalledWith('dark');
});

it('AppRoot:13/15/33/39/40 ready, no mode given: the screens and the toast host show, the phone is told "system", the splash goes after the fallback', async () => {
  await show(true);
  expect(shown()).toEqual(['Home']);
  expect(mockNight).toHaveBeenLastCalledWith('system');
  await act(async () => showToast({ message: 'Saved' }));
  expect(shown()).toEqual(['Home', 'Saved']);
  await wait(FIRST_CONTENT_FALLBACK_MS - 1);
  expect(mockHide).not.toHaveBeenCalled();
  await wait(1);
  expect(mockHide).toHaveBeenCalledTimes(1);
});

it('AppRoot: leaving before the timers run cancels them', async () => {
  await show(true);
  await act(async () => root.unmount());
  root = createRoot();
  await wait(SPLASH_MAX_MS);
  expect(mockHide).not.toHaveBeenCalled();
});
