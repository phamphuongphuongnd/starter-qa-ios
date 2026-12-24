/** @jest-environment node */
/**
 * "Backup cũ" (fact startup-order-and-time-edge-cases, A010): a file made by an older app — rows without the columns a later version
 * added, whole tables missing, settings keys this version no longer knows — must restore and read as the old behaviour (SQL defaults), never
 * fail or lose rows. Extend OLD_DATA's expectations with every column a later migration adds; never add the column to OLD_DATA.
 */
import { getNote, listNotes } from '@/db/repos/notes';
import { getSettings } from '@/db/repos/settings';
import { saveNote } from '@/db/services/notes';
import { makeTestDeps } from '@/db/services/testing/fakes';

import { writeHeader } from '../format';
import { openBackup, restoreBackup } from '../service';
import { writeBackupStream } from '../stream';
import { backupFilesOf, bytes, memOutputs, memSource, testRng } from '../testing/fakes';

const AT = '2026-12-20T10:00:00.000Z';
/**
 * data.json with only the columns that have no default. STARTER: the first version — every later migration adds its
 * new column's default to the expectations below (and a table a later version adds is simply missing here).
 */
const OLD_DATA = {
  notes: [
    { id: 4, title: 'Old with photo', date: '2026-12-20', photoPath: 'photos/n-old.jpg', createdAt: AT, updatedAt: AT },
    { id: 6, title: 'Old plain', date: '2026-12-21', createdAt: AT, updatedAt: AT },
  ],
  settings: [
    { key: 'themeMode', value: '"dark"' },
    { key: 'oldOnlySetting', value: '42' },
  ],
};

describe('restore of a backup made by an older app', () => {
  it('opens, keeps every row, fills new columns with their defaults', async () => {
    const files: Record<string, Uint8Array> = { 'photos/n-old.jpg': bytes('jpg') };
    const out = memOutputs();
    const o = out.output('old.starterbackup');
    await writeBackupStream({
      sink: o.sink,
      header: writeHeader(null, testRng),
      key: null,
      manifest: {
        createdAt: '2026-12-22T10:00:00.000+07:00',
        appVersion: '1.0.0',
        counts: { notes: 2, files: 1 },
        files: Object.entries(files).map(([path, b]) => ({ path, size: b.length })),
      },
      data: bytes(JSON.stringify(OLD_DATA)),
      openFile: (p) => memSource(files[p]!),
      // Written by the first schema (before 0001_note_reminder).
      as: { schema: 1 },
    });
    const file = out.store.get(o.uri)!;
    const deps = makeTestDeps({ now: '2027-01-08T10:00:00' });
    const io = backupFilesOf(deps.files);
    await restoreBackup({ db: deps.db, files: io, rng: testRng, now: () => deps.clock.now() }, await openBackup({ db: deps.db, files: io }, memSource(file), null));

    expect(listNotes(deps.db)).toHaveLength(2);
    // remindAt: 0001_note_reminder (notifications block) — no reminder.
    expect(getNote(deps.db, 4)).toMatchObject({ body: '', amountCents: null, photoPath: 'photos/n-old.jpg', remindAt: null });
    expect(getNote(deps.db, 6)).toMatchObject({ body: '', amountCents: null, photoPath: null, remindAt: null });
    expect(getSettings(deps.db).themeMode).toBe('dark');
    expect(deps.files.exists('photos/n-old.jpg')).toBe(true);
    expect(getSettings(deps.db).lastBackupAt).toBe('2026-12-22T10:00:00.000+07:00');
    // A new note never takes an id a restored row already has.
    const n = await saveNote(deps, null, { title: 'New', body: '', amount: '', date: '2027-01-08' });
    expect(n.ok && n.id).toBe(7);
  });
});
