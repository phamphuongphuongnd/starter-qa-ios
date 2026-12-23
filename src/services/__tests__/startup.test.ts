/** Start-up housekeeping: the weekly backup runs at a cold start when due (STARTER B-07 = A008 B-76), never throws. */
import { runStartupHousekeeping } from '../startup';

const mockCalls: string[] = [];
const mockAuto = { fail: false };
jest.mock('@/backup/native', () => ({ documentNames: async () => [], expoBackupFiles: {} }));
jest.mock('@/backup/startRecovery', () => ({ recoverOnStart: async () => void mockCalls.push('recover') }));
jest.mock('@/db', () => ({ db: {} }));
jest.mock('@/db/services/housekeeping', () => ({ cleanUpOnStart: () => void mockCalls.push('cleanUp') }));
jest.mock('@/db/services/native/expoFiles', () => ({ expoFileStore: {} }));
jest.mock('@/backup/backgroundTask', () => ({ registerBackupTask: async () => void mockCalls.push('register') }));
jest.mock('@/backup', () => ({
  backupActions: {
    runAutoIfDue: async () => {
      mockCalls.push('weekly');
      if (mockAuto.fail) throw new Error('folder gone');
      return 'done';
    },
  },
}));
jest.mock('@/features/settings/cacheNative', () => ({ dropLeftPicks: () => void mockCalls.push('dropPicks') }));
jest.mock('@/perf/marks', () => ({ perfMark: () => {} }));


beforeEach(() => {
  mockCalls.length = 0;
  mockAuto.fail = false;
});

it('cold start: recovery, clean-up, the task registered, THEN a due weekly backup runs (B-07)', async () => {
  await runStartupHousekeeping();
  expect(mockCalls).toEqual(['recover', 'cleanUp', 'dropPicks', 'register', 'weekly']);
});

it('a failing weekly run never breaks the start', async () => {
  mockAuto.fail = true;
  await expect(runStartupHousekeeping()).resolves.toBeUndefined();
  expect(mockCalls.at(-1)).toBe('weekly');
});
