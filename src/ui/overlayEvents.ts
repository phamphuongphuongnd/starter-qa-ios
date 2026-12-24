/**
 * "A kit overlay (Sheet / ConfirmDialog) has just been shown" — every RN <Modal> of the kit reports its onShow here.
 * Android: React Native may re-create a Modal's dialog window when the app comes back to the front, and a re-created window
 * goes on top of the others; App lock (src/lock/LockGate.tsx) listens and puts its lock screen back on top. Nothing else needs it.
 */
type Listener = () => void;
const listeners = new Set<Listener>();

export function overlayShown(): void {
  listeners.forEach((l) => l());
}

export function onOverlayShown(l: Listener): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
