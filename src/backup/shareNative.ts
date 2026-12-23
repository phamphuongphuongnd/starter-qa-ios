/** Wires shareFileWith to the platform. Jest never loads this file. */
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { IosFiles } from '../../modules/ios-files';

import { shareFileWith } from './shareFile';

export function shareFile(uri: string, options: Sharing.SharingOptions): Promise<boolean> {
  const share = IosFiles?.share;
  return shareFileWith(
    {
      isIos: Platform.OS === 'ios',
      isPad: Platform.OS === 'ios' && Platform.isPad,
      nativeShare: share ? (u) => share.call(IosFiles, u) : undefined,
      isAvailable: () => Sharing.isAvailableAsync(),
      expoShare: (u, o) => Sharing.shareAsync(u, o),
    },
    uri,
    options,
  );
}
