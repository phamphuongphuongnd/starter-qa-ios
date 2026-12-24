/** App lock pure part: biometric wording, clocks, when it locks, the state machine. */
import {
  awayMs,
  biometricKind,
  canEnableLock,
  INITIAL_LOCK,
  isLockVisible,
  LOCK_AFTER,
  LOCK_AFTER_MS,
  lockReducer,
  lockShieldA11y,
  privacyCoverVisible,
  shouldLockOnReturn,
  type LockEvent,
  type LockState,
} from '../lock';

const none = { face: false, fingerprint: false, iris: false };

describe('biometricKind', () => {
  it('nothing enrolled → null, whatever the hardware', () => {
    expect(biometricKind(false, { face: true, fingerprint: true, iris: true }, false)).toBeNull();
  });
  it('one kind → that kind (Android and iOS)', () => {
    expect(biometricKind(true, { ...none, fingerprint: true }, false)).toBe('fingerprint');
    expect(biometricKind(true, { ...none, face: true }, true)).toBe('face');
  });
  it('several kinds on Android → neutral (A008 B-103); iOS → the first; unknown kind → neutral', () => {
    expect(biometricKind(true, { face: true, fingerprint: true, iris: false }, false)).toBe('biometric');
    expect(biometricKind(true, { face: true, fingerprint: true, iris: false }, true)).toBe('face');
    expect(biometricKind(true, none, false)).toBe('biometric');
    expect(biometricKind(true, none, true)).toBe('biometric');
  });
});

it('App lock needs the phone to have a screen lock', () => {
  expect(canEnableLock({ biometric: 'fingerprint', deviceSecure: true })).toBe(true);
  expect(canEnableLock({ biometric: null, deviceSecure: false })).toBe(false);
});

describe('awayMs / shouldLockOnReturn', () => {
  it('the larger of the two clocks; a clock moved back = long enough (A009 B-42)', () => {
    expect(awayMs({ wall: 0, mono: 0 }, { wall: 10, mono: 50 })).toBe(50);
    expect(awayMs({ wall: 0, mono: 0 }, { wall: 70, mono: 5 })).toBe(70);
    expect(awayMs({ wall: 0 }, { wall: 30, mono: 5 })).toBe(30);
    expect(awayMs({ wall: 0, mono: 9 }, { wall: 30 })).toBe(30);
    expect(awayMs({ wall: 100, mono: 0 }, { wall: 50, mono: 10 })).toBe(Infinity);
    expect(awayMs({ wall: 0, mono: 100 }, { wall: 10, mono: 5 })).toBe(Infinity);
  });

  it('locks only while App lock is on, after "Lock after"', () => {
    const on = (lockAfter: (typeof LOCK_AFTER)[number]) => ({ appLock: true, lockAfter });
    expect(shouldLockOnReturn(on('immediately'), { wall: 0 }, { wall: 0 })).toBe(true);
    expect(shouldLockOnReturn(on('1min'), { wall: 0 }, { wall: 59_999 })).toBe(false);
    expect(shouldLockOnReturn(on('1min'), { wall: 0 }, { wall: 60_000 })).toBe(true);
    expect(shouldLockOnReturn(on('5min'), { wall: 0, mono: 0 }, { wall: 1000, mono: 300_000 })).toBe(true);
    expect(shouldLockOnReturn(on('5min'), { wall: 10_000 }, { wall: 0 })).toBe(true);
    expect(shouldLockOnReturn({ appLock: false, lockAfter: 'immediately' }, { wall: 0 }, { wall: 1e9 })).toBe(false);
    expect(shouldLockOnReturn(on('immediately'), null, { wall: 1e9 })).toBe(false);
    expect(LOCK_AFTER.map((k) => LOCK_AFTER_MS[k])).toEqual([0, 60_000, 300_000]);
  });
});

it('lock screen only after onboarding; privacy cover only with App lock on and the app not in front', () => {
  expect(isLockVisible(true, true)).toBe(true);
  expect(isLockVisible(false, true)).toBe(false);
  expect(isLockVisible(true, false)).toBe(false);
  expect(privacyCoverVisible(true, 'background')).toBe(true);
  expect(privacyCoverVisible(true, 'inactive')).toBe(true);
  expect(privacyCoverVisible(true, 'active')).toBe(false);
  expect(privacyCoverVisible(false, 'background')).toBe(false);
});

it('shield props hide the screens from screen readers only while covered', () => {
  expect(lockShieldA11y(true)).toEqual({ importantForAccessibility: 'no-hide-descendants', accessibilityElementsHidden: true });
  expect(lockShieldA11y(false)).toEqual({ importantForAccessibility: 'auto', accessibilityElementsHidden: false });
});

describe('lockReducer', () => {
  const run = (events: LockEvent[], from: LockState = INITIAL_LOCK) => events.reduce(lockReducer, from);
  const on = { appLock: true, lockAfter: '1min' as const };

  it('start locks when App lock is on', () => {
    expect(run([{ type: 'start', settings: { appLock: true } }]).locked).toBe(true);
    expect(run([{ type: 'start', settings: { appLock: false } }]).locked).toBe(false);
  });

  it('a real return after "Lock after" locks and counts as a return; a short one only counts', () => {
    const long = run([{ type: 'background', now: 0, mono: 0 }, { type: 'foreground', now: 61_000, mono: 61_000, settings: on }]);
    expect(long).toMatchObject({ locked: true, returns: 1, backgroundedAt: null, backgroundedMono: null });
    const short = run([{ type: 'background', now: 0 }, { type: 'foreground', now: 1000, settings: on }]);
    expect(short).toMatchObject({ locked: false, returns: 1 });
  });

  it('only the first background counts (Android sends it again)', () => {
    const s = run([{ type: 'background', now: 0 }, { type: 'background', now: 50_000 }]);
    expect(s.backgroundedAt).toBe(0);
    expect(s.backgroundedMono).toBeNull();
  });

  it('a sheet of ours open: going away is not leaving, coming back is not a return (A009 B-41)', () => {
    const s = run([{ type: 'suspend' }, { type: 'background', now: 0 }, { type: 'foreground', now: 1e9, settings: on }, { type: 'resume' }]);
    expect(s).toMatchObject({ locked: false, returns: 0, suspended: 0, backgroundedAt: null });
    // a foreground with no background before it (iOS inactive → active) is not a return either
    expect(run([{ type: 'foreground', now: 5, settings: on }]).returns).toBe(0);
  });

  it('suspended while already away: back does not lock (the sheet resumed it)', () => {
    const s = run([{ type: 'background', now: 0 }, { type: 'suspend' }, { type: 'foreground', now: 1e9, settings: on }]);
    expect(s).toMatchObject({ locked: false, returns: 0 });
  });

  it('stays locked across a short return; unlocked once; resume never below 0', () => {
    const locked = run([{ type: 'start', settings: { appLock: true } }, { type: 'background', now: 0 }, { type: 'foreground', now: 1, settings: on }]);
    expect(locked.locked).toBe(true);
    const open = lockReducer(locked, { type: 'unlocked' });
    expect(open.locked).toBe(false);
    expect(lockReducer(open, { type: 'unlocked' })).toBe(open);
    expect(lockReducer(INITIAL_LOCK, { type: 'resume' }).suspended).toBe(0);
  });

  it('disabled clears the lock but keeps a sheet still open', () => {
    const s = run([{ type: 'start', settings: { appLock: true } }, { type: 'suspend' }, { type: 'background', now: 3 }, { type: 'disabled' }]);
    expect(s).toEqual({ ...INITIAL_LOCK, suspended: 1 });
  });
});
