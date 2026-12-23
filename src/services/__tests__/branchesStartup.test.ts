/**
 * startup.ts:19 default `beforeScreens` = true: app/_layout.tsx calls `runStartupRecovery()` before any screen reads, so an
 * interrupted "Delete everything" or restore is finished / rolled back before Home can show half of it.
 */
const mockRecover: unknown[][] = [];
jest.mock('@/backup/native', () => ({ documentNames: async () => [], expoBackupFiles: { kind: 'backupFiles' } }));
jest.mock('@/backup/startRecovery', () => ({ recoverOnStart: async (...a: unknown[]) => void mockRecover.push(a) }));
jest.mock('@/db', () => ({ db: { kind: 'db' } }));
jest.mock('@/db/services/housekeeping', () => ({ cleanUpOnStart: () => {} }));
jest.mock('@/db/services/native/expoFiles', () => ({ expoFileStore: { kind: 'files' } }));
jest.mock('@/backup/backgroundTask', () => ({ registerBackupTask: async () => {} }));
jest.mock('@/backup', () => ({ backupActions: { runAutoIfDue: async () => 'done' } }));
jest.mock('@/features/settings/cacheNative', () => ({ dropLeftPicks: () => 0 }));
jest.mock('@/perf/marks', () => ({ perfMark: () => {} }));

/* eslint-disable import/first -- after the mocks */
import { documentNames } from '@/backup/native';

import { runStartupHousekeeping, runStartupRecovery } from '../startup';
/* eslint-enable import/first */

beforeEach(() => void (mockRecover.length = 0));

it('startup.ts:19 default: the first call (root layout) runs the recovery as "before screens"', async () => {
  await runStartupRecovery();
  expect(mockRecover).toEqual([[{ db: { kind: 'db' }, files: { kind: 'files' }, backupFiles: { kind: 'backupFiles' } }, documentNames, true]]);
});

it('after the first screen: housekeeping runs it again as "not before screens"', async () => {
  await runStartupHousekeeping();
  expect(mockRecover.map((a) => a[2])).toEqual([false]);
});
