/**
 * STARTER demo service: save / edit / delete a note with an optional photo. The file-then-row pattern of A003
 * (pattern-registry "Nhận file vào app"): the photo is copied into photos/ (awaited), then ONE transaction writes the
 * row; any failure removes the copy and writes nothing, and the picked file itself is deleted only after the row is in,
 * so Save can be tried again (A003 B-08).
 */
import { cleanNote, latestAllowedDay, validateNote, type NoteDraft, type NoteFieldError } from '@/domain/notes';
import { localDate } from '@/domain/dates';
import { isLocalDateTime } from '@/domain/reminders';

import { deleteNoteRow, getNote, insertNote, updateNoteRow } from '../repos/notes';
import { whileInFlight } from './inFlight';
import { THUMB_EDGE, photoPath, thumbPathFor } from './paths';
import type { AppDb } from '../types';
import type { AppDeps } from './ports';

export type SaveNoteOutcome = { ok: true; id: number } | { ok: false; errors: NoteFieldError[] };

/** Photo change on save: keep the one there, a new picked file (cache uri), or remove it. */
/** `png`: the picked file is a PNG (may be transparent: kept as PNG, thumbnail too — B-03). */
export type PhotoChange = { kind: 'keep' } | { kind: 'new'; uri: string; png?: boolean } | { kind: 'remove' };

/**
 * New note (id null) or edit. `remindAt` (notifications block, "Remind me"): local `YYYY-MM-DDTHH:mm`, null = none,
 * undefined = leave as it is (a new note: none). The form validated it (domain/reminders.ts); anything else is stored as none.
 * The scheduled notification follows by itself: the block re-plans when the notes table changes.
 */
export async function saveNote(
  deps: AppDeps,
  id: number | null,
  draft: NoteDraft,
  photo: PhotoChange = { kind: 'keep' },
  remindAt?: string | null,
): Promise<SaveNoteOutcome> {
  const at = deps.clock.now();
  const before = id == null ? null : getNote(deps.db, id);
  // The phone's clock was set back after the save: the stored day may now be "tomorrow". Keeping it is not choosing it.
  const today = localDate(at);
  const errors = validateNote(draft, latestAllowedDay(today, draft.date, before?.date));
  if (errors.length) return { ok: false, errors };
  const n = { ...cleanNote(draft), ...(remindAt === undefined ? null : { remindAt: isLocalDateTime(remindAt) ? remindAt : null }) };
  const iso = at.toISOString();

  if (photo.kind !== 'new') {
    const photoPath = photo.kind === 'remove' ? null : (before?.photoPath ?? null);
    const saved = deps.db.transaction((t) => {
      const tx = t as unknown as AppDb;
      if (!before) return insertNote(tx, { ...n, photoPath, createdAt: iso, updatedAt: iso });
      updateNoteRow(tx, before.id, { ...n, photoPath, updatedAt: iso });
      return before.id;
    });
    if (photo.kind === 'remove' && before?.photoPath) dropPhoto(deps, before.photoPath);
    return { ok: true, id: saved };
  }

  const path = photoPath(at, deps.token(), photo.png ? 'png' : 'jpg');
  const thumb = thumbPathFor(path);
  return whileInFlight(path, async () => {
    try {
      const dropOriginal = await deps.files.importFile(photo.uri, path);
      await deps.images.makeThumb(path, thumb, THUMB_EDGE).catch(() => false);
      const saved = deps.db.transaction((t) => {
        const tx = t as unknown as AppDb;
        if (!before) return insertNote(tx, { ...n, photoPath: path, createdAt: iso, updatedAt: iso });
        updateNoteRow(tx, before.id, { ...n, photoPath: path, updatedAt: iso });
        return before.id;
      });
      dropOriginal();
      if (before?.photoPath) dropPhoto(deps, before.photoPath);
      return { ok: true, id: saved } as const;
    } catch (e) {
      deps.files.deleteFile(path);
      deps.files.deleteFile(thumb);
      throw e;
    }
  });
}

function dropPhoto(deps: Pick<AppDeps, 'files'>, path: string): void {
  deps.files.deleteFile(path);
  deps.files.deleteFile(thumbPathFor(path));
}

/** Delete (after asking): the row, then its files. */
export function deleteNote(deps: Pick<AppDeps, 'db' | 'files'>, id: number): void {
  const row = getNote(deps.db, id);
  if (!row) return;
  deleteNoteRow(deps.db, id);
  if (row.photoPath) dropPhoto(deps, row.photoPath);
}
