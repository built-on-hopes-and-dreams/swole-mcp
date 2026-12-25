/**
 * The user's lifestyle settings as an aggregate, kept live, for code that has the engine but not the
 * user scope (sheets render at the app root).
 */
import type { LifestyleSettings } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { useAggregate } from '../../data/hooks';

export const SETTINGS_TABLES = ['lifestyle_settings', 'work_days', 'tracked_measurements', 'source_preferences', 'reminder_settings'] as const;

/** The settings (made with the account; null only before the first sync lands). */
export const useSettingsOf = (engine: Engine): LifestyleSettings | null => useAggregate(engine, 'lifestyle_settings', {}, SETTINGS_TABLES)?.value ?? null;
