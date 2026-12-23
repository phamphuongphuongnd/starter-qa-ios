/**
 * One way to open the system share sheet for a local file (backup file; result photos and videos).
 * iPad (iOS QA B3): expo-sharing leaves the share popover unanchored when it is opened from a formSheet route
 * (compact width inside a regular window) and UIKit aborts the app, so iPad goes through modules/ios-files `share`,
 * which always anchors it. iPhone, Android and a build without that function keep expo-sharing as before.
 * iOS file names: a declared type makes expo-sharing add that type's own extension when the file has another one, so a
 * picture was offered as "….jpg.jpeg" (image/jpeg → jpeg). Our files always have the right extension, so on iOS no type
 * is declared. Android needs it for the intent.
 */
import type { SharingOptions } from 'expo-sharing';

export interface ShareDeps {
  /** Platform.OS === 'ios' && Platform.isPad */
  isPad: boolean;
  isIos: boolean;
  /** modules/ios-files `share`, when the build has it. */
  nativeShare?: (uri: string) => Promise<void>;
  isAvailable: () => Promise<boolean>;
  expoShare: (uri: string, options: SharingOptions) => Promise<void>;
}

/** false = sharing is not available on this device (nothing was shown). */
export async function shareFileWith(deps: ShareDeps, uri: string, options: SharingOptions): Promise<boolean> {
  if (deps.isPad && deps.nativeShare) {
    await deps.nativeShare(uri);
    return true;
  }
  if (!(await deps.isAvailable())) return false;
  await deps.expoShare(uri, deps.isIos ? { ...options, mimeType: undefined, UTI: undefined } : options);
  return true;
}
