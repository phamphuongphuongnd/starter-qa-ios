/**
 * White-box, src/db/app.ts: the region when the phone reports no locale, `useToday` on each app-state change, and
 * `useNote(null)` (a new note: no query).
 */
import { act } from 'react';
import { AppState } from 'react-native';
import { createRoot } from 'test-renderer';

jest.mock('expo-sqlite', () => ({ addDatabaseChangeListener: () => ({ remove() {} }) }));
jest.mock('../client', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { makeTestDb } = require('../testing/testDb') as typeof import('../testing/testDb');
  return { db: makeTestDb() };
});
jest.mock('../services/native/expoFiles', () => ({ expoFileStore: {}, expoImageTools: {} }));
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
const mockLocales: { list: { regionCode: string | null }[] } = { list: [] };
jest.mock('expo-localization', () => ({ getLocales: () => mockLocales.list }));

// eslint-disable-next-line import/first
import { appDeps, useNote, useToday } from '../app';
// eslint-disable-next-line import/first
import { insertNote } from '../repos/notes';

afterEach(() => jest.useRealTimers());

it('region L30 `?? null`: no locale, or one without a region → null; a region → it', () => {
  mockLocales.list = [];
  expect(appDeps.region()).toBeNull();
  mockLocales.list = [{ regionCode: null }];
  expect(appDeps.region()).toBeNull();
  mockLocales.list = [{ regionCode: 'VN' }];
  expect(appDeps.region()).toBe('VN');
});

it('useToday L40 both: going to the background reads nothing; coming back ("active") re-reads the day', async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 15, 23, 59, 50) });
  let onChange: ((s: string) => void) | undefined;
  const remove = jest.fn();
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_t, cb) => {
    onChange = cb as (s: string) => void;
    return { remove } as never;
  });
  const seen = { day: '' };
  function Home() {
    seen.day = useToday();
    return null;
  }
  const root = createRoot();
  await act(async () => root.render(<Home />));
  expect(seen.day).toBe('2026-12-15');
  jest.setSystemTime(new Date(2026, 11, 16, 8, 0, 0)); // the phone slept through midnight, no timer fired yet
  await act(async () => onChange!('background'));
  expect(seen.day).toBe('2026-12-15');
  await act(async () => onChange!('active'));
  expect(seen.day).toBe('2026-12-16');
  await act(async () => root.unmount());
  expect(remove).toHaveBeenCalledTimes(1);
  spy.mockRestore();
});

it('useNote L62 both: null → null without a query; an id → that note', async () => {
  const at = '2026-12-15T10:00:00.000Z';
  const id = insertNote(appDeps.db, { title: 'N', body: '', amountCents: null, date: '2026-12-15', photoPath: null, createdAt: at, updatedAt: at });
  const seen: { none?: unknown; one?: string | null } = {};
  function Screen() {
    seen.none = useNote(null);
    seen.one = useNote(id)?.title ?? null;
    return null;
  }
  const root = createRoot();
  await act(async () => root.render(<Screen />));
  expect(seen).toEqual({ none: null, one: 'N' });
  await act(async () => root.unmount());
});
