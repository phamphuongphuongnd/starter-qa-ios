/**
 * B-21: app/_layout.tsx when the database cannot be opened at start. A full phone gets its own message ("Your phone is
 * full", nothing is lost) with Try again; any other failure keeps the general database message. Try again runs the
 * migrations again and, once they pass, the app opens. Never the crash screen ("Something went wrong").
 */
import { act } from 'react';
import { createRoot, type TestInstance } from 'test-renderer';

const mockMigrate = jest.fn<Promise<void>, []>();
jest.mock('@/db', () => ({ ensureMigrated: () => mockMigrate() }));
let mockFree = 5_000_000_000;
jest.mock('@/db/services/native/expoFiles', () => ({ expoFileStore: { freeBytes: () => mockFree } }));
jest.mock('@/services/startup', () => ({ runStartupRecovery: jest.fn(async () => {}), runStartupHousekeeping: jest.fn(async () => {}) }));
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories cannot use imports */
jest.mock('@/navigation/RootStack', () => ({ RootStack: () => require('react').createElement(require('react-native').Text, null, 'APP OPEN') }));
jest.mock('@/navigation/tabPreload', () => ({ noteTouch: () => {} }));
jest.mock('@/lock/LockGate', () => ({ LockGate: ({ children }: { children: unknown }) => children }));
jest.mock('@/theme/preference', () => ({ useStoredThemeMode: () => 'system' }));
jest.mock('@/ui/AppRoot', () => ({
  AppRoot: ({ children }: { children: unknown }) => require('react').createElement(require('@/theme').ThemeProvider, null, children),
}));
/* eslint-enable @typescript-eslint/no-require-imports */
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }),
}));
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: ({ children }: { children: unknown }) => children }));
jest.mock('@/theme', () => ({ ...jest.requireActual('@/theme'), keepSplash: () => {} }));

// eslint-disable-next-line import/first
import RootLayout from '../../app/_layout';

const FULL = new Error('Call to function NativeDatabase.execSync has been rejected. → Caused by: Error code 13: database or disk is full');

function walk(node: TestInstance | string, visit: (n: TestInstance | string) => void): void {
  visit(node);
  if (typeof node !== 'string') node.children.forEach((c) => walk(c, visit));
}

async function show() {
  const root = createRoot();
  await act(async () => root.render(<RootLayout />));
  for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 10)));
  const texts = () => {
    const out: string[] = [];
    walk(root.container, (n) => typeof n === 'string' && out.push(n));
    return out.join('|');
  };
  const press = (label: string) =>
    act(async () => {
      let hit: (() => void) | undefined;
      walk(root.container, (n) => {
        if (typeof n !== 'string' && n.props.accessibilityLabel === label && typeof n.props.onClick === 'function') hit = () => n.props.onClick({ stopPropagation() {} });
        if (!hit && typeof n !== 'string' && typeof n.props.onClick === 'function' && n.children.some((c) => typeof c !== 'string' && JSON.stringify(c.props?.children ?? '').includes(label))) hit = () => n.props.onClick({ stopPropagation() {} });
      });
      expect([label, hit]).toEqual([label, expect.any(Function)]);
      hit!();
      for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 10));
    });
  return { root, texts, press };
}

beforeEach(() => {
  mockMigrate.mockReset();
  mockFree = 5_000_000_000;
});

it('phone full at start: "Your phone is full" + Try again (not the crash screen); Try again with room → the app', async () => {
  mockMigrate.mockRejectedValueOnce(FULL).mockResolvedValueOnce(undefined);
  const { texts, press } = await show();
  expect(texts()).toContain('Your phone is full');
  expect(texts()).toContain('Nothing is lost');
  expect(texts()).not.toContain('Something went wrong');
  expect(texts()).not.toContain('APP OPEN');
  await press('Try again');
  expect(mockMigrate).toHaveBeenCalledTimes(2);
  expect(texts()).toContain('APP OPEN');
});

it('still full on Try again: the same message again, Try again still there', async () => {
  mockMigrate.mockRejectedValueOnce(FULL).mockRejectedValueOnce(FULL);
  const { texts, press } = await show();
  await press('Try again');
  expect(mockMigrate).toHaveBeenCalledTimes(2);
  expect(texts()).toContain('Your phone is full');
  expect(texts()).toContain('Try again');
});

it('any other database failure keeps the general message', async () => {
  mockMigrate.mockRejectedValueOnce(new Error('file is not a database'));
  const { texts } = await show();
  expect(texts()).toContain("Starter couldn't open its data");
  expect(texts()).not.toContain('Your phone is full');
});

it('the database opens: the app, no message', async () => {
  mockMigrate.mockResolvedValueOnce(undefined);
  const { texts } = await show();
  expect(texts()).toContain('APP OPEN');
  expect(texts()).not.toMatch(/Your phone is full|couldn't open its data/);
});

it('a failed open that does not say "full" (expo-sqlite: "Could not open database …") on a phone with < 200 MB free → the full message', async () => {
  mockFree = 60 * 1024 * 1024;
  mockMigrate.mockRejectedValueOnce(new Error('Could not open database starter.db.')).mockResolvedValueOnce(undefined);
  const { texts, press } = await show();
  expect(texts()).toContain('Your phone is full');
  mockFree = 4_000_000_000;
  await press('Try again');
  expect(texts()).toContain('APP OPEN');
});
