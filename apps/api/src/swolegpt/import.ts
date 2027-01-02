/**
 * One person's import from SwoleGPT (docs/features/swolegpt-import.md, ADR 0097): sign in, look, save, undo.
 *
 * The export is read once and kept; everything shown is worked out from it and from what they have in Swole
 * now, by the same function that saves. What was looked at has a name (`review.id`), and only that is saved:
 * when anything in it would come out otherwise, nothing is written and they look again. One transaction writes
 * it all, under one change set, which undo takes back whole.
 */
import { createHash, randomUUID } from 'node:crypto';
import {
  CATALOGUE_ACCOUNT,
  CommandError,
  SQL_IN_CHUNK,
  SWOLEGPT_MEALS,
  countedSetTypes,
  dateKeyAt,
  derivedUuid,
  formatSI,
  mealSlots,
  openFoodId,
  progressionProblem,
  requireHealthDataConsent,
  resolveUnits,
  setCountsOf,
  shownMealSlots,
  undoChange,
  withMedalsOf,
  type Exercise,
  type SwoleGptAmounts,
  type SwoleGptChanges,
  type SwoleGptMeal,
  type SwoleGptReview,
  type SwoleGptSave,
  type SwoleGptView,
  type Workout,
} from '@swole/shared';
import type { Db } from '../db/client.js';
import { PgTx } from '../db/pg-tx.js';
import { appActor, begin, readUnit, writeUnit, type Sql, type UnitActor } from '../db/unit.js';
import { flush } from '../db/writer.js';
import { RULES, gently, plainName, type Change, type Problem, type Rule, type Setting, type Target } from './common.js';
import { converting, type Converted } from './convert.js';
import type { OldAccount } from './input.js';
import { SourceError, type Source } from './source.js';
import { Words, ruleWords } from './words.js';
import { timeZones } from './zones.js';

/** How long a sign-in may take, and how many problems or changes go in one answer. */
const SIGN_IN_MS = 30 * 60_000;
const PAGE = 100;

/** The import writes as itself: its changes are named after it and kept two years, as an agent's are. */
const importer = (owner: string): UnitActor => ({ owner, kind: 'system', id: 'swolegpt', name: 'SwoleGPT', scopes: null });
const txOf = (sql: Sql, a: UnitActor, change: string, now: string) => new PgTx(sql, a.owner, now, change, { kind: a.kind, id: a.id, name: a.name, scopes: [] });
/** A save or an undo holds its person's lock until its transaction ends, however that comes: a server that stops leaves nothing half done and nothing marked as running. */
const lockOf = (sql: Sql, owner: string) => sql`hashtextextended(${`swolegpt|${owner}`}, 0)`;
const underWayFor = async (sql: Sql, owner: string) =>
  (await sql<{ busy: boolean }[]>`
    select exists (select 1 from pg_locks l, (select ${lockOf(sql, owner)} as k) k where l.locktype = 'advisory' and l.objsubid = 1 and l.granted
      and l.database = (select oid from pg_database where datname = current_database())
      and l.classid::bigint = ((k.k >> 32) & 4294967295) and l.objid::bigint = (k.k & 4294967295)) as busy`)[0]!.busy;
const CUT_SHORT = 'It stopped before it was done, and nothing was changed. Try again.';
/**
 * The database is a free project of 500 MB, and a full one takes no writes from anybody. A save and its undo write up
 * to 13 times what the export weighs (measured, ADR 0122), so an import starts only where all of that fits.
 */
const DATABASE_MOST = 450 * 1024 * 1024;
const GROWTH = 13;
/** An undo writes up to 6 kB for each record that came over, and may use some of what is kept free of imports. */
const UNDO_BYTES = 6 * 1024;
const KEPT_FOR_UNDOS = 40 * 1024 * 1024;
async function needsRoom(sql: Sql, bytes: number, most: number, otherwise: string) {
  const [db] = await sql<{ size: string }[]>`select pg_database_size(current_database()) as size`;
  if (Number(db!.size) + bytes > most) throw new CommandError('conflict', otherwise);
}
const BUSY = () => new CommandError('in_progress', 'Your SwoleGPT records are being saved. Wait until that is done.');

interface Row {
  id: string;
  state: 'signing_in' | 'review' | 'saved' | 'undone';
  time_zone: string;
  export: string | null;
  exported_at: Date | null;
  meals: Partial<Record<SwoleGptMeal, string>> | null;
  failure: string | null;
  adds: SwoleGptAmounts | null;
  change_set_id: string | null;
  saved_at: Date | null;
}
/** What the person sees: the import they are looking at, else the last one saved. Without its export, which only a look at it needs. */
const current = async (sql: Sql, owner: string, open: boolean) =>
  (await sql<Row[]>`select id, state, time_zone, null as export, exported_at, meals, failure, adds, change_set_id, saved_at from app.swolegpt_imports where owner_id = ${owner} and state = any(${open ? ['review', 'saved'] : ['saved']}) order by state = 'review' desc, saved_at desc limit 1`)[0];
