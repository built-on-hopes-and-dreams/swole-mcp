/**
 * Report a value (D-13): a user tells us a food's value looks wrong. Insert-only for the user, read
 * and fixed by us (app.food_reports, server-owned); a fixed value reaches the user's past entries
 * through apply_food_to_past.
 */
import { z } from 'zod';
import { NUTRIENT_IDS } from './nutrients.ts';

export const foodReportRequestSchema = z.strictObject({
  foodId: z.string().min(1).max(120),
  revision: z.number().int().min(1),
  /** The nutrient that looks wrong; null for the food as a whole (its name, its portions). */
  nutrientId: z.enum(NUTRIENT_IDS).nullable().default(null),
  valueSeen: z.number().finite().min(0).nullable().default(null),
  valueExpected: z.number().finite().min(0).nullable().default(null),
  note: z.string().max(500).default(''),
});
export type FoodReportRequest = z.input<typeof foodReportRequestSchema>;
export type FoodReportResponse = { id: string };
