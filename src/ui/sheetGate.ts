import { useCallback, useState } from 'react';

export type SheetPhase = 'open' | 'asking' | 'leaving';

/**
 * The ONE way out of a sheet. Swipe down, tap outside, Android Back, the screen reader's Close and a button of the sheet
 * all call `request`; nothing else closes it.
 * - unsaved changes (`dirty`) → 'asking' ("Discard changes?"): `keep` goes back to 'open', `discard` goes on to 'leaving';
 * - otherwise 'leaving': the sheet slides away, then its `onClose` runs — once, however often and however fast `request`
 *   is called.
 * `leave` skips the question (after Save).
 */
export function useSheetGate(dirty: boolean) {
  const [phase, setPhase] = useState<SheetPhase>('open');
  const request = useCallback(() => setPhase((p) => (p === 'leaving' ? p : dirty ? 'asking' : 'leaving')), [dirty]);
  const keep = useCallback(() => setPhase((p) => (p === 'asking' ? 'open' : p)), []);
  const leave = useCallback(() => setPhase('leaving'), []);
  return { phase, asks: dirty, request, keep, leave };
}
export type SheetGate = ReturnType<typeof useSheetGate>;

/** What a screen can ask its sheet (through `ref`): `close()` = like a swipe, asks when dirty; `leave()` = already saved. */
export interface SheetHandle {
  close: () => void;
  leave: () => void;
}
