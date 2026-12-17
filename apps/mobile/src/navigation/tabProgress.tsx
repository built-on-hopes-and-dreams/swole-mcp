import { createContext, useContext, type PropsWithChildren } from 'react';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';

const TabProgress = createContext<SharedValue<number> | null>(null);

/**
 * Where the tab pager is, as a tab index that is fractional mid-swipe (2.4 = 40% of the way from the
 * third tab to the fourth), on the UI thread, so the control pane's highlight follows the finger
 * (ADR 0042). `SwipeTabSlot` writes it; `ControlPane` reads it.
 */
export function TabProgressProvider({ initial, children }: PropsWithChildren<{ initial: number }>) {
  const progress = useSharedValue(initial);
  return <TabProgress.Provider value={progress}>{children}</TabProgress.Provider>;
}

export function useTabProgress(): SharedValue<number> {
  const progress = useContext(TabProgress);
  if (!progress) throw new Error('useTabProgress needs a TabProgressProvider (the tabs layout).');
  return progress;
}
