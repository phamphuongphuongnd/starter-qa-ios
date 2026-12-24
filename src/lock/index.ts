/**
 * App lock block (fingerprint / face / the phone's PIN through the system prompt). README.md in this folder:
 * how it is wired, the one switch, and the "leaving the app" API other blocks call (./outside.ts).
 */
export { AppLockSettings } from './AppLockSettings';
export { appLockConfig, type AppLockConfig } from './config';
export { lockStore, type AuthAdapter, type AuthResult } from './controller';
export { LockGate } from './LockGate';
export { LOCK_AFTER, type LockAfter } from './lock';
export { openOutsideApp, withLockSuspended } from './outside';
