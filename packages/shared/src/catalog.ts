/**
 * Catalogue releases (ADR 0051, build spec §5.9). `GET /v1/catalog/:domain?since=<rev>` returns
 * every catalogue row of the domain's tables changed after `since`: the changed parents (their
 * `catalog_rev` is above it) with all of their children, so the phone replaces each changed item
 * whole, and the newest release. Rows are the generated row codecs (rows.gen.ts).
 */
import { z } from 'zod';
import { ROW } from './db/rows.gen.ts';

/** Each domain's tables: the parent (with `catalog_rev`) first, then the tables keyed by it. */
export const CATALOG_TABLES = {
  exercises: {
    parent: 'exercises',
    key: 'exercise_id',
    children: ['exercise_aliases', 'exercise_muscles', 'exercise_category_links', 'exercise_equipment', 'exercise_metrics', 'exercise_set_types', 'exercise_search_vectors'],
  },
} as const;
export type CatalogDomain = keyof typeof CATALOG_TABLES;
export const CATALOG_DOMAINS = Object.keys(CATALOG_TABLES) as CatalogDomain[];

export const exerciseReleaseSchema = z.object({
  domain: z.literal('exercises'),
  /** The newest release of the domain; the phone asks again with it. */
  rev: z.int().min(0),
  since: z.int().min(0),
  tables: z.object({
    exercises: z.array(ROW.exercises),
    exercise_aliases: z.array(ROW.exercise_aliases),
    exercise_muscles: z.array(ROW.exercise_muscles),
    exercise_category_links: z.array(ROW.exercise_category_links),
    exercise_equipment: z.array(ROW.exercise_equipment),
    exercise_metrics: z.array(ROW.exercise_metrics),
    exercise_set_types: z.array(ROW.exercise_set_types),
    exercise_search_vectors: z.array(ROW.exercise_search_vectors),
  }),
});
export type ExerciseRelease = z.infer<typeof exerciseReleaseSchema>;
