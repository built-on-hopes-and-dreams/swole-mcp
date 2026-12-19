// The convergence property (build spec §14, a required gate): two phones of one user and an agent run
// random command sequences (templates and their exercises and sets, workouts and their sets, renames,
// deletes of parents, favourites, editor saves as groups, undo), syncing at random moments with
// dropped answers (the server acted, the phone never heard: the retry is a duplicate push), refused
// pushes, pulls between other writers' pushes, time offline, and the server's horizon passing a phone (a
// snapshot with commands still queued). Once everyone syncs, both mirrors
// equal the server's rows and nothing is left queued or shadowed. Each run is a fresh user on the
// real API runner and harness Postgres. Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as fc from 'fast-check';
import { CommandError, type Rec } from '@swole/shared';
import { PG_BIN, mirrorState, startSyncKit, type Phone, type SyncKit } from '../../test/sync-kit';

const EXERCISES = ['cat-bench-press-powerlifting', 'cat-barbell-full-squat', 'cat-barbell-deadlift'];
const NAMES = ['Push', 'Pull', 'Legs'];
const FAULTS = [null, null, null, 'drop', 'error', 'offline'] as const;

type Who = 'a' | 'b' | 'agent';
interface Step {
  who: Who;
  /** Which operation (taken modulo the list for the actor). */
  op: number;
  /** Which existing row it acts on (modulo what the actor can see). */
  pick: number;
  value: number;
  /** For a sync: the fault the transport injects. */
  fault: (typeof FAULTS)[number];
}

const step: fc.Arbitrary<Step> = fc.record({
  who: fc.constantFrom<Who>('a', 'a', 'b', 'b', 'agent'),
  op: fc.nat({ max: 99 }),
  pick: fc.nat({ max: 99 }),
  value: fc.integer({ min: 1, max: 200 }),
  fault: fc.constantFrom(...FAULTS),
});

describe('convergence', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let k: SyncKit;
  before(async () => {
    k = await startSyncKit([]);
  });
  after(async () => {
    await k?.stop();
  });

  test('two phones and an agent, random commands, faults and interleavings: everything converges to the server', async () => {
    let runs = 0;
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 8, maxLength: 30 }), (steps) =>
        check(steps).catch((e: unknown) => {
          // fast-check reports the counterexample; this says what diverged.
          console.error(e instanceof Error ? e.message : e);
          throw e;
        }),
      ),
      { numRuns: Number(process.env.CONVERGENCE_RUNS ?? 30), endOnFailure: !process.env.CONVERGENCE_SHRINK, seed: process.env.CONVERGENCE_SEED ? Number(process.env.CONVERGENCE_SEED) : undefined },
    );
    assert.ok(runs > 0);

    async function check(steps: Step[]) {
        runs++;
        const me = randomUUID();
        k.kit.pg.sql(`insert into auth.users (id) values ('${me}');`);
        const a = await k.phone(me);
        const b = await k.phone(me);
        await a.engine.sync();
        await b.engine.sync();
        try {
          for (const s of steps) await perform(k, me, s.who === 'a' ? a : s.who === 'b' ? b : null, s);
        } catch (e) {
          throw new Error(`a step threw: ${e instanceof Error ? e.stack : String(e)}`);
        }
        // Everyone back online: sync until nothing is left anywhere (an agent may still have written last).
        for (const p of [a, b, a, b]) {
          p.fail(null);
          await p.engine.sync();
        }
        const server = k.serverState(me);
        for (const [name, p] of [['a', a], ['b', b]] as const) {
          assert.equal(p.engine.status().lastError, null, `${name}: ${p.engine.status().lastError}`);
          assert.equal(p.engine.status().pending, 0, `${name}: queue empty`);
          assert.equal(p.sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM _shadow')!.n, 0, `${name}: no shadow left`);
          const diff = difference(mirrorState(p), server);
          assert.equal(diff, null, `${name}: the mirror is the server`);
        }
    }
  });
});

const at = <T>(list: readonly T[], i: number): T | undefined => (list.length ? list[i % list.length] : undefined);

/** The rows that differ, table by table (null: none), short enough to read in a failure. */
function difference(mirror: Record<string, string[]>, server: Record<string, string[]>): string | null {
  const out: string[] = [];
  for (const t of Object.keys(server)) {
    const m = new Set(mirror[t]);
    const sv = new Set(server[t]);
    const onlyPhone = [...m].filter((r) => !sv.has(r));
    const onlyServer = [...sv].filter((r) => !m.has(r));
    if (onlyPhone.length || onlyServer.length) out.push(`${t}:\n  phone only: ${onlyPhone.slice(0, 3).join('\n    ')}\n  server only: ${onlyServer.slice(0, 3).join('\n    ')}`);
  }
  return out.length ? out.join('\n') : null;
}