const NOTHING = () => new CommandError('not_found', 'There is nothing from SwoleGPT to look at. Sign in to it first.');
async function underReview(sql: Sql, owner: string, held = false): Promise<Row & { export: string; exported_at: Date }> {
  const [row] = await sql<Row[]>`select id, state, time_zone, export, exported_at, meals, failure, adds, change_set_id, saved_at from app.swolegpt_imports where owner_id = ${owner} and state = 'review' ${held ? sql`for update` : sql``}`;
  if (!row) throw NOTHING();
  return row as Row & { export: string; exported_at: Date };
}

// ── what the person has in Swole ──────────────────────────────────────────────

const chunks = <T>(all: readonly T[]) => Array.from({ length: Math.ceil(all.length / SQL_IN_CHUNK) }, (_, i) => all.slice(i * SQL_IN_CHUNK, (i + 1) * SQL_IN_CHUNK));

/** Which of the old meals they logged food in has no place: Swole's own of that name, still there, is where the food goes. */
async function mealsOf(tx: PgTx, picked: Row['meals'], used: ReadonlySet<unknown>) {
  const slots = await shownMealSlots(tx);
  const place = new Map(slots.map((s) => [s.id, s]));
  const found = Object.fromEntries(SWOLEGPT_MEALS.map((m) => [m, place.get(derivedUuid(tx.owner, 'meal_slot', m[0]!.toUpperCase() + m.slice(1))) ?? place.get(picked?.[m] ?? '')])) as Record<SwoleGptMeal, (typeof slots)[number] | undefined>;
  return { slots, found, missing: SWOLEGPT_MEALS.filter((m) => used.has(m) && !found[m]) };
}

const weightSource = (owner: string) => derivedUuid(owner, 'source', 'swolegpt');

/** The food log as it came, which may not have been checked yet. */
const foodLog = (account: OldAccount) => (Array.isArray(account.foodLog) ? account.foodLog : []) as { meal?: unknown; food?: { id?: unknown } }[];

async function settingOf(tx: PgTx, row: Row & { exported_at: Date }, account: OldAccount, meals: Setting['meals']): Promise<Setting> {
  const records = await tx.sql<{ id: string }[]>`
    select r.id from app.swolegpt_records r join app.swolegpt_imports i on i.owner_id = r.owner_id and i.id = r.import_id
    where r.owner_id = ${tx.owner} and i.state = 'saved'`;
  const own = new Map((await tx.aggregates('exercise')).map((e) => [e.id, e]));
  const already = new Map<string, Target | null>(records.map((r) => [r.id, own.get(r.id) ?? null]));
  const list = new Map((await tx.aggregates('exercise', { archived_at: null }, [], { owner: CATALOGUE_ACCOUNT })).map((e) => [e.id, e as Exercise]));
  const named = new Map<string, string[]>();
  for (const e of list.values()) for (const n of new Set([e.name, ...e.aliases].map(plainName))) named.set(n, [...(named.get(n) ?? []), e.id]);
  // The account's own words for its foods, before it is checked: what isn't a food id is no food of Swole's.
  const wanted = new Map(foodLog(account).flatMap((e) => {
    const old = e.food?.id;
    const id = typeof old === 'string' ? openFoodId(old) : null;
    return id ? [[old as string, id] as const] : [];
  }));
  const foods = new Map<string, NonNullable<ReturnType<Setting['food']>>>();
  for (const ids of chunks([...new Set(wanted.values())]))
    for (const f of await tx.aggregates('food', { id: { in: ids }, archived_at: null }, [], { owner: CATALOGUE_ACCOUNT }))
      if (f.current.basisUnit === 'g' && f.current.basisAmount === 100) foods.set(f.id, { id: f.id, revision: f.current.revision, name: f.current.name, values: f.current.values });
  return {
    owner: tx.owner,
    timeZone: row.time_zone,
    now: row.exported_at.getTime(),
    exercise: (id) => list.get(id) ?? null,
    exercisesNamed: (n) => named.get(n) ?? [],
    food: (id) => foods.get(wanted.get(id) ?? '') ?? null,
    meals,
    weightSource: weightSource(tx.owner),
    weighIns: await tx.aggregates('body_measurement', { kind_id: 'weight' }),
    already,
    templateNames: (await tx.select('templates', { archived_at: null })).map((t) => t.name),
  };
}

// ── the review ────────────────────────────────────────────────────────────────

