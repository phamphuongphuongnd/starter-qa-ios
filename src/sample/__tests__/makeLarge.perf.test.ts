/** @jest-environment node */
/**
 * Writes the large data set as a real backup file for the phones (Step 4 performance): LARGE_NOTES notes, real photos
 * from `qa/perf-data/pics/photo-<n>.jpg` (any JPEGs). Then opens and restores it into an empty database and counts.
 * Not part of the normal run: `PERF=1 npx jest makeLarge.perf` → qa/perf-data/large.starterbackup (not committed).
 */
import * as fs from 'fs';
import * as path from 'path';

import { buildBackup, openBackup, restoreBackup } from '@/backup/service';
import { backupFilesOf, memSource, testRng } from '@/backup/testing/fakes';
import { listNotes } from '@/db/repos/notes';
import { makeTestDeps } from '@/db/services/testing/fakes';

import { LARGE_NOTES, loadLargeData } from '../large';

const RUN = process.env.PERF === '1';
const OUT = path.join(__dirname, '../../../qa/perf-data');

(RUN ? describe : describe.skip)('large backup file (PERF=1)', () => {
  it(`${LARGE_NOTES} notes with real photos`, async () => {
    const pics = fs.readdirSync(path.join(OUT, 'pics')).filter((f) => f.endsWith('.jpg')).map((f) => new Uint8Array(fs.readFileSync(path.join(OUT, 'pics', f))));
    const deps = makeTestDeps({ now: new Date().toISOString() });
    deps.files.delayMs = 0;
    let n = 0;
    await loadLargeData(deps, { photo: async () => deps.files.temp(`${n}.jpg`, pics[n++ % pics.length]!) });
    const out = path.join(OUT, 'large.starterbackup');
    const fd = fs.openSync(out, 'w');
    const made = await buildBackup(
      { db: deps.db, files: backupFilesOf(deps.files), rng: testRng },
      () => ({ sink: { async write(b) { fs.writeSync(fd, b); }, close: () => fs.closeSync(fd) }, uri: out, discard: () => fs.rmSync(out, { force: true }) }),
      { password: null },
    );

    const to = makeTestDeps();
    to.files.delayMs = 0;
    const opened = await openBackup({ db: to.db, files: backupFilesOf(to.files) }, memSource(new Uint8Array(fs.readFileSync(out))), null);
    await restoreBackup({ db: to.db, files: backupFilesOf(to.files), rng: testRng }, opened);
    expect(listNotes(to.db)).toHaveLength(LARGE_NOTES);
    console.log(`[perf] ${out}: ${Math.round(made.size / 1e6)} MB`);
  }, 600_000);
});
