/** Every tab: a second tap on the open tab goes back to the top, the first tap and a tap on another tab do not. Real router, tab bar and screens. */
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { act } from 'react';
import { createRoot } from 'test-renderer';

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
jest.mock('expo-image', () => ({ Image: () => null }));
/** Scrolls to the top, of a list or a page. */
const mockTop = jest.fn();
jest.mock('@shopify/flash-list', () => {
  const { useImperativeHandle } = jest.requireActual('react');
  return {
    FlashList: ({ ref, ListHeaderComponent }: { ref?: never; ListHeaderComponent?: React.ReactNode }) => {
      useImperativeHandle(ref, () => ({ scrollToOffset: ({ offset, animated }: { offset: number; animated: boolean }) => animated && mockTop(offset) }));
      return ListHeaderComponent ?? null;
    },
  };
});
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => ({ width: 390, height: 844, scale: 2, fontScale: 1 }) }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
require('expo-router/build/testing-library/mocks');

/* eslint-disable import/first -- after the mocks */
import { ScrollView } from 'react-native';

import { db } from '@/db/client';
import { insertNote } from '@/db/repos/notes';
import { updateSettings } from '@/db/repos/settings';

import TabsLayout from '../../../app/(tabs)/_layout';
import Home from '../../../app/(tabs)/index';
import Settings from '../../../app/(tabs)/settings';
/* eslint-enable import/first */

let root: ReturnType<typeof createRoot> | undefined;
const settle = async () => {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 25)));
};
const tap = async (name: string) => {
  const tab = root!.container.queryAll((n) => n.props.testID === `tab-${name}` && typeof n.props.onClick === 'function')[0]!;
  await act(async () => tab.props.onClick({ stopPropagation() {} }));
  await settle();
};

it('every tab: a second tap on the open tab scrolls it to the top', async () => {
  (ScrollView as unknown as { prototype: { scrollTo: (o: { y: number }) => void } }).prototype.scrollTo = ({ y }) => mockTop(y);
  process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
  updateSettings(db, { onboarded: true });
  insertNote(db, { title: 'A', body: '', amountCents: null, date: '2026-12-01', photoPath: null, createdAt: 'x', updatedAt: 'x' }); // an empty Home has nothing to scroll
  const context = getMockContext({
    _layout: () => (
      <ThemeProvider>
        <TabsLayout />
      </ThemeProvider>
    ),
    index: Home,
    settings: Settings,
  });
  root = createRoot();
  await act(async () => root!.render(<ExpoRoot context={context} location="/" />));
  await settle();
  for (const name of ['settings', 'index']) {
    mockTop.mockClear();
    await tap(name);
    expect([name, mockTop.mock.calls]).toEqual([name, []]);
    await tap(name);
    expect([name, mockTop.mock.calls]).toEqual([name, [[0]]]);
  }
  await act(async () => root!.unmount());
});
