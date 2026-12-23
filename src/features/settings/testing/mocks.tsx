/** Factories for jest.mock in the screen tests (see ./harness). Nothing here imports app code at module level. */
import type { ReactNode } from 'react';

export const win = { width: 360, height: 800, fontScale: 1 };
export const windowDimensions = () => ({ __esModule: true, default: () => ({ width: win.width, height: win.height, scale: 2, fontScale: win.fontScale }) });

export const nav = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  navigate: jest.fn(),
  dismissTo: jest.fn(),
  canGoBack: () => true,
  /** usePreventRemove: blocks leaving while true; `leave()` plays a Back press against it. */
  blocked: false,
  onBlocked: null as null | ((e: { repeat: () => void }) => void),
  left: 0,
  params: {} as Record<string, string>,
  options: {} as Record<string, unknown>,
  leave() {
    if (nav.blocked) nav.onBlocked?.({ repeat: () => void nav.left++ });
    else nav.left++;
  },
  reset() {
    for (const f of [nav.push, nav.replace, nav.back, nav.navigate, nav.dismissTo]) f.mockClear();
    Object.assign(nav, { blocked: false, onBlocked: null, left: 0, params: {}, options: {} });
  },
};

/** One object, like the router's: a tab screen listens on it (useTopOnTabPress). */
const TAB_NAVIGATION = { addListener: () => () => {}, isFocused: () => true };

export function expoRouter() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require('react') as typeof import('react');
  return {
    router: nav,
    useRouter: () => nav,
    useLocalSearchParams: () => nav.params,
    useIsFocused: () => true,
    useNavigation: () => TAB_NAVIGATION,
    useFocusEffect: (f: () => void | (() => void)) => useEffect(f, [f]),
    usePreventRemove: (on: boolean, cb: (e: { repeat: () => void }) => void) => {
      useEffect(() => {
        if (!on) return;
        nav.blocked = true;
        nav.onBlocked = cb;
        return () => {
          nav.blocked = false;
        };
      });
    },
    Stack: {
      Screen: ({ options }: { options?: Record<string, unknown> }) => {
        Object.assign(nav.options, options);
        const right = (options?.headerRight as undefined | (() => ReactNode))?.();
        return right ?? null;
      },
    },
  };
}

export const safeArea = () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }) });
const through = ({ children }: { children: ReactNode }) => children;
export const screens = () => ({ FullWindowOverlay: through });

/** Pans with a testID, newest config: `drag('crop-br', dx, dy)` plays one. */
export const pans: Record<string, { onActivate?: (e: object) => void; onUpdate?: (e: { translationX: number; translationY: number }) => void }> = {};
export const drag = (id: string, translationX: number, translationY: number) => {
  pans[id]!.onActivate?.({});
  pans[id]!.onUpdate?.({ translationX, translationY });
};
export function gestures() {
  const gesture = () => ({});
  return {
    GestureDetector: through,
    GestureHandlerRootView: through,
    usePanGesture: (config: (typeof pans)[string] & { testID?: string }) => {
      if (config.testID) pans[config.testID] = config;
      return {};
    },
    usePinchGesture: gesture,
    useTapGesture: gesture,
    useRotationGesture: gesture,
    useSimultaneousGestures: gesture,
    useExclusiveGestures: gesture,
  };
}
export const haptics = () => ({ selectionAsync: async () => {}, notificationAsync: async () => {}, impactAsync: async () => {}, NotificationFeedbackType: { Success: 's', Error: 'e' }, ImpactFeedbackStyle: { Light: 'l' } });

// ---------------------------------------------------------------- data

export function dbClient() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { makeTestDb } = require('@/db/testing/testDb') as typeof import('@/db/testing/testDb');
  return { db: makeTestDb(), DB_NAME: 'test.db' };
}
export const expoSqlite = () => ({ addDatabaseChangeListener: () => ({ remove() {} }) });
export function expoFiles() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { fakeImages, makeFakeFiles } = require('@/db/services/testing/fakes') as typeof import('@/db/services/testing/fakes');
  return { expoFileStore: makeFakeFiles(), expoImageTools: fakeImages() };
}
let seed = 0;
export const crypto = () => ({ getRandomBytes: (n: number) => Uint8Array.from({ length: n }, () => (seed = (seed * 37 + 11) % 251)) });
export const localization = () => ({ getLocales: () => [{ regionCode: 'VN' }] });

