/** `ONBOARDING_ON = false` (README "Onboarding: thay nội dung"): the gate counts as passed — also after "Delete all data". */
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('expo-sqlite', () => require('../../settings/testing/mocks').expoSqlite());
jest.mock('@/db/client', () => require('../../settings/testing/mocks').dbClient());
jest.mock('@/db/services/native/expoFiles', () => require('../../settings/testing/mocks').expoFiles());
jest.mock('expo-crypto', () => require('../../settings/testing/mocks').crypto());
jest.mock('expo-localization', () => require('../../settings/testing/mocks').localization());
jest.mock('@/features/onboarding/pages', () => ({ ONBOARDING_ON: false, ONBOARDING_PAGES: [] }));

/* eslint-disable import/first -- after the mocks */
import { act } from 'react';
import { createRoot } from 'test-renderer';

import { appDeps } from '@/db/app';
import { getSettings } from '@/db/repos/settings';
import { useOnboarded } from '@/navigation/useOnboarded';
/* eslint-enable import/first */

it('switched off: onboarded is true with the flag never written', async () => {
  const { deleteAllRows } = require('@/db/repos/data') as typeof import('@/db/repos/data');
  deleteAllRows(appDeps.db);
  const seen: boolean[] = [];
  function Probe() {
    seen.push(useOnboarded());
    return null;
  }
  const root = createRoot();
  await act(async () => root.render(<Probe />));
  expect(getSettings(appDeps.db).onboarded).toBe(false);
  expect(seen.at(-1)).toBe(true);
  act(() => root.unmount());
});
