/** saveNote's `remindAt` (notifications block demo): stored, cleared, left alone, refused when malformed; restore rules. */
import { dumpAll, replaceAllData } from '@/db/repos/data';
import { getNote, insertNote, listUpcomingReminders } from '@/db/repos/notes';
import { newNoteDraft } from '@/domain/notes';

import { saveNote } from '../notes';
import { makeTestDeps } from '../testing/fakes';

const TODAY = '2026-12-14';
const draft = { ...newNoteDraft(TODAY), title: 'Lunch' };

describe('saveNote remindAt', () => {
  it('new note: stored as given; none when left out; a malformed value is stored as none', async () => {
    const deps = makeTestDeps({ now: `${TODAY}T10:00:00` });
    const a = await saveNote(deps, null, draft, { kind: 'keep' }, '2026-12-15T09:30');
    const b = await saveNote(deps, null, draft);
    const c = await saveNote(deps, null, draft, { kind: 'keep' }, '2026-12-15 9:30');
    expect([a, b, c].map((r) => (r.ok ? getNote(deps.db, r.id)!.remindAt : 'x'))).toEqual(['2026-12-15T09:30', null, null]);
  });

  it('edit: undefined leaves it, null clears it, a new value replaces it — with a new photo too', async () => {
    const deps = makeTestDeps({ now: `${TODAY}T10:00:00` });
    const r = await saveNote(deps, null, draft, { kind: 'keep' }, '2026-12-15T09:30');
    if (!r.ok) throw new Error('save');
    await saveNote(deps, r.id, { ...draft, title: 'Lunch 2' });
    expect(getNote(deps.db, r.id)!.remindAt).toBe('2026-12-15T09:30');
    const uri = deps.files.temp('a.jpg', new Uint8Array([1]));
    await saveNote(deps, r.id, draft, { kind: 'new', uri }, '2026-12-16T08:00');
    expect(getNote(deps.db, r.id)).toMatchObject({ remindAt: '2026-12-16T08:00', photoPath: expect.stringMatching(/^photos\//) });
    await saveNote(deps, r.id, draft, { kind: 'keep' }, null);
    expect(getNote(deps.db, r.id)!.remindAt).toBeNull();
  });
});

describe('repos', () => {
  it('listUpcomingReminders: from this minute on, soonest first, at most `limit`', () => {
    const { db } = makeTestDeps();
    const at = '2026-12-01T00:00:00Z';
    const add = (title: string, remindAt: string | null) => insertNote(db, { title, body: '', amountCents: null, date: TODAY, photoPath: null, remindAt, createdAt: at, updatedAt: at });
    add('past', '2026-12-14T09:59');
    add('now', '2026-12-14T10:00');
    add('later', '2026-12-20T08:00');
    add('soon', '2026-12-14T11:00');
    add('none', null);
    expect(listUpcomingReminders(db, '2026-12-14T10:00', 10).map((r) => r.title)).toEqual(['now', 'soon', 'later']);
    expect(listUpcomingReminders(db, '2026-12-14T10:00', 2).map((r) => r.title)).toEqual(['now', 'soon']);
  });

  it('a backup from before the column restores (no remind_at → none); one carrying it keeps it', () => {
    const { db } = makeTestDeps();
    const old = { id: 1, title: 'Old', body: '', amountCents: null, date: TODAY, photoPath: null, createdAt: 'x', updatedAt: 'x' };
    replaceAllData(db, { notes: [old as never, { ...old, id: 2, remindAt: '2026-12-15T09:30' }] });
    expect(dumpAll(db).notes.map((n) => n.remindAt)).toEqual([null, '2026-12-15T09:30']);
  });
});