/** Photos: what the phone answers. */
export const photos = {
  granted: true,
  canAskAgain: true,
  answer: true,
  asked: 0,
  fail: null as null | Error,
  saved: [] as string[],
  openedSettings: 0,
  reset() {
    Object.assign(photos, { granted: true, canAskAgain: true, answer: true, asked: 0, fail: null, saved: [], openedSettings: 0 });
  },
};
export const photosNative = () => ({
  photosPort: {
    status: async () => ({ granted: photos.granted, canAskAgain: photos.canAskAgain }),
    ask: async () => {
      photos.asked++;
      photos.granted = photos.answer;
      return { granted: photos.answer, canAskAgain: false };
    },
    save: async (uri: string) => {
      if (photos.fail) throw photos.fail;
      photos.saved.push(uri);
    },
  },
  openAppSettings: () => void photos.openedSettings++,
});

// ---------------------------------------------------------------- backup

/** What the system pickers and the share sheet answer (backup). */
export const phone = {
  folder: null as import('@/backup/actions').PickedFolder | null,
  /** The weekly backup's folder picker answer and the stored folder. */
  autoFolder: null as { uri: string; label: string } | null,
  weekly: null as unknown as import('@/backup/auto').FolderPort,
  file: null as { uri: string; size: number; name?: string } | null,
  picks: 0,
  share: true,
  shared: [] as string[],
  files: null as null | import('@/backup/testing/fakes').FakeBackupFiles,
  io: null as null | ReturnType<typeof import('@/backup/testing/fakes').memOutputs>,
};
export function backupNative() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { backupFilesOf, memOutputs, testRng } = require('@/backup/testing/fakes') as typeof import('@/backup/testing/fakes');
  const { expoFileStore } = require('@/db/services/native/expoFiles') as { expoFileStore: import('@/db/services/testing/fakes').FakeFiles };
  /* eslint-enable @typescript-eslint/no-require-imports */
  phone.io = memOutputs();
  phone.files = backupFilesOf(expoFileStore);
  return {
    nativeRng: testRng,
    expoBackupFiles: phone.files,
    openInput: phone.io.openInput,
    cacheOutput: phone.io.output,
    pickBackupFolder: async () => (phone.picks++, phone.folder),
    pickAutoFolder: async () => (phone.picks++, phone.autoFolder),
    folderPort: () => phone.weekly,
    pickBackupFile: async () => (phone.picks++, phone.file),
    shareBackupFile: async (uri: string) => (phone.shared.push(uri), phone.share),
    documentNames: () => [],
  };
}
export function backupCrypto() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { pbkdf2Sync } = require('node:crypto') as typeof import('node:crypto');
  const { nodeNativeCodec } = require('@/backup/testing/nodeCodec') as typeof import('@/backup/testing/nodeCodec');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const pbkdf2Sha256 = async (p: string, s: string, c: number, n: number) => pbkdf2Sync(Buffer.from(p, 'hex'), Buffer.from(s, 'hex'), c, n, 'sha256').toString('hex');
  return { StarterCrypto: { ...nodeNativeCodec, pbkdf2Sha256 } };
}

// ---------------------------------------------------------------- pictures and lists

/** expo-image: a host view that keeps the uri, so tests can see which picture is shown. */
export function expoImage() {
  const { createElement } = require('react') as typeof import('react'); // eslint-disable-line @typescript-eslint/no-require-imports
  return { Image: Object.assign((props: object) => createElement('ExpoImage', props), { clearMemoryCache: async () => true }) };
}

/** FlashList ships ESM: a plain list with the same parts. */
/** How many times a (mocked) FlashList was mounted: a `key` change starts a new one. */
export const flashListMounts = { count: 0 };

export function flashList() {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useEffect, useImperativeHandle } = require('react') as typeof import('react');
  const { View } = require('react-native') as typeof import('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  type Props = { data: unknown[]; renderItem: (a: { item: unknown; index: number }) => ReactNode; keyExtractor: (item: unknown) => string; ListHeaderComponent?: ReactNode; ListEmptyComponent?: ReactNode; testID?: string; ref?: never };
  return {
    FlashList: function FlashList({ data, renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent, testID, ref }: Props) {
      useImperativeHandle(ref, () => ({ scrollToOffset() {} }) as never);
      useEffect(() => void flashListMounts.count++, []);
      return (
        <View testID={testID}>
          {ListHeaderComponent}
          {data.length ? data.map((item, index) => <View key={keyExtractor(item)}>{renderItem({ item, index })}</View>) : ListEmptyComponent}
        </View>
      );
    },
  };
}

