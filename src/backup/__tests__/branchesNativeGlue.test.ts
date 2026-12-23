/** @jest-environment node */
/**
 * White-box branches of the two thin native files of backup: shareNative.ts (share sheet wiring) and backgroundTask.ts
 * (weekly backup task: expo-background-task + expo-task-manager + the run-on-return fallback). Both run at the top of a
 * module, so each test loads a fresh copy (jest.isolateModules) under the platform / module state it names.
 */
const mockRn = { OS: 'android', isPad: false, listeners: [] as ((s: string) => void)[] };
const mockMods: { ios: { share?: jest.Mock } | null } = { ios: null };
const mockSharing = { isAvailableAsync: jest.fn(), shareAsync: jest.fn() };
const mockTask = {
  defined: false,
  defineTask: jest.fn(),
  isTaskRegisteredAsync: jest.fn(),
  getStatusAsync: jest.fn(),
  registerTaskAsync: jest.fn(),
};
const mockRun = jest.fn();
const mockMigrate = jest.fn();

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockRn.OS;
    },
    get isPad() {
      return mockRn.isPad;
    },
  },
  AppState: {
    addEventListener: (_: string, l: (s: string) => void) => {
      mockRn.listeners.push(l);
      return { remove: () => void (mockRn.listeners = mockRn.listeners.filter((x) => x !== l)) };
    },
  },
}));
jest.mock('../../../modules/ios-files', () => ({
  get IosFiles() {
    return mockMods.ios;
  },
}));
jest.mock('expo-sharing', () => ({
  isAvailableAsync: (...a: unknown[]) => mockSharing.isAvailableAsync(...a),
  shareAsync: (...a: unknown[]) => mockSharing.shareAsync(...a),
}));
jest.mock('expo-task-manager', () => ({
  isTaskDefined: () => mockTask.defined,
  defineTask: (...a: unknown[]) => mockTask.defineTask(...a),
  isTaskRegisteredAsync: (...a: unknown[]) => mockTask.isTaskRegisteredAsync(...a),
}));
jest.mock('expo-background-task', () => ({
  BackgroundTaskStatus: { Restricted: 1, Available: 2 },
  BackgroundTaskResult: { Success: 1, Failed: 2 },
  getStatusAsync: (...a: unknown[]) => mockTask.getStatusAsync(...a),
  registerTaskAsync: (...a: unknown[]) => mockTask.registerTaskAsync(...a),
}));
jest.mock('@/db/migrate', () => ({ ensureMigrated: () => mockMigrate() }));
jest.mock('../index', () => ({ backupActions: { runAutoIfDue: () => mockRun() } }));

type ShareMod = typeof import('../shareNative');
type TaskMod = typeof import('../backgroundTask');
const load = <T extends object>(path: string): T => {
  let mod: T | undefined;
  jest.isolateModules(() => {
    mod = jest.requireActual<T>(path);
  });
  return mod!;
};

beforeEach(() => {
  Object.assign(mockRn, { OS: 'android', isPad: false, listeners: [] });
  mockMods.ios = null;
  jest.clearAllMocks();
  mockSharing.isAvailableAsync.mockResolvedValue(true);
  mockSharing.shareAsync.mockResolvedValue(undefined);
  mockTask.defined = false;
  mockTask.getStatusAsync.mockResolvedValue(2);
  mockTask.isTaskRegisteredAsync.mockResolvedValue(false);
  mockTask.registerTaskAsync.mockResolvedValue(undefined);
  mockRun.mockResolvedValue('not_due');
  mockMigrate.mockResolvedValue(undefined);
});

