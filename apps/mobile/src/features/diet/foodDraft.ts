/**
 * A new food's values handed from a scan to the food editor (D-4): Open Food Facts' product or the
 * label reader's draft, with the nutrients read from the label to highlight for checking. Too big
 * for a route parameter, so it waits here until the editor takes it. RN-free.
 */
import { createStore } from 'zustand/vanilla';
import type { NutrientId } from '@swole/shared';

export interface FoodDraft {
  name: string;
  brand: string | null;
  barcode: string | null;
  basis: { amount: number; unit: 'g' | 'ml' | 'unit' };
  values: Partial<Record<NutrientId, number>>;
  /** Nutrients read from a label photo: each highlighted for the user to check (2.5 Label). */
  read: NutrientId[];
  portions: { measureId: string | null; label: string; basisAmount: number }[];
  source: 'label' | 'off';
  sourceRef: string | null;
  /** Shown above the form: where the values came from. */
  note: string;
}

export const foodDraft = createStore<{ draft: FoodDraft | null }>(() => ({ draft: null }));

/** The waiting draft, once: the editor takes it when it opens. */
export function takeFoodDraft(): FoodDraft | null {
  const d = foodDraft.getState().draft;
  foodDraft.setState({ draft: null });
  return d;
}
