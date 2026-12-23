/**
 * preference.ts:11 both arms — Settings › Appearance read from the database. Before the database is open (`ready` false)
 * the app follows the phone ('system'), whatever is stored; once open, the stored choice; a change re-themes at once.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('expo-sqlite', () => require('@/features/settings/testing/mocks').expoSqlite());
jest.mock('@/db/client', () => require('@/features/settings/testing/mocks').dbClient());
/* eslint-enable @typescript-eslint/no-require-imports */

/* eslint-disable import/first -- after the mocks */
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { db } from '@/db';
import { updateSettings } from '@/db/repos/settings';

import { setThemeMode, useStoredThemeMode } from '../preference';
/* eslint-enable import/first */

let seen: string[] = [];
function Probe({ ready }: { ready: boolean }) {
  seen.push(useStoredThemeMode(ready));
  return null;
}
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

let root: Root;
beforeEach(() => {
  seen = [];
  updateSettings(db, { themeMode: 'dark' });
  root = createRoot();
});
afterEach(() => act(() => root.unmount()));

it('preference.ts:11 false: database not open yet → "system" (the stored Dark is not read)', async () => {
  await act(async () => root.render(<Probe ready={false} />));
  expect(seen.at(-1)).toBe('system');
});

it('preference.ts:11 true: once open → the stored choice; setThemeMode re-renders with the new one', async () => {
  await act(async () => root.render(<Probe ready={false} />));
  await act(async () => root.render(<Probe ready />));
  expect(seen.at(-1)).toBe('dark');
  act(() => setThemeMode('light'));
  await settle();
  expect(seen.at(-1)).toBe('light');
});
