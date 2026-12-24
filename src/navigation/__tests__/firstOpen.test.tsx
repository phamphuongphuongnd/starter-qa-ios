/**
 * Leaving onboarding on a fresh install with the REAL gate, onboarding screen and settings write: "Get started" must land
 * on Home. The gate learns the flag from a live query a moment after the write; navigating at once was redirected back to
 * onboarding and the user was stuck (A003 emulator 2A, 2026-12-15; the starter's first draft had it again).
 */
import { Stack } from 'expo-router';
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { act } from 'react';
import { Text } from 'react-native';
import { createRoot, type TestInstance } from 'test-renderer';

import { ThemeProvider } from '@/theme';

jest.mock('expo-sqlite', () => ({ addDatabaseChangeListener: () => ({ remove: () => {} }) }));
jest.mock('@/db', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const live = require('../../db/useLive');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return { db: require('../../db/testing/testDb').makeTestDb(), useLive: live.useLive, markTablesChanged: live.markTablesChanged };
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
require('expo-router/build/testing-library/mocks');

/* eslint-disable import/first -- after the mocks */
import { db, markTablesChanged } from '@/db';
import { getSetting } from '@/db/repos/settings';

import Onboarding from '../../../app/onboarding';
import { RootStack } from '../RootStack';
/* eslint-enable import/first */

const REST = ['note/new', 'note/[id]', 'settings/backup', 'settings/about', 'settings/delete-all', 'dev/index', 'dev/ui'];
const stub = (label: string) =>
  function Stub() {
    return <Text>{label}</Text>;
  };

function walk(node: TestInstance | string, visit: (n: TestInstance | string) => void): void {
  visit(node);
  if (typeof node !== 'string') node.children.forEach((c) => walk(c, visit));
}

it('fresh install: Next, Next, Get started → Home, and onboarding is gone', async () => {
  process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
  const context = getMockContext({
    _layout: () => (
      <ThemeProvider>
        <RootStack />
      </ThemeProvider>
    ),
    '(tabs)/_layout': () => <Stack screenOptions={{ headerShown: false }} />,
    '(tabs)/index': stub('Home tab'),
    onboarding: Onboarding,
    ...Object.fromEntries(REST.map((r) => [r, stub(`route ${r}`)])),
  });
  const root = createRoot();
  const settle = async () => {
    for (let i = 0; i < 8; i++) await act(async () => new Promise((r) => setTimeout(r, 20)));
  };
  const texts = () => {
    const out: string[] = [];
    walk(root.container, (n) => typeof n === 'string' && out.push(n));
    return out.join('|');
  };
  await act(async () => root.render(<ExpoRoot context={context} location="/" />));
  await settle();
  expect(texts()).toContain('Everything stays on this phone');

  const tap = (testID: string) =>
    act(async () => {
      let press: (() => void) | undefined;
      walk(root.container, (n) => {
        if (typeof n !== 'string' && n.props.testID === testID && typeof n.props.onClick === 'function') press = () => n.props.onClick({ stopPropagation() {} });
      });
      expect([testID, press]).toEqual([testID, expect.any(Function)]);
      press!();
    });
  // The phone's pager tells where a slide landed; Next takes no tap while one is on its way (STARTER B-OB2).
  const landed = (page: number) =>
    act(async () => {
      let pager: TestInstance | undefined;
      let width = 0;
      walk(root.container, (n) => {
        if (typeof n === 'string') return;
        if (n.props.testID === 'onboarding-pager' && typeof n.props.onScroll === 'function') pager = n;
        if (n.props.testID === 'onboarding-page-notes' && !width) width = [n.props.style].flat(9).reduce((w, s) => s?.width ?? w, 0);
      });
      pager!.props.onScroll({ nativeEvent: { contentOffset: { x: page * width, y: 0 } } });
    });
  await tap('onboarding-next');
  await landed(1);
  await tap('onboarding-next');
  await landed(2);
  await tap('get-started');
  await tap('get-started'); // a second fast tap changes nothing
  // expo-sqlite's change event on the phone.
  markTablesChanged(['settings']);
  await settle();
  expect(getSetting(db, 'onboarded')).toBe(true);
  expect(texts()).toContain('Home tab');
  expect(texts()).not.toContain('Get started');
  await act(async () => root.unmount());
});
