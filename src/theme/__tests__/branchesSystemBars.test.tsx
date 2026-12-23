/**
 * Branch coverage of src/theme/systemBars.tsx: the root <SystemBars> (status bar, Android navigation-bar buttons, window
 * colour) and the forced surfaces (Trace dark, Lightbox light). Native module mocked as in nightMode.test.tsx.
 */
import { act, type ReactElement } from 'react';
import { AppState, Platform } from 'react-native';
import { createRoot, type Root } from 'test-renderer';

const mockLight: boolean[] = [];
const mockBg: string[] = [];
const mockNative = { failBars: false, failNight: false };
jest.mock('expo', () => ({
  requireOptionalNativeModule: () => ({
    setBarsLight: async (light: boolean) => {
      mockLight.push(light);
      if (mockNative.failBars) throw new Error('window gone');
    },
    setAppNightMode: async () => {
      if (mockNative.failNight) throw new Error('no UiModeManager');
    },
  }),
}));
jest.mock('expo-router', () => ({ useFocusEffect: (f: () => () => void) => require('react').useEffect(f, [f]) })); // eslint-disable-line @typescript-eslint/no-require-imports
jest.mock('expo-status-bar', () => ({ StatusBar: (p: { style: string }) => require('react').createElement('StatusBar', p) })); // eslint-disable-line @typescript-eslint/no-require-imports
jest.mock('expo-system-ui', () => ({ setBackgroundColorAsync: async (c: string) => void mockBg.push(c) }));

/* eslint-disable import/first -- after the mocks */
import { ThemeProvider, THEMES } from '../ThemeProvider';
import { ForcedSystemBars, forceBars, resetForcedBars, SystemBars, useAppNightMode } from '../systemBars';
/* eslint-enable import/first */

const os = Platform.OS;
let root: Root;
const style = () => root.container.queryAll((n) => n.type === 'StatusBar')[0]?.props.style as string | undefined;
const appStateListener = () => jest.mocked(AppState.addEventListener).mock.calls.at(-1)![1] as (s: string) => void;
const show = (el: ReactElement, mode: 'light' | 'dark') => act(() => root.render(<ThemeProvider mode={mode}>{el}</ThemeProvider>));

beforeEach(() => {
  jest.useFakeTimers();
  mockLight.length = 0;
  mockBg.length = 0;
  Object.assign(mockNative, { failBars: false, failNight: false });
  jest.mocked(AppState.addEventListener).mockClear();
  root = createRoot();
});
afterEach(() => {
  act(() => root.unmount());
  resetForcedBars();
  Platform.OS = os;
  jest.useRealTimers();
});

describe('Android', () => {
  beforeEach(() => void (Platform.OS = 'android'));

  it('systemBars.tsx:34 false, :103 not forced (`dark`), :108 both: the bars follow the app theme, again after 300 ms', async () => {
    await show(<SystemBars />, 'dark');
    expect(style()).toBe('light');
    expect(mockLight).toEqual([false]);
    act(() => jest.advanceTimersByTime(300));
    expect(mockLight).toEqual([false, false]);
    expect(mockBg).toEqual([THEMES.dark.colors.bg]);

    await show(<SystemBars />, 'light');
    expect(style()).toBe('dark');
    expect(mockLight.at(-1)).toBe(true);
    expect(mockBg.at(-1)).toBe(THEMES.light.colors.bg);
  });

  it('systemBars.tsx:42 true / false: coming back to the app re-applies the buttons, going away does not', async () => {
    await show(<SystemBars />, 'light');
    act(() => jest.advanceTimersByTime(300));
    const n = mockLight.length;
    act(() => appStateListener()('background'));
    expect(mockLight).toHaveLength(n);
    act(() => appStateListener()('active'));
    expect(mockLight).toHaveLength(n + 1);
    expect(mockLight.at(-1)).toBe(true);
  });

  it('systemBars.tsx:103 forced: a dark surface (Trace) on a light app gets light icons; a white one (Lightbox) on a dark app dark icons', async () => {
    const off = forceBars('dark');
    await show(<SystemBars />, 'light');
    expect(style()).toBe('light');
    expect(mockLight.at(-1)).toBe(false);
    act(() => off());
    expect(style()).toBe('dark');
    expect(mockLight.at(-1)).toBe(true);

    await show(
      <>
        <SystemBars />
        <ForcedSystemBars surface="light" />
      </>,
      'dark',
    );
    expect(style()).toBe('dark');
    expect(mockLight.at(-1)).toBe(true);
  });

  it('a refused call is only warned about (the bars keep their last look, the app goes on)', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockNative.failBars = true;
    mockNative.failNight = true;
    function Night(): null {
      useAppNightMode('dark');
      return null;
    }
    await show(
      <>
        <SystemBars />
        <Night />
      </>,
      'dark',
    );
    await act(async () => {});
    expect(warn).toHaveBeenCalledWith('[system-bars] set failed', expect.any(Error));
    expect(warn).toHaveBeenCalledWith('[system-bars] night mode failed', expect.any(Error));
    warn.mockRestore();
  });

  it('unmounting stops the 300 ms re-apply and the app-state listener', async () => {
    await show(<SystemBars />, 'dark');
    const sub = jest.mocked(AppState.addEventListener).mock.results.at(-1)!.value as { remove: jest.Mock };
    act(() => root.unmount());
    root = createRoot();
    act(() => jest.advanceTimersByTime(1000));
    expect(mockLight).toEqual([false]);
    expect(sub.remove).toHaveBeenCalledTimes(1);
  });
});

it('systemBars.tsx:34 true (iOS): only <StatusBar> and the window colour; no native call, no listener', async () => {
  Platform.OS = 'ios';
  await show(<SystemBars />, 'dark');
  act(() => jest.advanceTimersByTime(300));
  expect(style()).toBe('light');
  expect(mockLight).toEqual([]);
  expect(AppState.addEventListener).not.toHaveBeenCalled();
  expect(mockBg).toEqual([THEMES.dark.colors.bg]);
});
