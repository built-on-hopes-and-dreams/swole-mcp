import { useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';

/**
 * False until this screen's push animation has finished, then true for good (ADR 0003). A heavy
 * screen renders its shell + skeletons first, so the slide starts on the next frame, and mounts
 * the heavy part once it is on screen. Uses native-stack's documented `transitionEnd` event
 * (https://reactnavigation.org/docs/native-stack-navigator#events). A screen that opens without
 * a transition (app launch, deep link) never gets that event, so `fallbackMs` covers it.
 */
export function useTransitionReady(fallbackMs = 500): boolean {
  const navigation = useNavigation();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready) return;
    const off = navigation.addListener('transitionEnd' as never, ((e: { data?: { closing?: boolean } }) => {
      if (!e.data?.closing) setReady(true);
    }) as never);
    const timer = setTimeout(() => setReady(true), fallbackMs);
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [navigation, ready, fallbackMs]);
  return ready;
}
