import * as Haptics from 'expo-haptics';

/** Light tick on a favourite / chip / segmented change, "success" on save. Never throws. */
export const haptics = {
  tick: (): void => void Haptics.selectionAsync().catch(() => {}),
  success: (): void => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  error: (): void => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}),
};
