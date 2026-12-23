import { useNavigation } from 'expo-router';
import { useEffect, useRef } from 'react';

/** For a tab screen: a tap on the tab that is already open runs `toTop` (scroll back to the start). */
export function useTopOnTabPress(toTop: () => void): void {
  const navigation = useNavigation();
  const latest = useRef(toTop);
  useEffect(() => {
    latest.current = toTop;
  });
  useEffect(
    () =>
      navigation.addListener('tabPress' as never, () => {
        if (navigation.isFocused()) latest.current();
      }),
    [navigation],
  );
}