interface Looked {
  account: OldAccount;
  setting: Setting;
  made: Converted;
  review: SwoleGptReview;
}
type Look = { kind: 'refused'; problems: Problem[] } | { kind: 'meals'; view: Extract<SwoleGptView, { state: 'meals' }> } | ({ kind: 'ready' } & Looked);

const amountsOf = (m: Pick<Converted, 'workouts' | 'templates' | 'routines' | 'exercises' | 'foods' | 'entries' | 'weights'>): SwoleGptAmounts => ({
  workouts: m.workouts.length,
  templates: m.templates.length,
  routines: m.routines.length,
  exercises: m.exercises.length,
  foods: m.foods.length,
  entries: m.entries.length,
  weights: m.weights.length,
});

const stamp = (iso: string | null) => (iso === null ? null : Date.parse(iso));
/** Whether two workouts were under way at one moment (or began at the same one). */
const together = (a: Pick<Workout, 'startedAt' | 'endedAt'>, b: Pick<Workout, 'startedAt' | 'endedAt'>) => {
  const [from, to] = [Math.max(stamp(a.startedAt)!, stamp(b.startedAt)!), Math.min(stamp(a.endedAt) ?? Infinity, stamp(b.endedAt) ?? Infinity)];
  return from < to || stamp(a.startedAt) === stamp(b.startedAt);
};

async function overlapsOf(tx: PgTx, made: Converted, setting: Setting): Promise<SwoleGptReview['overlaps']> {
  if (!made.workouts.length) return [];
  const starts = made.workouts.map((w) => stamp(w.startedAt)!);
  const from = new Date(starts.reduce((a, b) => Math.min(a, b)) - 86_400_000).toISOString();
  const to = new Date(made.workouts.map((w) => stamp(w.endedAt)!).reduce((a, b) => Math.max(a, b)) + 1).toISOString();
  const there = (await tx.select('workouts', { started_at: { gte: from, lt: to } }, [['started_at', 'asc']])).filter((w) => !setting.already.has(w.id)).map((w) => ({ name: w.name, startedAt: w.started_at, endedAt: w.ended_at }));
  const inOrder = [...made.workouts].sort((a, b) => stamp(a.startedAt)! - stamp(b.startedAt)! || (a.id < b.id ? -1 : 1));
  return inOrder.flatMap((w) => {
    const swole = there.find((t) => together(w, t));
    return swole ? [{ id: w.id, old: { name: w.name, startedAt: w.startedAt, endedAt: w.endedAt }, swole }] : [];
  });
}

const dayOf = (iso: string) => iso.slice(0, 10);
const count = <T>(all: readonly T[], key: (x: T) => string) => {
  const out = new Map<string, number>();
  for (const x of all) out.set(key(x), (out.get(key(x)) ?? 0) + 1);
  return out;
};

async function foodDaysOf(tx: PgTx, made: Converted, setting: Setting): Promise<SwoleGptReview['foodDays']> {
  const old = count(made.entries, (e) => dayOf(e.at));
  const swole = new Map<string, number>();
  for (const days of chunks([...old.keys()])) for (const [day, n] of count((await tx.select('food_entries', { day: { in: days } })).filter((e) => !setting.already.has(e.id)), (e) => String(e.day))) swole.set(day, n);
  return [...swole].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, n]) => ({ day, old: old.get(day)!, swole: n }));
}

const offerId = (o: Pick<Converted['offers'][number], 'exerciseId' | 'templateId'>, i: number) => derivedUuid('swolegpt offer', o.exerciseId, o.templateId, String(i));

async function offersOf(tx: PgTx, made: Converted, account: OldAccount, setting: Setting): Promise<SwoleGptReview['offers']> {
  if (!made.offers.length) return [];
  const ruled = new Set((await tx.select('exercise_progressions')).map((p) => p.exercise_id));
  const unit = resolveUnits((await tx.aggregate('profile', {}))!.units).load;
  const own = new Map(made.exercises.map((e) => [e.id, e as Target]));
  const titles = new Map(account.templates.map((t) => [t.id, 'title' in t ? String(t.title) : '']));
  return made.offers.map((o, i) => {
    const e = own.get(o.exerciseId) ?? setting.exercise(o.exerciseId) ?? setting.already.get(o.exerciseId)!;
    const fits = o.rule !== null && progressionProblem(o.rule, { name: e.name, metrics: e.metrics, setTypes: e.setTypes }) === null;
    const has = ruled.has(o.exerciseId);
    return {
      id: offerId(o, i),
      exerciseId: o.exerciseId,
      exercise: e.name,
      template: titles.get(o.templateId) ?? '',
      was: ruleWords(o.was, (kg) => formatSI(unit, kg, true)),
      rule: fits && !has ? o.rule : null,
      why: has ? 'has_rule' : !fits ? 'none' : o.withoutDeload ? 'without_deload' : null,
      metrics: [...e.metrics],
    };
  });
}

