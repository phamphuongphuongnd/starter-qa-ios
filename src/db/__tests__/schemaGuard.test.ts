import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

jest.mock('../client', () => ({ expoDb: {}, sqlite: {} }));
jest.mock('drizzle-orm/expo-sqlite/migrator', () => ({ migrate: jest.fn() }));
jest.mock('../../../drizzle/migrations', () => ({ __esModule: true, default: {} }));

// eslint-disable-next-line import/first
import { assertSchema, REQUIRED_TABLES } from '../migrate';

const conn = (names: string[]) => ({
  getAllSync: <T,>() => names.map((name) => ({ name })) as unknown as T[],
});

describe('schema guard after migrations (a wrong bundle shipped another app’s SQL, A008 2026-11-27)', () => {
  it('passes when the app tables exist', () => {
    expect(() => assertSchema(conn(['__drizzle_migrations', ...REQUIRED_TABLES]) as never)).not.toThrow();
  });

  it('migrations.js lists every bundled .sql file of drizzle/', () => {
    const dir = join(__dirname, '../../../drizzle');
    const listed = readFileSync(join(dir, 'migrations.js'), 'utf8');
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql'))) expect(listed).toContain(`'./${f}'`);
  });
});
