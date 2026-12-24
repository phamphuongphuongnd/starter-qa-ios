/** @jest-environment node */
/**
 * B-21: on a nearly full phone opening the database throws SQLITE_FULL. It used to happen while src/db/client.ts loaded,
 * so the module itself failed (every later import threw the same error) and the app showed "Something went wrong"
 * until it was killed. Now the connection opens on first use: loading the module never touches the phone, a failed
 * open is closed and tried again on the next use, and ensureMigrated rejects (→ the database error screen) instead of
 * throwing into the caller.
 */
const FULL = new Error('Call to function NativeDatabase.execSync has been rejected. → Caused by: Error code 13: database or disk is full');

type Conn = { execSync: jest.Mock; closeSync: jest.Mock; getFirstSync: jest.Mock; getAllSync: jest.Mock; prepareSync: jest.Mock; label: string };
const opened: Conn[] = [];
let failOpen = 0;
let failPragma = 0;

function makeConn(): Conn {
  const conn: Conn = {
    label: `conn-${opened.length + 1}`,
    execSync: jest.fn((sql: string) => {
      if (sql.startsWith('PRAGMA journal_mode') && failPragma > 0) {
        failPragma--;
        throw FULL;
      }
    }),
    closeSync: jest.fn(),
    getFirstSync: jest.fn(function (this: Conn) {
      return { user_version: 1, self: this };
    }),
    getAllSync: jest.fn(() => [{ name: 'notes' }, { name: 'settings' }]),
    prepareSync: jest.fn(),
  };
  opened.push(conn);
  return conn;
}

const mockOpen = jest.fn(() => {
  if (failOpen > 0) {
    failOpen--;
    throw FULL;
  }
  return makeConn();
});

jest.mock('expo-sqlite', () => ({ openDatabaseSync: (...a: unknown[]) => (mockOpen as (...b: unknown[]) => unknown)(...a) }));
jest.mock('drizzle-orm/expo-sqlite/migrator', () => ({ migrate: jest.fn() }));
jest.mock('../../../drizzle/migrations', () => ({ __esModule: true, default: {} }));
jest.mock('../../../drizzle/meta/_journal.json', () => ({ entries: [{}] }));

beforeEach(() => {
  jest.resetModules();
  mockOpen.mockClear();
  opened.length = 0;
  failOpen = 0;
  failPragma = 0;
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const load = () => require('../client') as typeof import('../client');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const loadMigrate = () => require('../migrate') as typeof import('../migrate');

describe('opening the database (src/db/client.ts)', () => {
  it('loading the module opens nothing (a full phone cannot break the import)', () => {
    failOpen = 5;
    expect(() => load()).not.toThrow();
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it('opens once, on first use, with WAL + foreign keys; methods run on the real connection', () => {
    const { sqlite, openSqlite } = load();
    const row = sqlite.getFirstSync<{ self: Conn }>('PRAGMA user_version');
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(mockOpen).toHaveBeenCalledWith('starter.db', { enableChangeListener: true });
    expect(opened[0]!.execSync).toHaveBeenCalledWith('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    expect(row?.self).toBe(opened[0]); // bound to the connection, not the stand-in
    sqlite.getAllSync('select 1');
    expect(openSqlite()).toBe(opened[0]);
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect((sqlite as unknown as { label: string }).label).toBe('conn-1');
    expect('prepareSync' in sqlite).toBe(true);
  });

  it('SQLITE_FULL while opening: throws at use, the next use tries again', () => {
    failOpen = 1;
    const { sqlite } = load();
    expect(() => sqlite.getFirstSync('PRAGMA user_version')).toThrow(/disk is full/);
    expect(sqlite.getFirstSync('PRAGMA user_version')).toMatchObject({ user_version: 1 });
    expect(mockOpen).toHaveBeenCalledTimes(2);
  });

  it('SQLITE_FULL at the WAL pragma: that connection is closed (no half-open handle kept), the next one is used', () => {
    failPragma = 1;
    const { sqlite } = load();
    expect(() => sqlite.execSync('select 1')).toThrow(/disk is full/);
    expect(opened[0]!.closeSync).toHaveBeenCalledTimes(1);
    sqlite.execSync('select 1');
    expect(opened).toHaveLength(2);
    expect(opened[1]!.execSync).toHaveBeenLastCalledWith('select 1');
  });

  it('a close that also fails does not hide the first error', () => {
    failPragma = 1;
    const conn = makeConn();
    opened.length = 0;
    conn.closeSync.mockImplementation(() => {
      throw new Error('already closed');
    });
    mockOpen.mockImplementationOnce(() => conn);
    const { openSqlite } = load();
    expect(() => openSqlite()).toThrow(/disk is full/);
  });
});

describe('ensureMigrated with a phone too full to open the database', () => {
  it('rejects (never throws), then succeeds on "Try again" once there is room', async () => {
    failOpen = 1;
    const { ensureMigrated } = loadMigrate();
    let first: Promise<void> | undefined;
    expect(() => {
      first = ensureMigrated();
    }).not.toThrow();
    await expect(first).rejects.toThrow(/disk is full/);
    await expect(ensureMigrated()).resolves.toBeUndefined();
    expect(mockOpen).toHaveBeenCalledTimes(2);
  });

  it('the message is recognised as "phone full" (the screen picks its text from it)', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { looksLikeNoSpace } = require('@/backup/format') as typeof import('@/backup/format');
    expect(looksLikeNoSpace(FULL)).toBe(true);
    expect(looksLikeNoSpace(new Error('android.database.sqlite.SQLiteFullException: database or disk is full (code 13 SQLITE_FULL)'))).toBe(true);
    expect(looksLikeNoSpace(new Error('file is not a database'))).toBe(false);
  });
});