const rulesOf = (changes: readonly Change[]) =>
  (Object.keys(RULES) as Rule[]).flatMap((rule) => {
    const n = changes.filter((c) => c.rule === rule).length;
    return n ? [{ rule, title: RULES[rule], count: n }] : [];
  });

/** Everything about the import as it would be saved now. It writes nothing. */
async function look(tx: PgTx, row: Row & { export: string; exported_at: Date }): Promise<Look> {
  const account = JSON.parse(row.export) as OldAccount;
  const meals = await mealsOf(tx, row.meals, new Set(foodLog(account).map((e) => e.meal)));
  if (meals.missing.length) return { kind: 'meals', view: { state: 'meals', missing: meals.missing, slots: meals.slots.map((s) => ({ id: s.id, name: s.name })) } };
  const setting = await settingOf(tx, row, account, Object.fromEntries(SWOLEGPT_MEALS.map((m) => [m, { id: meals.found[m]?.id ?? '', usualTime: meals.found[m]?.usualTime ?? null }])) as Setting['meals']);
  const result = await gently(converting(account, setting));
  if (!result.ok) return { kind: 'refused', problems: result.problems };
  const { made } = result;
  const days = [...made.workouts.map((w) => dayOf(w.startedAt)), ...made.entries.map((e) => dayOf(e.at)), ...made.weights.map((w) => dayOf(w.at))].sort();
  const review = {
    adds: amountsOf(made),
    from: days[0] ?? null,
    to: days.at(-1) ?? null,
    changed: rulesOf(made.changes.filter((c) => c.now !== null)),
    left: rulesOf(made.changes.filter((c) => c.now === null)),
    overlaps: await overlapsOf(tx, made, setting),
    foodDays: await foodDaysOf(tx, made, setting),
    offers: await offersOf(tx, made, account, setting),
    countsAll: countsAll(await tx.select('set_type_counts', {})),
  };
  // The name of all of it, down to each value: the same export and the same Swole give the same one.
  const id = createHash('sha256').update(JSON.stringify([made, review])).digest('hex');
  return { kind: 'ready', account, setting, made, review: { id, ...review } };
}

async function ready(tx: PgTx, row: Parameters<typeof look>[1]): Promise<Looked> {
  return settled(await look(tx, row));
}
function settled(l: Look): Looked {
  if (l.kind !== 'ready') throw new CommandError('conflict', 'This import has something to settle first. Look at it again.');
  return l;
}

const linkOf = (sql: Sql, owner: string) => sql<{ account: string; time_zone: string }[]>`select account, time_zone from app.swolegpt_links where owner_id = ${owner}`;
/** This SwoleGPT account is this person's, and theirs is this one. */
async function link(sql: Sql, owner: string, account: string, timeZone: string) {
  const [had] = await linkOf(sql, owner);
  if (had && had.account !== account) throw new CommandError('conflict', 'You brought another SwoleGPT account over before. Sign in to that one.');
  await sql`insert into app.swolegpt_links (owner_id, account, time_zone) values (${owner}, ${account}, ${timeZone}) on conflict (owner_id) do update set time_zone = excluded.time_zone`;
}
const taken = (e: { constraint_name?: string }): never => {
  if (e.constraint_name === 'swolegpt_links__account__taken') throw new CommandError('conflict', 'This SwoleGPT account is already linked to another Swole account.');
  throw e;
};

/** One at a time, in the order asked. */
const queue = () => {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const mine = last.then(fn);
    last = mine.catch(() => {});
    return mine;
  };
};
/** Working an account out fills much of this server's memory, so it is done for one person at a time. */
const inTurn = queue();
/** So are the exports read, which SwoleGPT's server works out whole too. A slow one holds up only others that are being read. */
const readInTurn = queue();

// ── the import ────────────────────────────────────────────────────────────────

export interface SwoleGptImport {
  /** Where it is. Not `open` to them, it is the last one saved: one they were still looking at can't go on. */
  view(owner: string, open: boolean): Promise<SwoleGptView>;
  /** Whether something they brought over is there to take back, or is being saved or taken back now. */
  undoable(owner: string): Promise<boolean>;
  start(owner: string, timeZone: string): Promise<{ url: string }>;
  finish(owner: string, state: string, code: string): Promise<void>;
  meals(owner: string, picked: Partial<Record<SwoleGptMeal, string>>): Promise<void>;
  changes(owner: string, rule: string, from: number): Promise<SwoleGptChanges>;
  /** Settles once the save is under way (or refused); `done` once it is kept or given up, which `view` tells. */
  save(owner: string, choices: SwoleGptSave): Promise<{ done: Promise<void> }>;
  /** Forgets the export under review. */
  cancel(owner: string): Promise<void>;
  undo(owner: string): Promise<{ done: Promise<void> }>;
}

