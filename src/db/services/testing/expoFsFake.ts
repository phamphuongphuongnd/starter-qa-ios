/**
 * In-memory expo-file-system 58 (File / Directory / Paths / FileMode) for the tests of the phone glue: src/backup/native.ts,
 * src/db/services/native/*.ts. Wire it in with
 *   jest.mock('expo-file-system', () => jest.requireActual('@/db/services/testing/expoFsFake').expoFsModule);
 * and drive it through `fsState`: any operation listed in `failing` throws ("dir.delete", "file.exists", "new Directory"…),
 * `unknownSize` makes every `size` null (the phone could not tell), `free` is the free space, `pick` answers the folder picker.
 * Files live in `fsState.files` by full uri (no trailing slash), folders in `fsState.dirs`.
 */
export const DOC = 'file:///data/user/0/app/files';
export const CACHE = 'file:///data/user/0/app/cache';

export interface FsState {
  files: Map<string, Uint8Array>;
  dirs: Set<string>;
  log: string[];
  free: number;
  failing: Set<string>;
  unknownSize: boolean;
  /** Directory.pickDirectoryAsync. */
  pick: () => Promise<unknown>;
  /** Replaces `info().files` (Drive-like providers: the real names, or undefined when unreadable). */
  infoFiles: ((uri: string) => string[] | undefined) | null;
}

export const fsState: FsState = {
  files: new Map(),
  dirs: new Set(),
  log: [],
  free: 10_000_000_000,
  failing: new Set(),
  unknownSize: false,
  pick: async () => null,
  infoFiles: null,
};

export function resetFs() {
  fsState.files = new Map();
  fsState.dirs = new Set([DOC, CACHE]);
  fsState.log = [];
  fsState.free = 10_000_000_000;
  fsState.failing = new Set();
  fsState.unknownSize = false;
  fsState.pick = async () => null;
  fsState.infoFiles = null;
}
resetFs();

function check(op: string) {
  if (fsState.failing.has(op)) throw new Error(`${op} failed`);
}

const trimEnd = (u: string) => u.replace(/\/+$/, '');
type Part = string | { uri: string };
function join(parts: Part[]): string {
  return parts
    .map((p, i) => {
      const s = typeof p === 'string' ? p : p.uri;
      return i === 0 ? trimEnd(s) : s.replace(/^\/+|\/+$/g, '');
    })
    .filter((s) => s !== '')
    .join('/');
}
const lastPart = (key: string) => decodeURIComponent(trimEnd(key).split('/').pop()!);
const under = (key: string, k: string) => k.startsWith(`${key}/`);
const childOf = (key: string, k: string) => under(key, k) && !k.slice(key.length + 1).includes('/');

/** Relative path under the document folder → its uri. */
export const docUri = (path: string) => `${DOC}/${path}`;
export const putFile = (uri: string, bytes: Uint8Array | number[] = []) => {
  fsState.files.set(uri, Uint8Array.from(bytes));
  return uri;
};
export const putDir = (uri: string) => {
  fsState.dirs.add(trimEnd(uri));
  return uri;
};

class FakeFile {
  uri: string;
  constructor(...parts: Part[]) {
    this.uri = join(parts);
  }
  get name() {
    return lastPart(this.uri);
  }
  get exists() {
    check('file.exists');
    return fsState.files.has(this.uri);
  }
  get size(): number | null {
    check('file.size');
    return fsState.unknownSize ? null : (fsState.files.get(this.uri)?.length ?? 0);
  }
  delete() {
    check('file.delete');
    fsState.log.push(`delete ${this.name}`);
    fsState.files.delete(this.uri);
  }
  create() {
    check('file.create');
    fsState.files.set(this.uri, new Uint8Array());
  }
  open(mode: string) {
    check('file.open');
    const uri = this.uri;
    let at = 0;
    return {
      mode,
      size: fsState.unknownSize ? null : (fsState.files.get(uri)?.length ?? 0),
      async readBytes(max: number) {
        const data = fsState.files.get(uri) ?? new Uint8Array();
        const piece = data.slice(at, at + max);
        at += piece.length;
        return piece;
      },
      async writeBytes(bytes: Uint8Array) {
        check('handle.write');
        const old = fsState.files.get(uri) ?? new Uint8Array();
        const next = new Uint8Array(old.length + bytes.length);
        next.set(old);
        next.set(bytes, old.length);
        fsState.files.set(uri, next);
      },
      close() {
        fsState.log.push(`close ${lastPart(uri)}`);
        check('handle.close');
      },
    };
  }
  textSync() {
    check('file.read');
    return new TextDecoder().decode(fsState.files.get(this.uri));
  }
  writeSync(text: string) {
    check('file.write');
    fsState.files.set(this.uri, new TextEncoder().encode(text));
  }
  async copy(to: FakeFile, options?: unknown) {
    check('file.copy');
    fsState.log.push(`copy ${this.name} → ${to.uri.slice(DOC.length + 1)} ${JSON.stringify(options)}`);
    const data = fsState.files.get(this.uri);
    if (!data) throw new Error('no such file');
    fsState.files.set(to.uri, data);
  }
  async move(to: FakeFile, options?: unknown) {
    check('file.move');
    fsState.log.push(`move ${this.name} → ${to.uri.slice(DOC.length + 1)} ${JSON.stringify(options)}`);
    const data = fsState.files.get(this.uri);
    if (!data) throw new Error('no such file');
    fsState.files.delete(this.uri);
    fsState.files.set(to.uri, data);
  }
}