/** One step: a phone's command (its own refusals are fine: the phone said no), a sync with a fault, or an agent's command. */
async function perform(k: SyncKit, me: string, p: Phone | null, s: Step): Promise<void> {
  if (!p) return agentStep(k, me, s);
  const e = p.engine;
  const run = async (name: string, input: Rec, o?: { groupId?: string }) => {
    try {
      await e.run(name, input, o);
    } catch (err) {
      if (!(err instanceof CommandError)) throw err;
    }
  };
  const templates = e.read('templates', { archived_at: null }, [['created_at', 'asc']]);
  const tExercises = e.read('template_exercises', {}, [['position', 'asc']]);
  const tSets = e.read('template_sets', {}, [['position', 'asc']]);
  const running = e.read('workouts', { ended_at: null }, [['started_at', 'asc']]);
  const wExercises = e.read('workout_exercises', {}, [['position', 'asc']]);
  const wSets = e.read('workout_sets', {}, [['position', 'asc']]);
  const changes = p.sql.getAllSync<{ change_id: string }>('SELECT change_id FROM _changes WHERE undone_by_id IS NULL AND undoes_id IS NULL ORDER BY mutation_id DESC LIMIT 3');
  const ops: (() => Promise<void>)[] = [
    async () => {
      p.fail(s.fault, 1 + (s.value % 3));
      await e.sync();
    },
    async () => {
      p.fail(null);
      await e.sync();
    },
    () => run('create_template', { name: at(NAMES, s.pick)!, exercises: [{ exerciseId: at(EXERCISES, s.value)!, sets: [{ values: { load: s.value, reps: 5 } }] }] }),
    async () => {
      const t = at(templates, s.pick);
      if (t) await run('rename_template', { templateId: t.id, name: `${at(NAMES, s.value)} ${s.value % 3}` });
    },
    async () => {
      const t = at(templates, s.pick);
      if (t) await run('add_template_exercise', { templateId: t.id, exerciseId: at(EXERCISES, s.value)! });
    },
    async () => {
      const x = at(tExercises, s.pick);
      if (x) await run('remove_template_exercise', { instanceId: x.id });
    },
    async () => {
      const x = at(tSets, s.pick);
      if (x) await run('update_template_set', { setId: x.id, values: { load: s.value } });
    },
    async () => {
      const t = at(templates, s.pick);
      if (t) await run('delete_template', { templateId: t.id });
    },
    // An editor save: several fine-grained commands with one group.
    async () => {
      const t = at(templates, s.pick);
      if (!t) return;
      const groupId = randomUUID();
      await run('update_template_note', { templateId: t.id, note: `note ${s.value}` }, { groupId });
      await run('add_template_exercise', { templateId: t.id, exerciseId: at(EXERCISES, s.value + 1)! }, { groupId });
      const x = at(tSets.filter((r) => r.template_id === t.id), s.value);
      if (x) await run('update_template_set', { setId: x.id, values: { reps: s.value % 20 } }, { groupId });
    },
    () => run('start_workout', { templateId: at(templates, s.value)?.id ?? null }),
    async () => {
      const w = at(running, s.pick);
      if (w) await run('add_workout_exercise', { workoutId: w.id, exerciseId: at(EXERCISES, s.value)! });
    },
    async () => {
      const x = at(wExercises, s.pick);
      if (x) await run('add_workout_set', { instanceId: x.id, values: { load: s.value } });
    },
    async () => {
      const x = at(wSets, s.pick);
      if (x) await run('update_workout_set', { setId: x.id, values: { load: s.value } });
    },
    async () => {
      const x = at(wSets, s.pick);
      if (x) await run('remove_workout_set', { setId: x.id });
    },
    async () => {
      const x = at(wExercises, s.pick);
      if (x) await run('remove_workout_exercise', { instanceId: x.id });
    },
    async () => {
      const w = at(running, s.pick);
      if (w) await run('finish_workout', { workoutId: w.id, name: at(NAMES, s.value)! });
    },
    () => run('set_exercise_preference', { exerciseId: at(EXERCISES, s.pick)!, favorite: s.value % 2 === 0 }),
    async () => {
      const c = at(changes, s.pick);
      if (c) await run('undo_change', { changeId: c.change_id });
    },
  ];
  await ops[s.op % ops.length]!();
}

async function agentStep(k: SyncKit, me: string, s: Step): Promise<void> {
  const templates = k.serverRows(me, 'templates').filter((t) => t.archived_at == null);
  const finished = k.serverRows(me, 'workouts').filter((w) => w.ended_at != null);
  const ops: (() => Promise<unknown>)[] = [
    () => k.agent(me, 'create_template', { name: at(NAMES, s.pick)!, exercises: [{ exerciseId: at(EXERCISES, s.value)!, sets: [{ values: { load: s.value, reps: 3 } }] }] }),
    async () => {
      const t = at(templates, s.pick);
      if (t) await k.agent(me, 'rename_template', { templateId: t.id, version: String(t.version), name: `${at(NAMES, s.value)} (Claude)` });
    },
    async () => {
      const t = at(templates, s.pick);
      if (t) await k.agent(me, 'delete_template', { templateId: t.id, version: String(t.version) });
    },
    () =>
      k.agent(me, 'log_workout', {
        name: at(NAMES, s.value)!,
        startedAt: '2026-12-18T10:00:00Z',
        endedAt: '2026-12-18T11:00:00Z',
        exercises: [{ exerciseId: at(EXERCISES, s.pick)!, sets: [{ values: { load: s.value, reps: 5 } }] }],
      }),
    async () => {
      const w = at(finished, s.pick);
      if (w) await k.agent(me, 'delete_workout', { workoutId: w.id, version: String(w.version) });
    },
    () => k.agent(me, 'set_exercise_preference', { exerciseId: at(EXERCISES, s.pick)!, version: null, note: `agent ${s.value}` }),
    // The server's retention moves the horizon to the head: a phone behind it takes a snapshot next.
    async () => k.kit.pg.sql(`update sync.state set min_seq = seq where owner_id = '${me}';`),
  ];
  await ops[s.op % ops.length]!();
}