/** S-17 share side: what left the app. */
export const out = {
  shared: [] as string[],
  dropped: [] as string[],
  joined: [] as (string | null)[][],
  canShare: true,
  fail: false,
  reset() {
    Object.assign(out, { shared: [], dropped: [], joined: [], canShare: true, fail: false });
  },
};
export const shareNative = () => ({
  labelledCopy: async (uri: string, label: string) => {
    if (out.fail) throw new Error('label not drawn');
    return { uri: `${uri}#${label}` };
  },
  dropCopy: (uri: string) => void out.dropped.push(uri),
  shareFile: async (uri: string) => (out.shared.push(uri), out.canShare),
  wholePicture: async (uris: (string | null)[]) => (out.joined.push(uris), 'file:///cache/share/whole.jpg'),
});

// ---------------------------------------------------------------- picking a picture (S-14)

/** What the picker and the camera answer, and what the image tools made. */
export const pick = {
  result: null as null | { uri: string; width: number; height: number; mimeType?: string },
  pending: null as null | { uri: string; width: number; height: number },
  camera: { granted: true, canAskAgain: true },
  /** Answer to the system's camera question. */
  cameraAnswer: { granted: true, canAskAgain: true },
  asked: 0,
  opened: [] as string[],
  /** Sources the decoder refuses. */
  broken: [] as string[],
  /** Holds back the full-size copy until resolved. */
  hold: null as null | Promise<void>,
  /** The same for Rotate. */
  holdTurn: null as null | Promise<void>,
  /** What every made file measures. */
  sizes: new Map<string, { width: number; height: number }>(),
  /** Bytes of a picked file (the cut-short check); none = cannot be opened here. */
  bytes: {} as Record<string, Uint8Array>,
  made: [] as string[],
  /** What the decoder was asked for: `norm <uri>`, `crop norm-mem`. */
  decodes: [] as string[],
  deleted: [] as string[],
  reset() {
    Object.assign(pick, { result: null, pending: null, camera: { granted: true, canAskAgain: true }, cameraAnswer: { granted: true, canAskAgain: true }, asked: 0, opened: [], broken: [], hold: null, holdTurn: null, sizes: new Map(), bytes: {}, made: [], decodes: [], deleted: [] });
  },
};
const answer = (a: typeof pick.result) => (a ? { canceled: false, assets: [a] } : { canceled: true, assets: null });
export const imagePicker = () => ({
  getCameraPermissionsAsync: async () => pick.camera,
  requestCameraPermissionsAsync: async () => (pick.camera.granted ? pick.camera : (pick.asked++, (pick.camera = pick.cameraAnswer))),
  launchImageLibraryAsync: async () => (pick.opened.push('photos'), answer(pick.result)),
  launchCameraAsync: async () => (pick.opened.push('camera'), answer(pick.result)),
  getPendingResultAsync: async () => {
    const p = pick.pending;
    pick.pending = null;
    return p && answer(p);
  },
});

/** Native bitmaps not given back yet. */
export const bitmaps = { alive: 0 };
const held = () => {
  bitmaps.alive++;
  let free = false;
  return () => {
    if (!free) bitmaps.alive--;
    free = true;
  };
};

/** A picture in memory: `mem` names it as `saveAsync` would (`norm-1`), for `shown()`; never to be used once given back. */
export interface FakeBitmap {
  mem: string;
  width: number;
  height: number;
  freed: boolean;
  release(): void;
  saveAsync(o: { format: string }): Promise<{ uri: string; width: number; height: number }>;
}

/** The fake file store's files outside the app (the cache). */
const cacheFiles = () => (require('@/db/services/native/expoFiles') as { expoFileStore: import('@/db/services/testing/fakes').FakeFiles }).expoFileStore.outside; // eslint-disable-line @typescript-eslint/no-require-imports

/** Sizes follow the calls (bound, resize, crop, rotate); the name tells what was done: `norm-1.jpg`, `crop-3.jpg`. */
export function imageManipulator() {
  const manipulate = (source: string | FakeBitmap, bound?: { maxWidth: number }) => {
    if (typeof source !== 'string' && source.freed) throw new Error('this picture was given back');
    const uri = typeof source === 'string' ? source : '';
    let size = typeof source !== 'string' ? { width: source.width, height: source.height } : (pick.sizes.get(uri) ?? (pick.result?.uri === uri ? pick.result : { width: 1200, height: 1600 }));
    let kind = 'norm';
    const k = bound ? Math.min(1, bound.maxWidth / Math.max(size.width, size.height)) : 1;
    size = { width: Math.round(size.width * k), height: Math.round(size.height * k) };
    const ctx = {
      release: held(),
      resize: (s: typeof size) => ((size = s), ctx),
      rotate: () => ((kind = 'turn'), (size = { width: size.height, height: size.width }), ctx),
      crop: (r: { width: number; height: number }) => ((kind = 'crop'), (size = { width: r.width, height: r.height }), ctx),
      renderAsync: async (): Promise<FakeBitmap> => {
        pick.decodes.push(`${kind} ${uri || (source as FakeBitmap).mem}`);
        if (pick.broken.includes(uri)) throw new Error('cannot decode');
        if (kind === 'norm') await pick.hold;
        if (kind === 'turn') await pick.holdTurn;
        const give = held();
        const bitmap: FakeBitmap = {
          mem: `${kind}-mem`,
          ...size,
          freed: false,
          release: () => {
            give();
            bitmap.freed = true;
          },
          saveAsync: async ({ format }) => {
            if (bitmap.freed) throw new Error('this picture was given back');
            const out = `file:///cache/${kind}-${pick.made.length + 1}.${format === 'png' ? 'png' : 'jpg'}`;
            pick.made.push(out);
            pick.sizes.set(out, size);
            cacheFiles().set(out, new Uint8Array([7]));
            return { uri: out, ...size };
          },
        };
        return bitmap;
      },
    };
    return ctx;
  };
  return { ImageManipulator: { manipulate }, SaveFormat: { JPEG: 'jpeg', PNG: 'png' } };
}

