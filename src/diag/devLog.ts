/**
 * Timing / diagnostic lines for the emulator and A13 runs (logcat ReactNativeJS). On only in development builds and QA
 * release builds made with EXPO_PUBLIC_DEV_BENCH=1 (qa-ios.yml): a store build logs nothing from these (Step 6 audit),
 * and the minifier drops the calls because the flag is a build-time constant.
 */
const ON = __DEV__ || process.env.EXPO_PUBLIC_DEV_BENCH === '1';

export function devLog(msg: string): void {
  if (ON) console.log(msg);
}
