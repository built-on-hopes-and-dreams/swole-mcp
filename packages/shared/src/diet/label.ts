/**
 * Nutrition label parser (lifestyle D-4, 2.5 "Label"). Takes the text the on-device recogniser read
 * from a label photo and fills a food draft: energy, protein, total fat, saturated fat, trans fat,
 * cholesterol, carbohydrate, total and added sugars, fibre and sodium, per 100 g (or ml) when the
 * label has that column or states its serve size, else per serve. Indian FSSAI labels print both
 * columns (FSS Labelling and Display Regulations 2020: per 100 g/ml and per serve) and often a %RDA
 * column, which is ignored. The draft highlights each read value for the user to check; nothing is
 * saved without them. Pure: text in, draft out.
 */
import { DIET, KCAL } from '../lifestyle-constants.ts';
import type { NutrientId } from './nutrients.ts';

export interface LabelDraft {
  basis: { amount: number; unit: 'g' | 'ml' | 'unit' };
  values: Partial<Record<NutrientId, number>>;
  /** The nutrients read from the text (each highlighted for the user). */
  read: NutrientId[];
  /** The serve size the label states, in its basis unit, if any. */
  serveAmount: number | null;
  /** Lines that looked like nutrient rows but gave no number. */
  unread: string[];
}

/** Sodium in salt: EU Regulation 1169/2011 Annex I defines salt = sodium × 2.5. */
const SODIUM_MG_PER_SALT_G = 1000 / 2.5;

type Row = { id: NutrientId | 'salt'; re: RegExp; unit: 'g' | 'mg' | 'energy' };

/** Order matters: the more specific label first (saturated before total fat, added before total sugars). */
const ROWS: Row[] = [
  { id: 'energy_j', re: /\b(energy|calories|calorific value|energy value)\b/, unit: 'energy' },
  { id: 'saturated_fat_g', re: /\bsaturate[ds]?\b|\bsfa\b/, unit: 'g' },
  { id: 'trans_fat_g', re: /\btrans\b/, unit: 'g' },
  { id: 'monounsaturated_fat_g', re: /\bmono\s*-?\s*unsaturated|\bmufa\b/, unit: 'g' },
  { id: 'polyunsaturated_fat_g', re: /\bpoly\s*-?\s*unsaturated|\bpufa\b/, unit: 'g' },
  { id: 'cholesterol_mg', re: /\bcholest[eo]rol\b/, unit: 'mg' },
  { id: 'fat_g', re: /\b(total\s+)?fat\b|\bfats\b/, unit: 'g' },
  { id: 'added_sugars_g', re: /\badded\s+sugars?\b/, unit: 'g' },
  { id: 'sugars_g', re: /\b(total\s+)?sugars?\b/, unit: 'g' },
  { id: 'fibre_g', re: /\b(dietary\s+)?fib(re|er)\b/, unit: 'g' },
  { id: 'carbohydrate_g', re: /\bcarbo\s*-?\s*hydrates?\b|\bcarbs?\b/, unit: 'g' },
  { id: 'protein_g', re: /\bproteins?\b/, unit: 'g' },
  { id: 'sodium_mg', re: /\bsodium\b/, unit: 'mg' },
  { id: 'salt', re: /\bsalt\b/, unit: 'g' },
];

/** OCR text cleaned for parsing: lower case, decimal commas, letter-for-digit slips inside numbers. */
function clean(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/(?<=\d)o(?=[\d.,]|\b)/g, '0')
    .replace(/(?<=\d[.,])o/g, '0')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\u00b5/g, 'u')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/** Numbers on a line, leaving out percentages and the bracketed serve size, each with the unit written after it. */
function numbers(line: string): { v: number; unit: string }[] {
  const stripped = line.replace(/\([^)]*\)/g, (m) => (/(kcal|kj|mg|g)\)?$/.test(m) && !/\d/.test(m) ? m : ' '));
  const out: { v: number; unit: string }[] = [];
  const re = /(\d+(?:\.\d+)?)\s*(%|kcal|kj|mg|mcg|ug|g|ml)?/g;
  for (let m = re.exec(stripped); m; m = re.exec(stripped)) {
    if (m[2] === '%') continue;
    out.push({ v: Number(m[1]), unit: m[2] ?? '' });
  }
  return out;
}

interface Header {
  per100: number | null;
  perServe: number | null;
  basisUnit: 'g' | 'ml';
  serveAmount: number | null;
}

