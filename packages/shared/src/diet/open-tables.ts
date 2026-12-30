/**
 * The open food tables (docs/decisions/0053): how a row of swole-gpt's extract, which the catalogue is
 * built from, is named in Swole. The build and the SwoleGPT import read it, so both mean the same food.
 */

/** The start of a row's id → our food source and the start of our food id. AFCD is not carried (O-2: share-alike). */
export const OPEN_TABLES: Readonly<Record<string, { source: string; prefix: string } | null>> = {
  'usda-sr': { source: 'usda_sr', prefix: 'usda-sr' },
  'usda-fdn': { source: 'usda_fdc', prefix: 'usda-fdc' },
  cnf: { source: 'cnf', prefix: 'cnf' },
  cofid: { source: 'cofid', prefix: 'cofid' },
  bls: { source: 'bls', prefix: 'bls' },
  swiss: { source: 'fsvo', prefix: 'fsvo' },
  afcd: null,
};

/** The table a row id names; undefined when it is none of these. */
export const openTableOf = (rowId: string) => OPEN_TABLES[rowId.slice(0, rowId.indexOf(':'))];

/** Swole's id for a row; null for a table Swole doesn't carry, or no table. */
export function openFoodId(rowId: string): string | null {
  const table = openTableOf(rowId);
  const ref = rowId.slice(rowId.indexOf(':') + 1);
  return table ? `f-${table.prefix}-${ref.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}` : null;
}

/** Six significant digits: values are measurements, and a stable text keeps the hash stable. */
export const measured = (v: number) => (v === 0 ? 0 : Number(v.toPrecision(6)));
