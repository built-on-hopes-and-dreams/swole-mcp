/**
 * What Log food shows with an empty search box (lifestyle 2.10, D-1): Recent (the last
 * DIET.recentFoods distinct foods), Frequent for this meal (the top DIET.frequentPerMeal by count in
 * that slot over DIET.frequentWindowDays), My foods and Supplements, each as a short row: name,
 * source, energy per default portion and the portion it was last logged with (re-log in one tap).
 * Reads the phone's mirror and the catalogue (`cat`) in one query each; RN-free, so tests run them on
 * the food pack.
 */
import { grouped } from '../../lib/grouped';
import { CATALOGUE_ACCOUNT, DIET, type BasisUnit, type FoodKind, type GlyphSlot } from '@swole/shared';
import type { SqlDb } from '../../data/sqlite';

/** A food as a list row shows it. */
export interface FoodBrief {
  id: string;
  kind: FoodKind;
  name: string;
  brand: string | null;
  sourceId: string;
  basisAmount: number;
  basisUnit: BasisUnit;
  /** Per basis amount; null: the food lists no value. */
  energyJ: number | null;
  proteinG: number | null;
  /** The first household portion (portions come household measures first), else none. */
  portion: { id: string; label: string; basisAmount: number } | null;
}

/** What kind of food a row holds; none: a food that can't be read any more. */
export const foodGlyph = (f: Pick<FoodBrief, 'kind' | 'basisUnit'> | null): GlyphSlot =>
  !f ? 'food' : f.kind === 'supplement' ? 'pill' : f.kind === 'recipe' ? 'pot' : f.basisUnit === 'ml' ? 'glass' : 'food';

/** How the food was logged last time: re-logging takes the same. */
export interface LastUse {
  quantity: number;
  portion: { label: string; basisAmount: number } | null;
  /** The food's portion that last use was (same label and amount), to log by it again; null when it no longer has one. */
  portionId: string | null;
}

export interface UsedFood extends FoodBrief {
  last: LastUse;
}

const BRIEF = (db: 'main' | 'cat') => `SELECT f.id AS id, f.kind AS kind, r.name AS name, r.brand AS brand, f.source_id AS source_id,
    r.basis_amount AS basis_amount, r.basis_unit AS basis_unit, r.energy_j AS energy_j, r.protein_g AS protein_g,
    (SELECT p.id FROM ${db}.food_portions p WHERE p.owner_id = f.owner_id AND p.food_id = f.id ORDER BY p.position LIMIT 1) AS portion_id,
    (SELECT p.label FROM ${db}.food_portions p WHERE p.owner_id = f.owner_id AND p.food_id = f.id ORDER BY p.position LIMIT 1) AS portion_label,
    (SELECT p.basis_amount FROM ${db}.food_portions p WHERE p.owner_id = f.owner_id AND p.food_id = f.id ORDER BY p.position LIMIT 1) AS portion_basis
  FROM ${db}.foods f JOIN ${db}.food_revisions r ON r.owner_id = f.owner_id AND r.food_id = f.id AND r.revision = f.current_revision
  WHERE f.owner_id = ?`;

interface BriefRow {
  id: string;
  kind: FoodKind;
  name: string;
  brand: string | null;
  source_id: string;
  basis_amount: number;
  basis_unit: BasisUnit;
  energy_j: number | null;
  protein_g: number | null;
  portion_id: string | null;
  portion_label: string | null;
  portion_basis: number | null;
}

const brief = (r: BriefRow): FoodBrief => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  brand: r.brand,
  sourceId: r.source_id,
  basisAmount: r.basis_amount,
  basisUnit: r.basis_unit,
  energyJ: r.energy_j,
  proteinG: r.protein_g,
  portion: r.portion_id ? { id: r.portion_id, label: r.portion_label!, basisAmount: r.portion_basis! } : null,
});