/** expo-file-system as the import uses it: reading a picked file, copying into the cache (the fake file store's). */
export function fileSystem() {
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
    get exists() {
      return true;
    }
    delete() {
      pick.deleted.push(this.uri);
    }
    create() {}
    async write(bytes: Uint8Array) {
      pick.bytes[this.uri] = bytes;
    }
    /** A rename: what was known of the file goes with it. */
    async move(to: File) {
      const bytes = cacheFiles().get(this.uri);
      if (!bytes) throw new Error(`missing ${this.uri}`);
      cacheFiles().delete(this.uri);
      cacheFiles().set(to.uri, bytes);
      const size = pick.sizes.get(this.uri);
      if (size) pick.sizes.set(to.uri, size);
      pick.made = pick.made.map((u) => (u === this.uri ? to.uri : u));
    }
    open() {
      const bytes = pick.bytes[this.uri];
      if (!bytes) throw new Error('not readable here');
      const h = { size: bytes.length, offset: 0, readBytes: async (n: number) => bytes.slice(h.offset, h.offset + n), close() {} };
      return h;
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
    create() {}
  }
  return { File, Directory, FileMode: { ReadOnly: 'r' }, Paths: { cache: { uri: 'file:///cache' }, document: { uri: 'file:///doc' } } };
}

/** The line drawing itself runs on the GPU: here only what was asked and the file it would have written. */
export const lines = {
  calls: [] as { uri: string; detail: number; invert: boolean; full: boolean }[],
  flattened: [] as string[],
  /** Files the drawing library cannot decode (only the phone can). */
  cannotRead: [] as string[],
  fail: false,
  hold: null as null | Promise<void>,
  reset() {
    Object.assign(lines, { calls: [], flattened: [], cannotRead: [], fail: false, hold: null });
  },
};
export function lineArt() {
  type Drawn = { uri: string; width: number; height: number };
  // As the real one: the same picture and options again give the same drawing.
  const draw = (full: boolean) => {
    let last: { key: string; made: Promise<Drawn>; test: unknown } | null = null;
    return (uri: string, o: { detail: number; invert: boolean }): Promise<Drawn> => {
      const key = `${uri} ${o.detail} ${o.invert}`;
      if (last?.key === key && last.test === lines.calls) return last.made; // reset() = a new list: nothing from the test before
      const made = (async () => {
        lines.calls.push({ uri, detail: o.detail, invert: o.invert, full });
        const n = lines.calls.length;
        if (!full) await lines.hold;
        if (lines.fail) throw new Error('no surface');
        // The full one is for Save: not in the cache (B-21).
        const out = full ? `file:///doc/incoming/full-${n}.png` : `file:///cache/lines-${n}.png`;
        cacheFiles().set(out, new Uint8Array([n]));
        return { uri: out, width: full ? 1200 : 540, height: full ? 1600 : 720 };
      })();
      last = { key, made, test: lines.calls };
      return made;
    };
  };
  return {
    previewLines: draw(false),
    fullLines: draw(true),
    paletteFrom: async (_uri: string, role: (n: number) => string) => [{ role: role(1), name: 'Lilac', hex: '#B9A3E3' }],
    onWhite: async (uri: string, size: { width: number; height: number }) => {
      lines.flattened.push(uri);
      if (lines.cannotRead.includes(uri)) throw new Error('unreadable image');
      const out = `${uri}.flat.jpg`;
      pick.sizes.set(out, size);
      cacheFiles().set(out, new Uint8Array([7]));
      return { uri: out, ...size };
    },
    forgetLineArt: () => {},
    warmLineArt: async () => {},
    removeFile: (uri: string) => void pick.deleted.push(uri),
  };
}
