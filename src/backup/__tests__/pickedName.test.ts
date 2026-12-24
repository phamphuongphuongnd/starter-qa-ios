/** @jest-environment node */
import { shownFileName } from '../pickedName';

it('shownFileName: last part only, hidden characters out, at most 60 characters with the end kept', () => {
  expect(shownFileName('Starter-2026-12-08.starterbackup')).toBe('Starter-2026-12-08.starterbackup');
  expect(shownFileName('../../data/x.starterbackup')).toBe('x.starterbackup');
  expect(shownFileName('C:\\tmp\\x.starterbackup')).toBe('x.starterbackup');
  expect(shownFileName(' a\n\u202eb\u0000\u200b  c ')).toBe('a b c');
  expect(shownFileName('Bản sao lưu 🎨.starterbackup')).toBe('Bản sao lưu 🎨.starterbackup');
  const long = shownFileName(`${'🎨'.repeat(300)}-2026.starterbackup`)!;
  expect(Array.from(long)).toHaveLength(60);
  // The last 16 characters are kept (the extension + the end of the date).
  expect(long.endsWith('…' + '026.starterbackup'.slice(-16))).toBe(true);
  expect(long.startsWith('🎨🎨')).toBe(true);
  for (const none of [undefined, null, 5, '', '  ', 'folder/', '\u202e']) expect(shownFileName(none)).toBeUndefined();
});
