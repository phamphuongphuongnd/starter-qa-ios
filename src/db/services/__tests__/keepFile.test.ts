/** B-21: Android emptied the cache of the running app on a full phone; the photo behind "Save" was gone for good. */
import { cleanUpOnStart } from '../housekeeping';
import { fileThere, keepUntilSaved } from '../native/keepFile';
import { makeTestDeps } from '../testing/fakes';

type MockPart = string | { uri: string };
/** The phone's files: uri → bytes. */
const mockDisk = { files: new Map<string, number>(), dirs: [] as string[], broken: false };

jest.mock('expo-file-system', () => {
  const join = (p: MockPart[]) => p.map((x) => (typeof x === 'string' ? x : x.uri).replace(/\/$/, '')).join('/');
  return {
    Paths: { document: { uri: 'file:///doc/' } },
    Directory: class {
      uri: string;
      constructor(...p: MockPart[]) {
        this.uri = `${join(p)}/`;
      }
      create() {
        mockDisk.dirs.push(this.uri);
      }
    },
    File: class {
      uri: string;
      constructor(...p: MockPart[]) {
        this.uri = join(p);
      }
      get exists() {
        if (mockDisk.broken) throw new Error('not allowed');
        return mockDisk.files.has(this.uri);
      }
      get size() {
        return mockDisk.files.get(this.uri) ?? null;
      }
      async move(to: { uri: string }) {
        const size = mockDisk.files.get(this.uri);
        if (size === undefined || !mockDisk.dirs.length) throw new Error('ENOENT');
        mockDisk.files.delete(this.uri);
        mockDisk.files.set(to.uri, size);
        this.uri = to.uri; // as the real one
      }
    },
  };
});

const androidEmptiesTheCache = () => [...mockDisk.files.keys()].filter((u) => u.startsWith('file:///cache/')).forEach((u) => mockDisk.files.delete(u));

beforeEach(() => {
  mockDisk.files.clear();
  mockDisk.dirs = [];
  mockDisk.broken = false;
});

it('a new photo leaves the cache: emptying it takes nothing', async () => {
  mockDisk.files.set('file:///cache/camera/p1.jpg', 900);
  const uri = await keepUntilSaved('file:///cache/camera/p1.jpg');
  expect(uri).toBe('file:///doc/incoming/p1.jpg');
  expect([...mockDisk.files]).toEqual([[uri, 900]]); // moved, not copied: a full phone has no room for two
  androidEmptiesTheCache();
  expect(fileThere(uri)).toBe(true);
});

it('the clean-up ~2 s after the app opens leaves it alone, and still takes what an earlier run left', async () => {
  mockDisk.files.set('file:///cache/camera/p2.jpg', 900);
  await keepUntilSaved('file:///cache/camera/p2.jpg');
  const deps = makeTestDeps();
  for (const p of ['incoming/p2.jpg', 'incoming/before.jpg']) deps.files.files.set(p, new Uint8Array(3));
  cleanUpOnStart(deps);
  expect([...deps.files.files.keys()]).toEqual(['incoming/p2.jpg']);
});

it('cannot be moved: the photo is used where it is', async () => {
  expect(await keepUntilSaved('file:///cache/camera/p3.jpg')).toBe('file:///cache/camera/p3.jpg');
});

it('missing or empty = nothing to save; one that cannot be asked counts as there', () => {
  mockDisk.files.set('file:///doc/incoming/empty.jpg', 0);
  mockDisk.files.set('file:///doc/incoming/full.jpg', 5);
  expect(['missing', 'empty', 'full'].map((n) => fileThere(`file:///doc/incoming/${n}.jpg`))).toEqual([false, false, true]);
  mockDisk.broken = true;
  expect(fileThere('file:///doc/incoming/missing.jpg')).toBe(true);
});