function header(lines: string[]): Header {
  const h: Header = { per100: null, perServe: null, basisUnit: 'g', serveAmount: null };
  for (const l of lines) {
    const cols: { kind: 'per100' | 'serve'; at: number }[] = [];
    const p100 = /per\s*100\s*(g|ml|gm|gms)\b/.exec(l);
    if (p100) {
      cols.push({ kind: 'per100', at: p100.index });
      h.basisUnit = p100[1] === 'ml' ? 'ml' : 'g';
    }
    const ps = /per\s*(serve|serving|portion|pack)\b/.exec(l);
    if (ps) cols.push({ kind: 'serve', at: ps.index });
    if (cols.length) {
      cols.sort((a, b) => a.at - b.at);
      cols.forEach((c, i) => (c.kind === 'per100' ? (h.per100 = i) : (h.perServe = i)));
    }
    const size = /(serv(e|ing)|portion)\s*size[^\d]*(\d+(?:\.\d+)?)\s*(g|ml)\b/.exec(l) ?? /per\s*(serve|serving)[^\d)]*\(?\s*(\d+(?:\.\d+)?)\s*(g|ml)\)?/.exec(l);
    if (size) h.serveAmount = Number(size[size.length - 2]);
    if (cols.length) break;
  }
  if (h.serveAmount == null)
    for (const l of lines) {
      const s = /(serv(e|ing)|portion)\s*size[^\d]*(\d+(?:\.\d+)?)\s*(g|ml)\b/.exec(l);
      if (s) h.serveAmount = Number(s[3]);
    }
  return h;
}

/** Parses label text into a draft. */
export function parseLabel(text: string): LabelDraft {
  const lines = clean(text);
  const h = header(lines);
  const values: Partial<Record<NutrientId, number>> = {};
  const read: NutrientId[] = [];
  const unread: string[] = [];
  let salt: number | null = null;
  const perServeOnly = h.per100 == null && h.perServe != null;
  const col = h.per100 ?? 0;
  for (const line of lines) {
    if (/per\s*100|per\s*serv|nutrition(al)?\s+(information|facts|value)/.test(line) && !/\d+(\.\d+)?\s*(kcal|kj|mg|g)\b/.test(line.replace(/per\s*100\s*(g|ml)/g, ''))) continue;
    const row = ROWS.find((r) => r.re.test(line));
    if (!row) continue;
    const id = row.id;
    if (id !== 'salt' && values[id] != null) continue;
    const nums = numbers(line.replace(row.re, ' '));
    if (!nums.length) {
      unread.push(line);
      continue;
    }
    let v: number;
    if (row.unit === 'energy') {
      const kcal = nums.filter((n) => n.unit === 'kcal');
      const kj = nums.filter((n) => n.unit === 'kj');
      const labelUnit = /\bkj\b/.test(line) && !/\bkcal\b/.test(line) ? 'kj' : 'kcal';
      if (kcal.length) v = (kcal[Math.min(col, kcal.length - 1)]!.v) * KCAL;
      else if (kj.length) v = kj[Math.min(col, kj.length - 1)]!.v * 1000;
      else v = nums[Math.min(col, nums.length - 1)]!.v * (labelUnit === 'kj' ? 1000 : KCAL);
    } else {
      const n = nums[Math.min(col, nums.length - 1)]!;
      const unit = n.unit || (/\(mg\)|\bmg\b/.test(line) ? 'mg' : /\((mcg|ug)\)/.test(line) ? 'ug' : 'g');
      const inG = unit === 'mg' ? n.v / 1000 : unit === 'ug' || unit === 'mcg' ? n.v / 1e6 : n.v;
      v = row.unit === 'mg' ? inG * 1000 : inG;
    }
    if (id === 'salt') {
      salt = v;
      continue;
    }
    values[id] = v;
    read.push(id);
  }
  if (values.sodium_mg == null && salt != null) {
    values.sodium_mg = salt * SODIUM_MG_PER_SALT_G;
    read.push('sodium_mg');
  }
  if (perServeOnly) {
    if (h.serveAmount) {
      const k = 100 / h.serveAmount;
      for (const id of Object.keys(values) as NutrientId[]) values[id] = values[id]! * k;
      return { basis: { amount: DIET.foodBasisAmount, unit: h.basisUnit }, values, read, serveAmount: h.serveAmount, unread };
    }
    return { basis: { amount: 1, unit: 'unit' }, values, read, serveAmount: null, unread };
  }
  return { basis: { amount: DIET.foodBasisAmount, unit: h.basisUnit }, values, read, serveAmount: h.serveAmount, unread };
}