/** Setting up Swole and the notice about health data come first: food and weigh-ins may not be kept without it. */
async function needs(tx: PgTx): Promise<'setup' | 'consent' | null> {
  const profile = await tx.get('profiles', {});
  if (!profile?.onboarded_at) return 'setup';
  try {
    await requireHealthDataConsent(tx);
    return null;
  } catch (e) {
    if (e instanceof CommandError && e.detail.consent) return 'consent';
    throw e;
  }
}
async function requireReady(tx: PgTx) {
  if ((await needs(tx)) === 'setup') throw new CommandError('conflict', 'Finish setting up Swole first.');
  await requireHealthDataConsent(tx);
}

export function swoleGptImport(db: () => Db, source: Source, o: { report: (e: unknown) => void; now?: () => Date; /** What the database may grow to. */ most?: number }): SwoleGptImport {
  const now = o.now ?? (() => new Date());
  const most = o.most ?? DATABASE_MOST;
  const room = (sql: Sql, exported: number) => needsRoom(sql, GROWTH * exported, most, 'Swole can’t take this import right now, and nothing was changed. Your records are still in SwoleGPT.');
  /** Whose save or undo is waiting or under way: one each. */
  const changing = new Set<string>();
  /** Whose export is being read: one each, so nobody's line is another's. */
  const beingRead = new Set<string>();
  /** A look that is asked for and hasn't begun: whoever asks meanwhile gets the same one. So one person waits in line once. */
  const asked = new Map<string, Promise<{ row: Row; looked: Look } | null>>();
  const iso = () => now().toISOString();
  const reading = <T>(owner: string, fn: (tx: PgTx, sql: Sql) => Promise<T>) => readUnit(db(), appActor(owner), (sql) => fn(txOf(sql, appActor(owner), randomUUID(), iso()), sql));
  /** Writes of the import's own tables: they are the server's, so no change set. */
  const noting = <T>(owner: string, fn: (sql: Sql) => Promise<T>) =>
    db().begin(async (sql) => {
      await begin(sql, importer(owner), null);
      return fn(sql);
    }) as Promise<T>;
  const lookOnce = (owner: string) => {
    const waiting = asked.get(owner);
    if (waiting) return waiting;
    const mine = inTurn(() => {
      asked.delete(owner);
      return reading(owner, async (tx, sql) => {
        if ((await current(sql, owner, true))?.state !== 'review') return null;
        const row = await underReview(sql, owner);
        return { row, looked: await look(tx, row) };
      });
    });
    asked.set(owner, mine);
    return mine;
  };
  const free = (owner: string) =>
    reading(owner, async (_tx, sql) => {
      if (await underWayFor(sql, owner)) throw BUSY();
    });

  /**
   * One transaction of many rows under a change set of the import's. The caller hears once it is locked
   * and `prepare` found nothing in the way; the rest goes on, and a failure is noted on the import, which
   * stays as it was.
   */
  const carryOut = async <P>(owner: string, command: string, importOf: (sql: Sql) => Promise<{ id: string }>, prepare: (tx: PgTx, sql: Sql) => Promise<P>, finish: (tx: PgTx, sql: Sql, p: P) => Promise<void>) => {
    // Said beforehand and taken back at the end, so a server that stops on the way leaves its word too.
    const note = (failure: string | null, id: string) => noting(owner, (sql) => sql`update app.swolegpt_imports set failure = ${failure} where owner_id = ${owner} and id = ${id}`);
    const importId = (await noting(owner, importOf)).id;
    const stillThat = (now: { id: string }) => {
      if (now.id !== importId) throw new CommandError('conflict', 'That was done already.');
    };
    const change = randomUUID();
    const at = iso();
    let began!: () => void;
    const accepted = new Promise<void>((r) => (began = r));
    let failed: string | null = null;
    const write = () => writeUnit(db(), importer(owner), change, async (sql) => {
      await sql`select pg_advisory_xact_lock(${lockOf(sql, owner)})`;
      stillThat(await importOf(sql));
      await sql`insert into sync.change_sets (owner_id, id, status, actor_kind, actor_id, actor_name, command, input, read_class, issued_at)
        values (${owner}, ${change}, 'committed', 'system', 'swolegpt', 'SwoleGPT', ${command}, ${sql.json({ importId } as never)}, 'health', ${at})`;
      const tx = txOf(sql, importer(owner), change, at);
      const p = await prepare(tx, sql);
      failed = CUT_SHORT;
      began();
      await finish(tx, sql, p);
      await flush(sql, tx);
      if (tx.undone.length) {
        await sql`update sync.change_sets set undone_by_id = ${change} where owner_id = ${owner} and id = any(${tx.undone}::uuid[])`;
        await sql`update sync.change_sets set undoes_id = ${tx.undone[0]!} where owner_id = ${owner} and id = ${change}`;
        // Nothing is left to undo in either, so they don't stay for years.
        await sql`select app.swolegpt_undone(${importId})`;
      }
    });
    const work = inTurn(async () => {
      // Asked twice, the second waits for the first and would find the import before it: that one wasn't meant.
      stillThat(await noting(owner, importOf));
      await note(CUT_SHORT, importId);
      await write();
    });
    const done = work.then(
      () => {},
      async (e: unknown) => {
        await note(failed, importId).catch(o.report);
        // Refused before it began: the caller hears why.
        if (!failed) throw e;
        o.report(e);
      },
    );
    await Promise.race([accepted, done]);
    return { done };
  };
  const underWay = async <P>(...[owner, ...rest]: Parameters<typeof carryOut<P>>) => {
    if (changing.has(owner)) throw BUSY();
    changing.add(owner);
    const over = () => void changing.delete(owner);
    try {
      await free(owner);
      const { done } = await carryOut(owner, ...rest);
      void done.then(over, over);
      return { done };
    } catch (e) {
      over();
      throw e;
    }
  };

  return {
    async undoable(owner) {
      // The lock first, as in `view`: what it was held for shows once it is free.
      return reading(owner, async (_tx, sql) => (await underWayFor(sql, owner)) || (await current(sql, owner, false)) !== undefined);
    },

    async view(owner, open) {
      // Asked before the read below begins: what was saved shows there by the time its lock is free.
      if (await reading(owner, (_tx, sql) => underWayFor(sql, owner))) return { state: 'saving' };
      const at = await reading(owner, async (tx, sql): Promise<SwoleGptView | 'look'> => {
        const row = await current(sql, owner, open);
        if (row?.state === 'saved') return { state: 'saved', savedAt: row.saved_at!.toISOString(), adds: row.adds!, timeZone: row.time_zone, zones: timeZones(), failure: row.failure };
        if (row?.state === 'review') return 'look';
        const [link] = await linkOf(sql, owner);
        return { state: 'start', needs: await needs(tx), timeZone: link?.time_zone ?? null, zones: timeZones() };
      });
      if (at !== 'look') return at;
      const now = await lookOnce(owner);
      // Saved or given up while this waited its turn: where it is now is read again.
      if (!now) return this.view(owner, open);
      const { row, looked: l } = now;
      if (l.kind === 'meals') return l.view;
      if (l.kind === 'refused') return { state: 'refused', problems: l.problems.slice(0, PAGE), more: Math.max(0, l.problems.length - PAGE) };
      return { state: 'review', review: l.review, failure: row.failure };
    },

    async start(owner, timeZone) {
      const { url, state, verifier } = source.begin();
      await reading(owner, async (tx, sql) => {
        await requireReady(tx);
        await room(sql, 0);
      });
      await free(owner);
      await noting(owner, async (sql) => {
        // One at a time: what was open is given up. A finished one stays.
        await sql`delete from app.swolegpt_imports where owner_id = ${owner} and state in ('signing_in','review')`;
        // The meals they picked last time hold until they pick others.
        await sql`insert into app.swolegpt_imports (owner_id, id, state, time_zone, began_at, oauth_state, code_verifier, meals)
          values (${owner}, ${randomUUID()}, 'signing_in', ${timeZone}, ${iso()}, ${state}, ${verifier},
            (select meals from app.swolegpt_imports where owner_id = ${owner} and meals is not null order by began_at desc limit 1))`;
      });
      return { url };
    },

    async finish(owner, state, code) {
      await reading(owner, requireReady);
      const since = new Date(now().getTime() - SIGN_IN_MS).toISOString();
      if (beingRead.has(owner)) throw new CommandError('in_progress', 'Your records are being read already. Give it a minute.');
      // Taken as it is found, so a sign-in reads one export at most, however often it comes back.
      const [mine] = await noting(owner, (sql) => sql<{ id: string; code_verifier: string }[]>`
        update app.swolegpt_imports set oauth_state = ${`used ${randomUUID()}`}
        where owner_id = ${owner} and state = 'signing_in' and oauth_state = ${state} and began_at > ${since} returning id, code_verifier`);
      if (!mine) throw new CommandError('conflict', 'That sign-in is over. Start again.');
      beingRead.add(owner);
      const text = await readInTurn(() => source.read(code, mine.code_verifier)).finally(() => beingRead.delete(owner));
      await reading(owner, (_tx, sql) => room(sql, Buffer.byteLength(text)));
      const account = accountIn(text);
      const read = iso();
      await noting(owner, async (sql) => {
        const [row] = await sql<{ time_zone: string }[]>`
          update app.swolegpt_imports set state = 'review', oauth_state = null, code_verifier = null, export = ${text}, exported_at = ${read}
          where owner_id = ${owner} and id = ${mine.id} and state = 'signing_in' returning time_zone`;
        if (!row) throw new CommandError('conflict', 'That sign-in is over. Start again.');
        // Looking ties nothing: the link is made with the first save, and only tried here, so they hear now if it can't be.
        const had = (await linkOf(sql, owner)).length > 0;
        await link(sql, owner, account, row.time_zone);
        if (!had) await sql`delete from app.swolegpt_links where owner_id = ${owner}`;
      }).catch(taken);
    },

    async meals(owner, picked) {
      await noting(owner, async (sql) => {
        const row = await underReview(sql, owner);
        const { slots } = await mealsOf(txOf(sql, importer(owner), randomUUID(), iso()), null, new Set());
        if (Object.values(picked).some((id) => !slots.some((s) => s.id === id))) throw new CommandError('not_found', 'That meal is no longer in Swole. Pick another.');
        await sql`update app.swolegpt_imports set meals = ${sql.json({ ...row.meals, ...picked } as never)} where owner_id = ${owner} and id = ${row.id}`;
      });
    },

    async changes(owner, rule, from) {
      const now = await lookOnce(owner);
      if (!now) throw NOTHING();
      const { made, account, setting } = settled(now.looked);
      const words = new Words(account, setting.timeZone);
      const all = made.changes.filter((c) => c.rule === rule);
      return { changes: all.slice(from, from + PAGE).map((c) => words.say(c)), next: from + PAGE < all.length ? from + PAGE : null };
    },

    save: (owner, choices) =>
      underWay(
        owner,
        'import_swolegpt',
        (sql) => underReview(sql, owner, true),
        async (tx, sql) => {
          await requireReady(tx);
          const row = await underReview(sql, owner);
          await room(sql, Buffer.byteLength(row.export));
          const l = await ready(tx, row);
          if (l.review.id !== choices.review) throw new CommandError('conflict', 'Something in Swole changed since you looked. Look once more, then save.');
          const picked = chosen(l, choices);
          await link(sql, owner, l.account.account, row.time_zone).catch(taken);
          return { row, ...picked, setting: l.setting, all: l.made };
        },
        async (tx, sql, { row, made, kept, rules, setting, all }) => {
          await mealSlots(tx);
          await tx.insertIfAbsent('data_sources', { id: setting.weightSource, kind: 'cloud', package_name: 'swolegpt', label: 'SwoleGPT' });
          if (choices.countAll !== countsAll(await tx.select('set_type_counts', {}))) await countAll(tx, choices.countAll);
          const own = new Map(made.exercises.map((e) => [e.id, e as Target]));
          const facts = (id: string) => own.get(id) ?? setting.exercise(id) ?? setting.already.get(id) ?? undefined;
          // Oldest first, and never by a body weight from a later day: one with none goes without.
          const workouts = await withMedalsOf(tx, made.workouts, facts, null);
          for (const x of made.exercises) await tx.put('exercise', null, x);
          for (const x of made.templates) await tx.put('template', null, x);
          for (const x of made.routines) await tx.put('routine', null, x);
          for (const x of made.weights) await tx.put('body_measurement', null, x);
          for (const x of workouts) await tx.put('workout', null, x);
          for (const x of made.foods) await tx.put('food', null, x);
          for (const x of made.entries) await tx.put('food_entry', null, x);
          const archived = new Set(all.archived);
          for (const x of made.exercises) if (archived.has(x.id)) tx.update('exercises', { id: x.id }, { archived_at: tx.now });
          for (const x of made.templates) if (archived.has(x.id)) tx.update('templates', { id: x.id }, { archived_at: tx.now });
          for (const { exerciseId, rule } of rules) {
            const had = await tx.aggregate('exercise_preference', { exercise_id: exerciseId });
            await tx.put('exercise_preference', had, { ...(had ?? { exerciseId, favorite: false, note: '', units: {}, restSec: null, timerId: null }), progression: rule });
          }
          const ids = kept.map(({ id, made }) => [id, made]);
          await sql`insert into app.swolegpt_records (owner_id, import_id, id, made)
            select ${owner}, ${row.id}, x ->> 0, (x ->> 1)::boolean from jsonb_array_elements(${sql.json(ids as never)}::jsonb) x`;
          await sql`update app.swolegpt_imports set state = 'saved', export = '', saved_at = ${tx.now}, change_set_id = ${tx.changeId}, adds = ${sql.json(amountsOf(made) as never)}, failure = null where owner_id = ${owner} and id = ${row.id}`;
        },
      ),

    async cancel(owner) {
      await free(owner);
      await noting(owner, async (sql) => {
        await sql`delete from app.swolegpt_imports where owner_id = ${owner} and state in ('signing_in','review')`;
      });
    },

    undo: (owner) => {
      const last = async (sql: Sql) => {
        const [row] = await sql<Row[]>`select id, state, change_set_id from app.swolegpt_imports where owner_id = ${owner} and state = 'saved' order by saved_at desc limit 1 for update`;
        if (!row) throw new CommandError('not_found', 'There is no import to undo.');
        return row;
      };
      return underWay(
        owner,
        'undo_swolegpt',
        last,
        async (tx, sql) => {
          const row = await last(sql);
          const [came] = await sql<{ n: string }[]>`select count(*) as n from app.swolegpt_records where owner_id = ${owner} and import_id = ${row.id} and made`;
          await needsRoom(sql, UNDO_BYTES * Number(came!.n), most + KEPT_FOR_UNDOS, 'Swole can’t take this back right now, and nothing was changed. Try again tomorrow.');
          // The one undo there is: it refuses when anything in the import was changed or built on since.
          await undoChange.run({ changeId: row.change_set_id!, idempotencyKey: tx.changeId }, tx).catch((e: unknown) => {
            if (e instanceof CommandError && e.code === 'conflict') throw new CommandError('conflict', 'Something that came over was changed or used in Swole since, so it can’t all be taken back.');
            throw e;
          });
          return row;
        },
        async (tx, sql, row) => {
          await sql`update app.swolegpt_imports set state = 'undone', undone_at = ${tx.now}, failure = null where owner_id = ${owner} and id = ${row.id}`;
          // With nothing of it left in Swole, the old account is free again.
          await sql`delete from app.swolegpt_links l where l.owner_id = ${owner} and not exists (select 1 from app.swolegpt_imports i where i.owner_id = ${owner} and i.state = 'saved')`;
        },
      );
    },
  };
}