describe('shareNative.shareFile', () => {
  const OPTS = { mimeType: 'application/octet-stream', dialogTitle: 'Backup' };

  it('shareNative.ts:14 Android (left of && false) / :15 no module (false): expo-sharing with the type kept', async () => {
    const { shareFile } = load<ShareMod>('../shareNative');
    expect(await shareFile('file:///b', OPTS)).toBe(true);
    expect(mockSharing.shareAsync).toHaveBeenCalledWith('file:///b', OPTS);
  });

  it('shareNative.ts:14 iPad (both true) / :15 module has share (true): the anchored native sheet, called on the module', async () => {
    Object.assign(mockRn, { OS: 'ios', isPad: true });
    const share = jest.fn(async function (this: unknown) {
      expect(this).toBe(mockMods.ios);
    });
    mockMods.ios = { share };
    const { shareFile } = load<ShareMod>('../shareNative');
    expect(await shareFile('file:///b', OPTS)).toBe(true);
    expect(share).toHaveBeenCalledWith('file:///b');
    expect(mockSharing.shareAsync).not.toHaveBeenCalled();
  });

  it('shareNative.ts:14 iPhone (right of && false) / :15 module without share (an older build): expo-sharing, no type declared', async () => {
    Object.assign(mockRn, { OS: 'ios', isPad: false });
    mockMods.ios = {};
    const { shareFile } = load<ShareMod>('../shareNative');
    expect(await shareFile('file:///b', OPTS)).toBe(true);
    expect(mockSharing.shareAsync).toHaveBeenCalledWith('file:///b', { ...OPTS, mimeType: undefined, UTI: undefined });
  });

  it('iPad without the native share: expo-sharing; sharing unavailable: false, nothing shown', async () => {
    Object.assign(mockRn, { OS: 'ios', isPad: true });
    mockSharing.isAvailableAsync.mockResolvedValue(false);
    const { shareFile } = load<ShareMod>('../shareNative');
    expect(await shareFile('file:///b', OPTS)).toBe(false);
    expect(mockSharing.shareAsync).not.toHaveBeenCalled();
  });
});

describe('backgroundTask', () => {
  it('backgroundTask.ts:22 not defined yet (true): the task is defined once at load', () => {
    load<TaskMod>('../backgroundTask');
    expect(mockTask.defineTask).toHaveBeenCalledTimes(1);
    expect(mockTask.defineTask.mock.calls[0][0]).toBe('starter-weekly-backup');
  });

  it('backgroundTask.ts:22 already defined (false, a second bundle load): not defined again', () => {
    mockTask.defined = true;
    load<TaskMod>('../backgroundTask');
    expect(mockTask.defineTask).not.toHaveBeenCalled();
  });

  it('the task body: migrates then runs the weekly backup → Success; any failure → Failed', async () => {
    load<TaskMod>('../backgroundTask');
    const body = mockTask.defineTask.mock.calls[0][1] as () => Promise<number>;
    expect(await body()).toBe(1);
    expect(mockMigrate).toHaveBeenCalled();
    expect(mockRun).toHaveBeenCalled();
    mockRun.mockRejectedValueOnce(new Error('folder_gone'));
    expect(await body()).toBe(2);
    mockMigrate.mockRejectedValueOnce(new Error('db'));
    expect(await body()).toBe(2);
  });

  it('backgroundTask.ts:43 available (false) / :44 not registered (false): registered every 12 h; the fallback subscribed once', async () => {
    const { registerBackupTask, BACKUP_TASK } = load<TaskMod>('../backgroundTask');
    await registerBackupTask();
    await registerBackupTask();
    expect(mockTask.registerTaskAsync).toHaveBeenCalledWith(BACKUP_TASK, { minimumInterval: 720 });
    expect(mockRn.listeners).toHaveLength(1);
    mockRn.listeners[0]!('active');
    expect(mockRun).toHaveBeenCalledTimes(1);
  });

  it('backgroundTask.ts:43 not available (true, e.g. Background App Refresh off): nothing registered', async () => {
    mockTask.getStatusAsync.mockResolvedValue(1);
    const { registerBackupTask } = load<TaskMod>('../backgroundTask');
    await registerBackupTask();
    expect(mockTask.isTaskRegisteredAsync).not.toHaveBeenCalled();
    expect(mockTask.registerTaskAsync).not.toHaveBeenCalled();
    expect(mockRn.listeners).toHaveLength(1);
  });

  it('backgroundTask.ts:44 already registered (true): not registered again', async () => {
    mockTask.isTaskRegisteredAsync.mockResolvedValue(true);
    const { registerBackupTask } = load<TaskMod>('../backgroundTask');
    await registerBackupTask();
    expect(mockTask.registerTaskAsync).not.toHaveBeenCalled();
  });

  it('backgroundTask.ts:46 the module throws (catch): resolves — the weekly backup still runs on return to the app', async () => {
    mockTask.getStatusAsync.mockRejectedValue(new Error('not linked'));
    const { registerBackupTask } = load<TaskMod>('../backgroundTask');
    await expect(registerBackupTask()).resolves.toBeUndefined();
    expect(mockRn.listeners).toHaveLength(1);
  });
});
