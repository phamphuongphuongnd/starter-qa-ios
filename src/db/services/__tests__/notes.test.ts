/** @jest-environment node */
/** STARTER demo: the note form's rules and the file-then-row save (replace with the app's own service tests). */
import { getNote, listNotes } from '@/db/repos/notes';
import { BODY_MAX, TITLE_MAX, cleanNote, firstErrorField, newNoteDraft, validateNote } from '@/domain/notes';

import { deleteNote, saveNote } from '../notes';
import { thumbPathFor } from '../paths';
import { makeTestDeps } from '../testing/fakes';

const TODAY = '2026-12-15';

describe('validateNote (form errors, in form order)', () => {
  it('empty title → required; the first error gets the focus', () => {
    const errors = validateNote({ ...newNoteDraft(TODAY), amount: 'abc' }, TODAY);
    expect(errors).toEqual([
      { field: 'title', code: 'required' },
      { field: 'amount', code: 'invalid' },
    ]);
    expect(firstErrorField(errors)).toBe('title');
    expect(validateNote({ ...newNoteDraft(TODAY), title: '   ' }, TODAY)).toEqual([{ field: 'title', code: 'required' }]);
  });

  it('too long, too large, a date after today or not a real day', () => {
    const d = { title: 'x'.repeat(TITLE_MAX + 1), body: 'y'.repeat(BODY_MAX + 1), amount: '99999999999', date: '2026-12-16' };
    expect(validateNote(d, TODAY).map((e) => `${e.field}:${e.code}`)).toEqual(['title:tooLong', 'amount:tooLarge', 'date:future', 'body:tooLong']);
    expect(validateNote({ ...d, title: 'ok', body: '', amount: '', date: '2027-02-30' }, TODAY)).toEqual([{ field: 'date', code: 'invalid' }]);
  });

  it('a valid draft is stored trimmed, money in cents', () => {
    const d = { title: '  Lunch ', body: ' x ', amount: '12.5', date: TODAY };
    expect(validateNote(d, TODAY)).toEqual([]);
    expect(cleanNote(d)).toEqual({ title: 'Lunch', body: 'x', amountCents: 1250, date: TODAY });
    expect(cleanNote({ ...d, amount: '' }).amountCents).toBeNull();
  });
});

describe('saveNote / deleteNote', () => {
  const draft = { title: 'Lunch', body: '', amount: '', date: TODAY };

  it('errors write nothing', async () => {
    const deps = makeTestDeps({ now: `${TODAY}T10:00:00` });
    await expect(saveNote(deps, null, { ...draft, title: '' })).resolves.toEqual({ ok: false, errors: [{ field: 'title', code: 'required' }] });
    expect(listNotes(deps.db)).toEqual([]);
  });

  it('a new photo: copied in with its thumbnail, the picked file deleted only after the row is in', async () => {
    const deps = makeTestDeps({ now: `${TODAY}T10:00:00` });
    const uri = deps.files.temp('a.jpg', new Uint8Array([1, 2]));
    const r = await saveNote(deps, null, draft, { kind: 'new', uri });
    if (!r.ok) throw new Error('save');
    const row = getNote(deps.db, r.id)!;
    expect(row.photoPath).toMatch(/^photos\/n-20261215-100000-t1\.jpg$/);
    expect(deps.files.exists(row.photoPath!)).toBe(true);
    expect(deps.files.exists(thumbPathFor(row.photoPath!))).toBe(true);
    expect(deps.files.outside.has(uri)).toBe(false);
  });

  it('notes.ts:45 / paths.ts:48 a PNG photo (png: true): stored as .png with a .thumb.png (B-03: see-through parts stay)', async () => {
    const deps = makeTestDeps({ now: `${TODAY}T10:00:00` });
    const r = await saveNote(deps, null, draft, { kind: 'new', uri: deps.files.temp('a.png'), png: true });
    if (!r.ok) throw new Error('save');
    const row = getNote(deps.db, r.id)!;
    expect(row.photoPath).toMatch(/^photos\/n-20261215-100000-t1\.png$/);
    expect(deps.files.exists(row.photoPath!.replace(/\.png$/, '.thumb.png'))).toBe(true);
    expect(thumbPathFor('photos/x.PNG')).toBe('photos/x.thumb.png');
  });

  it('edit: keep, replace (old files removed) or remove the photo', async () => {
    const deps = makeTestDeps({ now: `${TODAY}T10:00:00` });
    const r = await saveNote(deps, null, draft, { kind: 'new', uri: deps.files.temp('a.jpg') });
    if (!r.ok) throw new Error('save');
    const first = getNote(deps.db, r.id)!.photoPath!;
    await saveNote(deps, r.id, { ...draft, title: 'Renamed' });
    expect(getNote(deps.db, r.id)).toMatchObject({ title: 'Renamed', photoPath: first });

    await saveNote(deps, r.id, draft, { kind: 'new', uri: deps.files.temp('b.jpg') });
    const second = getNote(deps.db, r.id)!.photoPath!;
    expect(second).not.toBe(first);
    expect([deps.files.exists(first), deps.files.exists(thumbPathFor(first)), deps.files.exists(second)]).toEqual([false, false, true]);

    await saveNote(deps, r.id, draft, { kind: 'remove' });
    expect(getNote(deps.db, r.id)!.photoPath).toBeNull();
    expect(deps.files.files.size).toBe(0);
  });

  it('a stored day that became "tomorrow" (clock set back) can still be kept when editing', async () => {
    const deps = makeTestDeps({ now: '2026-12-16T10:00:00' });
    const r = await saveNote(deps, null, { ...draft, date: '2026-12-16' });
    if (!r.ok) throw new Error('save');
    deps.clock.set(`${TODAY}T10:00:00`);
    await expect(saveNote(deps, r.id, { ...draft, title: 'Edited', date: '2026-12-16' })).resolves.toMatchObject({ ok: true });
    await expect(saveNote(deps, null, { ...draft, date: '2026-12-16' })).resolves.toMatchObject({ ok: false });
  });

  it('delete removes the row and its files', async () => {
    const deps = makeTestDeps({ now: `${TODAY}T10:00:00` });
    const r = await saveNote(deps, null, draft, { kind: 'new', uri: deps.files.temp('a.jpg') });
    if (!r.ok) throw new Error('save');
    deleteNote(deps, r.id);
    expect(listNotes(deps.db)).toEqual([]);
    expect(deps.files.files.size).toBe(0);
  });
});
