/** @jest-environment node */
/**
 * White-box branches of the phone glue under src/db/services/native: dirs.ts (whole-folder listing / size) and expoFiles.ts
 * (FileStore, the adopt-into-files operations, thumbnails), over an in-memory expo-file-system 58
 * (../testing/expoFsFake.ts) and a scripted expo-image-manipulator. Each test names the branch (file:line, which side).
 */
import { bytesUnder, filesUnder } from '../native/dirs';
import { adoptIntoFiles, expoFileStore, expoImageTools } from '../native/expoFiles';
import { CACHE, docUri, fsState, putDir, putFile, resetFs } from '../testing/expoFsFake';

const mockImages = { fail: '' as '' | 'render' | 'save', saved: [] as unknown[], released: [] as string[] };

jest.mock('expo-file-system', () => jest.requireActual('../testing/expoFsFake').expoFsModule);
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { PNG: 'png', JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: (uri: string, size: unknown) => ({
      async renderAsync() {
        if (mockImages.fail === 'render') throw new Error('cannot decode');
        return {
          async saveAsync(options: { format: string }) {
            if (mockImages.fail === 'save') throw new Error('disk full');
            mockImages.saved.push({ uri, size, options });
            const fs = jest.requireActual('../testing/expoFsFake');
            return { uri: fs.putFile(`${fs.CACHE}/ImageManipulator/out.${options.format}`, [7, 7]) };
          },
          release: () => mockImages.released.push('ref'),
        };
      },
      release: () => mockImages.released.push('ctx'),
    }),
  },
}));

const bytesOf = (uri: string) => [...(fsState.files.get(uri) ?? [])];

beforeEach(() => {
  resetFs();
  Object.assign(mockImages, { fail: '', saved: [], released: [] });
});

describe('dirs.ts', () => {
  it('dirs.ts:24 folder missing (true): []; dirs.ts:34 missing (false of exists): 0', () => {
    expect(filesUnder('photos')).toEqual([]);
    expect(bytesUnder('photos')).toBe(0);
  });

  it('dirs.ts:13 sub-folders (true: walked) and files (false: listed), names decoded; dirs.ts:34 there (true, size known): bytes', () => {
    putDir(docUri('photos'));
    putDir(docUri('photos/2026'));
    putFile(docUri('photos/a.jpg'), [1]);
    putFile(docUri('photos/2026/b%20c.jpg'), [1, 2]);
    expect(filesUnder('photos').sort()).toEqual(['photos/2026/b c.jpg', 'photos/a.jpg']);
    expect(bytesUnder('photos')).toBe(3);
  });

  it('dirs.ts:34 the phone cannot tell the size (?? 0): 0; dirs.ts:36 the folder cannot be read (catch): 0', () => {
    putDir(docUri('photos'));
    fsState.unknownSize = true;
    expect(bytesUnder('photos')).toBe(0);
    fsState.unknownSize = false;
    fsState.failing.add('dir.size');
    expect(bytesUnder('photos')).toBe(0);
  });

  it('filesUnder: a folder that cannot be read throws (a backup must fail, not come out without pictures)', () => {
    putDir(docUri('photos'));
    fsState.failing.add('dir.list');
    expect(() => filesUnder('photos')).toThrow('dir.list failed');
  });
});

describe('expoFiles.ts adopt operations (copy into incoming/, then rename into place)', () => {
  it('expoFiles.ts:19 incoming/ (parent: true) and a top-level target (false); the original stays until the returned function', async () => {
    const from = putFile(`${CACHE}/Camera/p.jpg`, [1, 2]);
    const dropOriginal = await adoptIntoFiles(from, 'p.jpg');
    expect(bytesOf(docUri('p.jpg'))).toEqual([1, 2]);
    expect(fsState.files.has(docUri('incoming/p.jpg.part'))).toBe(false);
    expect(fsState.log.filter((l) => l.startsWith('create'))).toEqual(['create /incoming {"idempotent":true,"intermediates":true}']);
    expect(fsState.files.has(from)).toBe(true);
    dropOriginal();
    expect(fsState.files.has(from)).toBe(false);
  });

  it('expoFiles.ts:44 deleteUri when the original is already gone (false): nothing to do', async () => {
    const from = putFile(`${CACHE}/Camera/p.jpg`, [1]);
    const dropOriginal = await expoFileStore.importFile(from, 'photos/p.jpg');
    fsState.files.delete(from);
    fsState.log = [];
    dropOriginal();
    expect(fsState.log).toEqual([]);
    expect(expoFileStore.uri('photos/p.jpg')).toBe(docUri('photos/p.jpg'));
  });

  it('expoFiles.ts:37 rename fails with the part there (true): the part is deleted, nothing at the target', async () => {
    const from = putFile(`${CACHE}/p.jpg`, [1]);
    fsState.failing.add('file.move');
    await expect(adoptIntoFiles(from, 'photos/p.jpg')).rejects.toThrow('file.move failed');
    expect(fsState.files.has(docUri('incoming/p.jpg.part'))).toBe(false);
    expect(fsState.files.has(docUri('photos/p.jpg'))).toBe(false);
    expect(fsState.files.has(from)).toBe(true);
  });

  it('expoFiles.ts:37 copy fails, no part (false); :39 deletePath itself fails (catch): the copy error is what comes out', async () => {
    const from = putFile(`${CACHE}/p.jpg`, [1]);
    fsState.failing.add('file.copy');
    await expect(adoptIntoFiles(from, 'photos/p.jpg')).rejects.toThrow('file.copy failed');
    expect(fsState.log.some((l) => l.startsWith('delete'))).toBe(false);
    fsState.failing.add('file.exists');
    await expect(adoptIntoFiles(from, 'photos/p.jpg')).rejects.toThrow('file.copy failed');
  });
});