/** The rows of these foods (catalogue and own), in the order asked; a food that is gone is left out. `past`: for what was logged, so with the ones deleted since. */
export function foodBriefs(sql: SqlDb, owner: string, ids: readonly string[], past = false): FoodBrief[] {
  if (!ids.length) return [];
  const cat = ids.filter((id) => id.startsWith('f-'));
  const own = ids.filter((id) => !id.startsWith('f-'));
  const rows = [
    ...(cat.length ? sql.getAllSync<BriefRow>(`${BRIEF('cat')} AND f.id IN (SELECT value FROM json_each(?))`, CATALOGUE_ACCOUNT, JSON.stringify(cat)) : []),
    ...(own.length ? sql.getAllSync<BriefRow>(`${BRIEF('main')} ${past ? '' : 'AND f.archived_at IS NULL'} AND f.id IN (SELECT value FROM json_each(?))`, owner, JSON.stringify(own)) : []),
  ];
  const byId = new Map(rows.map((r) => [r.id, brief(r)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

interface UseRow {
  food_id: string;
  quantity: number;
  portion_label: string | null;
  portion_basis_amount: number | null;
}

/** Every portion of these foods (catalogue and own), by food. */
function portionsOf(sql: SqlDb, owner: string, ids: readonly string[]): Map<string, { id: string; label: string; basis_amount: number }[]> {
  const q = (db: 'main' | 'cat', of: string, list: readonly string[]) =>
    list.length ? sql.getAllSync<{ food_id: string; id: string; label: string; basis_amount: number }>(`SELECT food_id, id, label, basis_amount FROM ${db}.food_portions WHERE owner_id = ? AND food_id IN (SELECT value FROM json_each(?)) ORDER BY position`, of, JSON.stringify(list)) : [];
  const rows = [...q('cat', CATALOGUE_ACCOUNT, ids.filter((id) => id.startsWith('f-'))), ...q('main', owner, ids.filter((id) => !id.startsWith('f-')))];
  return grouped(rows, (r) => r.food_id);
}

function withLast(sql: SqlDb, owner: string, uses: readonly UseRow[]): UsedFood[] {
  const ids = uses.map((u) => u.food_id);
  const briefs = new Map(foodBriefs(sql, owner, ids).map((b) => [b.id, b]));
  const portions = portionsOf(sql, owner, ids);
  return uses.flatMap((u) => {
    const b = briefs.get(u.food_id);
    if (!b) return [];
    const portion = u.portion_label != null && u.portion_basis_amount != null ? { label: u.portion_label, basisAmount: u.portion_basis_amount } : null;
    const same = portion ? (portions.get(u.food_id) ?? []).find((p) => p.label === portion.label && p.basis_amount === portion.basisAmount) : undefined;
    return [{ ...b, last: { quantity: u.quantity, portion, portionId: same?.id ?? null } }];
  });
}

/** The last foods logged, newest first, one row per food with the portion it was last logged with. */
export function recentFoods(sql: SqlDb, owner: string, limit = DIET.recentFoods): UsedFood[] {
  const rows = sql.getAllSync<UseRow>(
    `SELECT e.food_id, e.quantity, e.portion_label, e.portion_basis_amount FROM main.food_entries e
     JOIN (SELECT food_id, max("at") AS last FROM main.food_entries WHERE owner_id = ? AND food_id IS NOT NULL GROUP BY food_id ORDER BY last DESC LIMIT ?) m
       ON m.food_id = e.food_id AND m.last = e."at"
     WHERE e.owner_id = ? GROUP BY e.food_id ORDER BY m.last DESC`,
    owner,
    limit,
    owner,
  );
  return withLast(sql, owner, rows);
}

/** The foods logged most in a meal slot over the window ending on `today`, most first. */
export function frequentForSlot(sql: SqlDb, owner: string, slotId: string, today: string, limit = DIET.frequentPerMeal): UsedFood[] {
  const rows = sql.getAllSync<UseRow>(
    `SELECT e.food_id, e.quantity, e.portion_label, e.portion_basis_amount FROM main.food_entries e
     JOIN (SELECT food_id, count(*) AS n, max("at") AS last FROM main.food_entries
           WHERE owner_id = ? AND meal_slot_id = ? AND food_id IS NOT NULL AND day <= ? AND day > date(?, ?)
           GROUP BY food_id ORDER BY n DESC, last DESC LIMIT ?) m
       ON m.food_id = e.food_id AND m.last = e."at"
     WHERE e.owner_id = ? GROUP BY e.food_id ORDER BY m.n DESC, m.last DESC`,
    owner,
    slotId,
    today,
    today,
    `-${DIET.frequentWindowDays} days`,
    limit,
    owner,
  );
  return withLast(sql, owner, rows);
}

/** The user's own foods and recipes (not supplements), by name. */
export function myFoods(sql: SqlDb, owner: string): FoodBrief[] {
  return sql.getAllSync<BriefRow>(`${BRIEF('main')} AND f.archived_at IS NULL AND f.kind <> 'supplement' ORDER BY r.name COLLATE NOCASE`, owner).map(brief);
}

/** Supplements: the user's own, then the catalogue's starter list, by name. */
export function supplements(sql: SqlDb, owner: string): FoodBrief[] {
  const own = sql.getAllSync<BriefRow>(`${BRIEF('main')} AND f.archived_at IS NULL AND f.kind = 'supplement' ORDER BY r.name COLLATE NOCASE`, owner);
  const cat = sql.getAllSync<BriefRow>(`${BRIEF('cat')} AND f.archived_at IS NULL AND f.kind = 'supplement' ORDER BY r.name COLLATE NOCASE`, CATALOGUE_ACCOUNT);
  return [...own, ...cat].map(brief);
}

/** A food the user owns with this barcode (D-4: the user's own foods first, then Open Food Facts). */
export function ownFoodByBarcode(sql: SqlDb, owner: string, barcode: string): string | null {
  return sql.getFirstSync<{ id: string }>(`SELECT id FROM main.foods WHERE owner_id = ? AND barcode = ? AND archived_at IS NULL ORDER BY updated_at DESC LIMIT 1`, owner, barcode)?.id ?? null;
}

/** Energy of one row's default amount: its first portion, else its basis amount. */
export function defaultAmount(b: FoodBrief): { basisAmount: number; label: string | null } {
  return b.portion ? { basisAmount: b.portion.basisAmount, label: b.portion.label } : { basisAmount: b.basisAmount, label: null };
}
