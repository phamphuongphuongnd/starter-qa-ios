/** Wires shareFileWith to the platform. Jest never loads this file. */
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { withLockSuspended } from '@/lock/outside';

import { IosFiles } from '../../modules/ios-files';

import { shareFileWith } from './shareFile';

/** App lock: the share sheet is not leaving the app (src/lock/outside.ts) — coming back from it never locks. */
export function shareFile(uri: string, options: Sharing.SharingOptions): Promise<boolean> {
  const share = IosFiles?.share;
  return withLockSuspended(() =>
    shareFileWith(
      {
        isIos: Platform.OS === 'ios',
        isPad: Platform.OS === 'ios' && Platform.isPad,
        nativeShare: share ? (u) => share.call(IosFiles, u) : undefined,
        isAvailable: () => Sharing.isAvailableAsync(),
        expoShare: (u, o) => Sharing.shareAsync(u, o),
      },
      uri,
      options,
    ),
  );
}