describe('expoFileStore', () => {
  it('exists: true / false; the phone throws (catch): false', () => {
    putFile(docUri('a.txt'));
    expect(expoFileStore.exists('a.txt')).toBe(true);
    expect(expoFileStore.exists('b.txt')).toBe(false);
    fsState.failing.add('file.exists');
    expect(expoFileStore.exists('a.txt')).toBe(false);
  });

  it('expoFiles.ts:62 missing (false): 0; there (true, size known): bytes; size unknown (?? 0): 0; throws (catch): 0', () => {
    expect(expoFileStore.size('a.txt')).toBe(0);
    putFile(docUri('a.txt'), [1, 2, 3]);
    expect(expoFileStore.size('a.txt')).toBe(3);
    fsState.unknownSize = true;
    expect(expoFileStore.size('a.txt')).toBe(0);
    fsState.failing.add('file.size');
    expect(expoFileStore.size('a.txt')).toBe(0);
  });

  it('list: the files; unreadable folder (catch): []; dirSize: bytes', () => {
    putDir(docUri('photos'));
    putFile(docUri('photos/a.jpg'), [1, 2]);
    expect(expoFileStore.list('photos')).toEqual(['photos/a.jpg']);
    expect(expoFileStore.dirSize('photos')).toBe(2);
    fsState.failing.add('dir.list');
    expect(expoFileStore.list('photos')).toEqual([]);
  });

  it('expoFiles.ts:79 there (true): the text; missing (false): null; unreadable (catch): null; writeText writes', () => {
    expect(expoFileStore.readText('journal.json')).toBeNull();
    expoFileStore.writeText('journal.json', '{"a":1}');
    expect(expoFileStore.readText('journal.json')).toBe('{"a":1}');
    fsState.failing.add('file.read');
    expect(expoFileStore.readText('journal.json')).toBeNull();
  });

  it('writeText: a full phone throws (the caller must know)', () => {
    fsState.failing.add('file.write');
    expect(() => expoFileStore.writeText('mark', 'x')).toThrow('file.write failed');
  });

  it('expoFiles.ts:88 deleteFile there (true) / missing (false) / throws (catch): never throws', () => {
    putFile(docUri('a.txt'));
    expoFileStore.deleteFile('a.txt');
    expect(fsState.files.has(docUri('a.txt'))).toBe(false);
    fsState.log = [];
    expoFileStore.deleteFile('a.txt');
    expect(fsState.log).toEqual([]);
    fsState.failing.add('file.exists');
    expect(() => expoFileStore.deleteFile('a.txt')).not.toThrow();
  });

  it('expoFiles.ts:96 deleteDir there (true) / missing (false) / throws (catch): never throws', () => {
    putDir(docUri('photos'));
    putFile(docUri('photos/a.jpg'));
    expoFileStore.deleteDir('photos');
    expect(fsState.files.size).toBe(0);
    fsState.log = [];
    expoFileStore.deleteDir('photos');
    expect(fsState.log).toEqual([]);
    fsState.failing.add('dir.exists');
    expect(() => expoFileStore.deleteDir('photos')).not.toThrow();
  });

  it('freeBytes: the phone free space', () => {
    fsState.free = 77;
    expect(expoFileStore.freeBytes()).toBe(77);
  });
});

describe('expoImageTools.makeThumb', () => {
  it('expoFiles.ts:113 a .png target (true): PNG kept (transparency, B-03); the manipulator output adopted and dropped', async () => {
    putFile(docUri('photos/n.png'), [1]);
    expect(await expoImageTools.makeThumb('photos/n.png', 'photos/n.thumb.PNG', 512)).toBe(true);
    expect(mockImages.saved).toEqual([{ uri: docUri('photos/n.png'), size: { maxWidth: 512, maxHeight: 512 }, options: { format: 'png' } }]);
    expect(bytesOf(docUri('photos/n.thumb.PNG'))).toEqual([7, 7]);
    expect(fsState.files.has(`${CACHE}/ImageManipulator/out.png`)).toBe(false);
    expect(mockImages.released).toEqual(['ref', 'ctx']);
  });

  it('expoFiles.ts:113 a .jpg target (false): JPEG at 0.8', async () => {
    expect(await expoImageTools.makeThumb('photos/n.jpg', 'photos/n.thumb.jpg', 256)).toBe(true);
    expect(mockImages.saved[0]).toMatchObject({ options: { compress: 0.8, format: 'jpeg' } });
  });

  it.each(['render', 'save'] as const)('the manipulator fails at %s (catch): false (the grid shows the photo itself)', async (at) => {
    mockImages.fail = at;
    expect(await expoImageTools.makeThumb('photos/n.jpg', 'photos/n.thumb.jpg', 256)).toBe(false);
    expect(fsState.files.has(docUri('photos/n.thumb.jpg'))).toBe(false);
  });
});
