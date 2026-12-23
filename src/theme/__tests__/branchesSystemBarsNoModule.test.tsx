/**
 * systemBars.tsx:34 `!native` true: an Android build without the local module `modules/system-bars` (Expo Go, a copy of the
 * starter that dropped it). The status bar and window colour still follow the theme; nothing native is called.
 */
import { act } from 'react';
import { AppState, Platform } from 'react-native';
import { createRoot } from 'test-renderer';

jest.mock('expo', () => ({ requireOptionalNativeModule: () => null }));
jest.mock('expo-router', () => ({ useFocusEffect: () => {} }));
jest.mock('expo-status-bar', () => ({ StatusBar: (p: { style: string }) => require('react').createElement('StatusBar', p) })); // eslint-disable-line @typescript-eslint/no-require-imports
jest.mock('expo-system-ui', () => ({ setBackgroundColorAsync: async () => {} }));

/* eslint-disable import/first -- after the mocks */
import { ThemeProvider } from '../ThemeProvider';
import { SystemBars, useAppNightMode } from '../systemBars';
/* eslint-enable import/first */

it('Android without the module: <StatusBar> follows the theme, no listener, no night mode, no crash', () => {
  const os = Platform.OS;
  Platform.OS = 'android';
  jest.mocked(AppState.addEventListener).mockClear();
  function Night(): null {
    useAppNightMode('dark');
    return null;
  }
  const root = createRoot();
  try {
    act(() =>
      root.render(
        <ThemeProvider mode="dark">
          <SystemBars />
          <Night />
        </ThemeProvider>,
      ),
    );
    expect(root.container.queryAll((n) => n.type === 'StatusBar')[0]?.props.style).toBe('light');
    expect(AppState.addEventListener).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    Platform.OS = os;
  }
});
