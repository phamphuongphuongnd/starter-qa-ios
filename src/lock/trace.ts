/**
 * A few `[lock]` lines in logcat (`adb logcat -s ReactNativeJS`) so a device run shows which lifecycle events the lock saw
 * (A009 B-42 / B-43). Event names and counts only, no data. Through devLog: development and QA (EXPO_PUBLIC_DEV_BENCH=1)
 * builds only, nothing in a store build; silent in Jest.
 */
import { devLog } from '@/diag/devLog';

export function lockTrace(what: string, data?: Record<string, unknown>, on: boolean = !process.env.JEST_WORKER_ID): void {
  if (on) devLog(`[lock] ${what}${data ? ` ${JSON.stringify(data)}` : ''}`);
}
