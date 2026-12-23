/** @jest-environment node */
/**
 * 3D (2026-12-09): designs / photos / videos moved from the cache into files/ kept their cache ownership, so Android's
 * App info counted them as "Cache". They are now copied (via incoming/<name>.part, renamed into place) and the original
 * is deleted by the caller once its row is written (B-08). A failure leaves nothing at the real path.
 */
import { makeTestDeps } from '@/db/services/testing/fakes';

import { adoptFile, filePathOfUri, incomingPartFor, isInside, type AdoptOps } from '../adoptFile';
import { cleanUpOnStart } from '../housekeeping';
import { APP_ROOTS, INCOMING_DIR } from '../paths';

const DOCS = 'file:///data/user/0/com.mandaglobalvn.chibisketch/files/';
const CACHE = 'file:///data/user/0/com.mandaglobalvn.chibisketch/cache/';

/** A tiny file system of absolute URIs; records every operation; can fail one of them. */
function fakeOps(fail?: 'copy' | 'move' | 'deleteUri') {
  const disk = new Map<string, string>();
  const log: string[] = [];
  const uriOf = (path: string) => DOCS + path;
  const ops: AdoptOps = {
    async copy(from, to) {
      log.push(`copy ${from} → ${to}`);
      await new Promise((r) => setTimeout(r, 1));
      if (fail === 'copy') throw new Error('disk full');
      if (!disk.has(from)) throw new Error('no source');
      disk.set(uriOf(to), disk.get(from)!);
    },
    async move(from, to) {
      log.push(`move ${from} → ${to}`);
      await new Promise((r) => setTimeout(r, 1));
      if (fail === 'move') throw new Error('killed');
      if (!disk.has(from)) throw new Error('no source');
      disk.set(uriOf(to), disk.get(from)!);
      disk.delete(from);
    },
    uriOf,
    deletePath: (path) => void (log.push(`deletePath ${path}`), disk.delete(uriOf(path))),
    deleteUri(uri) {
      log.push(`deleteUri ${uri}`);
      if (fail === 'deleteUri') throw new Error('busy');
      disk.delete(uri);
    },
  };
  return { ops, disk, log };
}

describe('adoptFile: cache → files/ by copy, never by move', () => {
  it('a camera photo in the cache: copied to incoming/….part, renamed into place; the original goes only when the caller says so', async () => {
    const { ops, disk, log } = fakeOps();
    const src = `${CACHE}Camera/abc.jpg`;
    disk.set(src, 'photo');
    const dropOriginal = await adoptFile(ops, src, 'results/r-1.jpg');
    expect(disk.get(src)).toBe('photo');
    dropOriginal();
    expect(log).toEqual([
      `copy ${src} → incoming/r-1.jpg.part`,
      `move ${DOCS}incoming/r-1.jpg.part → results/r-1.jpg`,
      `deleteUri ${src}`,
    ]);
    // No move ever starts in the cache (a moved file keeps its cache ownership).
    expect(log.filter((l) => l.startsWith(`move ${CACHE}`))).toEqual([]);
    expect([...disk]).toEqual([[`${DOCS}results/r-1.jpg`, 'photo']]);
  });

  it.each(['copy', 'move'] as const)('%s fails (disk full / app killed): rejects, nothing at the real path, .part removed, cache file kept', async (step) => {
    const { ops, disk } = fakeOps(step);
    const src = `${CACHE}ImageManipulator/t.jpg`;
    disk.set(src, 'thumb');
    await expect(adoptFile(ops, src, 'results/r-3.thumb.jpg')).rejects.toThrow();
    expect(disk.has(`${DOCS}results/r-3.thumb.jpg`)).toBe(false);
    expect(disk.has(`${DOCS}incoming/r-3.thumb.jpg.part`)).toBe(false);
    expect(disk.get(src)).toBe('thumb');
  });

  it('the cache original that cannot be deleted does not fail the save', async () => {
    const { ops, disk } = fakeOps('deleteUri');
    disk.set(`${CACHE}x.png`, 'design');
    const dropOriginal = await adoptFile(ops, `${CACHE}x.png`, 'designs/d-1.png');
    expect(dropOriginal).not.toThrow();
    expect(disk.get(`${DOCS}designs/d-1.png`)).toBe('design');
  });

  it('inside / outside files/ whatever the slashes and escapes', () => {
    expect(isInside(`${DOCS}results/a.jpg`, DOCS)).toBe(true);
    expect(isInside('file:/data/user/0/com.mandaglobalvn.chibisketch/files/a.jpg', DOCS)).toBe(true);
    expect(isInside('file:///data/user/0/com.mandaglobalvn.chibisketch/files//a%20b.jpg', DOCS.slice(0, -1))).toBe(true);
    expect(isInside(`${CACHE}a.jpg`, DOCS)).toBe(false);
    expect(isInside('file:///data/user/0/com.mandaglobalvn.chibisketch/files-other/a.jpg', DOCS)).toBe(false);
    expect(filePathOfUri('file:///x/100%.jpg')).toBe('/x/100%.jpg');
  });

  it('incoming/ is never backed up, emptied at start and by Delete all data', () => {
    expect(incomingPartFor('results/r-1.jpg')).toBe(`${INCOMING_DIR}/r-1.jpg.part`);
    expect(APP_ROOTS).toContain(INCOMING_DIR);
    const deps = makeTestDeps();
    deps.files.files.set(`${INCOMING_DIR}/r-9.mp4.part`, new Uint8Array(3));
    cleanUpOnStart(deps);
    expect(deps.files.list(INCOMING_DIR)).toEqual([]);
  });
});
