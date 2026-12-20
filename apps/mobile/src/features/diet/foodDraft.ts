/**
 * A new food's values handed from a scan to the food editor (D-4): Open Food Facts' product or the
 * label reader's draft, with the nutrients read from the label to highlight for checking. Too big
 * for a route parameter, so it waits here until the editor takes it. RN-free.
 */
import { createStore } from 'zustand/vanilla';
import type { LabelDraft, NutrientId } from '@swole/shared';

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

/** A label reader's draft (shared parseLabel) as a food draft: every value read is highlighted for checking. */
export function labelToDraft(d: LabelDraft, barcode: string | null): FoodDraft {
  return {
    name: '',
    brand: null,
    barcode,
    basis: d.basis,
    values: d.values,
    read: d.read,
    portions: d.serveAmount ? [{ measureId: null, label: 'Serving', basisAmount: d.serveAmount }] : [],
    source: 'label',
    sourceRef: barcode,
    note: d.read.length ? `Read from the label: check each highlighted value, and give it a name.` : "Nothing could be read from the photo: type the values from the label.",
  };
}
