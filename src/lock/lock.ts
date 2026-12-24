/**
 * App lock, pure part (from A009 src/lock/lock.ts, without the app's own PIN): when the app locks, what the phone offers to
 * unlock it, the privacy cover for the app switcher, and the lock state machine the root gate runs. Unlocking is always
 * the SYSTEM prompt — fingerprint / face, and the phone's own PIN / pattern / password as its fallback.
 */

/** "Lock after": time in the background before the app asks again. */
export const LOCK_AFTER = ['immediately', '1min', '5min'] as const;
export type LockAfter = (typeof LOCK_AFTER)[number];
export const LOCK_AFTER_MS: Readonly<Record<LockAfter, number>> = { immediately: 0, '1min': 60_000, '5min': 300_000 };

/**
 * Which biometric the system prompt will ask for, as far as the app can know. Android reports what the HARDWARE supports,
 * not what is enrolled or strong enough (A008 B-103: the A13's face is Class 2, the prompt asks for a fingerprint), so with
 * several kinds the wording stays neutral: 'biometric'.
 */
export type BiometricKind = 'face' | 'fingerprint' | 'iris' | 'biometric';

export function biometricKind(enrolled: boolean, types: { face: boolean; fingerprint: boolean; iris: boolean }, ios: boolean): BiometricKind | null {
  if (!enrolled) return null;
  const kinds = (['face', 'fingerprint', 'iris'] as const).filter((k) => types[k]);
  // iOS phones have exactly one (Face ID or Touch ID), and it is the one the prompt uses.
  if (ios || kinds.length === 1) return kinds[0] ?? 'biometric';
  return 'biometric';
}

/** What the phone offers (expo-local-authentication, ./native.ts). */
export interface AuthCapability {
  /** A biometric is enrolled and usable. */
  biometric: BiometricKind | null;
  /** The phone has a screen lock (PIN / pattern / password / passcode): the prompt's fallback, and what App lock needs. */
  deviceSecure: boolean;
}

/** App lock can only be turned on when the phone itself has a screen lock — otherwise nothing could ever be asked. */
export const canEnableLock = (cap: AuthCapability): boolean => cap.deviceSecure;

/**
 * A moment on two clocks: `wall` = Date.now(), `mono` = performance.now() (the user can't set it). The monotonic one may
 * stop while the phone sleeps deeply, the wall one can be moved back (A009 B-42) — so time away is the larger of the two,
 * and a clock that went backwards counts as "long enough".
 */
export interface ClockReading {
  wall: number;
  mono?: number | null;
}

/** Time spent away between two readings. Infinity when a clock went backwards. */
export function awayMs(from: ClockReading, to: ClockReading): number {
  const wall = to.wall - from.wall;
  if (wall < 0) return Infinity;
  const mono = from.mono != null && to.mono != null ? to.mono - from.mono : 0;
  if (mono < 0) return Infinity;
  return Math.max(wall, mono);
}

export interface LockSettings {
  appLock: boolean;
  lockAfter: LockAfter;
}

/** Back from the background after at least "Lock after" → locked again (only while App lock is on). */
export function shouldLockOnReturn(s: LockSettings, from: ClockReading | null, to: ClockReading): boolean {
  if (!s.appLock || from == null) return false;
  return awayMs(from, to) >= LOCK_AFTER_MS[s.lockAfter];
}

/** The lock screen is up only after onboarding (a fresh install has nothing to hide). */
export const isLockVisible = (onboarded: boolean, locked: boolean): boolean => onboarded && locked;

/**
 * "App content is hidden in the app switcher": a plain cover whenever the app is not in front while App lock is on (iOS
 * takes its snapshot after 'inactive'; Android hides the Recents thumbnail natively, ./recents.ts).
 */
export const privacyCoverVisible = (appLock: boolean, appState: string): boolean => appLock && appState !== 'active';

/** Props of the shield around the app's screens: hidden from screen readers while covered (A008 B-70). */
export function lockShieldA11y(hidden: boolean) {
  return {
    importantForAccessibility: hidden ? ('no-hide-descendants' as const) : ('auto' as const),
    accessibilityElementsHidden: hidden,
  };
}

// ---------------------------------------------------------------- state machine (root gate)

export interface LockState {
  locked: boolean;
  /** When the app last went to the background (wall ms), null while in front. */
  backgroundedAt: number | null;
  /** The same moment on the monotonic clock. */
  backgroundedMono: number | null;
  /** System sheets the app opened itself (picker, share, prompt…): leaving for them never locks. */
  suspended: number;
  /**
   * Real returns from the background so far (not from a sheet of ours). The lock screen opens the prompt by itself when it
   * comes up and on each real return (A009 B-44) — never because our own prompt / PIN screen paused the app, which would
   * open it again and again after a cancel.
   */
  returns: number;
}

export type LockEvent =
  | { type: 'start'; settings: Pick<LockSettings, 'appLock'> }
  | { type: 'background'; now: number; mono?: number | null }
  | { type: 'foreground'; now: number; mono?: number | null; settings: LockSettings }
  | { type: 'unlocked' }
  | { type: 'suspend' }
  | { type: 'resume' }
  /** App lock turned off (Settings, "Delete all data"). */
  | { type: 'disabled' };

export const INITIAL_LOCK: LockState = Object.freeze({ locked: false, backgroundedAt: null, backgroundedMono: null, suspended: 0, returns: 0 });

export function lockReducer(state: LockState, e: LockEvent): LockState {
  switch (e.type) {
    case 'start':
      return { ...state, locked: e.settings.appLock };
    case 'background':
      // Only the first one counts (Android may send it again), and never while a sheet of ours is open.
      if (state.suspended > 0 || state.backgroundedAt != null) return state;
      return { ...state, backgroundedAt: e.now, backgroundedMono: e.mono ?? null };
    case 'foreground': {
      const from = state.backgroundedAt == null ? null : { wall: state.backgroundedAt, mono: state.backgroundedMono };
      const real = from != null && state.suspended === 0;
      const lock = real && shouldLockOnReturn(e.settings, from, { wall: e.now, mono: e.mono });
      return { ...state, backgroundedAt: null, backgroundedMono: null, locked: state.locked || lock, returns: state.returns + (real ? 1 : 0) };
    }
    case 'unlocked':
      return state.locked ? { ...state, locked: false } : state;
    case 'suspend':
      return { ...state, suspended: state.suspended + 1 };
    case 'resume':
      return { ...state, suspended: Math.max(0, state.suspended - 1) };
    case 'disabled':
      // A sheet still open keeps its count: its own `resume` comes later.
      return { ...INITIAL_LOCK, suspended: state.suspended };
  }
}

/** Pause before the prompt opens by itself, so the lock screen is on the screen first (Android needs a resumed activity). */
export const AUTO_UNLOCK_DELAY_MS = 350;
