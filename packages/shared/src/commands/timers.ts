/** Timers that speak (ADR 0071): the user's own stopwatches and countdowns, with the moments they say the time at. */
import { z } from 'zod';
import type { BaseTx } from '../db/tx.ts';
import { TIMER_CHECKPOINTS_MAX, cuesOf, timerSchema, type Timer } from '../timers.ts';
import { CommandError, checkVersion, defineCommand, idempotencyKeySchema, noticeSchema, optionalVersionSchema } from './define.ts';

/** Timers one person may keep. */
const TIMERS_MAX = 50;
const shape = timerSchema.shape;
const fields = {
  name: shape.name.describe('What to call it: "Plank", "Farmer\'s carry".'),
  direction: shape.direction.describe('up: a stopwatch, counting up. down: a countdown.'),
  durationSec: shape.durationSec.describe('down: how long, in seconds (required). up: the goal, said when it is reached while the clock goes on; null = none. Timing a set that has a target time uses that target instead.'),
  leadSec: shape.leadSec.describe('Seconds to get into place before it starts; beeps count the last three in.'),
  everySec: shape.everySec.describe('Says the time every this many seconds; null = only at the checkpoints.'),
  countdownSec: shape.countdownSec.describe('Says the last seconds before the end or goal one by one, from this number (beeps take the last three); 0 = no.'),
  checkpoints: shape.checkpoints.describe(`Moments to say the time, at most ${TIMER_CHECKPOINTS_MAX}. atSec: up, the time done; down, the time left. say: words added after the time ("Keep going").`),
};
const timerOut = z.object({ ...shape, version: z.string(), says: z.array(z.object({ atSec: z.number(), text: z.string() })) }).omit({ createdAt: true, updatedAt: true });
const view = ({ createdAt: _c, updatedAt: _u, ...t }: Timer, version: string) => ({ ...t, version, says: cuesOf(t, t.durationSec).slice(0, 40) });

async function timerToChange(tx: BaseTx, id: string, version: string | undefined): Promise<Timer> {
  const t = await tx.aggregate('timer', { id });
  if (!t) throw new CommandError('not_found', `No timer with id ${id}. Use list_timers for their ids.`, { path: ['timerId'], entity: 'timer', id });
  await checkVersion(tx, 'timer_presets', { id }, version, 'timer');
  return t;
}
/** The document rules (a countdown has a length, no two checkpoints at one time) as the caller's mistakes. */
function checked(t: Timer): Timer {
  const r = timerSchema.safeParse(t);
  if (!r.success) throw new CommandError('invalid', r.error.issues[0]!.message, { path: r.error.issues[0]!.path as (string | number)[] });
  return r.data;
}

const both = { actors: ['app', 'agent'] as const, runsOn: 'both' as const };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const writeOut = z.object({ timer: timerOut, notices: z.array(noticeSchema) });
const stored = async (out: z.input<typeof writeOut>, tx: BaseTx) => {
  const e = (await tx.aggregateEntry('timer', { id: out.timer.id }))!;
  return { ...out, timer: view(e.value, String(e.root.version)) };
};

export const listTimers = defineCommand({
  name: 'list_timers',
  title: 'List timers',
  description: 'Your timers: stopwatches and countdowns that say the time aloud on the phone, for holds, carries and anything done by time. `says` is what each will say and when, for its own length (the first 40). An exercise is given one with set_exercise_preference `timerId`.',
  ...both,
  scopes: ['read'],
  input: z.strictObject({}),
  output: z.object({ timers: z.array(timerOut) }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(_, tx) {
    const all = await tx.aggregateList('timer', {});
    return { timers: all.sort((a, b) => a.value.name.localeCompare(b.value.name) || a.value.id.localeCompare(b.value.id)).map((x) => view(x.value, String(x.root.version))) };
  },
});

export const createTimer = defineCommand({
  name: 'create_timer',
  title: 'Make a timer',
  description: 'Makes a stopwatch or countdown that says the time aloud while you hold or carry, also with the phone locked and over music.',
  ...both,
  scopes: ['write:workouts'],
  input: z.strictObject({
    name: fields.name,
    direction: fields.direction,
    durationSec: fields.durationSec.default(null),
    leadSec: fields.leadSec,
    everySec: fields.everySec,
    countdownSec: fields.countdownSec,
    checkpoints: fields.checkpoints,
    idempotencyKey: idempotencyKeySchema,
  }),
  output: writeOut,
  annotations: write,
  async run({ idempotencyKey: _k, ...input }, tx) {
    if ((await tx.select('timer_presets', {})).length >= TIMERS_MAX) throw new CommandError('invalid', `You can keep at most ${TIMERS_MAX} timers. Delete one first.`);
    const t = checked({ ...input, id: tx.uuid(), createdAt: tx.now, updatedAt: tx.now });
    await tx.put('timer', null, t);
    return { timer: view(t, tx.newVersion()), notices: [] };
  },
  stored,
});

export const updateTimer = defineCommand({
  name: 'update_timer',
  title: 'Change a timer',
  description: 'Changes a timer. Only what is sent changes; `checkpoints`, when sent, is the whole list.',
  ...both,
  scopes: ['write:workouts'],
  input: z.strictObject({
    timerId: z.uuid(),
    version: optionalVersionSchema,
    name: fields.name.optional(),
    direction: fields.direction.optional(),
    durationSec: fields.durationSec.optional(),
    leadSec: shape.leadSec.unwrap().optional().describe(fields.leadSec.description!),
    everySec: shape.everySec.unwrap().optional().describe(fields.everySec.description!),
    countdownSec: shape.countdownSec.unwrap().optional().describe(fields.countdownSec.description!),
    checkpoints: shape.checkpoints.unwrap().optional().describe(fields.checkpoints.description!),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: writeOut,
  annotations: write,
  async run({ timerId, version, idempotencyKey: _k, ...patch }, tx) {
    const cur = await timerToChange(tx, timerId, version);
    const sent = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<Timer>;
    const t = checked({ ...cur, ...sent, updatedAt: tx.now });
    await tx.put('timer', cur, t);
    return { timer: view(t, tx.newVersion()), notices: [] };
  },
  stored,
});

export const deleteTimer = defineCommand({
  name: 'delete_timer',
  title: 'Delete a timer',
  description: 'Deletes a timer. Exercises timed with it have none chosen after that.',
  ...both,
  scopes: ['write:workouts'],
  input: z.strictObject({ timerId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: z.object({ deleted: z.object({ id: z.string(), name: z.string() }), notices: z.array(noticeSchema) }),
  annotations: { ...write, destructiveHint: true },
  async run(input, tx) {
    const cur = await timerToChange(tx, input.timerId, input.version);
    // The exercises timed with it let go of it by the foreign key, whatever this writer may change of theirs.
    tx.delete('timer_presets', { id: cur.id });
    return { deleted: { id: cur.id, name: cur.name }, notices: [] };
  },
});

export const TIMER_COMMANDS = [listTimers, createTimer, updateTimer, deleteTimer];
