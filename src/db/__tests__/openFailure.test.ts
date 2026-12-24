/** @jest-environment node */
/** B-21: which start-up message a failed database open gets (pure). */
import { LOW_SPACE_BYTES, dbFailureKind } from '../openFailure';

const ROOMY = () => 5_000_000_000;

it('the message says full → full, whatever the free space', () => {
  expect(dbFailureKind(new Error('Error code 13: database or disk is full'), ROOMY)).toBe('full');
  expect(dbFailureKind('SQLITE_FULL', ROOMY)).toBe('full');
  expect(dbFailureKind(new Error('ENOSPC: no space left on device'), ROOMY)).toBe('full');
});

it('a message that does not say why (failed open, disk I/O error) → full only when the phone is low on space', () => {
  for (const e of [new Error('Could not open database starter.db.'), new Error('Error code 4874: disk I/O error'), null]) {
    expect(dbFailureKind(e, () => LOW_SPACE_BYTES - 1)).toBe('full');
    expect(dbFailureKind(e, () => 0)).toBe('full');
    expect(dbFailureKind(e, () => LOW_SPACE_BYTES)).toBe('failed');
    expect(dbFailureKind(e, ROOMY)).toBe('failed');
  }
});

it('a damaged file on a roomy phone keeps the general message; free space unknown → general', () => {
  expect(dbFailureKind(new Error('Error code 26: file is not a database'), ROOMY)).toBe('failed');
  expect(dbFailureKind(new Error('x'), () => NaN)).toBe('failed');
  expect(dbFailureKind(new Error('x'), () => -1)).toBe('failed');
  expect(
    dbFailureKind(new Error('x'), () => {
      throw new Error('no file system');
    }),
  ).toBe('failed');
});
