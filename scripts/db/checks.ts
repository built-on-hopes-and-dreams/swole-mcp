// npm run db:checks: writes the generated m_* columns and value CHECKs of both set tables (from
// METRICS, bit = index), the nutrient column lists (from NUTRIENTS) and a workout's longest length
// (from WORKOUT_MAX_MS: the CHECK on workouts and app.workout_max_length) into the baseline.
import { METRICS, NUTRIENTS, WORKOUT_MAX_MS, type MetricDefinition } from '@swole/shared';
import { BASELINE, main, readBaseline, replaceBlock, type Output } from './lib.ts';

export const SET_TABLES = ['template_sets', 'workout_sets'] as const;
export const NUTRIENT_TABLES = ['food_revisions', 'food_entry_quick_values'] as const;

export const metricColumn = (id: string) => `m_${id}`;

export function metricColumnsBlock(): string {
  const cols = METRICS.map((m) => `${metricColumn(m.id)} double precision`);
  const lines: string[] = [];
  for (let i = 0; i < cols.length; i += 4) lines.push(`  ${cols.slice(i, i + 4).join(', ')},`);
  return lines.join('\n');
}

export function metricValuesBlock(table: string): string {
  const w = Math.max(...METRICS.map((m) => metricColumn(m.id).length));
  const bw = String(2 ** (METRICS.length - 1)).length;
  const parts = METRICS.map((m: MetricDefinition, bit) => {
    const c = metricColumn(m.id).padEnd(w);
    const top = m.max != null ? `${c} <= ${m.max}` : `${c} < 'Infinity'`;
    const whole = m.integer ? ` and ${c} = trunc(${metricColumn(m.id)})` : '';
    return `(${c} is null or (${c} >= 0 and ${top}${whole} and metric_mask & ${String(2 ** bit).padEnd(bw)} <> 0))`;
  });
  return [`  constraint ${table}__values check (`, `        ${parts[0]}`, ...parts.slice(1).map((p) => `    and ${p}`)].join('\n').concat(')');
}

export function nutrientColumnsBlock(): string {
  return NUTRIENTS.map((n) => `  ${n.id} double precision check (${n.id} >= 0 and ${n.id} < 'Infinity'),`).join('\n');
}

const workoutLength = () => `interval '${WORKOUT_MAX_MS / 1000} seconds'`;
export const workoutLengthCheckBlock = () =>
  `  constraint workouts__ended_at__max_length check (ended_at is null or ended_at <= started_at + ${workoutLength()}),`;
export const workoutLengthFunctionBlock = () =>
  `create function app.workout_max_length() returns interval language sql immutable set search_path = '' as $$ select ${workoutLength()} $$;`;

export function checksOutput(baseline = readBaseline()): Output {
  let text = baseline;
  for (const t of SET_TABLES) {
    text = replaceBlock(text, `metric columns: ${t}`, metricColumnsBlock());
    text = replaceBlock(text, `metric values: ${t}`, metricValuesBlock(t));
  }
  for (const t of NUTRIENT_TABLES) text = replaceBlock(text, `nutrient columns: ${t}`, nutrientColumnsBlock());
  text = replaceBlock(text, 'workout length: workouts', workoutLengthCheckBlock());
  text = replaceBlock(text, 'workout length: function', workoutLengthFunctionBlock());
  return { files: { [BASELINE]: text } };
}

void main('db:checks', () => checksOutput(), import.meta.url);
