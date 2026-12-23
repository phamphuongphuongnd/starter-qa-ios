/** Copies of picked backups left by a kill (65 MB each on the emulator, 2026-12-16). */
import { dropLeftPicks } from '../cacheNative';

const mockEntries: { name: string; lastModified: number; fails?: boolean }[] = [];
const mockDeleted: string[] = [];

jest.mock('expo-file-system', () => {
  class File {
    name: string;
    lastModified: number;
    fails: boolean;
    constructor(e: { name: string; lastModified: number; fails?: boolean }) {
      this.name = e.name;
      this.lastModified = e.lastModified;
      this.fails = !!e.fails;
    }
    delete() {
      if (this.fails) throw new Error('busy');
      mockDeleted.push(this.name);
    }
  }
  class Directory {
    name: string;
    exists = true;
    constructor(_base: unknown, name: string) {
      this.name = name;
    }
    list() {
      if (this.name !== 'DocumentPicker') throw new Error(`touched ${this.name}`);
      return mockEntries.map((e) => new File(e));
    }
  }
  return { File, Directory, Paths: { cache: {} } };
});

it('old copies go, one just picked stays, one that refuses does not stop the rest', () => {
  const now = 1_000_000;
  mockEntries.push({ name: 'busy', lastModified: 0, fails: true }, { name: 'old', lastModified: now - 60_000 }, { name: 'fresh', lastModified: now - 2_000 });
  expect(dropLeftPicks(now)).toBe(1);
  expect(mockDeleted).toEqual(['old']);
});
