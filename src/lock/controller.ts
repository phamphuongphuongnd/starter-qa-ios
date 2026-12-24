/**
 * App lock at runtime: one store for the whole app (the root gate reads it), "leaving on purpose" (withLockSuspended), and
 * the two things that ask the system prompt — unlocking, and confirming the owner before App lock is turned on / off.
 * Pure transitions: ./lock.ts. The phone: ./native.ts (behind AuthAdapter, so Jest passes a fake).
 */
import { INITIAL_LOCK, lockReducer, type AuthCapability, type LockEvent, type LockState } from './lock';

type Listener = () => void;

export function createLockStore(initial: LockState = INITIAL_LOCK) {
  let state = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => state,
    dispatch(e: LockEvent) {
      const next = lockReducer(state, e);
      if (next === state) return;
      state = next;
      listeners.forEach((l) => l());
    },
    subscribe(l: Listener) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}
export type LockStore = ReturnType<typeof createLockStore>;

/** The app's lock store. */
export const lockStore = createLockStore();

/**
 * Runs a system sheet the app opens itself — photo / file / folder picker, share sheet, print, the unlock prompt — without
 * it counting as leaving the app: "Lock after: Immediately" would otherwise lock the user out after every share (A009 B-41).
 * For something that resolves as soon as the other screen STARTS (a link, the phone's Settings) use openOutsideApp.
 */
export async function withLockSuspended<T>(fn: () => Promise<T>, store: LockStore = lockStore): Promise<T> {
  store.dispatch({ type: 'suspend' });
  try {
    return await fn();
  } finally {
    store.dispatch({ type: 'resume' });
  }
}

/** Answer of the system prompt. 'cancel' = the user closed it; 'lockout' = too many tries for now. */
export type AuthResult = 'success' | 'cancel' | 'lockout' | 'unavailable' | 'failed';

export interface AuthText {
  /** Prompt title ("Unlock Starter"). */
  prompt: string;
  /** iOS cancel button. */
  cancel: string;
}

export interface AuthAdapter {
  capability(): Promise<AuthCapability>;
  /** System prompt: biometrics, with the phone's PIN / pattern / passcode as fallback. */
  authenticate(text: AuthText): Promise<AuthResult>;
  /** Closes a prompt still open (A006 B-53: one the system dropped would block the next). */
  cancel(): Promise<void>;
}

/** The prompt, held off from locking while it is up, after closing any prompt left over. */
async function ask(adapter: AuthAdapter, text: AuthText, store: LockStore): Promise<AuthResult> {
  await adapter.cancel();
  return withLockSuspended(() => adapter.authenticate(text), store);
}

/**
 * 'no_method' = the phone's screen lock was removed after App lock was turned on: nothing is left to ask, so the app
 * opens (removing the screen lock itself needed the phone's PIN, so this opens nothing new).
 */
export type UnlockOutcome = AuthResult | 'no_method';

/** The lock screen's Unlock (and the prompt it opens by itself). */
export async function unlockApp(adapter: AuthAdapter, text: AuthText, store: LockStore = lockStore): Promise<UnlockOutcome> {
  const cap = await adapter.capability();
  if (!cap.deviceSecure) {
    store.dispatch({ type: 'unlocked' });
    return 'no_method';
  }
  const r = await ask(adapter, text, store);
  if (r === 'success') store.dispatch({ type: 'unlocked' });
  return r;
}

/** 'no_screen_lock' = the phone has no screen lock: App lock can't be turned on (and turning it off asks nothing). */
export type ConfirmOutcome = 'ok' | 'no_screen_lock' | Exclude<AuthResult, 'success'>;

/** Settings: the owner proves it is them before App lock is turned on or off. */
export async function confirmOwner(adapter: AuthAdapter, text: AuthText, store: LockStore = lockStore): Promise<ConfirmOutcome> {
  const cap = await adapter.capability();
  if (!cap.deviceSecure) return 'no_screen_lock';
  const r = await ask(adapter, text, store);
  return r === 'success' ? 'ok' : r;
}