/** The account a text names, once it is one. */
function accountIn(text: string): string {
  try {
    const account = (JSON.parse(text) as { account?: unknown } | null)?.account;
    if (typeof account === 'string' && account.length > 0 && account.length <= 200) return account;
  } catch (e) {
    throw new SourceError('SwoleGPT’s answer couldn’t be read. Sign in again in a minute.', { cause: e });
  }
  throw new SourceError('SwoleGPT’s answer names no account. Sign in again in a minute.');
}

/** Whether warm-ups and cool-downs count, as they did in SwoleGPT. */
const countsAll = (rows: Parameters<typeof setCountsOf>[0]) => {
  const counted = countedSetTypes(setCountsOf(rows));
  return counted.has('warmup') && counted.has('cooldown');
};

async function countAll(tx: PgTx, on: boolean) {
  const profile = (await tx.aggregate('profile', {}))!;
  await tx.put('profile', profile, { ...profile, setCounts: { ...profile.setCounts, warmup: on, cooldown: on } });
}

/** What is saved once they have chosen, and every id that is settled by it: one kept out isn't asked about again. */
function chosen({ made, review }: Looked, choices: SwoleGptSave) {
  const unsaid = (what: string) => new CommandError('invalid', `Choose for each ${what} first.`);
  if (review.overlaps.some((o) => !choices.overlaps[o.id])) throw unsaid('workout that is in both apps');
  if (review.foodDays.some((d) => !choices.foodDays[d.day])) throw unsaid('day with food in both apps');
  const rules = choices.offers.map((id) => {
    const offer = review.offers.find((o) => o.id === id);
    if (!offer?.rule) throw new CommandError('invalid', 'That progression rule can’t be added.');
    return { exerciseId: offer.exerciseId, rule: offer.rule };
  });
  if (new Set(rules.map((r) => r.exerciseId)).size !== rules.length) throw new CommandError('invalid', 'Pick one progression rule for each exercise.');
  const out = new Set([
    ...review.overlaps.filter((o) => choices.overlaps[o.id] === 'swole').map((o) => o.id),
    ...made.entries.filter((e) => choices.foodDays[dayOf(e.at)] === 'swole').map((e) => e.id),
  ]);
  const entries = made.entries.filter((e) => !out.has(e.id));
  const meals = new Set(made.origins.filter((o) => o.kind === 'meal').map((o) => o.id));
  const eaten = new Set(entries.map((e) => e.food?.id));
  const kept: Converted = { ...made, workouts: made.workouts.filter((w) => !out.has(w.id)), entries, foods: made.foods.filter((f) => meals.has(f.id) || eaten.has(f.id)) };
  const ids = [...kept.exercises, ...kept.templates, ...kept.routines, ...kept.weights, ...kept.workouts, ...kept.foods, ...kept.entries].map((x) => ({ id: x.id, made: true }));
  return { made: kept, rules, kept: [...ids, ...[...out].map((id) => ({ id, made: false }))] };
}
