/**
 * The diet screens' reads, all from the phone's mirror and kept live (an agent's change over MCP
 * shows on every open screen at once, X-5): a day through `get_day`, plans through
 * `get_nutrition_plan`, the settings and foods as aggregates.
 */
import { useMemo } from 'react';
import { CATALOGUE_ACCOUNT, foodOwner, type Food, type LifestyleSettings } from '@swole/shared';
import { useAggregate, useLocal } from '../../data/hooks';
import { useQuery } from '../../data/query';
import { useProfile } from '../profile/data';
import { useUserScope } from '../../user/UserScope';
import { useShownDay } from './days';
import { dietUnits, type DietUnits } from './format';
import { useSettingsOf } from './settings';

export const FOOD_TABLES = ['foods', 'food_revisions', 'recipe_ingredients', 'food_portions'] as const;

/** The user's lifestyle settings (made with the account; null only before the first sync lands). */
export function useLifestyleSettings(): LifestyleSettings | null {
  const { engine } = useUserScope();
  return useSettingsOf(engine);
}

/** Whether figures that reveal energy or body weight are hidden (X-6). */
export const useHideNumbers = (): boolean => useLifestyleSettings()?.hideNumbers ?? false;

export function useDietUnits(): DietUnits {
  const { units } = useProfile();
  return useMemo(() => dietUnits(units), [units]);
}

/** One day of food (get_day): entries, totals with coverage and references, kind, target, slots, water, steps. */
export function useFoodDay(day: string) {
  const { engine } = useUserScope();
  return useQuery(engine, 'get_day', { day });
}

/** The plan in force on a day, proposals waiting for the user, history (get_nutrition_plan). */
export function useNutritionPlans(day: string) {
  const { engine } = useUserScope();
  return useQuery(engine, 'get_nutrition_plan', { day });
}

/** A food (catalogue or the user's own) with its stored root (version, archived), kept live. */
export function useFood(id: string | null): { value: Food; root: Record<string, unknown> } | null {
  const { engine } = useUserScope();
  return useAggregate(engine, 'food', id ? { id } : null, FOOD_TABLES, { owner: id ? foodOwner(engine.owner, id) : undefined });
}

export const isCatalogueFood = (id: string) => foodOwner('', id) === CATALOGUE_ACCOUNT;

/** The day being shown with its food and plans, for the pages about it (Lifestyle, the Food day). */
export function useShownFood() {
  const day = useShownDay();
  return { day, units: useDietUnits(), hide: useHideNumbers(), food: useFoodDay(day).data, plans: useNutritionPlans(day).data };
}

/** The user's saved meals by name. */
export function useSavedMeals() {
  const { engine } = useUserScope();
  return useLocal(engine, ['saved_meals', 'saved_meal_items'], () => engine.aggregates('saved_meal', { archived_at: null }, [['name', 'asc']]).map((x) => x.value), []);
}
