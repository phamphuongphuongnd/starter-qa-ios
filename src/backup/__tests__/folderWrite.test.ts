/** @jest-environment node */
/**
 * "Save to a folder" through the real native.ts, over an in-memory expo-file-system: a backup never deletes or overwrites
 * anything in the folder the user picked, and a copy that fails removes only the file it made.
 */
import { freeName } from '../folderName';
import { pickBackupFolder } from '../native';
import { memSource } from '../testing/fakes';

interface Doc {
  name: string;
  uri: string;
  data: number[];
}
type Kind = 'phone' | 'drive' | 'ios';
const mockBox: { kind: Kind; docs: Doc[]; seq: number; fail: '' | 'list' | 'create' | 'open' | 'write' | 'close'; log: string[] } = { kind: 'phone', docs: [], seq: 0, fail: '', log: [] };

jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-crypto', () => ({ getRandomBytes: () => new Uint8Array(8) }));
jest.mock('../shareNative', () => ({}));
jest.mock('expo-file-system', () => {
  const ROOT = {
    phone: 'content://com.android.externalstorage.documents/tree/primary%3ABackups/document/primary%3ABackups',
    drive: 'content://com.google.android.apps.docs.storage/tree/acc%3D6%3Bdoc%3D1/document/acc%3D6%3Bdoc%3D1',
    ios: 'file:///private/iCloud/Backups',
  };
  const failing = (at: string) => {
    if (mockBox.fail === at) throw new Error(`${at} failed`);
  };
  class File {
    uri: string;
    constructor(at: string) {
      this.uri = at;
    }
    get doc() {
      return mockBox.docs.find((d) => d.uri === this.uri);
    }
    /** Like expo: the last part of the decoded uri — a document id on Drive, never the shown name. */
    get name() {
      return decodeURIComponent(this.uri).split('/').pop()!;
    }
    delete() {
      mockBox.log.push(`delete ${this.doc?.name}`);
      mockBox.docs = mockBox.docs.filter((d) => d.uri !== this.uri);
    }
    open() {
      failing('open');
      const doc = this.doc!;
      let pieces = 0;
      return {
        async writeBytes(b: Uint8Array) {
          if (++pieces === 2) failing('write');
          doc.data.push(...b);
        },
        close() {
          mockBox.log.push(`close ${doc.name}`);
          failing('close');
        },
      };
    }
  }
  class Directory {
    static async pickDirectoryAsync() {
      return new Directory(`${ROOT[mockBox.kind]}/`);
    }
    uri: string;
    constructor(at: string) {
      this.uri = at;
    }
    list() {
      failing('list');
      return mockBox.docs.map((d) => new File(d.uri));
    }
    info() {
      failing('list');
      return { exists: true, files: mockBox.docs.map((d) => d.name) };
    }
    createFile(name: string) {
      failing('create');
      if (mockBox.kind === 'ios' && mockBox.docs.some((d) => d.name.toLowerCase() === name.toLowerCase())) throw new Error('file already exists');
      return new File(mockAdd(name, []));
    }
  }
  return { File, Directory, FileMode: { WriteOnly: 'w' }, Paths: {} };
});

function mockAdd(name: string, data: number[]): string {
  const n = ++mockBox.seq;
  const uri = {
    phone: `content://com.android.externalstorage.documents/tree/primary%3ABackups/document/primary%3ABackups%2F${encodeURIComponent(name)}`,
    drive: `content://com.google.android.apps.docs.storage/tree/acc%3D6%3Bdoc%3D1/document/acc%3D6%3Bdoc%3D${100 + n}`,
    ios: `file:///private/iCloud/Backups/${encodeURIComponent(name)}`,
  }[mockBox.kind];
  mockBox.docs.push({ name, uri, data: [...data] });
  return uri;
}

const NAME = 'ChibiSketch-2026-12-08.chibibackup';
const SECOND = 'ChibiSketch-2026-12-08 (2).chibibackup';
const THIRD = 'ChibiSketch-2026-12-08 (3).chibibackup';
const folderNow = () => Object.fromEntries(mockBox.docs.map((d) => [d.name, d.data]));
/** A source giving one byte per read, so a copy takes several pieces. */
const bytewise = (...data: number[]) => {
  const src = memSource(new Uint8Array(data));
  const { read } = src;
  src.read = () => read(1);
  return src;
};
const backUp = async (...data: number[]) => (await pickBackupFolder())!.write(NAME, bytewise(...data));

beforeEach(() => Object.assign(mockBox, { kind: 'phone', docs: [], seq: 0, fail: '', log: [] }));

describe.each(['phone', 'drive', 'ios'] as const)('back up into the same folder on the same day (%s)', (kind) => {
  beforeEach(() => void (mockBox.kind = kind));

  it('the second and third backup get their own name; the first stays', async () => {
    expect(await backUp(1, 1, 1)).toBe(NAME);
    expect(await backUp(2, 2)).toBe(SECOND);
    expect(await backUp(3)).toBe(THIRD);
    expect(folderNow()).toEqual({ [NAME]: [1, 1, 1], [SECOND]: [2, 2], [THIRD]: [3] });
    expect(mockBox.log.filter((l) => l.startsWith('delete'))).toEqual([]);
  });

  it('a name in other letters counts as taken; other files are left alone', async () => {
    mockAdd('CHIBISKETCH-2026-12-08.ChibiBackup', [9]);
    mockAdd('holiday.jpg', [8]);
    expect(await backUp(1)).toBe(SECOND);
    expect(folderNow()).toEqual({ 'CHIBISKETCH-2026-12-08.ChibiBackup': [9], 'holiday.jpg': [8], [SECOND]: [1] });
  });

  it.each(['list', 'create', 'open', 'write', 'close'] as const)('%s fails: not saved, only the new file goes, the earlier backup stays', async (at) => {
    await backUp(1, 1, 1);
    mockBox.log = [];
    mockBox.fail = at;
    const src = bytewise(2, 2, 2);
    await expect((await pickBackupFolder())!.write(NAME, src)).rejects.toThrow(`${at} failed`);
    expect(src.closed).toBe(true);
    expect(folderNow()).toEqual({ [NAME]: [1, 1, 1] });
    const made = at === 'open' || at === 'write' || at === 'close';
    expect(mockBox.log.filter((l) => l.startsWith('delete'))).toEqual(made ? [`delete ${SECOND}`] : []);
    // Closed before it is deleted: some providers refuse to delete an open file.
    if (at === 'write') expect(mockBox.log).toEqual([`close ${SECOND}`, `delete ${SECOND}`]);
    // And the next try works.
    mockBox.fail = '';
    expect(await backUp(4)).toBe(SECOND);
  });
});

it('freeName: the first free "(n)" before the extension, letters and accents compared loosely', () => {
  expect(freeName('a.bak', [])).toBe('a.bak');
  expect(freeName('a.bak', ['b.bak', 'a.bak.txt'])).toBe('a.bak');
  expect(freeName('a.bak', ['A.BAK'])).toBe('a (2).bak');
  expect(freeName('a.bak', ['a.bak', 'a (3).bak'])).toBe('a (2).bak');
  expect(freeName('a.bak', ['a.bak', 'A (2).bak', 'a (3).bak'])).toBe('a (4).bak');
  expect(freeName('v1.2.bak', ['v1.2.bak'])).toBe('v1.2 (2).bak');
  expect(freeName('noext', ['noext'])).toBe('noext (2)');
  expect(freeName('.bak', ['.bak'])).toBe('.bak (2)');
  expect(freeName('\u00e9.bak', ['e\u0301.bak'])).toBe('\u00e9 (2).bak');
});
