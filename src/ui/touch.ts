import { size } from '@/theme/tokens';

/**
 * Smallest touch AND accessibility frame for anything pressable (48 dp, token tap-min). Reach it with the pressable's
 * own size — a smaller look sits inside the 48 frame (A008 B-75); hitSlop widens touches but not the frame TalkBack /
 * Switch Access use.
 */
export const TOUCH_MIN: number = size.tapMin;
