/** @jest-environment node */
import { shownFileName } from '../pickedName';

it('shownFileName: last part only, hidden characters out, at most 60 characters with the end kept', () => {
  expect(shownFileName('ChibiSketch-2026-12-08.chibibackup')).toBe('ChibiSketch-2026-12-08.chibibackup');
  expect(shownFileName('../../data/x.chibibackup')).toBe('x.chibibackup');
  expect(shownFileName('C:\\tmp\\x.chibibackup')).toBe('x.chibibackup');
  expect(shownFileName(' a\n\u202eb\u0000\u200b  c ')).toBe('a b c');
  expect(shownFileName('Bản sao lưu 🎨.chibibackup')).toBe('Bản sao lưu 🎨.chibibackup');
  const long = shownFileName(`${'🎨'.repeat(300)}-2026.chibibackup`)!;
  expect(Array.from(long)).toHaveLength(60);
  expect(long.endsWith('2026.chibibackup')).toBe(true);
  expect(long.startsWith('🎨🎨')).toBe(true);
  for (const none of [undefined, null, 5, '', '  ', 'folder/', '\u202e']) expect(shownFileName(none)).toBeUndefined();
});
