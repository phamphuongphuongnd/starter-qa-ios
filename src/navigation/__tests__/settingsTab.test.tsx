/**
 * Settings as the last tab with the real router, root stack, tab bar and the Settings screen: how it opens, what Back
 * does, the second tap, its sub-pages above the tabs, and the way back to onboarding after "Delete all data".
 */
import { router } from 'expo-router';
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import { navigationRef } from 'expo-router/build/global-state/navigationRef';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { ScrollView, Text } from 'react-native';
import { createRoot, type TestInstance } from 'test-renderer';

import { act, endTest } from '@/navigation/testing/liveAct';
import { ThemeProvider } from '@/theme';

jest.mock('expo-sqlite', () => ({ addDatabaseChangeListener: () => ({ remove() {} }) }));
jest.mock('@/db/client', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { makeTestDb } = require('@/db/testing/testDb') as typeof import('@/db/testing/testDb');
  return { db: makeTestDb() };
});
jest.mock('@/db/services/native/expoFiles', () => ({ expoFileStore: { uri: (p: string) => `file:///doc/${p}` }, expoImageTools: {} }));
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n).fill(171) }));
jest.mock('expo-localization', () => ({ getLocales: () => [{ regionCode: 'US' }] }));
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.0', nativeBuildVersion: '7' }));
const mockWin = { width: 390, height: 844, scale: 2, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => ({ ...mockWin }) }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
require('expo-router/build/testing-library/mocks');

/* eslint-disable import/first -- after the mocks */
import { db } from '@/db/client';
import { updateSettings } from '@/db/repos/settings';
import { markTablesChanged } from '@/db/useLive';
import { routes } from '@/routes';

import TabsLayout from '../../../app/(tabs)/_layout';
import Settings from '../../../app/(tabs)/settings';
import Onboarding from '../../../app/onboarding';
import { resetPushGuard } from '../push';
import { RootStack } from '../RootStack';
/* eslint-enable import/first */

const SUB = ['backup', 'about', 'delete-all'];
const REST = ['note/new', 'note/[id]', ...SUB.map((s) => `settings/${s}`)];
const stub = (label: string) =>
  function Stub() {
    return <Text>{`stub ${label}`}</Text>;
  };

let root: ReturnType<typeof createRoot>;
const settle = async () => {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 20)));
};
const go = async (fn: () => unknown) => {
  resetPushGuard();
  await act(async () => void fn());
  await settle();
};
async function mount(url = '/', onboarded = true) {
  process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
  updateSettings(db, { onboarded });
  const context = getMockContext({
    // As app/_layout.tsx: the tabs are under every other screen, also when a link opens one.
    _layout: {
      unstable_settings: { anchor: '(tabs)' },
      default: () => (
        <ThemeProvider>
          <RootStack />
        </ThemeProvider>
      ),
    },
    '(tabs)/_layout': TabsLayout,
    '(tabs)/index': stub('index'),
    '(tabs)/settings': Settings,
    onboarding: Onboarding,
    ...Object.fromEntries(REST.map((n) => [n, stub(n)])),
  });
  root = createRoot();
  await act(async () => root.render(<ExpoRoot context={context} location={url} />));
  await settle();
}
type Seen = { name: string; state?: { index: number; routes: Seen[] } };
const routesOf = (): Seen[] => {
  const s = navigationRef.current!.getRootState() as unknown as { routes: Seen[] };
  return s.routes.at(-1)!.state?.routes ?? s.routes;
};
const stack = () => routesOf().map((r) => r.name);
const tab = () => {
  const s = routesOf()[0]!.state!;
  return s.routes[s.index]!.name;
};
const all = (id: string) => root.container.queryAll((n) => n.props.testID === id && typeof n.type === 'string');
const tap = (id: string) =>
  go(() => {
    const n: TestInstance = all(id).at(-1)!;
    const at = n.props.onClick ? n : n.queryAll((c) => typeof c.props.onClick === 'function')[0]!;
    at.props.onClick({ stopPropagation() {} });
  });
const label = (text: string) => root.container.queryAll((n) => n.props.accessibilityLabel === text && typeof n.type === 'string');

beforeEach(() => Object.assign(mockWin, { width: 390, height: 844, fontScale: 1 }));
afterEach(async () => {
  await endTest();
  await act(async () => root.unmount());
});

it.each([
  ['phone', 390],
  ['tablet with the rail', 1024],
])('%s: the Settings tab opens Settings, a tab page without a back arrow', async (_, width) => {
  mockWin.width = width;
  await mount();
  expect(tab()).toBe('index');
  await tap('tab-settings');
  expect([stack(), tab()]).toEqual([['(tabs)'], 'settings']);
  expect(all('tab-settings')[0]!.props.accessibilityState.selected).toBe(true);
  expect(all('row-backup')).not.toHaveLength(0);
  expect(all('nav-back')).toHaveLength(0);
  expect(label('Back')).toHaveLength(0);
});

it('Back from Settings goes to Home, like from every other tab', async () => {
  for (const name of ['settings']) {
    await mount();
    await tap(`tab-${name}`);
    expect(tab()).toBe(name);
    await go(() => router.back());
    expect([name, stack(), tab()]).toEqual([name, ['(tabs)'], 'index']);
    await act(async () => root.unmount());
  }
  await mount();
});

it('a link to /settings opens the tab: cold start, and from another tab', async () => {
  await mount('/settings');
  expect([stack(), tab()]).toEqual([['(tabs)'], 'settings']);
  await act(async () => root.unmount());
  await mount('/');
  await go(() => router.push(routes.settings()));
  expect([stack(), tab()]).toEqual([['(tabs)'], 'settings']);
});

it('sub-pages open above the tabs; Back returns to Settings', async () => {
  await mount();
  await tap('tab-settings');
  for (const [row, name] of [['row-backup', 'backup'], ['row-about', 'about'], ['row-delete-all', 'delete-all']] as const) {
    await tap(row);
    expect(stack()).toEqual(['(tabs)', `settings/${name}`]);
    await go(() => router.back());
    expect([stack(), tab()]).toEqual([['(tabs)'], 'settings']);
  }
});

it('a link to a sub-page has the tabs under it', async () => {
  await mount('/settings/backup');
  expect(stack()).toEqual(['(tabs)', 'settings/backup']);
  await go(() => router.back());
  expect(stack()).toEqual(['(tabs)']);
});

it('a second tap on the open tab scrolls to the top; the first tap and other tabs do not', async () => {
  const { scrollTo } = (ScrollView as unknown as { prototype: { scrollTo: jest.Mock } }).prototype;
  scrollTo.mockClear();
  await mount();
  await tap('tab-settings');
  expect(scrollTo).not.toHaveBeenCalled();
  await tap('tab-settings');
  expect(scrollTo.mock.calls).toEqual([[{ y: 0, animated: true }]]);
  await tap('tab-index');
  await tap('tab-index'); // the stub Home has no list
  expect(scrollTo).toHaveBeenCalledTimes(1);
});

it('Delete all data: the gate closes over Settings → onboarding, then the tabs start at Home', async () => {
  await mount();
  await tap('tab-settings');
  await tap('row-delete-all');
  await go(() => {
    updateSettings(db, { onboarded: false });
    markTablesChanged(['settings']);
  });
  expect(stack()).toEqual(['onboarding']);
  await tap('onboarding-skip'); // Skip marks it seen as Get started does
  await go(() => markTablesChanged(['settings']));
  expect([stack(), tab()]).toEqual([['(tabs)'], 'index']);
});
