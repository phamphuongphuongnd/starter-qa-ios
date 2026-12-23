/** B-09: Settings › Appearance goes to Android 12+ as the app's night mode (splash), only once the stored choice is known. */
import { act, type ReactElement } from 'react';
import { Platform } from 'react-native';
import { createRoot, type Root } from 'test-renderer';

const mockSent: string[] = [];
jest.mock('expo', () => ({
  requireOptionalNativeModule: () => ({
    setBarsLight: async () => {},
    setAppNightMode: async (mode: string) => void mockSent.push(mode),
  }),
}));
jest.mock('expo-router', () => ({ useFocusEffect: () => {} }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('expo-system-ui', () => ({ setBackgroundColorAsync: async () => {} }));

// eslint-disable-next-line import/first -- after the mocks
import { useAppNightMode } from '../systemBars';

function Probe({ mode }: { mode: 'system' | 'light' | 'dark' | null }): ReactElement | null {
  useAppNightMode(mode);
  return null;
}

const os = Platform.OS;
let root: Root;
beforeEach(() => {
  mockSent.length = 0;
  root = createRoot();
});
afterEach(() => {
  act(() => root.unmount());
  Platform.OS = os;
});

it('Android: nothing before the setting is read; then the setting, again on every change', () => {
  Platform.OS = 'android';
  act(() => root.render(<Probe mode={null} />));
  expect(mockSent).toEqual([]);
  act(() => root.render(<Probe mode="dark" />));
  act(() => root.render(<Probe mode="dark" />));
  act(() => root.render(<Probe mode="system" />));
  act(() => root.render(<Probe mode="light" />));
  expect(mockSent).toEqual(['dark', 'system', 'light']);
});

it('iOS: never (the launch screen follows the phone, no API)', () => {
  Platform.OS = 'ios';
  act(() => root.render(<Probe mode="dark" />));
  expect(mockSent).toEqual([]);
});