class FakeDirectory {
  static async pickDirectoryAsync() {
    return fsState.pick();
  }
  uri: string;
  constructor(...parts: Part[]) {
    check('new Directory');
    this.uri = `${join(parts)}/`;
  }
  private get key() {
    return trimEnd(this.uri);
  }
  get name() {
    return lastPart(this.key);
  }
  get exists() {
    check('dir.exists');
    return fsState.dirs.has(this.key);
  }
  get size(): number | null {
    check('dir.size');
    if (fsState.unknownSize) return null;
    let n = 0;
    for (const [k, v] of fsState.files) if (under(this.key, k)) n += v.length;
    return n;
  }
  delete() {
    check('dir.delete');
    fsState.log.push(`delete dir ${this.name}`);
    const key = this.key;
    fsState.dirs.delete(key);
    for (const k of [...fsState.dirs]) if (under(key, k)) fsState.dirs.delete(k);
    for (const k of [...fsState.files.keys()]) if (under(key, k)) fsState.files.delete(k);
  }
  create(options?: { intermediates?: boolean; idempotent?: boolean }) {
    check('dir.create');
    fsState.log.push(`create ${this.key.startsWith(DOC) ? this.key.slice(DOC.length) || '/' : this.key} ${JSON.stringify(options ?? {})}`);
    const parts = this.key.split('/');
    for (let i = 4; i <= parts.length; i++) fsState.dirs.add(parts.slice(0, i).join('/'));
  }
  async move(parent: FakeDirectory) {
    check('dir.move');
    const from = this.key;
    const to = `${trimEnd(parent.uri)}/${this.name}`;
    fsState.log.push(`move dir ${from.slice(DOC.length)} → ${to.slice(DOC.length)}`);
    for (const k of [...fsState.dirs]) {
      if (k !== from && !under(from, k)) continue;
      fsState.dirs.delete(k);
      fsState.dirs.add(to + k.slice(from.length));
    }
    for (const [k, v] of [...fsState.files]) {
      if (!under(from, k)) continue;
      fsState.files.delete(k);
      fsState.files.set(to + k.slice(from.length), v);
    }
  }
  list(): (FakeFile | FakeDirectory)[] {
    check('dir.list');
    const key = this.key;
    return [
      ...[...fsState.dirs].filter((k) => childOf(key, k)).map((k) => new FakeDirectory(k)),
      ...[...fsState.files.keys()].filter((k) => childOf(key, k)).map((k) => new FakeFile(k)),
    ];
  }
  listAsRecords() {
    return this.list().map((e) => ({ isDirectory: e instanceof FakeDirectory, uri: e.uri }));
  }
  info() {
    check('dir.info');
    const files = fsState.infoFiles ? fsState.infoFiles(this.uri) : this.list().map((e) => e.name);
    return { exists: true, files };
  }
  createFile(name: string, mime: string | null) {
    check('dir.createFile');
    fsState.log.push(`createFile ${name} ${mime}`);
    const f = new FakeFile(this, name);
    fsState.files.set(f.uri, new Uint8Array());
    return f;
  }
}

export const expoFsModule = {
  File: FakeFile,
  Directory: FakeDirectory,
  FileMode: { ReadOnly: 'r', WriteOnly: 'w', ReadWrite: 'rw', Append: 'a', Truncate: 't' },
  Paths: {
    get document() {
      return new FakeDirectory(DOC);
    },
    get cache() {
      return new FakeDirectory(CACHE);
    },
    get availableDiskSpace() {
      return fsState.free;
    },
  },
};
