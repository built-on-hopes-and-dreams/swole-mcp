/** What an import changed or left out, as the person reads it on the review screen. */
import { dateKeyAt } from '@swole/shared';
import type { Change } from './common.js';
import type { OldAccount, OldRule } from './input.js';

type Loose = Record<string, unknown>;
const LIST: Record<Change['kind'], Exclude<keyof OldAccount, 'account'>> = { workout: 'workouts', template: 'templates', routine: 'routines', exercise: 'exercises', 'food entry': 'foodLog', meal: 'meals', weight: 'weights' };

export interface Said {
  what: string;
  where: string;
  was: string;
  now: string | null;
}

/** "2026-08-21" → "Aug 21, 2026". */
const dayWords = (day: string) => (/^\d{4}-\d\d-\d\d$/.test(day) ? new Date(`${day}T00:00:00Z`).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : day);

const text = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

export class Words {
  private readonly records: ReadonlyMap<string, Loose>;
  private readonly timeZone: string;
  constructor(account: OldAccount, timeZone: string) {
    this.records = new Map((Object.keys(LIST) as Change['kind'][]).flatMap((kind) => (account[LIST[kind]] as unknown as Loose[]).map((r) => [`${kind} ${String(r.id)}`, r] as const)));
    this.timeZone = timeZone;
  }

  private day = (at: unknown) => (typeof at === 'number' && Math.abs(at) < 8.64e15 ? dateKeyAt(at, this.timeZone) : null);

  /** A moment as a clock there showed it. */
  private moment = (at: number) => (Math.abs(at) < 8.64e15 ? new Date(at).toLocaleString('en', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: this.timeZone }) : null);

  /** A record by its name and day. */
  private record(kind: Change['kind'], r: Loose): string {
    const name = text(r.title) ?? text(r.name) ?? text((r.food as Loose | undefined)?.name) ?? (typeof r.value === 'number' ? `${r.value} kg` : null) ?? kind;
    const day = text(r.day) ?? this.day(r.startedAt ?? r.recordedAt);
    return day ? `${name}, ${dayWords(day)}` : name;
  }

  /** The exercise, set or column a path names; empty for the record itself. */
  private place(r: Loose, path: string): string {
    const steps = path.split('.').filter(Boolean);
    const out: string[] = [];
    let at: unknown = r;
    steps.forEach((step, i) => {
      const inside = (at as Loose | undefined)?.[step];
      const list = steps[i - 1];
      if (list === 'exercises') out.push(text((inside as Loose)?.name) ?? text(((inside as Loose)?.unresolved as Loose | undefined)?.name) ?? `exercise ${Number(step) + 1}`);
      else if (list === 'sets') out.push(`set ${Number(step) + 1}`);
      else if (step !== 'exercises' && step !== 'sets') out.push(FIELDS[step] ?? step.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase());
      at = inside;
    });
    const said = out.join(', ');
    return said.charAt(0).toUpperCase() + said.slice(1);
  }

  private value(v: unknown, kind: Change['kind']): string {
    if (v == null) return '';
    if (typeof v === 'number') return Math.abs(v) > 1e11 ? (this.moment(v) ?? String(v)) : String(Math.round(v * 1000) / 1000);
    if (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v)) return this.moment(Date.parse(v)) ?? v;
    if (typeof v !== 'object') return dayWords(String(v));
    if (Array.isArray(v)) return v.map((x) => this.value(x, kind)).filter(Boolean).join(', ');
    const r = v as Loose;
    if ('slug' in r) return `${String(r.slug).replace(/-/g, ' ')} ${Math.round(Number(r.share) * 100)}%`;
    if (text(r.key) && 'kind' in r) return String(r.key);
    if ('label' in r) return String(r.label);
    if ('id' in r || 'title' in r || 'name' in r || 'food' in r) return this.record(kind, r);
    return Object.entries(r)
      .filter(([, x]) => x != null)
      .map(([k, x]) => `${k} ${this.value(x, kind)}`)
      .join(', ');
  }

  say(c: Change): Said {
    const r = this.records.get(`${c.kind} ${c.id}`)!;
    return { what: this.record(c.kind, r), where: this.place(r, c.where), was: this.value(c.was, c.kind), now: c.now == null ? null : this.value(c.now, c.kind) };
  }
}

const FIELDS: Record<string, string> = {
  startedAt: 'start', endedAt: 'end', restSeconds: 'rest', completedAt: 'time', values: 'numbers', loadFraction: 'share of body weight', bodyMassKg: 'body weight', metrics: 'columns',
  updatedAt: 'last change', loggedAt: 'time', recordedAt: 'time', aliases: 'other names', defaultSetCount: 'usual sets', defaultValues: 'usual numbers', nutrientsPer100g: 'per 100 g',
};

/** An old progression rule in a few words. `load` and `value` write a weight and another number as the person does. */
export function ruleWords(r: OldRule, load: (kg: number) => string): string {
  const step = (s: { kind: 'absolute'; si: number } | { kind: 'percent'; pct: number }) => (s.kind === 'absolute' ? load(s.si) : `${s.pct}%`);
  switch (r.rule) {
    case 'linear-load':
      return `${step(r.step)} more each time${r.deload ? `, ${r.deload.pct}% less after ${r.deload.afterMisses} missed` : ''}`;
    case 'double-progression':
      return `${r.repMin} to ${r.repMax} reps, then ${step(r.step)} more`;
    case 'weekly-increase':
      return `${step(r.perWeek)} more each week`;
    case 'reps-time-increase':
      return `${r.step} more ${r.metricKey} each time`;
    default:
      return r satisfies never;
  }
}
