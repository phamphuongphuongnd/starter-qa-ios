/** @jest-environment node */
/** A003 TC-001 / TC-002: the database fails after the file was brought in (a full phone) — "Save" again must still work. */
import { sql } from 'drizzle-orm';

import { listNotes } from '@/db/repos/notes';

import { saveNote } from '../notes';
import { makeTestDeps, type TestDeps } from '../testing/fakes';

/** Every insert into `table` fails, like SQLITE_FULL, until the returned function is called. */
function fullPhone(deps: TestDeps, table: 'notes') {
  deps.db.run(sql.raw(`create trigger phone_full before insert on ${table} begin select raise(abort, 'database or disk is full'); end`));
  return () => void deps.db.run(sql.raw('drop trigger phone_full'));
}

it('a note with a photo: saved at the second try, one row, its photo there, nothing left over', async () => {
  const deps = makeTestDeps();
  const uri = deps.files.temp('photo.jpg', new Uint8Array([1, 2, 3, 4]));
  const draft = { title: 'Cat', body: '', amount: '', date: '2026-12-15' };
  const freed = fullPhone(deps, 'notes');
  await expect(saveNote(deps, null, draft, { kind: 'new', uri })).rejects.toThrow('full');
  expect(deps.files.files.size).toBe(0); // photo and thumb removed
  expect(deps.files.outside.has(uri)).toBe(true); // the picked file is still there for the retry
  freed();
  await expect(saveNote(deps, null, draft, { kind: 'new', uri })).resolves.toMatchObject({ ok: true });
  const rows = listNotes(deps.db);
  expect(rows).toHaveLength(1);
  expect(deps.files.files.get(rows[0]!.photoPath!)).toEqual(new Uint8Array([1, 2, 3, 4]));
  expect(deps.files.outside.size).toBe(0);
});
