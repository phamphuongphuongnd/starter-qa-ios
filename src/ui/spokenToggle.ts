import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

import { t } from '@/i18n';

/**
 * TalkBack reads "on" / "off" when it comes to a switch made of a `Pressable`, but nothing when a double-tap turns it. This says
 * the new state once the switch has it, and nothing when the press changed nothing. Call the result in `onPress`.
 * VoiceOver reads the new state by itself.
 */
export function useSpokenToggle(on: boolean | undefined): () => void {
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    if (on != null && Platform.OS === 'android') AccessibilityInfo.announceForAccessibility(t(on ? 'common:toggle.on' : 'common:toggle.off'));
  }, [on]);
  return () => {
    pressed.current = true;
  };
}
