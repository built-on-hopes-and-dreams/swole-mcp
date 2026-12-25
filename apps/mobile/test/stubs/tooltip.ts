// A tooltip without the top layer: what is showing now.
import { createRef } from 'react';
export const tooltip: { shown: string | null } = { shown: null };
export const useTooltip = (text: string) => ({
  ref: createRef<never>(),
  show: () => void (tooltip.shown = text),
  hide: () => void (tooltip.shown = null),
});
