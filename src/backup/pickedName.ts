const MAX = 60;
const TAIL = 16;

/** Control, zero-width and text-direction characters (no \p{…}: not every Hermes has it). */
const hidden = (c: number) =>
  c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0xad || c === 0x61c || (c >= 0x200b && c <= 0x200f) || (c >= 0x2028 && c <= 0x202e) || (c >= 0x2060 && c <= 0x206f) || c === 0xfeff;

/**
 * The picked file's name, to SHOW only (password sheet): it comes from another app, so never use it as a path. Last part
 * of a path, no control / direction characters (they can disguise a name), at most 60 characters with the end kept
 * ("Starter-backup-2026-….starterbackup"). undefined = nothing to show.
 */
export function shownFileName(name: unknown): string | undefined {
  if (typeof name !== 'string') return undefined;
  const clean = Array.from(name.split(/[\\/]/).pop() ?? '', (c) => (hidden(c.codePointAt(0)!) ? ' ' : c))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(clean);
  if (!chars.length) return undefined;
  return chars.length <= MAX ? clean : `${chars.slice(0, MAX - TAIL - 1).join('')}…${chars.slice(-TAIL).join('')}`;
}
