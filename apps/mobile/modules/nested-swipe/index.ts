import type { ComponentType } from 'react';
import type { NativeSyntheticEvent, ViewProps } from 'react-native';
import { requireNativeView } from 'expo';

/**
 * Holds a horizontal ScrollView inside a swipeable page (android/…/NestedSwipeView.kt, ADR 0045):
 * the scroller keeps its sideways drags, and a sideways drag that starts at the scroller's end
 * reports `onEdgeSwipe` so the page can move to the tab that way.
 */
export interface NestedSwipeProps extends ViewProps {
  /** `step` -1: towards the tab on the left; 1: towards the tab on the right. */
  onEdgeSwipe: (e: NativeSyntheticEvent<{ step: -1 | 1 }>) => void;
}

export const NestedSwipeView: ComponentType<NestedSwipeProps> = requireNativeView<NestedSwipeProps>('NestedSwipe');
