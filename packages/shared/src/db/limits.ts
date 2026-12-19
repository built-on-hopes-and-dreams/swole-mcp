/**
 * Limits the baseline writes as CHECKs, read back from the introspected schema (build spec §9.5,
 * §10.2), so a length or range a command input or a screen enforces is never typed twice. Each
 * reader throws when the column has no such CHECK: a renamed column fails at load, not in production.
 */
import { z } from 'zod';
import { SCHEMA } from './schema.gen.ts';

const checksOf = (table: string): readonly { name: string; def: string }[] => {
  const t = (SCHEMA as unknown as Record<string, { checks: readonly { name: string; def: string }[] } | undefined>)[table];
  if (!t) throw new Error(`limits: no table ${table}`);
  return t.checks;
};
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The bound a column's CHECKs give with `op` (`<=` or `>=`), as Postgres prints them; null when none.
 * A bound under an OR holds only when the other side is the column's own null guard: one that waits
 * on another column (a workout's name only once it has ended) is not a limit on every value.
 */
function bound(table: string, column: string, subject: string, op: '<=' | '>='): number | null {
  const re = new RegExp(`${esc(subject)} ${op} \\(?'?(-?\\d+(?:\\.\\d+)?)'?\\)?(?:::[a-z ]+)?\\)`);
  for (const c of checksOf(table)) {
    if (c.def.includes(' OR ') && !c.def.includes(`(${column} IS NULL) OR`)) continue;
    const m = re.exec(c.def);
    if (m) return Number(m[1]);
  }
  return null;
}

/** A text column's length bounds: `char_length(col)` (or of its trimmed text) between min and max; min is 0 when unbounded below. */
export function lengthOf(table: string, column: string): { min: number; max: number } {
  for (const subject of [`char_length(${column})`, `char_length(btrim(${column}))`]) {
    const max = bound(table, column, subject, '<=');
    if (max != null) return { min: bound(table, column, subject, '>=') ?? 0, max };
  }
  throw new Error(`limits: ${table}.${column} has no length CHECK`);
}

/** A number column's range: `col >= min and col <= max`. */
export function rangeOf(table: string, column: string): { min: number; max: number } {
  const min = bound(table, column, `(${column}`, '>=');
  const max = bound(table, column, `(${column}`, '<=');
  if (min == null || max == null) throw new Error(`limits: ${table}.${column} has no range CHECK`);
  return { min, max };
}

/** A text input as the column takes it: trimmed first when `trim` (as the handlers store it), then its length bounds. */
export function textInput(table: string, column: string, o: { trim?: boolean } = {}) {
  const { min, max } = lengthOf(table, column);
  const base = o.trim ? z.string().trim() : z.string();
  return min > 0 ? base.min(min).max(max) : base.max(max);
}

/** A number input in the column's range (`int` for a whole-number column). */
export function numberInput(table: string, column: string, o: { int?: boolean } = {}) {
  const { min, max } = rangeOf(table, column);
  return (o.int ? z.number().int() : z.number()).min(min).max(max);
}
