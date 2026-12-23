/**
 * Files a save is bringing into the app right now: already (partly) in results/ or designs/, their row not written yet.
 * The orphan clean-up (housekeeping.ts, ~2 s after the app opens) must not take them for leftovers of a killed save.
 */
const stems = new Set<string>();

/** Name of the file without folder and extensions: covers the thumb, the colour picture and the `incoming/….part`. */
const stemOf = (path: string) => (path.split('/').pop() ?? '').split('.')[0]!;

export async function whileInFlight<T>(path: string, run: () => Promise<T>): Promise<T> {
  const stem = stemOf(path);
  stems.add(stem);
  try {
    return await run();
  } finally {
    stems.delete(stem);
  }
}

/** A file waiting for the person to save it (native/keepFile.ts): not a leftover while this app runs. Names are never used twice. */
export const holdFromCleanup = (path: string) => void stems.add(stemOf(path));

export const isInFlight = (path: string) => stems.has(stemOf(path));
