/** File systems differ in letter case (and iOS in how accents are stored): the same for one of them = taken. */
const key = (name: string) => name.normalize('NFC').toLowerCase();

/**
 * `name`, or the first free "name (2).ext", "name (3).ext"… when the folder already has it. A backup never replaces a file
 * of the user's: the earlier one may be the better one (with videos, or complete).
 */
export function freeName(name: string, taken: Iterable<string>): string {
  const used = new Set(Array.from(taken, key));
  if (!used.has(key(name))) return name;
  const dot = name.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let n = 2; ; n++) {
    const next = `${stem} (${n})${ext}`;
    if (!used.has(key(next))) return next;
  }
}
