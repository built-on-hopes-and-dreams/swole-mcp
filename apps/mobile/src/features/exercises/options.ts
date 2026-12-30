import { CATEGORIES, EQUIPMENT } from '@swole/shared';

/** The equipment and the categories as picker options, for the filters and the exercise form. */
export const EQUIPMENT_OPTIONS = EQUIPMENT.map((e) => ({ value: e.id, label: e.label }));
export const CATEGORY_OPTIONS = CATEGORIES.map((c) => ({ value: c.id, label: c.label }));
