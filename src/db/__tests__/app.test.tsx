/**
 * The live hooks the screens use (src/db/app.ts) on a real (in-memory) database: they follow writes and the day changing
 * at midnight while the app stays open.
 */
import { act, type ReactElement } from 'react';
import { createRoot } from 'test-renderer';

jest.mock('expo-sqlite', () => ({ addDatabaseChangeListener: () => ({ remove() {} }) }));
jest.mock('../client', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { makeTestDb } = require('../testing/testDb') as typeof import('../testing/testDb');
  return { db: makeTestDb() };
});
jest.mock('../services/native/expoFiles', () => ({ expoFileStore: {}, expoImageTools: {} }));
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n).fill(171) }));
jest.mock('expo-localization', () => ({ getLocales: () => [{ regionCode: 'US' }] }));

// eslint-disable-next-line import/first
import { appDeps, useNote, useNotes, useSettings, useToday } from '../app';
// eslint-disable-next-line import/first
import { insertNote, updateNoteRow } from '../repos/notes';
// eslint-disable-next-line import/first
import { updateSettings } from '../repos/settings';
// eslint-disable-next-line import/first
import { markTablesChanged } from '../useLive';

const DAY = 86_400_000;

/** What the database listener does on the phone, then the coalesced refresh. */
const written = (...tables: string[]) =>
  act(async () => {
    markTablesChanged(tables);
    await jest.advanceTimersByTimeAsync(50);
  });

async function mount(el: ReactElement) {
  const root = createRoot();
  await act(async () => root.render(el));
  return () => act(async () => root.unmount());
}

beforeEach(() => jest.useFakeTimers({ now: new Date(2026, 11, 15, 23, 59, 0) }));
afterEach(() => jest.useRealTimers());

it('the phone’s instances: random token, region', () => {
  expect([appDeps.token(), appDeps.region()]).toEqual(['abababab', 'US']);
});

it('midnight with the app open: "today" moves on by itself; a clock set back follows too', async () => {
  const seen = { day: '' };
  function Home() {
    seen.day = useToday();
    return null;
  }
  const unmount = await mount(<Home />);
  expect(seen.day).toBe('2026-12-15');
  await act(async () => void (await jest.advanceTimersByTimeAsync(2 * 60_000)));
  expect(seen.day).toBe('2026-12-16');
  // The clock set back (or a flight west): back to that day.
  jest.setSystemTime(Date.now() - DAY);
  await act(async () => void (await jest.advanceTimersByTimeAsync(60_000)));
  expect(seen.day).toBe('2026-12-15');
  await unmount();
});

it('notes, one note and the settings follow writes; a write to another table re-reads nothing', async () => {
  const seen = { titles: [] as string[], one: null as string | null, theme: '', renders: 0 };
  function Screen() {
    seen.renders++;
    seen.titles = useNotes().map((n) => n.title);
    seen.one = useNote(1)?.title ?? null;
    seen.theme = useSettings().themeMode;
    return null;
  }
  const unmount = await mount(<Screen />);
  expect(seen).toMatchObject({ titles: [], one: null, theme: 'system' });

  const at = new Date().toISOString();
  insertNote(appDeps.db, { title: 'A', body: '', amountCents: null, date: '2026-12-15', photoPath: null, createdAt: at, updatedAt: at });
  insertNote(appDeps.db, { title: 'B', body: '', amountCents: null, date: '2026-12-14', photoPath: null, createdAt: at, updatedAt: at });
  await written('notes');
  expect(seen).toMatchObject({ titles: ['A', 'B'], one: 'A' });

  updateNoteRow(appDeps.db, 1, { title: 'A2' });
  updateSettings(appDeps.db, { themeMode: 'dark' });
  await written('notes', 'settings');
  expect(seen).toMatchObject({ titles: ['A2', 'B'], one: 'A2', theme: 'dark' });

  const before = seen.renders;
  await written('some_other_table');
  expect(seen.renders).toBe(before);
  await unmount();
});
