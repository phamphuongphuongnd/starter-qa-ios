/**
 * First-open gate of the real root stack (RootStack) with stub screens: a fresh install never lands on a dev / QA
 * route or a blank page, and an unknown link before onboarding opens onboarding (A002 df41b5a: endless "dev/qa3c" redirect
 * loop).
 */
import { Stack } from 'expo-router';
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { act } from 'react';
import { Text } from 'react-native';
import { createRoot, type TestInstance } from 'test-renderer';

import { forceBars, ThemeProvider } from '@/theme';

const mockState = { onboarded: false, dev: false };
jest.mock('../useOnboarded', () => ({ useOnboarded: () => mockState.onboarded }));
jest.mock('../devRoutes', () => ({
  get DEV_ROUTES() {
    return mockState.dev;
  },
}));

// expo-router's own test mocks (gesture handler, reanimated, expo-linking) — without its testing-library entry, which
// needs @testing-library/react-native (not a dependency).
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('expo-router/build/testing-library/mocks');

/* eslint-disable import/first -- after the mocks */
import NotFound from '../../../app/+not-found';
import { RootStack } from '../RootStack';
/* eslint-enable import/first */

const stub = (label: string) =>
  function Stub() {
    return <Text>{label}</Text>;
  };
const ROUTES = ['note/new', 'note/[id]', 'settings/backup', 'settings/about', 'settings/delete-all', 'settings/export', 'dev/index', 'dev/ui'];

function textsOf(node: TestInstance | string, out: string[] = []): string[] {
  if (typeof node === 'string') out.push(node);
  else node.children.forEach((c) => textsOf(c, out));
  return out;
}

let shown = '';
let barStyles: unknown[] = [];
async function open(url: string, { onboarded, dev, theme }: { onboarded: boolean; dev: boolean; theme?: 'light' | 'dark' }) {
  mockState.onboarded = onboarded;
  mockState.dev = dev;
  process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
  const context = getMockContext(
    {
      _layout: () => (
        <ThemeProvider mode={theme}>
          <RootStack />
        </ThemeProvider>
      ),
      '(tabs)/_layout': () => <Stack screenOptions={{ headerShown: false }} />,
      '(tabs)/index': stub('Home tab'),
      '(tabs)/settings': stub('Settings tab'),
      onboarding: stub('Onboarding'),
      '+not-found': NotFound,
      ...Object.fromEntries(ROUTES.filter((r) => dev || !r.startsWith('dev/')).map((r) => [r, stub(`route ${r}`)])),
    },
  );
  const root = createRoot();
  await act(async () => {
    root.render(<ExpoRoot context={context} location={url} />);
  });
  // Redirects settle over a few frames.
  for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 10)));
  shown = textsOf(root.container).join('|');
  barStyles = root.container.queryAll((n) => 'statusBarStyle' in n.props).map((n) => n.props.statusBarStyle);
  await act(async () => root.unmount());
}
const screenText = () => shown;

describe('fresh install (not onboarded)', () => {
  it.each(['/', '/note/new', '/note/3', '/settings', '/settings/backup', '/dev', '/nope'])('store build: %s → Onboarding', async (url) => {
    await open(url, { onboarded: false, dev: false });
    expect(screenText()).toContain('Onboarding');
    expect(screenText()).not.toMatch(/route dev\//);
  });

  it('dev / QA build: the route list opens before onboarding, home is still Onboarding', async () => {
    await open('/dev', { onboarded: false, dev: true });
    expect(screenText()).toContain('route dev/index');
    await open('/', { onboarded: false, dev: true });
    expect(screenText()).toContain('Onboarding');
  });
});

describe('store bundle: the files of app/dev are not there (metro.dev-code.js)', () => {
  it.each(['/', '/dev', '/dev/other'])('%s → onboarding first, Home after, no router warning', async (url) => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await open(url, { onboarded: false, dev: false });
      expect(screenText()).toContain('Onboarding');
      await open(url, { onboarded: true, dev: false });
      expect(screenText()).toContain('Home tab');
      expect(warn.mock.calls.filter(([m]) => /Layout children/.test(String(m)))).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe('onboarded', () => {
  it.each(['/', '/nope', '/home'])('%s → Home', async (url) => {
    await open(url, { onboarded: true, dev: false });
    expect(screenText()).toContain('Home tab');
  });

  it('store build: dev routes are closed → Home', async () => {
    await open('/dev', { onboarded: true, dev: false });
    expect(screenText()).toContain('Home tab');
  });

  it.each([
    ['/note/3', 'note/[id]'],
    ['/note/new', 'note/new'],
    ['/settings/backup', 'settings/backup'],
    ['/settings/delete-all', 'settings/delete-all'],
    ['/settings/export', 'settings/export'],
  ])('%s opens its screen', async (url, name) => {
    await open(url, { onboarded: true, dev: false });
    expect(screenText()).toContain(`route ${name}`);
  });
});

describe('iOS status bar (the native screen decides it, not <StatusBar>)', () => {
  it.each([
    ['dark', 'light'],
    ['light', 'dark'],
  ] as const)('a %s surface gets %s text on the screen', async (surface, style) => {
    const off = forceBars(surface);
    try {
      await open('/note/3', { onboarded: true, dev: false });
      expect(screenText()).toContain('route note/[id]');
      expect(barStyles).toContain(style);
    } finally {
      off();
    }
  });

  it.each([
    ['dark', 'light'],
    ['light', 'dark'],
  ] as const)('nothing forced: the APP theme %s gets %s text, whatever the phone (B-16: Dark app on a light phone drew a black clock)', async (theme, style) => {
    await open('/', { onboarded: true, dev: false, theme });
    expect(barStyles.filter(Boolean)).toEqual(expect.arrayContaining([style]));
    expect(barStyles.filter(Boolean)).not.toContain(style === 'light' ? 'dark' : 'light');
  });
});

describe('Android status bar (theme/systemBars.tsx draws it, not the screens)', () => {
  it('RootStack.tsx:34 false: no screen sets statusBarStyle, even with a forced surface', async () => {
    const { Platform } = jest.requireActual<typeof import('react-native')>('react-native');
    const os = Platform.OS;
    Platform.OS = 'android';
    const off = forceBars('dark');
    try {
      await open('/note/3', { onboarded: true, dev: false, theme: 'dark' });
      expect(screenText()).toContain('route note/[id]');
      expect(barStyles.length).toBeGreaterThan(0);
      expect(barStyles.filter(Boolean)).toEqual([]);
    } finally {
      off();
      Platform.OS = os;
    }
  });
});
